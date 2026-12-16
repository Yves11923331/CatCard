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

  const DEFAULT_CATALOG_URL = 'https://yves11923331.github.io/CatCard-Store/catalog.json';
  /* 2026-12-16：商店上架高清牌面后，光锥「全部」包体约 34.5 MB；20/32 MB 上限都会拦下它。
     高清光锥包按 40 MiB 上限控制（原生桥 MAX_SHOP_BYTES 同步）。 */
  const MAX_PACK_BYTES = 40 * 1024 * 1024;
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
  const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 12a8.5 8.5 0 1 1-2.49-6.01"/><path d="M20.5 4v6h-6"/></svg>';

  function resolveUrl(p) {
    try { return new URL(p, state.catalogUrl).href; } catch (e) { return p; }
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function fnv1a(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  // 图很大，和 data.js 的 imgHash 同族：长度 + 隔 7 字符采样，避免每次展开都把几十 MB 逐字扫一遍。
  function imgFingerprint(s) {
    if (!s || typeof s !== 'string') return '';
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 7) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return s.length + ':' + h.toString(16);
  }
  /* 整副牌的内容指纹：安装时记下，商店更新前拿来判断“本机有没有改过”。
     样式、牌背、图都算（用户改了任何一样，都不让商店更新静默覆盖）。 */
  function deckFingerprint(deck) {
    if (!deck) return '';
    const cards = (deck.cards || []).map(function (c) {
      const o = {};
      Object.keys(c || {}).filter(function (k) { return k !== 'id'; }).sort().forEach(function (k) {
        const v = c[k];
        o[k] = (k === 'image' || k === 'imageHi') ? imgFingerprint(v) : v;
      });
      return o;
    });
    return fnv1a(JSON.stringify({
      name: deck.name || '',
      backImage: imgFingerprint(deck.backImage),
      backTemplate: deck.backTemplate || null,
      backColor: deck.backColor || '',
      backEdge: deck.backEdge !== false,
      faceEdge: deck.faceEdge !== false,
      useRev: !!deck.useRev,
      hiRes: !!deck.hiRes,
      cards: cards
    }));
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
      /* 高清牌组包可到十几～二十几 MB；原来的 40s 总超时在慢网下会误杀。原生读超时仍是每次 25s。 */
      const timer = setTimeout(function () {
        delete map[id];
        reject(new Error('下载超时，请检查网络后重试'));
      }, 300000);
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
      if (!(Number(d.size) > 0) || Number(d.size) > MAX_PACK_BYTES) throw new Error('商店牌组包超过 40 MB 上限');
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
    const decks = [];
    try { D.listDecks().forEach(function (d) { decks.push(d); }); } catch (e) {}
    state.installed = {};
    (state.catalog && state.catalog.decks || []).forEach(function (d) {
      const owned = decks.filter(function (x) { return x && x.storeId === d.id; });
      if (owned.length) {
        const deck = owned[0];
        const installedVersion = String(deck.storeVersion || '');
        state.installed[d.id] = {
          managed: true, legacy: false, deckId: deck.id, name: deck.name,
          version: installedVersion,
          newer: !!(installedVersion && d.version && cmpVersion(d.version, installedVersion) > 0),
          modified: false, checked: false
        };
        return;
      }
      const byName = decks.filter(function (x) { return x && x.name === d.name; })[0];
      state.installed[d.id] = {
        managed: false, legacy: !!byName, deckId: byName ? byName.id : null,
        name: byName ? byName.name : '', version: '', newer: false, modified: false, checked: true
      };
    });
  }
  function installedInfo(d, ensure) {
    const info = state.installed[d.id] || {
      managed: false, legacy: false, deckId: null, name: '', version: '',
      newer: false, modified: false, checked: true
    };
    if (ensure && info.managed && !info.checked) {
      const deck = D.findDeck(info.deckId);
      info.modified = !deck || !deck.storeHash || deck.storeHash !== deckFingerprint(deck);
      info.checked = true;
    }
    return info;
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
  async function fetchVerifiedDeck(entry) {
    state.status = '正在下载…（约 ' + fmtSize(entry.size) + '）';
    render();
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
    return r.decks[0];
  }
  async function saveOutcome(st, okMsg, softMsg) {
    if (st && st.ok && !st.unresolvedImgs) {
      UI.toast(okMsg);
    } else {
      UI.toast(softMsg || '已加入，但保存可能未完成；请先不要关闭 App，稍后检查', 4000);
    }
  }
  async function install(entry, opts) {
    if (!entry || state.busy) return;
    opts = opts || {};
    state.busy = entry.id;
    state.errors[entry.id] = '';
    try {
      const fresh = await fetchVerifiedDeck(entry);
      state.status = '正在保存…';
      render();
      const made = D.importDeck(fresh);
      if (!made) throw new Error('保存牌组失败');
      if (opts.manage) {
        const live = D.findDeck(made.id);
        D.markDeckStore(made.id, {
          storeId: entry.id, storeVersion: String(entry.version || '1.0.0'),
          storeHash: deckFingerprint(live)
        });
        if (opts.transferFrom) D.clearDeckStore(opts.transferFrom);
      }
      const st = await D.flushPersist();
      const doneMsg = opts.successMsg || (opts.transferFrom
        ? ('已安装新版副本「' + made.name + '」；原牌组保持本机修改')
        : (opts.manage === false ? ('已另存为「' + made.name + '」') : ('已安装「' + made.name + '」')));
      await saveOutcome(st, doneMsg);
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
  async function updateInPlace(entry, info) {
    if (!entry || state.busy) return;
    state.busy = entry.id;
    state.errors[entry.id] = '';
    try {
      const fresh = await fetchVerifiedDeck(entry);
      const live = D.findDeck(info.deckId);
      if (!live) throw new Error('本机这副牌组已经不存在，无法更新');
      const updated = D.updateDeckFromStore(info.deckId, fresh, null);
      if (!updated) throw new Error('更新牌组失败');
      const current = D.findDeck(info.deckId);
      D.markDeckStore(info.deckId, {
        storeId: entry.id, storeVersion: String(entry.version || '1.0.0'),
        storeHash: deckFingerprint(current)
      });
      state.status = '正在保存…';
      render();
      const st = await D.flushPersist();
      await saveOutcome(st, '已更新「' + updated.name + '」至 v' + (entry.version || '1.0.0'),
        '已更新，但保存可能未完成；请先不要关闭 App，稍后检查');
      refreshInstalled();
      state.expanded = null;
    } catch (e) {
      const msg = String(e && e.message || e || '更新失败');
      state.errors[entry.id] = msg;
      UI.toast('更新失败：' + msg);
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
  function actionLabel(d, info, busy) {
    if (state.busy) return busy ? '正在处理…' : '请稍候…';
    if (info.managed && info.newer) {
      return info.modified ? '安装新版（另存副本）' : ('更新至 v' + (d.version || ''));
    }
    if (info.managed) return '再次安装（另存副本）';
    if (info.legacy) return '安装（另存副本）';
    return '下载并安装';
  }
  function badgeHTML(d, info) {
    let cls = '', text = '';
    if (info.managed) {
      const v = info.version ? ' v' + info.version : '';
      if (info.newer) {
        cls = ' is-update';
        text = info.modified ? '已修改 · 可更新' : ('可更新 → v' + (d.version || ''));
      } else if (info.modified) {
        cls = ' is-modified';
        text = '已安装' + v + ' · 已修改';
      } else {
        text = '已安装' + v;
      }
    } else if (info.legacy) {
      cls = ' is-legacy';
      text = '已安装（旧版）';
    }
    return text ? ' <span class="shop-badge' + cls + '">' + UI.esc(text) + '</span>' : '';
  }
  function hintFor(d, info) {
    if (info.managed && info.newer) {
      if (info.modified) return '本机改过这副牌组，商店不会覆盖；安装新版会另存一副新牌组，旧牌组保留。';
      return '将原地更新至 v' + (d.version || '') + '；本机牌组位置与设置保留。';
    }
    if (info.managed) return '当前已安装 v' + (info.version || '') + '；再次安装会另存一副新牌组，不替换现有牌组。';
    if (info.legacy) return '这是旧版安装（没有商店来源记录）；不会自动替换。安装新版会另存一副新牌组，之后即可在商店更新。';
    return '安装为新牌组，不改动已有牌组。';
  }
  function deckHTML(d) {
    const open = state.expanded === d.id;
    const busy = state.busy === d.id;
    const info = installedInfo(d, open);
    const cover = d.cover ? resolveUrl(d.cover) : '';
    const tags = (d.tags || []).slice(0, 5).map(function (t) { return '<span class="shop-tag">' + UI.esc(t) + '</span>'; }).join('');
    const label = actionLabel(d, info, busy);
    const warnish = !!(info.legacy || (info.managed && info.newer && info.modified));
    return '<article class="shop-deck' + (open ? ' is-open' : '') + '" data-store-id="' + UI.esc(d.id) + '">' +
      '<button type="button" class="shop-deck-head" data-shop-toggle="' + UI.esc(d.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="shop-deck-cover">' + (cover ? '<img src="' + UI.esc(cover) + '" alt="" loading="lazy" data-shop-cover>' : '') + '</span>' +
        '<span class="shop-deck-info">' +
          '<span class="shop-deck-name">' + UI.esc(d.name) + '</span>' +
          '<span class="shop-deck-meta">' + UI.esc((d.cardCount || 0) + ' 张 · ' + fmtSize(d.size) + ' · v' + (d.version || '1.0.0')) +
            badgeHTML(d, info) + '</span>' +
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
        '<div class="shop-hint' + (warnish ? ' is-note' : '') + '">' + UI.esc(hintFor(d, info)) + '</div>' +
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
        '<button type="button" class="shop-refresh' + (state.loading ? ' is-loading' : '') + '" data-shop-refresh aria-label="刷新牌组清单"' +
          (state.loading ? ' disabled aria-busy="true"' : '') + '>' + REFRESH +
          '<span>' + (state.loading ? '刷新中…' : '刷新') + '</span></button>' +
      '</div>' +
      (state.error && state.catalog ? '<div class="shop-warn">刷新失败，显示上次加载的清单（' + UI.esc(state.error) + '）</div>' : '') +
      body +
      '<div class="shop-foot">联网获取清单；牌组包校验 SHA-256 后保存到本机，下载后离线可用。</div>' +
    '</div>';
  }
  function ensurePage() {
    const page = document.getElementById('shop-page');
    if (!page) return null;
    if (!page.__shopClick) {
      page.__shopClick = true;
      page.addEventListener('click', onPageClick);
    }
    if (!page.__shopEsc) {
      page.__shopEsc = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && state.open) {
          e.preventDefault();
          back();
        }
      });
    }
    return page;
  }
  function pageHTML() {
    return '<div class="lib-head">' +
      '<button class="btn-mini" type="button" data-shop-back title="返回" aria-label="返回占卜桌">‹ 返回</button>' +
      '<div class="lib-title">牌组商店<span class="lib-sub">下载后离线可用</span></div>' +
    '</div>' +
    '<div class="lib-scroll shop-scroll"></div>';
  }
  function render() {
    const page = ensurePage();
    if (!page) return;
    if (!state.open) {
      page.innerHTML = '';
      return;
    }
    if (!page.querySelector('.shop-scroll')) page.innerHTML = pageHTML();
    const oldBody = page.querySelector('.shop-scroll');
    const oldScroll = oldBody ? oldBody.scrollTop : 0;
    /* 只换滚动区内容，不重建页面头；展开卡片 / 刷新状态变化时滚动位置原位恢复。 */
    if (oldBody) {
      oldBody.innerHTML = bodyHTML();
      oldBody.scrollTop = oldScroll;
    }
  }
  function onPageClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-shop-back]')) { leave(); return; }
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
      if (!d) return;
      const info = installedInfo(d, true);
      if (info.managed && info.newer) {
        if (info.modified) install(d, { manage: true, transferFrom: info.deckId });
        else updateInPlace(d, info);
      } else {
        install(d, { manage: !info.managed });
      }
    }
  }
  function open() {
    if (!ensurePage()) return;
    state.open = true;
    if (state.catalog) refreshInstalled();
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
    leave();
    return true;
  }
  function leave() {
    close();
    if (global.MoKa.app && typeof global.MoKa.app.gotoScene === 'function') {
      global.MoKa.app.gotoScene('table');
    }
  }
  function init() {
    ensurePage();
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.shop = {
    init: init,
    open: open,
    close: close,
    back: back,
    _install: function (entry, opts) {
      return install(entry, Object.assign({ manage: true }, opts || {}));
    },
    _loadCatalog: loadCatalog,
    _sha256Hex: sha256Hex,
    _validCatalog: validCatalog,
    _validManifest: validManifest,
    _deckFingerprint: deckFingerprint,
    _cmpVersion: cmpVersion,
    _installedInfo: installedInfo,
    _refreshInstalled: refreshInstalled,
    _state: state,
    _setCatalogUrl: function (url) { state.catalogUrl = url || DEFAULT_CATALOG_URL; state.catalog = null; state.error = ''; },
    _reset: function () {
      state.open = false; state.expanded = null; state.catalogUrl = DEFAULT_CATALOG_URL;
      state.catalog = null; state.loading = false; state.error = ''; state.busy = null;
      state.status = ''; state.errors = {}; state.installed = {};
      const page = document.getElementById('shop-page');
      if (page) page.innerHTML = '';
    }
  };
})(window);
