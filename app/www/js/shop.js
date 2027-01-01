/* ============================================================
 * 猫卡 · 牌组商店 (shop.js)
 * ------------------------------------------------------------
 * 独立场景界面：从侧边抽屉「商店」进入（scene-shop），不再做成弹窗。
 * 页面内每个牌组是一张可展开的卡片（简介 + 版权来源 + 安装按钮）。
 * 从独立仓库拉取 catalog.json，下载牌组 ZIP、校验 SHA-256、解压，
 * 调用现有导入流程保存为普通牌组；下载后离线可用，不轮询、不自动更新。
 *
 * 网络通道：
 *   · Android App：window.CatCard.shopFetch(id, url)（原生 HTTPS，只允许商店域名）
 *   · 网页版：fetch
 * ============================================================ */
(function (global) {
  'use strict';
  const D = global.MoKa.data;
  const UI = global.MoKa.ui;
  const media = global.MoKa.shopMedia;

  const CATALOG_URL = 'https://yves11923331.github.io/CatCard-Store/catalog.json';
  /* 新版本信息（同域名同目录，走商家同一套原生/网页通道；只读不写） */
  const APP_VERSION_URL = 'https://yves11923331.github.io/CatCard-Update/app-version.json';
  /* 2026-12-16：商店上架高清牌面后，光锥「全部」包体约 34.5 MB；20/32 MB 上限都会拦下它。
     高清光锥包按 40 MiB 上限控制（原生桥 MAX_SHOP_BYTES 同步）。 */
  const MAX_PACK_BYTES = 40 * 1024 * 1024;
  const MAX_DECOMPRESSED = 100 * 1024 * 1024;

  const state = {
    open: false, filter: 'all', entries: [], source: '', scroll: 0,
    revision: 0, syncing: false, rights: null,
    expanded: null,
    catalog: null,
    loading: false,
    error: '',
    errors: Object.create(null),
    installed: new Map(),
    /* 并发：每个牌组一个任务（key = entry.id）。busy/task/status/percent/originals 是
       「第一个进行中的任务」的只读兼容视图，老界面与走查仍照旧读得到。 */
    jobs: Object.create(null)
  };
  function jobList() { return Object.keys(state.jobs).map(function (id) { return state.jobs[id]; }); }
  Object.defineProperties(state, {
    busy: { get: function () { const k = Object.keys(state.jobs); return k.length ? k[0] : null; } },
    task: { get: function () { const j = jobList()[0]; return j ? j.ac : null; } },
    status: { get: function () { const j = jobList()[0]; return j ? j.status : ''; } },
    percent: { get: function () { const j = jobList()[0]; return j ? j.percent : null; } },
    originals: { get: function () { const j = jobList()[0]; return j ? j.originals : false; } }
  });
  const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 12a8.5 8.5 0 1 1-2.49-6.01"/><path d="M20.5 4v6h-6"/></svg>';

  function resolveUrl(p) {
    if (typeof p !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(p) || p.includes('..') || p.startsWith('/')) {
      throw new Error('商店文件地址不正确');
    }
    return new URL(p, CATALOG_URL).href;
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MiB';
    if (n >= 1024) return Math.round(n / 1024) + ' KiB';
    return n + ' B';
  }
  function fnv1a(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  /* 整副牌的内容指纹：安装时记下，商店更新前拿来判断“本机有没有改过”。
     样式、牌背、图都算（用户改了任何一样，都不让商店更新静默覆盖）。 */
  function deckFingerprint(deck) {
    if (!deck) return '';
    const cards = (deck.cards || []).map(function (c) {
      const o = {};
      Object.keys(c || {}).filter(function (k) { return k !== 'id'; }).sort().forEach(function (k) {
        const v = c[k];
        o[k] = (k === 'image' || k === 'imageHi') ? (D.imgHash(v) || '') : v;
      });
      return o;
    });
    const payload = {
      name: deck.name || '',
      backImage: D.imgHash(deck.backImage) || '',
      backTemplate: deck.backTemplate || null,
      backColor: deck.backColor || '',
      backEdge: deck.backEdge !== false,
      faceEdge: deck.faceEdge !== false,
      useRev: !!deck.useRev,
      hiRes: !!deck.hiRes,
      cards: cards
    };
    // 只在有说明时写入，老牌组的指纹保持不变。
    if (deck.manual) payload.manual = deck.manual;
    if (deck.paper && D.normalizePaper) {
      const paper = D.normalizePaper(deck.paper);
      if (JSON.stringify(paper) !== JSON.stringify(D.normalizePaper())) payload.paper = paper;
    }
    return D.storeHashWithRadius(fnv1a(JSON.stringify(payload)), deck);
  }
  function verParts(v) {
    return String(v == null ? '' : v).split('.').map(function (x) { return parseInt(x, 10) || 0; });
  }
  function cmpVersion(a, b) {
    const x = verParts(a), y = verParts(b), n = Math.max(x.length, y.length);
    for (let i = 0; i < n; i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  async function b64ToBytes(b64, task) {
    const chunk = 512 * 1024; // 4 的倍数；与系统下载读回一样，每次至多 384 KiB。
    const out = new Uint8Array(Math.ceil(b64.length * 3 / 4));
    let offset = 0;
    for (let pos = 0; pos < b64.length; pos += chunk) {
      if (task) await media.idle(task);
      const bin = atob(b64.slice(pos, pos + chunk));
      for (let i = 0; i < bin.length; i++) out[offset++] = bin.charCodeAt(i);
    }
    return out.subarray(0, offset);
  }
  function bytesToText(bytes) {
    try { return new TextDecoder('utf-8').decode(bytes); }
    catch (e) {
      let s = '';
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return decodeURIComponent(escape(s));
    }
  }

  /* ---------- SHA-256（纯 JS，file:// WebView 不依赖 crypto.subtle） ---------- */
  const K256 = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  function sha256Hex(buf) {
    const blocks = sha256Blocks(buf);
    let next;
    do { next = blocks.next(); } while (!next.done);
    return next.value;
  }
  function* sha256Blocks(buf) {
    const l = buf.length;
    const total = (((l + 9 + 63) >> 6) << 6);
    // 仅末尾不足 64 字节及补位另存，避免大包再复制一遍。
    const end = l - l % 64;
    const data = new DataView(buf.buffer, buf.byteOffset, end);
    const padded = new Uint8Array(total - end);
    padded.set(buf.subarray(end));
    padded[l - end] = 0x80;
    const tail = new DataView(padded.buffer);
    tail.setUint32(padded.length - 8, Math.floor(l / 0x20000000));
    tail.setUint32(padded.length - 4, (l << 3) >>> 0);
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      if (off && off % (256 * 1024) === 0) yield;
      const view = off < end ? data : tail, base = off < end ? off : off - end;
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(base + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (k + S1 + ch + K256[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        k = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + k) >>> 0;
    }
    return h.map(function (x) { return ('00000000' + x.toString(16)).slice(-8); }).join('');
  }

  /* ---------- 网络 ---------- */
  const pending = new Map();
  global.__catcardShopProgress = function (id, received) {
    const cb = pending.get(id);
    if (cb && cb.onProgress) cb.onProgress(received);
  };
  global.__catcardShopRecv = function (id, ok, b64, err) {
    const cb = pending.get(id);
    if (!cb) return;
    pending.delete(id);
    clearTimeout(cb.timer);
    if (ok !== '1') return cb.reject(transferError(err || '下载失败', /检查网络|网络错误 (408|429|5\d\d)/.test(err),
      /^(?:网络错误 )?404$/.test(err) ? 404 : 0));
    b64ToBytes(b64 || '', cb.task).then(cb.resolve, () => cb.reject(new Error('下载数据解码失败，请重试')));
  };
  function nativeGet(url, onProgress, signal, task) {
    return new Promise(function (resolve, reject) {
      const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      function stopTransfer() {
        pending.delete(id);
        try { global.CatCard.shopCancel?.(id); } catch (_) {}
      }
      const timer = setTimeout(function () {
        stopTransfer();
        reject(new Error('下载超时，请检查网络后重试'));
      }, onProgress ? 300000 : 40000);
      signal?.addEventListener('abort', () => {
        if (!pending.has(id)) return;
        stopTransfer();
        clearTimeout(timer);
        reject(new Error('已取消下载'));
      }, {once:true});
      pending.set(id, { resolve, reject, timer, onProgress, task });
      try { window.CatCard.shopFetch(id, url); }
      catch (e) { clearTimeout(timer); pending.delete(id); reject(new Error('下载通道异常')); }
    });
  }
  function transferError(message, retryable, status = 0) {
    return Object.assign(new Error(message), {retryable, status});
  }
  async function webGet(url, size, onProgress, signal, partial) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    let timeout;
    const touch = () => {
      clearTimeout(timeout);
      timeout = setTimeout(abort, size ? 30000 : 12000);
    };
    signal?.addEventListener('abort', abort);
    touch();
    try {
      const offset = size && partial.received < size ? partial.received : 0;
      const headers = offset ? {Range:'bytes='+offset+'-'} : {};
      const res = await fetch(url, {headers, cache:'no-store', signal:controller.signal, redirect:'error'});
      if (!res || !res.ok) {
        const code = res && res.status;
        throw transferError(code === 404 ? '文件暂不可用，请刷新清单后重试' :
          '商店暂时无法连接，请稍后重试', !code || [408,429].includes(code) || code >= 500, code);
      }
      const limit = size || 512 * 1024;
      const tooLarge = () => transferError(size ? '安装包大小不一致，已拒绝安装' : '商店清单过大', false);
      // Pages 支持 Range。未返回 206 时从头填充，永远校验最终长度与整包摘要。
      let received = res.status === 206 ? offset : 0;
      if (offset && !received && onProgress) onProgress(0);
      if (!res.body || !res.body.getReader) {
        const data = new Uint8Array(await res.arrayBuffer());
        if (received + data.length > limit) throw tooLarge();
        if (!received) return data;
        partial.bytes.set(data, received);
        return partial.bytes.subarray(0, received+data.length);
      }
      const bytes = partial.bytes || (partial.bytes = new Uint8Array(limit));
      const reader = res.body.getReader();
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) return bytes.subarray(0, received);
          if (received + chunk.value.length > limit) {
            await reader.cancel();
            throw tooLarge();
          }
          touch();
          bytes.set(chunk.value, received);
          received += chunk.value.length;
          partial.received = received;
          if (onProgress) onProgress(received);
        }
      } finally { reader.releaseLock(); }
    } catch (e) {
      if (e.retryable !== undefined) throw e;
      throw transferError(controller.signal.aborted ? '下载超时，请重试' : '网络中断，请检查连接后重试', true);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
  async function fetchBytes(url, size, onProgress, signal, task) {
    const partial = {received:0};
    // 仅短暂的网络错误重试一次。内容或校验错误交给用户确认，不重复消耗流量。
    for (let attempt=0; ; attempt++) {
      if (signal?.aborted) throw new Error('已取消下载');
      try {
        const bytes = global.CatCard && typeof global.CatCard.shopFetch === 'function'
          ? await nativeGet(url, onProgress, signal, task) : await webGet(url, size, onProgress, signal, partial);
        if (size && bytes.length < size) throw transferError('下载中断，文件不完整', true);
        return bytes;
      } catch (e) {
        if (signal?.aborted || !e.retryable || attempt || global.navigator.onLine === false) throw e;
        if (size && onProgress) onProgress(-3);
        if (task) await media.retryDelay(task, 750);
        else await new Promise(resolve => setTimeout(resolve, 750));
        if (onProgress && !signal?.aborted) onProgress(partial.received);
      }
    }
  }

  /* ---------- 校验 ---------- */
  function validCatalog(c) {
    if (!c || c.format !== 1 || !Array.isArray(c.decks)) throw new Error('商店清单格式不正确');
    const ids = new Set();
    c.decks.forEach(function (d) {
      if (!d || typeof d.id !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(d.id)) throw new Error('商店清单里牌组 id 无效');
      if (ids.has(d.id)) throw new Error('商店清单里牌组 id 重复');
      ids.add(d.id);
      if (typeof d.name !== 'string' || !d.name.trim() || typeof d.pack !== 'string' || !d.pack.trim()) throw new Error('商店清单缺少牌组名称或下载地址');
      if (typeof d.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(d.sha256)) throw new Error('商店清单缺少有效 SHA-256');
      if (!Number.isInteger(+d.size) || +d.size <= 0 || +d.size > MAX_PACK_BYTES) throw new Error('商店牌组包大小无效或超过 40 MB 上限');
      if (!Number.isInteger(+d.cardCount) || +d.cardCount < 1 || +d.cardCount > 500) throw new Error('商店清单的牌组张数无效');
      resolveUrl(d.pack);
      delete d.localOnly;
      if (d.thumbWebp && (typeof d.thumbWebp !== 'string' || d.thumbWebp.length > 65536 ||
          !/^UklGR[A-Za-z0-9+/]+={0,2}$/.test(d.thumbWebp))) delete d.thumbWebp;
      if (d.version && !/^\d+(?:\.\d+){1,3}$/.test(d.version)) throw new Error('牌组版本无效');
      if (d.cover) resolveUrl(d.cover);
      if (!Array.isArray(d.tags)) d.tags = [];
    });
    return c;
  }
  function validManifest(m) {
    if (!m || m.app !== 'moka' || m.kind !== 'moka-deck-v1' || m.ver !== 2) throw new Error('不是有效的猫卡牌组包');
    const d = m.deck;
    if (!d || typeof d.name !== 'string' || !d.name.trim() || !Array.isArray(d.cards) || !d.cards.length) throw new Error('牌组包缺少牌组数据');
    if (d.cards.length > 500) throw new Error('牌组卡数超过 500 张上限');
    function checkPath(p) {
      if (p == null) return;
      if (typeof p !== 'string' || !/^images\/[0-9a-zA-Z._-]+$/.test(p) || p.indexOf('..') >= 0) throw new Error('牌组包含有非法图片路径');
    }
    checkPath(d.backImagePath);
    d.cards.forEach(function (c) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('牌组包里有无效卡片');
      checkPath(c.imagePath); checkPath(c.imageHiPath);
    });
    if (m.images && typeof m.images === 'object') {
      Object.keys(m.images).forEach(checkPath);
    }
    return true;
  }

  /* ---------- 清单 ---------- */
  const cacheKey = 'moka.shop.catalog.v1';
  function restoreCatalog() {
    try {
      const saved = JSON.parse(localStorage.getItem(cacheKey));
      if (saved && saved.catalog) {
        state.catalog = validCatalog(saved.catalog);
        state.source = '上次保存的清单';
      }
    } catch (_) { /* 缓存不可读时使用应用随附的版本。 */ }
    if (!state.catalog && global.MoKa.shopSnapshot) {
      state.catalog = validCatalog(global.MoKa.shopSnapshot);
      state.source = '内置清单';
    }
  }
  function refreshInstalled() {
    const owners = new Map(), names = new Set();
    D.listDeckSummaries().forEach(deck => {
      names.add(deck.name);
      if (deck.storeId && !owners.has(deck.storeId)) owners.set(deck.storeId, deck);
    });
    state.installed.clear();
    state.entries = (state.catalog?.decks || []).slice();
    const listed = new Set(state.entries.map(d=>d.id));
    // 清单撤下或网络尚未恢复时，用户仍能管理已安装的本机牌组。
    owners.forEach((deck,id) => {
      if (!listed.has(id) && /^[a-z0-9_-]{1,40}$/i.test(id)) {
        const old = global.MoKa.shopSnapshot?.decks.find(d=>d.id===id);
        state.entries.push({id, name:deck.name, localOnly:true, tags:[],
          version:deck.storeVersion, thumbWebp:old?.thumbWebp, cardCount:D.findDeck(deck.id).cards.length});
      }
    });
    state.entries.forEach(d => {
      const deck = owners.get(d.id);
      const version = String(deck && deck.storeVersion || '');
      state.installed.set(d.id, {
        managed: !!deck, legacy: !deck && names.has(d.name), deckId: deck && deck.id,
        version, newer: !!(version && d.version && cmpVersion(d.version, version) > 0),
        modified: false, checked: !deck
      });
    });
    if (!filterList(state.filter).some(d=>d.id===state.expanded)) state.expanded = state.rights = null;
  }
  function installedInfo(d, ensure) {
    const info = state.installed.get(d.id);
    if (ensure && info.managed && !info.checked) {
      info.modified = D.storeDeckChanged(D.findDeck(info.deckId), deckFingerprint);
      info.checked = true;
    }
    return info;
  }
  async function requestCatalog(signal) {
    // 旧地址已失效时也绕过 Pages 边缘节点缓存，而不只绕过 WebView 本地缓存。
    const url = signal ? CATALOG_URL + '?refresh=' + Date.now() : CATALOG_URL;
    const bytes = await fetchBytes(url, 0, null, signal);
    if (bytes.length > 512 * 1024) throw new Error('商店清单过大');
    return validCatalog(JSON.parse(bytesToText(bytes)));
  }
  function applyCatalog(c) {
    state.catalog = c;
    state.source = '已刷新';
    state.error = '';
    try { localStorage.setItem(cacheKey, JSON.stringify({catalog:c})); }
    catch (_) { state.source = '仅本次可用'; }
    refreshInstalled();
  }
  async function loadCatalog(quiet=false) {
    if (state.loading || (state.busy && !quiet) || state.syncing) return;
    state.syncing = true;
    state.loading = !quiet;
    state.error = '';
    render();
    const start = state.revision;
    try {
      const c = await requestCatalog();
      if (start !== state.revision) return;
      applyCatalog(c);
      if (!quiet) {
        state.errors = Object.create(null);
        if (state.open) UI.toast('清单已刷新，'+filterList('updates').length+' 副可更新');
      }
    } catch (e) {
      if (start === state.revision) state.error = e instanceof SyntaxError ? '商店清单暂时无法读取' : String(e.message || '网络连接失败');
    } finally {
      state.syncing = state.loading = false;
      render();
    }
  }

  /* 最新版本：给「设置 → 版本」旁的新版本红点用。失败一律抛错，由调用方安静处理。 */
  async function latestApp() {
    const bytes = await fetchBytes(APP_VERSION_URL, 0, null, null);
    if (bytes.length > 64 * 1024) throw new Error('版本信息过大');
    let info = null;
    try { info = JSON.parse(bytesToText(bytes)); } catch (e) { throw new Error('版本信息格式不正确'); }
    if (!info || typeof info !== 'object') throw new Error('版本信息格式不正确');
    const version = /^\d+(\.\d+){1,3}$/.test(String(info.version || '')) ? String(info.version) : '';
    const code = Number.isFinite(+info.code) ? +info.code : 0;
    const url = typeof info.url === 'string' && /^https:\/\//i.test(info.url) ? info.url : '';
    const apk = typeof info.apk === 'string' && /^https:\/\//i.test(info.apk) ? info.apk : '';
    if (!url && !apk) throw new Error('版本信息缺少下载地址');
    return { version: version, code: code, url: url, apk: apk };
  }
  /* ---------- 安装 ---------- */
  // 下载按字节报告；无进度通道、校验、解压与写盘都不估算百分比。
  function setJobProgress(job, status, percent = null) {
    if (!job) return;
    if (job.ac.signal.aborted) { status = '正在取消…'; percent = null; }
    if (job.status === status && job.percent === percent) return;
    job.status = status;
    job.percent = percent;
    if (!state.open) return;
    const page = document.getElementById('shop-page');
    if (!page) return;
    page.querySelectorAll('.shop-status').forEach(function (box) {
      if (box.dataset.job !== job.id) return;
      box.querySelector('.shop-phase').textContent = status;
      box.querySelector('.shop-percent').textContent = percent == null ? '' : percent + '%';
      const bar = box.querySelector('progress');
      if (percent == null) bar.removeAttribute('value');
      else bar.value = percent;
    });
  }
  async function packageHash(bytes, task) {
    if (task) await media.idle(task);
    if (global.crypto && global.crypto.subtle) {
      try {
        const digest = await global.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), b => ('0' + b.toString(16)).slice(-2)).join('');
      } catch (e) { /* 部分 file:// WebView 暴露接口但无法使用 */ }
    }
    if (!task) return sha256Hex(bytes);
    const blocks = sha256Blocks(bytes);
    for (;;) {
      const next = blocks.next();
      if (next.done) return next.value;
      await media.idle(task);
    }
  }
  function fetchPart(job) {
    return function (part, progress) {
      return fetchBytes(resolveUrl(part.path), part.size, progress, job ? job.ac.signal : null, job?.media);
    };
  }
  async function fetchVerifiedDeck(entry, info, job, save) {
    const size = Number(entry.size);
    job.status = '正在下载 · ' + fmtSize(size);
    render();
    const progress = function (n) {
      if (n === -3) setJobProgress(job, '等待网络或系统重试');
      else if (n >= 0 && n <= size) setJobProgress(job, '正在下载 · ' + fmtSize(size), Math.floor(100 * n / size));
    };
    const part = { path: entry.pack, size };
    const one = fetchPart(job);
    const consume = async bytes => {
      const deck = await verifyDeck(entry, job, bytes);
      if (job.media) await media.idle(job.media);
      checkTask(job);
      return save(deck);
    };
    if (!media) return consume(await one(part, progress));
    if (!job.media) job.media = media.begin(entry, false, [part], info);
    return media.retrieve(job.media, part, progress, one, consume);
  }
  async function verifyDeck(entry, job, bytes) {
    const size = Number(entry.size);
    if (bytes.length !== size) throw new Error('安装包大小不一致，已拒绝安装');
    checkTask(job);
    setJobProgress(job, '正在校验安装包');
    if (await packageHash(bytes, job.media) !== entry.sha256.toLowerCase()) throw new Error('安装包校验失败，文件可能不完整');
    if (job.media) await media.idle(job.media);
    checkTask(job);
    setJobProgress(job, '正在解压牌组');
    if (!global.JSZip) throw new Error('解压组件未加载');
    const zip = await global.JSZip.loadAsync(bytes);
    const files = Object.keys(zip.files).filter(function (n) { return !zip.files[n].dir; });
    if (files.length > 620) throw new Error('安装包文件数过多');
    let totalSize = 0;
    files.forEach(function (n) {
      const zf = zip.files[n];
      const u = zf && zf._data && zf._data.uncompressedSize;
      if (typeof u === 'number') {
        totalSize += u;
        if (u > 30 * 1024 * 1024) throw new Error('安装包内单个文件过大');
      }
    });
    if (totalSize > MAX_DECOMPRESSED) throw new Error('安装包解压后过大');
    const mfFile = zip.file('manifest.json');
    if (!mfFile) throw new Error('安装包里没有 manifest.json');
    if (job.media) await media.idle(job.media);
    const json = await mfFile.async('string');
    if (job.media) await media.idle(job.media);
    const manifest = JSON.parse(json);
    validManifest(manifest);
    const src = manifest.deck;
    if (src.cards.length !== Number(entry.cardCount)) throw new Error('牌组张数与商店清单不一致');
    if (!global.MoKa.io || typeof global.MoKa.io.hydrateZip_ !== 'function') throw new Error('导入组件未加载');
    // 由原导入器还原字段，只在逐张取图之前让出主线程。
    const source = job.media ? { file(path) {
      const file = zip.file(path);
      return file && { async: async type => {
        await media.idle(job.media);
        return file.async(type);
      } };
    } } : zip;
    const r = await global.MoKa.io.hydrateZip_(manifest, source);
    if (!r || r.kind !== 'decks' || !r.decks || !r.decks.length) throw new Error('安装包解析不出牌组');
    // 普通导入允许尽量找回文字，商店包则不能用缺图版本替换完整的本机牌组。
    const deck = r.decks[0];
    if ((src.backImagePath && !deck.backImage) || src.cards.some(function (card, i) {
      return (card.imagePath && !deck.cards[i].image) || (card.imageHiPath && !deck.cards[i].imageHi);
    })) {
      throw new Error('牌组包图片缺失或无法读取');
    }
    return deck;
  }
  function checkTask(job) {
    if (job && job.ac.signal.aborted) throw new Error('已取消下载');
  }
  function cancel(id) {
    const key = id || state.busy;
    const job = key && state.jobs[key];
    if (!job || job.committing) return;
    job.ac.abort();
    render();
    if (media && job.media) media.cancel(job.media);
    setJobProgress(job, '正在取消…');
  }
  function incompatible(entry) {
    const version = global.MoKa.settings?.VERSION;
    return version && entry.minAppVersion && cmpVersion(version, entry.minAppVersion) < 0;
  }
  // 只恢复牌组包，不把原图分片错误当成版本变化。沿用点击时的入库意图和本机指纹。
  async function recoverEntry(entry, job) {
    if (media && job.media) { media.finish(job.media); job.media = null; }
    setJobProgress(job, '正在获取最新下载地址…');
    const previous = state.catalog;
    let catalog;
    try { catalog = await requestCatalog(job.ac.signal); }
    catch (_) { throw new Error('下载地址已失效，刷新清单失败，请稍后重试'); }
    checkTask(job);
    // 其他任务已拿到更新的清单时，不能用迟到的请求覆盖它。
    if (state.catalog === previous) {
      state.revision++;
      applyCatalog(catalog);
    } else catalog = state.catalog;
    const next = catalog.decks.find(d => d.id === entry.id);
    if (!next) throw new Error('这副牌已下架，本机牌组不受影响');
    if (incompatible(next)) throw new Error('新版牌组需要猫卡 ' + next.minAppVersion + ' 或更高版本');
    if (cmpVersion(next.version || '1.0.0', entry.version || '1.0.0') < 0) {
      throw new Error('商店版本暂不同步，请稍后重试');
    }
    return next;
  }
  async function install(entry, originals, resumeInfo, pending) {
    if (!entry || state.jobs[entry.id] || state.loading || entry.localOnly || incompatible(entry)) return;
    state.revision++;
    const job = { id: entry.id, ac: new AbortController(), originals: !!originals, status: '', percent: null, media: null };
    state.jobs[entry.id] = job;
    const info = resumeInfo || installedInfo(entry, true);
    const replace = info.newer && !info.modified;
    state.errors[entry.id] = '';
    try {
      if (pending) {
        job.media = media.resume(pending);
        job.status = '正在恢复下载…';
        await media.idle(job.media);
        checkTask(job);
      }
      if (originals) {
        setJobProgress(job, '检查离线原图…');
        render();
        await media.originals(entry, info, fetchPart(job), packageHash,
          function (status, pct) { setJobProgress(job, status, pct); }, job.ac.signal, job);
        checkTask(job);
        UI.toast('原图已保存，重新打开大图即可查看');
        return;
      }
      // 开始提交后不再允许取消；持有消费队列直到持久化返回。
      const save = async fresh => {
        job.committing = true;
        setJobProgress(job, '正在保存到牌库');
        render();
        if (job.media) media.committing(job.media);
        const name = D.saveStoreDeck(fresh, entry, info, deckFingerprint);
        const st = await D.flushPersist();
        if (!st || !st.ok || st.unresolvedImgs) {
          UI.toast('保存可能未完成；请先不要关闭 App，稍后检查', 4000);
        } else if (replace) UI.toast('已更新「' + name + '」至 v' + entry.version);
        else if (info.newer) UI.toast('已安装新版副本「' + name + '」；原牌组保持本机修改');
        else UI.toast((info.managed ? '已另存为' : '已安装') + '「' + name + '」');
        if (state.expanded === entry.id) { state.expanded = state.rights = null; }
      };
      try { await fetchVerifiedDeck(entry, info, job, save); }
      catch (error) {
        if (error.status !== 404 || job.ac.signal.aborted || job.committing) throw error;
        entry = await recoverEntry(entry, job);
        checkTask(job);
        try { await fetchVerifiedDeck(entry, info, job, save); }
        catch (retryError) {
          if (retryError.status === 404) throw new Error('已刷新清单，安装包仍不可用，请稍后重试');
          throw retryError;
        }
      }
    } catch (e) {
      if (job.ac.signal.aborted) {
        UI.toast(originals ? '已取消，已保存的分片将保留' : '已取消下载');
        return;
      }
      const msg = String(e && e.message || e || '下载失败');
      state.errors[entry.id] = msg;
      UI.toast((originals ? '原图下载失败：' : replace ? '更新失败：' : '安装失败：') + msg);
    } finally {
      if (media && job.media) media.finish(job.media);
      delete state.jobs[entry.id];
      if (state.catalog) refreshInstalled();
      if (state.open && !state.catalog) return loadCatalog();
      render();
    }
  }

  /* ---------- 渲染 ---------- */
  function skeletonHTML() {
    let h = '';
    for (let i = 0; i < 2; i++) {
      h += '<div class="shop-deck shop-skeleton" aria-hidden="true"><span class="shop-deck-cover"></span>' +
        '<span class="shop-deck-info"><span class="shop-skel-line"></span><span class="shop-skel-line short"></span></span></div>';
    }
    return h;
  }
  function actionLabel(d, info, job) {
    if (job && job.originals) return '正在下载原图…';
    if (job) return '正在安装…';
    if (info.managed && info.newer) {
      return info.modified ? '安装新版（另存副本）' : ('更新至 v' + (d.version || ''));
    }
    if (info.managed) return '再次安装（另存副本）';
    if (info.legacy) return '安装（另存副本）';
    return '免费下载并安装';
  }
  function badgeHTML(info) {
    let cls = '', text = '';
    if (info.managed) {
      const v = info.version ? ' v' + info.version : '';
      if (info.newer) {
        cls = ' is-update';
        text = info.modified ? '已修改 · 可更新' : '可更新';
      } else if (info.modified) {
        cls = ' is-modified';
        text = '已安装' + v + ' · 已修改';
      } else {
        text = '已安装' + v;
      }
    } else if (info.legacy) {
      cls = ' is-legacy';
      text = '本机有同名牌组';
    }
    return text ? ' <span class="shop-badge' + cls + '">' + UI.esc(text) + '</span>' : '';
  }
  function hintFor(d, info) {
    if (info.managed && info.newer) {
      if (info.modified) return '新版将另存为副本，不会覆盖你在本机的修改。';
      return '原地更新至 v' + d.version + '，保留牌库位置、上桌和正逆位设置。';
    }
    if (info.managed) return '再次安装会新增一副牌，原牌组保持不变。';
    if (info.legacy) return '牌库里已有同名牌组。安装会另存一副，不会自动替换。';
    return '安装后可在牌库中查看，离线也能抽牌。';
  }
  function rightsHTML(d) {
    const rows = [['作者', d.author], ['许可', d.license], ['署名', d.attribution]]
      .filter(row => row[1]).map(row => '<dt>' + row[0] + '</dt><dd>' + UI.esc(row[1]) + '</dd>');
    return rows.length ? '<details class="shop-rights"'+(state.rights===d.id?' open':'')+'><summary class="shop-rights-h">版权与来源'+CHEV+'</summary><dl>' +
      rows.join('') + '</dl></details>' : '';
  }
  function progressHTML(job) {
    if (!job) return '';
    const p = job.percent;
    return '<div class="shop-status" data-job="' + UI.esc(job.id) + '"><div class="shop-status-row">' +
      '<span class="shop-phase" role="status">' + UI.esc(job.status) + '</span>' +
      '<span class="shop-percent">' + (p == null ? '' : p + '%') + '</span></div>' +
      '<progress aria-label="牌组下载与安装进度" max="100"' + (p == null ? '' : ' value="' + p + '"') + '></progress>' +
      (job.ac && !job.committing && !job.ac.signal.aborted ? '<button type="button" data-shop-cancel="' + UI.esc(job.id) + '">取消下载</button>' : '') + '</div>';
  }
  function originalHTML(d, info) {
    const deck = info.managed && D.findDeck ? D.findDeck(info.deckId) : null;
    const parts = media && media.parts(d, deck);
    const used = media && media.usage ? media.usage(d) : {done: 0, total: 0, bytes: 0};
    if (!parts && !used.done) return '';
    const size = parts ? parts.reduce((n, p) => n + p.size, 0) : 0;
    const hasBase = info.managed && info.version === d.version;
    const label = !parts ? '原图缓存仍在，可卸载' : !size ? '原始 PNG 已离线保存' :
      !hasBase ? '安装当前版后，可另选原图 · ' + fmtSize(size) : '下载原始 PNG · ' + fmtSize(size);
    let action = '<b>' + label + '</b>';
    if (parts && size && hasBase) {
      action = '<button type="button" class="shop-install is-secondary" data-shop-original="' + UI.esc(d.id) + '"' +
        (state.jobs[d.id] || state.loading || offline() ? ' disabled' : '') + '>' + label + '</button>';
    }
    const remove = used.done ?
      '<button type="button" class="shop-install is-secondary" data-shop-original-remove="' + UI.esc(d.id) + '"' +
      (state.jobs[d.id] || state.loading ? ' disabled' : '') + '>卸载原图 · ' + fmtSize(used.bytes) + '</button>' : '';
    return '<div class="shop-original">' + action + remove +
      '<div class="shop-hint">放大看原图，保留原始边框。四套光锥共享缓存，导出仍用基础包图片。' +
      (size ? '建议使用 Wi-Fi。' : '') + '</div></div>';
  }
  function controlsHTML(d, info) {
    if (!info.managed) return '';
    const deck = D.findDeck(info.deckId);
    if (!deck || deck.storeId !== d.id) return '';
    const toggle = (action, title, on) => `<button type="button" role="switch" data-shop-option="${action}"
      aria-label="${title}" aria-checked="${!!on}">${title}<span aria-hidden="true"></span></button>`;
    return `<div class="shop-local">
      ${deck.name !== d.name ? '<p>本机名称 · '+UI.esc(deck.name)+'</p>' : ''}
      <div class="shop-switches">${toggle('table','上桌',D.isOnTable(deck.id))}${toggle('rev','正逆位',deck.useRev)}</div>
      <button type="button" class="shop-view${info.newer?' is-secondary':''}" data-shop-view>查看牌组</button>
    </div>`;
  }
  function deckHTML(d) {
    const open = state.expanded === d.id, job = state.jobs[d.id], busy = !!job;
    const info = installedInfo(d, open);
    const saved = global.MoKa.shopSnapshot?.decks.find(item=>item.id===d.id && item.cover===d.cover);
    const thumb = d.thumbWebp || saved?.thumbWebp;
    const cover = thumb ? 'data:image/webp;base64,'+thumb : d.cover && !offline() ? resolveUrl(d.cover) : '';
    const name = UI.esc(d.name), id = UI.esc(d.id);
    const tags = d.tags.filter(t=>!d.name.includes(t)).slice(0,3).map(t => '<span class="shop-tag">'+UI.esc(t)+'</span>').join('');
    const note = info.legacy || (info.managed && info.newer && info.modified);
    const requires = incompatible(d);
    const showButton = !d.localOnly && !requires;
    const disabled = !!job || state.loading || offline();
    const hint = d.localOnly ? '这副牌已保存在本机，当前清单未收录。' : requires ? '需要猫卡 '+d.minAppVersion+' 或更高版本。' : hintFor(d,info);
    const extra = d.localOnly ? '仅本机' : fmtSize(d.size);
    const ver = info.managed ? '' : '<span class="shop-tag">v'+UI.esc(d.version||'1.0.0')+'</span>';
    const badge = badgeHTML(info);
    const title = `<span class="shop-deck-name">${name}</span>`;
    const versions = info.newer ? `<span class="shop-versions">
      <span>v${UI.esc(info.version)}</span>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 8h14m-5-5 5 5-5 5"/></svg>
      <span class="shop-version-new">v${UI.esc(d.version)}</span>
    </span>` : '';
    const image = cover ? '<img src="'+UI.esc(cover)+'" alt="">' : '';
    return `<article class="shop-deck${open?' is-open':''}" data-store-id="${id}">
      <button type="button" class="shop-deck-head" data-shop-toggle="${id}" aria-expanded="${open}"${open?' aria-controls="shop-expanded"':''}>
        <span class="shop-fan" aria-hidden="true"><span class="shop-wing">${image}</span><span class="shop-wing">${image}</span><span class="shop-deck-cover">${image}</span></span>
        <span class="shop-deck-info">
          <span class="shop-deck-title">${title}${badge}</span>
          <span class="shop-deck-meta">${Number(d.cardCount)} 张 · ${extra}</span>
          ${versions}
        </span>
        <span class="shop-chevron${open?' is-open':''}">${CHEV}</span>
      </button>
      ${busy&&!open ? progressHTML(job) : ''}
      ${open ? `<div class="shop-deck-detail" id="shop-expanded">
        <div class="shop-deck-tags"><strong>${name}</strong>${ver}${tags}</div>
        ${controlsHTML(d,info)}
        ${d.summary ? '<div class="shop-desc-h">牌组简介</div><p class="shop-desc">'+UI.esc(d.summary)+'</p>' : ''}
        ${rightsHTML(d)}
        ${busy ? progressHTML(job) : ''}
        ${state.errors[d.id] ? '<div class="shop-error" role="alert">'+UI.esc(state.errors[d.id])+'</div>' : ''}
        ${showButton ? `<button type="button" class="shop-install${info.managed&&!info.newer?' is-secondary':''}" data-shop-install="${id}"${disabled?' disabled':''}>${UI.esc(actionLabel(d, info, job))}</button>` : ''}
        <div class="shop-hint${note?' is-note':''}">${UI.esc(hint)}</div>
        ${showButton ? originalHTML(d,info) : ''}
      </div>` : ''}
    </article>`;
  }
  const offline = () => global.navigator.onLine === false;
  const filters = [['all','全部'], ['installed','已安装'], ['updates','可更新']];
  function filterList(key) {
    return state.entries.filter(d=>key==='all' || (key==='installed' ? state.installed.get(d.id).managed : state.installed.get(d.id).newer));
  }
  function bodyHTML() {
    const list = filterList(state.filter);
    const toolbar = filters.map(([key,title])=>`<button type="button" data-shop-filter="${key}" aria-pressed="${state.filter===key}">${title}<span>${filterList(key).length}</span></button>`).join('');
    const jobElsewhere = jobList().find(j=>!list.some(d=>d.id===j.id));
    let notice='';
    if (offline()) notice = '离线浏览，联网后可刷新和下载';
    else if (state.source==='内置清单' && !state.syncing && !state.error) notice='当前为内置清单，点刷新可检查更新';
    else if (state.error) notice = state.catalog ? '刷新失败，仍可浏览已保存的清单' : '暂时无法连接商店';
    else if (state.source==='仅本次可用') notice='存储空间不足，新清单仅本次可用';
    let body;
    if (list.length) {
      body = '<div class="shop-decks">'+list.map(deckHTML).join('')+'</div>';
    } else if (!state.catalog && state.loading) body=skeletonHTML();
    else if (state.busy && !state.catalog) body='';
    else {
      const title = state.filter==='installed' ? '还没有安装商店牌组' : state.filter==='updates' ?
        (offline() || state.error ? '当前清单中没有可用更新' : '暂无可用更新') : state.error ? '暂时连不上牌组商店' : '商店里还没有牌组';
      body=`<div class="shop-empty"><div class="shop-empty-title">${title}</div>
        ${state.filter==='all' ? '<button type="button" data-shop-retry class="shop-retry">重试</button>' :
          '<button type="button" data-shop-filter="all" class="shop-retry">浏览全部牌组</button>'}</div>`;
    }
    return `<div class="shop-panel">
      <div class="shop-panel-head" role="group" aria-label="筛选牌组">${toolbar}</div>
      ${notice ? '<div class="shop-warn" role="status">'+notice+'</div>':''}
      ${jobElsewhere?progressHTML(jobElsewhere):''}${body}
      <div class="shop-foot">${offline() ? '已安装的牌组可以照常查看和抽牌。' : media?.background ?
        '支持后台下载，返回猫卡后校验并保存。' : '下载期间请保持页面打开，安装后离线可用。'}</div>
    </div>`;
  }
  function ensurePage() {
    const page = document.getElementById('shop-page');
    if (!page) return null;
    if (!page.__shopBound) {
      page.__shopBound = true;
      page.addEventListener('click', onPageClick);
      page.addEventListener('toggle', e=>{
        if (e.target.matches('.shop-rights') && e.target.isConnected) state.rights=e.target.open ? state.expanded : null;
      }, true);
      page.addEventListener('error', e=>{ if (e.target.matches('.shop-fan img')) e.target.remove(); }, true);
      for (const name of ['online','offline']) global.addEventListener(name,()=>{ if (state.open) render(); });
    }
    return page;
  }
  function pageHTML() {
    return `<div class="lib-head drawer-root-head">
      <button class="btn-mini star-back" type="button" data-shop-back aria-label="返回占卜桌">${global.MoKa.ui.starBack}</button>
      <div class="lib-title">牌组商店</div>
      <button type="button" class="shop-refresh" data-shop-refresh aria-label="刷新牌组清单">${REFRESH}<span>刷新</span></button>
    </div><div class="lib-scroll shop-scroll"></div>`;
  }
  function render() {
    const page = ensurePage();
    if (!page) return;
    if (!state.open) { page.innerHTML = ''; return; }
    const fresh = !page.querySelector('.shop-scroll');
    if (fresh) page.innerHTML = pageHTML();
    const refresh = page.querySelector('.shop-refresh');
    refresh.disabled=!!(state.syncing || state.busy);
    refresh.classList.toggle('is-loading',state.syncing);
    refresh.setAttribute('aria-busy',String(state.syncing));
    const body=page.querySelector('.shop-scroll');
    const y=fresh ? state.scroll : body.scrollTop;
    body.innerHTML=bodyHTML();
    body.scrollTop=y;
  }
  function expand(id) {
    const prev = state.expanded;
    state.expanded = id===prev ? null : id;
    state.rights = null;
    render();
    // 关掉上方详情会改变其他卡片的位置，按新位置把标题和操作区带回视口。
    const head=document.querySelector('[data-shop-toggle="'+id+'"]');
    if (!head) return;
    const scroll=head.closest('.shop-scroll');
    const b=head.getBoundingClientRect(), box=scroll.getBoundingClientRect();
    const detail=head.parentNode.querySelector('.shop-deck-detail');
    const bottom=detail ? detail.getBoundingClientRect().bottom : b.bottom;
    if (b.top<box.top || bottom>box.bottom) {
      const top=detail && box.height-b.height<160 ? detail.getBoundingClientRect().top : b.top;
      scroll.scrollTop+=top-box.top-10;
    }
    head.focus({preventScroll:true});
  }
  function onPageClick(e) {
    const t=e.target.closest('button');
    if (!t || t.disabled) return;
    if (t.hasAttribute('data-shop-back')) { leave(); return; }
    if (t.matches('[data-shop-refresh],[data-shop-retry]')) { loadCatalog(); return; }
    if (t.hasAttribute('data-shop-cancel')) { cancel(t.dataset.shopCancel); return; }
    if (t.dataset.shopFilter) {
      state.filter=t.dataset.shopFilter;
      state.expanded=state.rights=null;
      render();
      document.querySelector('.shop-scroll').scrollTop=0;
      document.querySelector('.shop-panel-head [aria-pressed=true]').focus({preventScroll:true});
      return;
    }
    if (t.dataset.shopToggle) { expand(t.dataset.shopToggle); return; }
    const id=t.closest('[data-store-id]')?.dataset.storeId;
    const info=state.installed.get(id);
    if (!info) return;
    if (t.matches('[data-shop-view],[data-shop-option]')) {
      const deck=D.findDeck(info.deckId);
      if (!deck || deck.storeId!==id) { refreshInstalled(); render(); return; }
      if (t.hasAttribute('data-shop-view')) {
        global.MoKa.app.gotoScene('library');
        global.MoKa.library.fromShop(deck.id);
      } else if (t.dataset.shopOption==='table') {
        const target=!D.isOnTable(deck.id);
        const on=D.setOnTable(deck.id,target);
        t.setAttribute('aria-checked',String(on));
        if (target!==on) UI.toast('未能保存上桌设置，请检查存储空间');
      } else {
        D.setUseRev(deck.id,!deck.useRev);
        t.setAttribute('aria-checked',String(!!deck.useRev));
      }
      return;
    }
    if (t.matches('[data-shop-original-remove]')) {
      uninstallOriginals(id, info);
      return;
    }
    if (t.matches('[data-shop-install],[data-shop-original]')) {
      install(state.entries.find(d=>d.id===id),!!t.dataset.shopOriginal);
    }
  }
  function uninstallOriginals(id, info) {
    const entry = state.entries.find(d => d.id === id);
    const used = entry && media && media.usage ? media.usage(entry) : null;
    if (!entry || !used || !used.done || state.jobs[id]) return;
    UI.confirmDialog({
      icon: '⚠', title: '卸载原始 PNG？',
      sub: '会删除这副牌已缓存的原始大图（约 ' + fmtSize(used.bytes) + '）。牌面回到基础包图片，之后可重新下载。四套光锥共享原图缓存，共用分片会一并移除。',
      okText: '卸载', cancelText: '保留'
    }).then(async function (ok) {
      if (!ok) return;
      try {
        const r = await media.uninstall(entry);
        UI.toast(r.removed ? '已卸载原图，释放 ' + fmtSize(r.freed) + '，可重新下载' : '没有可卸载的原图');
      } catch (e) {
        UI.toast('卸载原图失败：' + String(e && e.message || e));
      }
      render();
    });
  }
  function open() {
    if (!ensurePage()) return;
    state.open = true;
    const initial = !state.catalog;
    if (initial) restoreCatalog();
    refreshInstalled();
    if (!offline() && (!state.busy || state.catalog) && !state.syncing) return loadCatalog(!!state.catalog);
    render();
  }
  function close() {
    if (!state.open) return;
    state.scroll=document.querySelector('.shop-scroll')?.scrollTop || 0;
    state.open=false;
    render();
  }
  function back() {
    if (!state.open) return false;
    if (state.expanded) { expand(state.expanded); return true; }
    leave();
    return true;
  }
  function leave() {
    close();
    state.filter='all'; state.scroll=0; state.expanded=state.rights=null;
    if (global.MoKa.app && typeof global.MoKa.app.gotoScene === 'function') {
      global.MoKa.app.gotoScene('table');
    }
  }
  function init() {
    ensurePage();
    if (!media) return;
    media.loaded.then(() => { if (state.open) render(); });
    // 冷启动只接回用户主动发起且仍在系统队列里的任务，不依赖重新联网拿清单。
    const jobs = media.pendingAll ? media.pendingAll() : (media.pending() ? [media.pending()] : []);
    let told = false;
    jobs.forEach(function (job) {
      if (job?.entry && state.jobs[job.entry.id]) return;
      if (job && job.committing) {
        media.finish(job);
        if (!told) { told = true; UI.toast('上次保存时应用退出，请到牌库确认是否已安装'); }
        return;
      }
      if (job && job.entry && job.info) {
        try {
          validCatalog({format: 1, decks: [job.entry]});
          const info = job.info, deck = info.deckId && D.findDeck(info.deckId);
          if (!job.originals && info.managed && (!deck || deck.storeId !== job.entry.id || deck.storeVersion !== info.version)) {
            media.finish(job);
            return;
          }
          install(job.entry, job.originals, info, job);
        } catch (_) { media.finish(job); }
      }
    });
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.shop = {
    init: init,
    open: open,
    close: close,
    back: back,
    _sha256Hex: sha256Hex,
    _validCatalog: validCatalog,
    _validManifest: validManifest,
    _deckFingerprint: deckFingerprint,
    _state: state,
    latestApp: latestApp,
    _reset: function () {
      state.open = false; state.expanded = null;
      state.filter='all'; state.scroll=0; state.rights=null; state.entries=[];
      localStorage.removeItem(cacheKey);
      state.catalog = null; state.loading = false; state.error = '';
      state.jobs = Object.create(null); state.errors = Object.create(null); state.installed.clear();
      const page = document.getElementById('shop-page');
      if (page) page.innerHTML = '';
    }
  };
})(window);
