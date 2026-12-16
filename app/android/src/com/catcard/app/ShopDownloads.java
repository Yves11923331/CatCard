package com.catcard.app;

import android.app.DownloadManager;
import android.content.Context;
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

    ShopDownloads(Context context) {
        app = context.getApplicationContext();
        dm = (DownloadManager) app.getSystemService(Context.DOWNLOAD_SERVICE);
        jobs = app.getSharedPreferences("shop-downloads-v1", Context.MODE_PRIVATE);
    }

    private static boolean allowed(String path) {
        return path != null && path.matches("(?:packs/[a-zA-Z0-9_-]{1,40}/[0-9]+(?:\\.[0-9]+){1,3}|originals/v1/[345]-[0-9]{2})\\.zip");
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
            req.setDestinationInExternalFilesDir(app, "shop", UUID.randomUUID().toString() + ".zip");
            long id = dm.enqueue(req);
            if (jobs.edit().putLong(path, id).commit()) return true;
            dm.remove(id);
        } catch (Exception ignored) {}
        return false;
    }

    // 下载中返回收到的字节数；-1 完成、-2 失败或取消、-3 等待网络或系统重试。
    @JavascriptInterface public synchronized long status(String path) {
        if (!allowed(path)) return -2;
        long id = jobs.getLong(path, -1);
        if (id < 0) return -2;
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
            if (c == null || !c.moveToFirst()) return -2;
            int state = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long n = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long size = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            if (size > MAX || n > MAX || state == DownloadManager.STATUS_FAILED) return -2;
            if (state == DownloadManager.STATUS_SUCCESSFUL) return -1;
            if (state == DownloadManager.STATUS_PAUSED) return -3;
            return Math.max(0, n);
        } catch (Exception ignored) { return -2; }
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

    @JavascriptInterface public synchronized void release(String path) {
        if (!allowed(path)) return;
        long id = jobs.getLong(path, -1);
        if (id >= 0) {
            try { dm.remove(id); } catch (Exception ignored) {}
            jobs.edit().remove(path).commit();
        }
    }
}
