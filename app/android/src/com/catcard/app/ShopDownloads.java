package com.catcard.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.util.UUID;

/** 系统负责传输；WebView 只在前台取回确已完成的包，校验和入库后才释放。 */
public final class ShopDownloads {
    private final Context app;
    private final DownloadManager dm;
    private final SharedPreferences jobs;
    private static final String ROOT = "https://yves11923331.github.io/CatCard-Store/";
    private static final int MAX = 40 * 1024 * 1024;
    private static final int CHUNK = 384 * 1024;
    private static final String FILE_OF = "file:";   // path → 目标文件名（商店目录里）
    private static final String UPDATE_ID = "update:id";
    private static final String UPDATE_VER = "update:ver";
    private static final String UPDATE_FILE = "update:file";

    ShopDownloads(Context context) {
        app = context.getApplicationContext();
        dm = (DownloadManager) app.getSystemService(Context.DOWNLOAD_SERVICE);
        jobs = app.getSharedPreferences("shop-downloads-v1", Context.MODE_PRIVATE);
        sweep();   // 清掉上次死掉/丢失的下载记录与孤儿临时包
        sweepUpdates();   // 更新包同样只留“还能装的那一份”，其余孤儿文件清掉
    }

    private void deleteFile(String name) {
        if (name == null || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0) return;
        try {
            java.io.File dir = app.getExternalFilesDir("shop");
            if (dir == null) return;
            java.io.File f = new java.io.File(dir, name);
            if (f.exists()) f.delete();
        } catch (Exception ignored) {}
    }

    /* 启动时扫一遍：系统里已经失败/消失的记录、以及下载目录里没主的 zip 都删掉。
       还在下载/已完成但 JS 还没取走的（PENDING/RUNNING/PAUSED/SUCCESSFUL）保留，
       等 JS 回来接续或读完再 release。 */
    private synchronized void sweep() {
        try {
            java.util.Map<String, ?> all = jobs.getAll();
            java.util.Set<String> keepFiles = new java.util.HashSet<String>();
            SharedPreferences.Editor ed = jobs.edit();
            boolean changed = false;
            for (java.util.Map.Entry<String, ?> e : all.entrySet()) {
                if (!(e.getValue() instanceof Long) || !allowed(e.getKey())) continue;
                String path = e.getKey();
                long id = (Long) e.getValue();
                boolean alive = false;
                String localUri = null;
                try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                    if (c == null) return; // 查询异常不能当作任务已消失
                    if (c.moveToFirst()) {
                        int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        alive = st == DownloadManager.STATUS_PENDING || st == DownloadManager.STATUS_RUNNING
                                || st == DownloadManager.STATUS_PAUSED || st == DownloadManager.STATUS_SUCCESSFUL;
                        if (!alive && st != DownloadManager.STATUS_FAILED) return;
                        if (alive) {
                            try { localUri = c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)); }
                            catch (Exception ignored) {}
                        }
                    }
                } catch (Exception unavailable) { return; }
                if (alive) {
                    String name = jobs.getString(FILE_OF + path, null);
                    if (name == null && localUri != null) {
                        int slash = localUri.lastIndexOf('/');
                        if (slash >= 0) name = Uri.decode(localUri.substring(slash + 1));
                    }
                    if (name == null || !shopFile(name)) return;
                    keepFiles.add(name);
                } else {
                    try { dm.remove(id); } catch (Exception ignored) {}
                    ed.remove(path).remove(FILE_OF + path);
                    changed = true;
                }
            }
            if (changed) ed.commit();
            java.io.File dir = app.getExternalFilesDir("shop");
            if (dir != null && dir.isDirectory()) {
                java.io.File[] fs = dir.listFiles();
                if (fs != null) for (java.io.File f : fs) {
                    if (f.isFile() && shopFile(f.getName()) && !keepFiles.contains(f.getName())) {
                        try { f.delete(); } catch (Exception ignored) {}
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private static boolean shopFile(String name) {
        return name != null && name.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\\.zip");
    }

    private static boolean updateFile(String name) {
        return name != null && name.matches("CatCard-(?:latest|[0-9]+(?:\\.[0-9]+){1,3})\\.apk");
    }

    private static boolean allowed(String path) {
        return path != null && path.matches("(?:packs/[a-zA-Z0-9_-]{1,40}/[0-9]+(?:\\.[0-9]+){1,3}|originals/v1/[345]-[0-9]{2})\\.zip");
    }

    private String currentVersionName() {
        try {
            return String.valueOf(app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName);
        } catch (Exception ignored) { return ""; }
    }

    private static boolean versionGreater(String a, String b) {
        if (a == null) a = "";
        if (b == null) b = "";
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? parseIntSafe(x[i]) : 0;
            int q = i < y.length ? parseIntSafe(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    private static int parseIntSafe(String s) {
        try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception ignored) { return 0; }
    }

    private String updateFileName(String ver) {
        return "CatCard-" + (ver == null || ver.isEmpty() ? "latest" : ver) + ".apk";
    }

    /* 更新包的孤儿清理：
       ① 任务已失败/记录已丢 → 删掉下载记录与 apk；
       ② 任务已完成但记录的版本不比当前安装版本新（已装完/旧版本）→ 删掉；
       ③ 只删除符合本应用命名规范、不属于当前有效任务的更新包。
       下载中/等待网络的任务保留，回来还能继续或安装。 */
    private synchronized void sweepUpdates() {
        try {
            long id = jobs.getLong(UPDATE_ID, -1);
            String ver = jobs.getString(UPDATE_VER, "");
            String file = jobs.getString(UPDATE_FILE, "");
            boolean keep = false;
            if (id >= 0) {
                try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                    if (c == null) return;
                    if (c.moveToFirst()) {
                        int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        boolean alive = st == DownloadManager.STATUS_PENDING || st == DownloadManager.STATUS_RUNNING
                                || st == DownloadManager.STATUS_PAUSED || st == DownloadManager.STATUS_SUCCESSFUL;
                        if (!alive && st != DownloadManager.STATUS_FAILED) return;
                        if (alive) {
                            if (st != DownloadManager.STATUS_SUCCESSFUL) {
                                keep = true;   // 还在下 / 等网络，保留任务
                            } else {
                                String now = currentVersionName();
                                keep = ver.isEmpty() || now.isEmpty() || versionGreater(ver, now);
                            }
                        }
                    }
                } catch (Exception unavailable) { return; }
                if (!keep) { try { dm.remove(id); } catch (Exception unavailable) { return; } }
            }
            if (!keep) {
                jobs.edit().remove(UPDATE_ID).remove(UPDATE_VER).remove(UPDATE_FILE).commit();
            }
            java.io.File dir = app.getExternalFilesDir("updates");
            if (dir != null && dir.isDirectory()) {
                String keepName = keep ? (file.isEmpty() ? updateFileName(ver) : file) : null;
                java.io.File[] fs = dir.listFiles();
                if (fs != null) for (java.io.File f : fs) {
                    if (f.isFile() && updateFile(f.getName())
                            && (keepName == null || !keepName.equals(f.getName()))) {
                        try { f.delete(); } catch (Exception ignored) {}
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    // 只接收商店内相对路径，不从页面接受任意系统下载 id 或目标文件路径。
    @JavascriptInterface public synchronized boolean enqueue(String path) {
        if (!allowed(path) || dm == null) return false;
        try {
            if (jobs.contains(path)) return true;
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(ROOT + path));
            req.setTitle(path.startsWith("originals/") ? "猫卡 · 光锥原图 " + path.substring(path.lastIndexOf('/') + 1) : "猫卡 · 牌组下载");
            req.setDescription("回到猫卡后自动校验并保存");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
            String fileName = UUID.randomUUID().toString() + ".zip";
            req.setDestinationInExternalFilesDir(app, "shop", fileName);
            long id = dm.enqueue(req);
            if (jobs.edit().putLong(path, id).putString(FILE_OF + path, fileName).commit()) return true;
            try { dm.remove(id); } catch (Exception ignored) {}
            deleteFile(fileName);
        } catch (Exception ignored) {}
        return false;
    }

    // 下载中返回收到的字节数；-1 完成、-2 失败或取消、-3 等待网络或系统重试、-404 地址失效。
    // -4 暂时查不到状态：保留原任务，稍后再查，不释放也不重新排队。
    @JavascriptInterface public synchronized long status(String path) {
        if (!allowed(path)) return -2;
        long id;
        try { id = jobs.getLong(path, -1); } catch (Exception unavailable) { return -4; }
        if (id < 0) return -2;
        if (dm == null) return -4;
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
            if (c == null) return -4;
            if (!c.moveToFirst()) return c.getCount() == 0 ? -2 : -4;
            int state = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (state == DownloadManager.STATUS_FAILED) {
                return c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)) == 404 ? -404 : -2;
            }
            if (state != DownloadManager.STATUS_PENDING && state != DownloadManager.STATUS_RUNNING
                    && state != DownloadManager.STATUS_PAUSED && state != DownloadManager.STATUS_SUCCESSFUL) return -4;
            long n = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long size = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            if (size > MAX || n > MAX) return -2;
            if (state == DownloadManager.STATUS_SUCCESSFUL) return -1;
            if (state == DownloadManager.STATUS_PAUSED) return -3;
            return Math.max(0, n);
        } catch (Exception unavailable) { return -4; }
    }

    @JavascriptInterface public synchronized String read(String path, int offset) {
        if (!allowed(path) || offset < 0 || offset >= MAX) return "";
        long id = jobs.getLong(path, -1);
        if (id < 0) return "";
        try (java.io.FileInputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(dm.openDownloadedFile(id))) {
            long size = in.getChannel().size();
            if (size > MAX || offset >= size) return "";
            in.getChannel().position(offset);
            byte[] bytes = new byte[(int)Math.min(CHUNK, size - offset)];
            int n = 0;
            while (n < bytes.length) {
                int got = in.read(bytes, n, bytes.length - n);
                if (got <= 0) return "";
                n += got;
            }
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        } catch (Exception ignored) { return ""; }
    }

    /* 应用更新：商店同款的系统下载（同一域名白名单），下载完点通知进安装器。
       只收 /CatCard-Update/ 下的 apk；同一版本已有下载/已下完的不重复排。 */
    @JavascriptInterface public synchronized boolean startUpdate(String url, String version) {
        try {
            Uri u = Uri.parse(String.valueOf(url));
            if (!"https".equals(u.getScheme()) || !"yves11923331.github.io".equals(u.getHost())
                || u.getPath() == null || !u.getPath().startsWith("/CatCard-Update/")
                || !u.getPath().endsWith(".apk")) return false;
            String ver = version == null ? "" : version.replaceAll("[^0-9.]", "");
            long old = jobs.getLong(UPDATE_ID, -1);
            if (old >= 0 && ver.equals(jobs.getString(UPDATE_VER, ""))) {
                try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(old))) {
                    if (c == null) return false;
                    if (c.moveToFirst()) {
                        int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        if (st != DownloadManager.STATUS_FAILED) return true;
                    }
                } catch (Exception unavailable) { return false; }
            }
            if (old >= 0) dm.remove(old);
            java.io.File dir = app.getExternalFilesDir("updates");
            if (dir != null && dir.isDirectory()) {
                java.io.File[] fs = dir.listFiles();
                if (fs != null) for (java.io.File f : fs) {
                    if (f.isFile() && updateFile(f.getName())) {
                        try { f.delete(); } catch (Exception ignored) {}
                    }
                }
            }
            DownloadManager.Request req = new DownloadManager.Request(u);
            req.setTitle("猫卡 " + (ver.isEmpty() ? "新版本" : ver));
            req.setDescription("下载完成后点通知安装");
            req.setMimeType("application/vnd.android.package-archive");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            String fileName = updateFileName(ver);
            req.setDestinationInExternalFilesDir(app, "updates", fileName);
            long id = dm.enqueue(req);
            if (!jobs.edit().putLong(UPDATE_ID, id).putString(UPDATE_VER, ver).putString(UPDATE_FILE, fileName).commit()) {
                dm.remove(id);
                return false;
            }
            return true;
        } catch (Exception ignored) { return false; }
    }

    // 不接收系统任务 ID 或文件路径。下载恰好完成时保留安装包，由前端重新读状态。
    @JavascriptInterface public synchronized boolean cancelUpdate(String version) {
        try {
            long id = jobs.getLong(UPDATE_ID, -1);
            if (id < 0 || dm == null || !jobs.getString(UPDATE_VER, "").equals(version)) return false;
            String file = jobs.getString(UPDATE_FILE, "");
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c == null || !c.moveToFirst()) return false;
                int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                if (st != DownloadManager.STATUS_PENDING && st != DownloadManager.STATUS_RUNNING
                        && st != DownloadManager.STATUS_PAUSED) return false;
            }
            if (dm.remove(id) != 1) return false;
            jobs.edit().remove(UPDATE_ID).remove(UPDATE_VER).remove(UPDATE_FILE).commit();
            java.io.File dir = app.getExternalFilesDir("updates");
            if (dir != null && updateFile(file) && file.equals(updateFileName(version))) {
                java.io.File partial = new java.io.File(dir, file);
                if (partial.isFile()) partial.delete();
            }
            return true;
        } catch (Exception ignored) { return false; }
    }

    /* 更新下载的状态：给设置页的进度条用。 */
    @JavascriptInterface public synchronized String updateStatus() {
        try {
            long id = jobs.getLong(UPDATE_ID, -1);
            if (id < 0) return "{\"state\":\"none\"}";
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c == null || !c.moveToFirst()) return "{\"state\":\"none\"}";
                int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                String state = st == DownloadManager.STATUS_SUCCESSFUL ? "done"
                        : st == DownloadManager.STATUS_FAILED ? "failed"
                        : st == DownloadManager.STATUS_PAUSED ? "paused" : "running";
                return new org.json.JSONObject().put("state", state).put("got", got)
                        .put("total", total).put("version", jobs.getString(UPDATE_VER, "")).toString();
            }
        } catch (Exception ignored) { return "{\"state\":\"none\"}"; }
    }

    /* 下载完成后从应用内拉起系统安装器（也可以点下载通知）。 */
    @JavascriptInterface public synchronized boolean installUpdate() {
        try {
            long id = jobs.getLong(UPDATE_ID, -1);
            if (id < 0) return false;
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c == null || !c.moveToFirst()) return false;
                if (c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) != DownloadManager.STATUS_SUCCESSFUL) return false;
            }
            Uri uri = dm.getUriForDownloadedFile(id);
            if (uri == null) return false;
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            try { i.setClipData(android.content.ClipData.newRawUri("", uri)); } catch (Exception ignored) {}
            app.startActivity(i);
            return true;
        } catch (Exception ignored) { return false; }
    }

    @JavascriptInterface public synchronized void release(String path) {
        if (!allowed(path)) return;
        long id = jobs.getLong(path, -1);
        String fileName = jobs.getString(FILE_OF + path, null);
        if (id >= 0) {
            try { dm.remove(id); } catch (Exception ignored) {}
        }
        jobs.edit().remove(path).remove(FILE_OF + path).commit();
        deleteFile(fileName);   // 系统取消/删除之外再兜一道，避免 leave 半个 zip
    }
}
