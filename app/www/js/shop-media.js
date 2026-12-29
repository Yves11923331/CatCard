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
  async function cache(part, bytes, hash) {
    const zip = await win.JSZip.loadAsync(bytes);
    const images = [];
    for (const image of part.images) {
      const file = zip.file(image.id + '.png');
      if (!file) throw new Error('原图分片缺少编号 ' + image.id);
      const png = await file.async('uint8array');
      if (await hash(png) !== image.sha256) throw new Error('原图校验失败：' + image.id);
      images.push([image.preview, new Blob([png], { type: 'image/png' })]);
    }
    const database = await db();
    await new Promise((resolve, reject) => {
      const tx = database.transaction(['parts', 'images'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(new Error('原图保存失败，请检查剩余空间后重试'));
      images.forEach(([key, blob]) => tx.objectStore('images').put(blob, key));
      tx.objectStore('parts').put(true, part.sha256);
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
  function jobKey(job) { return job ? (job.key != null ? job.key : job.id) : null; }
  function finish(job) {
    const key = jobKey(job);
    if (native && job) {
      for (const path of Array.isArray(job.paths) ? job.paths : []) {
        try { native.release(path); } catch (_) {}
      }
      try { savePending(pendingAll().filter(function (j) { return jobKey(j) !== key; })); } catch (_) {}
    }
    if (key != null) active.delete(key);
  }
  function begin(entry, originals, files, info) {
    const paths = files.map(p => p.path);
    const job = {key: entry && entry.id ? entry.id : ('job-' + Date.now()), entry, originals, paths, info};
    active.set(job.key, job);
    if (native) {
      const list = pendingAll().filter(function (j) { return jobKey(j) !== job.key; });
      list.push(job);
      try { savePending(list); }
      catch (_) { job.foreground = true; return job; }
      // 一次交给系统全部未完成分片，不依赖 JS 定时器在后台调度下一片。
      for (const path of paths) {
        try { if (native.enqueue(path)) continue; } catch (_) {}
        // 部分设备关闭了系统下载管理器。释放已经排队的任务，改用前台 HTTPS 桥。
        job.foreground = true;
        try { savePending(pendingAll().filter(function (j) { return jobKey(j) !== job.key; })); } catch (_) {}
        for (const queued of paths) { try { native.release(queued); } catch (_) {} }
        break;
      }
    }
    return job;
  }
  function cancel(job) {
    if (!job) return;
    job.cancelled = true;
    finish(job);
  }
  function committing(job) {
    // 入库后被系统回收时不能把「再次安装」自动执行两遍。
    if (!native || !job || job.foreground) return;
    const list = pendingAll().map(function (j) {
      return jobKey(j) === job.key ? Object.assign({}, j, {committing: true}) : j;
    });
    try { savePending(list); } catch (_) {}
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function foreground() {
    if (document.hidden) await new Promise(resolve => {
      function resume() {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', resume);
        resolve();
      }
      document.addEventListener('visibilitychange', resume);
    });
  }
  async function retrieve(job, part, progress, fallback) {
    if (!job || job.cancelled) throw new Error('已取消下载');
    if (!native || job.foreground) return fallback(part, progress);
    // 系统已判定任务失败、长时间没有字节增长，或读回失败时，只补取当前文件。
    try {
      return await readNative(job, part, progress);
    } catch (e) {
      if (job.cancelled || e.status === 404) throw e;
      try { native.release(part.path); } catch (_) {}
      progress(0);
      return fallback(part, progress);
    }
  }
  async function readNative(job, part, progress) {
    let last = -1, changed = Date.now();
    while (true) {
      await foreground();
      if (job.cancelled) throw new Error('已取消下载');
      const n = Number(native.status(part.path));
      if (n === -1) break;
      if (n === -404 && !job.originals) throw Object.assign(new Error('下载地址已失效'), {status:404});
      if (n === -404) throw new Error('原图分片暂不可用');
      if (n === -2 || !Number.isFinite(n) || n > part.size) throw new Error('系统下载未完成，请检查网络后重试');
      if (n !== last || n === -3) { last = n; changed = Date.now(); }
      if (Date.now() - changed > 90000) throw new Error('系统下载超时');
      progress(n);
      await wait(450);
    }
    const bytes = new Uint8Array(part.size);
    let offset = 0;
    while (offset < bytes.length) {
      if (job.cancelled) throw new Error('已取消下载');
      const bin = atob(native.read(part.path, offset));
      if (!bin.length || offset + bin.length > bytes.length) throw new Error('下载文件大小不一致，请重试');
      for (let i = 0; i < bin.length; i++) bytes[offset++] = bin.charCodeAt(i);
      if (!(offset % (1536 * 1024))) await wait(0);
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
    const job = begin(entry, true, files, info);
    if (holder) holder.media = job;
    let done = 0;
    for (const [i, part] of files.entries()) {
      if (signal.aborted) throw new Error('已取消下载');
      const label = '正在下载原图 · ' + (i + 1) + '/' + files.length;
      const progress = n => n === -3 ? report('等待网络或系统重试') : report(label, Math.floor(100 * (done + n) / total));
      progress(0);
      const bytes = await retrieve(job, part, progress, fallback);
      if (signal.aborted) throw new Error('已取消下载');
      report('校验并保存原图 · ' + (i + 1) + '/' + files.length);
      if (bytes.length !== part.size || await hash(bytes) !== part.sha256) throw new Error('原图分片校验失败');
      await cache(part, bytes, hash);
      if (native) { try { native.release(part.path); } catch (_) {} }
      done += part.size;
    }
  }
  M.shopMedia = { loaded, parts, usage, uninstall, upgrade, pending, pendingAll, begin, cancel, retrieve, originals, finish, committing, background: !!native };
})(window);
