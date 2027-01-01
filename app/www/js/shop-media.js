/* 商店传输与可选原图缓存。普通牌组仍独立可导出；大图不进牌库 JSON。 */
(function (win) {
  'use strict';
  const M = win.MoKa, index = M.originalsV1, native = win.CatCardDownloads;
  const pendingKey = 'moka.shop.job.v1';
  const ready = new Set(), known = new Set(index.parts.flatMap(p => p.images.map(i => i.preview)));
  let dbPromise;
  const active = new Map();   // key = 牌组 id；多个下载同时进行时各走各的
  function db() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open('moka.originals.v1', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('parts');
        r.result.createObjectStore('images');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { dbPromise = null; reject(new Error('原图库不可用，请检查手机空间')); };
    });
    return dbPromise;
  }
  async function loadKeys() {
    const store = (await db()).transaction('parts').objectStore('parts');
    return new Promise((resolve, reject) => {
      const r = store.getAllKeys();
      r.onerror = () => reject(r.error);
      r.onsuccess = () => { r.result.forEach(k => ready.add(k)); resolve(); };
    });
  }
  const loaded = loadKeys().catch(() => {});
  // 已装牌组按当前牌面逐张核对内置原图索引：换牌背、文案或样式后，
  // 不需要为每一个新整包再发一次应用更新。
  function deckMatches(deck) {
    if (!deck || !Array.isArray(deck.cards)) return false;
    const hash = M.data && M.data.imgHash;
    if (typeof hash !== 'function') return false;
    return deck.cards.some(card => {
      if (!card || typeof card.image !== 'string') return false;
      try { return known.has(hash(card.image)); } catch (_) { return false; }
    });
  }
  function parts(entry, deck) {
    const d = index.decks[entry.id];
    // 整包校验值只用于未装牌组时的入口提示和旧版本兼容；不能由联网清单自行声明。
    const verified = M.originalsV1Compatible?.[entry.id];
    if (!d || !entry.sha256) return null;
    if (d.sha256 !== entry.sha256 && verified !== entry.sha256 && !deckMatches(deck)) return null;
    return d.parts.map(i => index.parts[i]).filter(p => !ready.has(p.sha256));
  }
  // 这副牌已缓存的原图分片（四套光锥共享缓存，按各自分片表计数）。
  function usage(entry) {
    const d = index.decks[entry.id];
    if (!d) return {done: 0, total: 0, bytes: 0};
    let done = 0, bytes = 0;
    d.parts.forEach(i => {
      const p = index.parts[i];
      if (p && ready.has(p.sha256)) { done++; bytes += p.size || 0; }
    });
    return {done: done, total: d.parts.length, bytes: bytes};
  }
  // 卸载这副牌用到的原图分片；图片只在该分片没有其他已缓存分片共用时删除。
  async function uninstall(entry) {
    const d = index.decks[entry.id];
    if (!d) return {removed: 0, freed: 0};
    await loaded;
    const picked = d.parts.filter(i => index.parts[i] && ready.has(index.parts[i].sha256));
    if (!picked.length) return {removed: 0, freed: 0};
    const drop = new Set(picked.map(i => index.parts[i].sha256));
    const dropImages = new Set();
    const keepImages = new Set();
    picked.forEach(i => index.parts[i].images.forEach(im => dropImages.add(im.preview)));
    index.parts.forEach(p => {
      if (!drop.has(p.sha256) && ready.has(p.sha256)) p.images.forEach(im => keepImages.add(im.preview));
    });
    const deleteImages = [...dropImages].filter(k => !keepImages.has(k));
    const database = await db();
    await new Promise((resolve, reject) => {
      const tx = database.transaction(['parts', 'images'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('原图卸载失败'));
      tx.onerror = () => reject(tx.error || new Error('原图卸载失败'));
      const ps = tx.objectStore('parts'), is = tx.objectStore('images');
      drop.forEach(k => ps.delete(k));
      deleteImages.forEach(k => is.delete(k));
    });
    drop.forEach(k => ready.delete(k));
    return {removed: picked.length, freed: picked.reduce((n, i) => n + (index.parts[i].size || 0), 0)};
  }
  // 原图与分片完成标记必须同时提交；断电不留下半个成功分片。
  async function cache(part, bytes, hash, job) {
    await idle(job);
    const zip = await win.JSZip.loadAsync(bytes);
    const images = [];
    for (const image of part.images) {
      await idle(job);
      const file = zip.file(image.id + '.png');
      if (!file) throw new Error('原图分片缺少编号 ' + image.id);
      const png = await file.async('uint8array');
      if (await hash(png, job) !== image.sha256) throw new Error('原图校验失败：' + image.id);
      check(job);
      images.push([image.preview, new Blob([png], { type: 'image/png' })]);
    }
    const database = await db();
    await idle(job);
    // 从这里到 oncomplete 不再让步或响应取消，避免拆散同一分片的事务。
    await new Promise((resolve, reject) => {
      const tx = database.transaction(['parts', 'images'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(new Error('原图保存失败，请检查剩余空间后重试'));
      try {
        images.forEach(([key, blob]) => tx.objectStore('images').put(blob, key));
        tx.objectStore('parts').put(true, part.sha256);
      } catch (e) { tx.abort(); reject(e); }
    });
    ready.add(part.sha256);
  }
  function loadOriginal(img, url) {
    if (img.decode) { img.src = url; return img.decode(); }
    return new Promise((resolve, reject) => {
      const finish = e => {
        img.removeEventListener('load',finish);
        img.removeEventListener('error',finish);
        if (e.type === 'load') resolve(); else reject();
      };
      img.addEventListener('load',finish);
      img.addEventListener('error',finish);
      img.src = url;
    });
  }
  // 按原有预览图匹配，不按牌名、当前次序或动态 id 匹配。换图后不再命中。
  async function upgrade(root, card, full) {
    if (!card || typeof card.image !== 'string' || !card.image.startsWith('data:image/webp;')) return;
    const img = root.querySelector('.fc-img img');
    if (!img) return;
    const preview = img.getAttribute('src');
    if (preview !== card.image) return;
    try {
      await loaded;
      if (!ready.size || !img.isConnected) return;
      const key = M.data.imgHash(card.image);
      if (!known.has(key)) return;
      const r = (await db()).transaction('images').objectStore('images').get(key);
      r.onsuccess = async () => {
        if (!r.result || !img.isConnected) return;
        // 不把翻动中的可见图当作解码缓冲。成功后才原位换图，失败或已经离开就保留预览。
        let url;
        try {
          url = URL.createObjectURL(r.result);
          const next = new Image();
          await loadOriginal(next,url);
          if (!next.naturalWidth || !img.isConnected || !root.contains(img) || img.getAttribute('src') !== preview) return;
          const fit = img.style.objectFit;
          if (full) img.style.objectFit = 'contain';
          try {
            await loadOriginal(img,url);
          } catch (_) {
            if (img.getAttribute('src') === url) { img.style.objectFit = fit; img.src = preview; }
          }
        } catch (_) { /* 保持原预览 */ }
        finally { if (url) URL.revokeObjectURL(url); }
      };
    } catch (_) { /* 缓存不可读仍可使用基本牌面 */ }
  }

  function pendingAll() {
    if (!native) return [];
    try {
      const raw = JSON.parse(localStorage.getItem(pendingKey));
      if (!raw) return [];
      if (Array.isArray(raw)) return raw;
      if (Array.isArray(raw.jobs)) return raw.jobs;
      return [raw];   // 单任务时代的旧记录
    } catch (_) { return []; }
  }
  function pending() { const list = pendingAll(); return list.length ? list[0] : null; }
  function savePending(list) {
    if (!native) return;
    if (!list.length) { try { localStorage.removeItem(pendingKey); } catch (_) {} return; }
    localStorage.setItem(pendingKey, JSON.stringify({ jobs: list }));
  }
  function jobKey(job) { return job ? (job.key ?? job.id ?? job.entry?.id) : null; }
  // 原生以路径而不是牌组为键。已接回的任务以实际持有集为准，冷启动中
  // 尚未登记的其他任务则以持久化路径为准；运行时集合不进入存储协议。
  const held = new WeakMap();
  function pathsOf(job) {
    if (Array.isArray(job.paths)) return job.paths;
    if (!job.originals) return job.entry?.pack ? [job.entry.pack] : [];
    const deck = index.decks[job.entry?.id];
    return deck ? deck.parts.map(i => index.parts[i]?.path).filter(Boolean) : [];
  }
  function release(job, path, pending = pendingAll()) {
    if (!native || !held.get(job)?.delete(path)) return;
    for (const other of active.values()) {
      if (held.get(other)?.has(path)) return;
    }
    if (pending.some(other => other && jobKey(other) !== jobKey(job) &&
        !active.has(jobKey(other)) && pathsOf(other).includes(path))) return;
    try { native.release(path); } catch (_) {}
  }
  function detach(job) {
    const list = pendingAll();
    if (!held.has(job)) held.set(job, new Set(pathsOf(job))); // 未恢复就跳过的旧记录
    for (const path of held.get(job)) release(job, path, list);
    try { savePending(list.filter(j => jobKey(j) !== jobKey(job))); } catch (_) {}
  }
  function finish(job) {
    if (!job || job.finished) return;
    job.finished = true;
    const key = jobKey(job);
    if (native && !job.foreground) detach(job);
    if (active.get(key) === job) active.delete(key);
  }
  function resume(job) {
    held.set(job, new Set(pathsOf(job)));
    active.set(jobKey(job), job);
    return job;
  }
  function begin(entry, originals, files, info) {
    const paths = files.map(p => p.path);
    const job = {key: entry && entry.id ? entry.id : ('job-' + Date.now()), entry, originals, paths, info};
    active.set(job.key, job);
    if (native) {
      const queued = new Set();
      held.set(job, queued);
      const list = pendingAll().filter(function (j) { return jobKey(j) !== job.key; });
      list.push(job);
      try { savePending(list); }
      catch (_) { job.foreground = true; return job; }
      // 一次交给系统全部未完成分片，不依赖 JS 定时器在后台调度下一片。
      for (const path of paths) {
        try { if (native.enqueue(path)) { queued.add(path); continue; } } catch (_) {}
        // 部分设备关闭了系统下载管理器。释放已经排队的任务，改用前台 HTTPS 桥。
        job.foreground = true;
        detach(job);
        break;
      }
    }
    return job;
  }
  function cancel(job) {
    if (!job || job.committing) return;
    job.cancelled = true;
    if (job.stopWaiting) job.stopWaiting();
    finish(job);
  }
  function committing(job) {
    // 入库后被系统回收时不能把「再次安装」自动执行两遍。
    if (!job) return;
    job.committing = true;
    if (!native || job.foreground) return;
    const list = pendingAll().map(function (j) {
      return jobKey(j) === jobKey(job) ? Object.assign({}, j, {committing: true}) : j;
    });
    try { savePending(list); } catch (_) {}
  }
  function check(job) {
    if (!job || job.cancelled) throw new Error('已取消下载');
  }
  const clock = () => win.performance?.now ? win.performance.now() : Date.now();
  // 一个任务同时只有一处等待。隐藏时撤计时器，只留一次可取消的唤醒；
  // 轮询返回实际可见的等待时长，恢复前台先重新读状态，不补跑后台的轮次。
  function waitVisible(job, delay) {
    check(job);
    return new Promise((resolve, reject) => {
      const start = clock();
      let elapsed = 0, stop, ended = false;
      function end(error) {
        if (ended) return;
        ended = true;
        document.removeEventListener('visibilitychange', visibility);
        if (stop) stop();
        job.stopWaiting = null;
        if (error) reject(error); else resolve(elapsed);
      }
      function wake() {
        if (ended) return;
        elapsed = Math.max(0, clock() - start);
        if (!document.hidden) end();
      }
      function schedule() {
        if (delay == null && typeof win.__catcardIdle === 'function') stop = win.__catcardIdle(wake);
        else {
          const timer = setTimeout(wake, delay || 0);
          stop = () => clearTimeout(timer);
        }
      }
      function visibility() {
        if (document.hidden) {
          if (stop) {
            elapsed = Math.max(0, clock() - start);
            stop(); stop = null;
          }
        } else if (delay != null) end();
        else if (!stop) schedule();
      }
      job.stopWaiting = () => end(new Error('已取消下载'));
      document.addEventListener('visibilitychange', visibility);
      if (!document.hidden) schedule();
    });
  }
  function idle(job) { return waitVisible(job, null); }
  async function retryDelay(job, ms) {
    // 轮询恢复即查，网络重试则补足可见的退避时长。
    while (ms > 0) ms -= await waitVisible(job, ms);
    check(job);
  }

  // 锁的范围只有一个已下载文件的读回、校验及入库。网络、查询、下一分片
  // 和 404 恢复都在锁外；排队者可单独退出，不必等队首的大包完成。
  const queue = [];
  async function processFile(job, work) {
    check(job);
    await new Promise((resolve, reject) => {
      function enter() { job.stopWaiting = null; resolve(); }
      job.stopWaiting = () => {
        queue.splice(queue.indexOf(enter), 1);
        job.stopWaiting = null;
        reject(new Error('已取消下载'));
      };
      if (queue.push(enter) === 1) enter();
    });
    try {
      await idle(job);
      check(job);
      return await work();
    } finally {
      queue.shift();
      if (queue.length) queue[0]();
    }
  }
  async function retrieve(job, part, progress, fallback, consume) {
    check(job);
    const cached = () => job.originals && ready.has(part.sha256);
    if (cached()) return;
    if (native && !job.foreground) {
      let processing = false;
      try {
        await pollNative(job, part, progress);
        return await processFile(job, async () => {
          if (cached()) return;
          const bytes = await readNative(job, part);
          processing = true; // 校验、提交出错不能作为传输错误补取。
          check(job);
          return consume ? consume(bytes) : bytes;
        });
      } catch (e) {
        if (processing || job.cancelled || e.status === 404) throw e;
        release(job, part.path);
        if (cached()) return;
        progress(0);
      }
    }
    if (document.hidden) await idle(job);
    if (cached()) return;
    const bytes = await fallback(part, progress);
    check(job);
    return consume ? processFile(job, () => cached() ? undefined : consume(bytes)) : bytes;
  }
  async function pollNative(job, part, progress) {
    let last = -1, stalled = 0, delay = 450;
    while (true) {
      if (document.hidden) await waitVisible(job, 0);
      check(job);
      if (job.originals && ready.has(part.sha256)) return;
      let n;
      try { n = Number(native.status(part.path)); } catch (_) { n = -4; }
      if (n === -1) break;
      if (n === -4) {
        // 查询不可用不代表任务丢失。保留原任务，不计未知期间的停滞。
        delay = Math.min(10000, delay * 2);
        progress(-3);
        await waitVisible(job, delay);
        continue;
      }
      delay = 450;
      if (n === -404 && !job.originals) throw Object.assign(new Error('下载地址已失效'), {status:404});
      if (n === -404) throw new Error('原图分片暂不可用');
      if (n === -2 || !Number.isFinite(n) || n > part.size) throw new Error('系统下载未完成，请检查网络后重试');
      if (n !== last || n === -3) { last = n; stalled = 0; }
      if (stalled > 90000) throw new Error('系统下载超时');
      progress(n);
      stalled += await waitVisible(job, delay);
    }
  }
  async function readNative(job, part) {
    const bytes = new Uint8Array(part.size);
    let offset = 0;
    while (offset < bytes.length) {
      if (offset) await idle(job);
      check(job);
      const bin = atob(native.read(part.path, offset));
      if (!bin.length || offset + bin.length > bytes.length) throw new Error('下载文件大小不一致，请重试');
      for (let i = 0; i < bin.length; i++) bytes[offset++] = bin.charCodeAt(i);
    }
    return bytes;
  }
  async function originals(entry, info, fallback, hash, report, signal, holder) {
    await loaded;
    const deck = info && info.deckId && M.data && M.data.findDeck ? M.data.findDeck(info.deckId) : null;
    const files = parts(entry, deck);
    if (!files) throw new Error('原图与当前版本不匹配');
    await db();
    const total = files.reduce((n, p) => n + p.size, 0);
    if (signal.aborted) throw new Error('已取消下载');
    const job = holder?.media || begin(entry, true, files, info);
    if (holder) holder.media = job;
    let done = 0;
    for (const [i, part] of files.entries()) {
      if (signal.aborted) throw new Error('已取消下载');
      const label = '正在下载原图 · ' + (i + 1) + '/' + files.length;
      const progress = n => n === -3 ? report('等待网络或系统重试') : report(label, Math.floor(100 * (done + n) / total));
      progress(0);
      await retrieve(job, part, progress, fallback, async bytes => {
        if (signal.aborted) throw new Error('已取消下载');
        report('校验并保存原图 · ' + (i + 1) + '/' + files.length);
        if (bytes.length !== part.size || await hash(bytes, job) !== part.sha256) throw new Error('原图分片校验失败');
        await cache(part, bytes, hash, job);
      });
      check(job);
      if (native) release(job, part.path);
      done += part.size;
    }
  }
  M.shopMedia = { loaded, parts, usage, uninstall, upgrade, pending, pendingAll, begin, resume, idle, retryDelay, cancel, retrieve, originals, finish, committing, background: !!native };
})(window);
