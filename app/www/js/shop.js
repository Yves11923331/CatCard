/* ============================================================
 * 猫卡 · 牌组商店 (shop.js)
 * ------------------------------------------------------------
 * 独立弹窗界面：牌库页顶部「✦ 商店」按钮打开，不在牌库列表后面追加。
 * 弹窗内每个牌组是一张可展开的卡片（简介 + 版权来源 + 安装按钮）。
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

  const DEFAULT_CATALOG_URL = 'https://yves11923331.github.io/CatCard-Store/catalog.json';
  const MAX_PACK_BYTES = 20 * 1024 * 1024;
  const MAX_DECOMPRESSED = 100 * 1024 * 1024;

  const state = {
    open: false,
    expanded: null,
    catalogUrl: DEFAULT_CATALOG_URL,
    catalog: null,
    loading: false,
    error: '',
    busy: null,
    status: '',
    errors: {},
    installed: {}
  };
  const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function resolveUrl(p) {
    try { return new URL(p, state.catalogUrl).href; } catch (e) { return p; }
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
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
    const l = buf.length;
    const total = (((l + 9 + 63) >> 6) << 6);
    const padded = new Uint8Array(total);
    padded.set(buf);
    padded[l] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(total - 8, Math.floor(l / 0x20000000));
    view.setUint32(total - 4, (l << 3) >>> 0);
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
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
  function nativeGet(url) {
    return new Promise(function (resolve, reject) {
      const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      if (!global.__catcardShopRecv || !global.__catcardShopRecv._installed) {
        const map = {};
        const fn = function (rid, ok, b64, err) {
          const cb = map[rid];
          if (!cb) return;
          clearTimeout(cb.timer);
          delete map[rid];
          if (ok === '1') cb.resolve(b64ToBytes(b64 || ''));
          else cb.reject(new Error(err || '下载失败'));
        };
        fn._installed = true;
        fn._map = map;
        global.__catcardShopRecv = fn;
      }
      const map = global.__catcardShopRecv._map;
      const timer = setTimeout(function () {
        delete map[id];
        reject(new Error('下载超时，请检查网络后重试'));
      }, 40000);
      map[id] = { resolve: resolve, reject: reject, timer: timer };
      try { window.CatCard.shopFetch(id, url); }
      catch (e) { clearTimeout(timer); delete map[id]; reject(new Error('下载通道异常')); }
    });
  }
  async function fetchBytes(url) {
    if (window.CatCard && typeof window.CatCard.shopFetch === 'function') return nativeGet(url);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res || !res.ok) throw new Error('服务器返回 ' + (res ? res.status : '错误'));
    return new Uint8Array(await res.arrayBuffer());
  }

  /* ---------- 校验 ---------- */
  function validCatalog(c) {
    if (!c || c.format !== 1 || !Array.isArray(c.decks)) throw new Error('商店清单格式不正确');
    c.decks.forEach(function (d) {
      if (!d || typeof d.id !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(d.id)) throw new Error('商店清单里牌组 id 无效');
      if (typeof d.name !== 'string' || !d.name || typeof d.pack !== 'string') throw new Error('商店清单缺少牌组名称或下载地址');
      if (typeof d.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(d.sha256)) throw new Error('商店清单缺少有效 SHA-256');
      if (!(Number(d.size) > 0) || Number(d.size) > MAX_PACK_BYTES) throw new Error('商店牌组包超过 20 MB 上限');
      if (!Array.isArray(d.tags)) d.tags = [];
    });
    return c;
  }
  function validManifest(m) {
    if (!m || m.app !== 'moka' || m.kind !== 'moka-deck-v1' || m.ver !== 2) throw new Error('不是有效的猫卡牌组包');
    const d = m.deck;
    if (!d || typeof d.name !== 'string' || !Array.isArray(d.cards)) throw new Error('牌组包缺少牌组数据');
    if (d.cards.length > 500) throw new Error('牌组卡数超过 500 张上限');
    function checkPath(p) {
      if (p == null) return;
      if (typeof p !== 'string' || !/^images\/[0-9a-zA-Z._-]+$/.test(p) || p.indexOf('..') >= 0) throw new Error('牌组包含有非法图片路径');
    }
    checkPath(d.backImagePath);
    d.cards.forEach(function (c) { checkPath(c.imagePath); checkPath(c.imageHiPath); });
    if (m.images && typeof m.images === 'object') {
      Object.keys(m.images).forEach(function (k) {
        if (!/^images\/[0-9a-zA-Z._-]+$/.test(k) || k.indexOf('..') >= 0) throw new Error('牌组包含有非法图片路径');
      });
    }
    return true;
  }

  /* ---------- 清单 ---------- */
  function refreshInstalled() {
    const names = {};
    try { D.listDecks().forEach(function (d) { names[d.name] = true; }); } catch (e) {}
    state.installed = {};
    (state.catalog && state.catalog.decks || []).forEach(function (d) { state.installed[d.id] = !!names[d.name]; });
  }
  async function loadCatalog(force) {
    if (state.loading) return;
    if (state.catalog && !force) { render(); return; }
    state.loading = true;
    state.error = '';
    render();
    try {
      const bytes = await fetchBytes(state.catalogUrl);
      if (bytes.length > 512 * 1024) throw new Error('商店清单过大');
      const c = validCatalog(JSON.parse(bytesToText(bytes)));
      state.catalog = c;
      refreshInstalled();
    } catch (e) {
      state.error = String(e && e.message || e || '联网失败');
    } finally {
      state.loading = false;
      render();
    }
  }

  /* ---------- 安装 ---------- */
  async function install(entry) {
    if (!entry || state.busy) return;
    state.busy = entry.id;
    state.status = '正在下载…';
    state.errors[entry.id] = '';
    render();
    try {
      const bytes = await fetchBytes(resolveUrl(entry.pack));
      if (bytes.length !== Number(entry.size)) throw new Error('安装包大小不一致，已拒绝安装');
      state.status = '正在校验…';
      render();
      if (sha256Hex(bytes) !== String(entry.sha256).toLowerCase()) throw new Error('安装包校验失败，文件可能不完整');
      state.status = '正在解压…';
      render();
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
      const manifest = JSON.parse(await mfFile.async('string'));
      validManifest(manifest);
      if (!global.MoKa.io || typeof global.MoKa.io.hydrateZip_ !== 'function') throw new Error('导入组件未加载');
      const r = await global.MoKa.io.hydrateZip_(manifest, zip);
      if (!r || r.kind !== 'decks' || !r.decks || !r.decks.length) throw new Error('安装包解析不出牌组');
      if (r.decks[0].cards.length !== Number(entry.cardCount)) throw new Error('牌组张数与商店清单不一致');
      state.status = '正在保存…';
      render();
      const made = D.importDeck(r.decks[0]);
      if (!made) throw new Error('保存牌组失败');
      const st = await D.flushPersist();
      if (st && st.ok && !st.unresolvedImgs) {
        UI.toast('已安装「' + made.name + '」');
      } else {
        UI.toast('已加入，但保存可能未完成；请先不要关闭 App，稍后检查', 4000);
      }
      refreshInstalled();
      state.expanded = null;
    } catch (e) {
      const msg = String(e && e.message || e || '安装失败');
      state.errors[entry.id] = msg;
      UI.toast('安装失败：' + msg);
    } finally {
      state.busy = null;
      state.status = '';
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
  function deckHTML(d) {
    const open = state.expanded === d.id;
    const busy = state.busy === d.id;
    const installed = !!(state.installed && state.installed[d.id]);
    const cover = d.cover ? resolveUrl(d.cover) : '';
    const tags = (d.tags || []).slice(0, 5).map(function (t) { return '<span class="shop-tag">' + UI.esc(t) + '</span>'; }).join('');
    const label = state.busy ? (busy ? '正在安装…' : '请稍候…') : (installed ? '再次安装（另存副本）' : '下载并安装');
    return '<article class="shop-deck' + (open ? ' is-open' : '') + '" data-store-id="' + UI.esc(d.id) + '">' +
      '<button type="button" class="shop-deck-head" data-shop-toggle="' + UI.esc(d.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="shop-deck-cover">' + (cover ? '<img src="' + UI.esc(cover) + '" alt="" loading="lazy" data-shop-cover>' : '') + '</span>' +
        '<span class="shop-deck-info">' +
          '<span class="shop-deck-name">' + UI.esc(d.name) + '</span>' +
          '<span class="shop-deck-meta">' + UI.esc((d.cardCount || 0) + ' 张 · ' + fmtSize(d.size) + ' · v' + (d.version || '1.0.0')) +
            (installed ? ' <span class="shop-badge">已安装</span>' : '') + '</span>' +
          '<span class="shop-deck-tags">' + tags + '</span>' +
        '</span>' +
        '<span class="shop-chevron' + (open ? ' is-open' : '') + '">' + CHEV + '</span>' +
      '</button>' +
      (open ? '<div class="shop-deck-detail">' +
        (d.summary ? '<p class="shop-desc">' + UI.esc(d.summary) + '</p>' : '') +
        '<div class="shop-rights">' +
          '<div class="shop-rights-h">版权与来源</div>' +
          (d.author ? '<p>作者：' + UI.esc(d.author) + '</p>' : '') +
          (d.license ? '<p>' + UI.esc(d.license) + '</p>' : '') +
          (d.attribution ? '<p>' + UI.esc(d.attribution) + '</p>' : '') +
        '</div>' +
        (busy && state.status ? '<div class="shop-status">' + UI.esc(state.status) + '</div>' : '') +
        (state.errors[d.id] ? '<div class="shop-error">' + UI.esc(state.errors[d.id]) + '</div>' : '') +
        '<button type="button" class="btn btn-primary shop-install" data-shop-install="' + UI.esc(d.id) + '"' + (state.busy ? ' disabled' : '') + '>' + UI.esc(label) + '</button>' +
        '<div class="shop-hint">安装为新牌组，不改动已有牌组。</div>' +
      '</div>' : '') +
    '</article>';
  }
  function bodyHTML() {
    let body;
    if (state.loading && !state.catalog) body = skeletonHTML();
    else if (state.error && !state.catalog) {
      body = '<div class="shop-empty">' +
        '<div class="shop-empty-title">暂时连不上牌组商店</div>' +
        '<div class="shop-empty-sub">' + UI.esc(state.error) + '</div>' +
        '<button type="button" class="btn btn-soft shop-retry" data-shop-retry>重试</button>' +
        '</div>';
    } else if (state.catalog && state.catalog.decks.length) {
      body = '<div class="shop-decks">' + state.catalog.decks.map(deckHTML).join('') + '</div>';
    } else if (state.catalog) {
      body = '<div class="shop-empty"><div class="shop-empty-title">商店里还没有牌组</div></div>';
    } else body = skeletonHTML();
    return '<div class="shop-panel">' +
      '<div class="shop-panel-head">' +
        '<span class="shop-panel-title">可下载的牌组</span>' +
        '<button type="button" class="btn-mini shop-refresh" data-shop-refresh' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? '加载中…' : '刷新') + '</button>' +
      '</div>' +
      (state.error && state.catalog ? '<div class="shop-warn">刷新失败，显示上次加载的清单（' + UI.esc(state.error) + '）</div>' : '') +
      body +
      '<div class="shop-foot">联网获取清单；牌组包校验 SHA-256 后保存到本机，下载后离线可用。</div>' +
    '</div>';
  }
  function ensureLayer() {
    let el = document.getElementById('shop-layer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'shop-layer';
      el.className = 'shop-layer';
      el.setAttribute('aria-hidden', 'true');
      el.addEventListener('click', onLayerClick);
      document.body.appendChild(el);
    }
    return el;
  }
  function render() {
    const el = ensureLayer();
    if (!state.open) {
      el.classList.remove('is-on');
      el.innerHTML = '';
      el.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('shop-open');
      return;
    }
    const oldBody = el.querySelector('.shop-body');
    const oldScroll = oldBody ? oldBody.scrollTop : 0;
    el.classList.add('is-on');
    el.setAttribute('aria-hidden', 'false');
    el.innerHTML = '<div class="shop-sheet" role="dialog" aria-modal="true" aria-labelledby="shop-title">' +
      '<div class="shop-hero">' +
        '<span class="shop-art" aria-hidden="true"><span class="shop-art-card">✦</span></span>' +
        '<span class="shop-hero-main">' +
          '<span class="shop-entry-kicker">CATCARD STORE</span>' +
          '<span class="shop-hero-title" id="shop-title">牌组商店</span>' +
          '<span class="shop-entry-sub">发现更多牌组 · 下载后离线可用</span>' +
        '</span>' +
        '<button type="button" class="shop-close" data-shop-close aria-label="关闭牌组商店">' + CLOSE + '</button>' +
      '</div>' +
      '<div class="shop-body">' + bodyHTML() + '</div>' +
    '</div>';
    const nb = el.querySelector('.shop-body');
    if (nb) nb.scrollTop = oldScroll;
    document.body.classList.add('shop-open');
  }
  function onLayerClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t === e.currentTarget) { close(); return; }
    if (t.closest('[data-shop-close]')) { close(); return; }
    const byId = function (id) {
      return (state.catalog && state.catalog.decks || []).filter(function (d) { return d.id === id; })[0] || null;
    };
    const tog = t.closest('[data-shop-toggle]');
    if (tog) {
      const id = tog.getAttribute('data-shop-toggle');
      state.expanded = state.expanded === id ? null : id;
      render();
      return;
    }
    if (t.closest('[data-shop-refresh]')) { loadCatalog(true); return; }
    if (t.closest('[data-shop-retry]')) { loadCatalog(false); return; }
    const inst = t.closest('[data-shop-install]');
    if (inst) {
      if (state.busy) return;
      const d = byId(inst.getAttribute('data-shop-install'));
      if (d) install(d);
    }
  }
  function open() {
    ensureLayer();
    state.open = true;
    render();
    if (!state.catalog && !state.loading) loadCatalog(false);
  }
  function close() {
    if (!state.open) return;
    state.open = false;
    render();
  }
  function back() {
    if (!state.open) return false;
    if (state.expanded) { state.expanded = null; render(); return true; }
    close();
    return true;
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.shop = {
    open: open,
    close: close,
    back: back,
    _install: install,
    _loadCatalog: loadCatalog,
    _sha256Hex: sha256Hex,
    _validCatalog: validCatalog,
    _validManifest: validManifest,
    _state: state,
    _setCatalogUrl: function (url) { state.catalogUrl = url || DEFAULT_CATALOG_URL; state.catalog = null; state.error = ''; },
    _reset: function () {
      state.open = false; state.expanded = null; state.catalogUrl = DEFAULT_CATALOG_URL;
      state.catalog = null; state.loading = false; state.error = ''; state.busy = null;
      state.status = ''; state.errors = {}; state.installed = {};
      const el = document.getElementById('shop-layer');
      if (el) { el.classList.remove('is-on'); el.innerHTML = ''; el.setAttribute('aria-hidden', 'true'); }
      document.body.classList.remove('shop-open');
    }
  };
})(window);
