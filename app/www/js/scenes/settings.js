/* ============================================================
 * 猫卡 · 设置 (settings.js)
 * ------------------------------------------------------------
 * 设置项：
 *   1. 牌面默认大小（占卜桌）—— 精准到 1px，改完立刻生效，桌面已发的牌也一起变
 *   1b. 牌堆圆角 —— 只调占卜桌和周易牌堆栏的缩略图
 *   1c. 方形桌布 —— 固界居中，开放时放大并跟随牌桌
 *   2. 操作手势 —— 新版（默认）或经典，牌桌和引导共用
 *   3. 导出文件命名规则 —— 模板 + 占位符，实时预览
 *   4. 神签 —— 签文包/签文统计 + 「找回」（快照恢复；原版在侧栏，这里挪进设置）
 *   5. 关于（版本 / 牌组数 / 数据占用）
 *
 * 存储键：moka.cardW / moka.pileRadius / moka.tableCloth.v1 / moka.gestures.v1 / moka.exportTpl
 * （命名规则的实际套用逻辑在 io.js 的 buildFileName 里，本页只做编辑与预览）
 * ============================================================ */
(function (global) {
  'use strict';
  const UI = global.MoKa.ui;
  const D = global.MoKa.data;

  const CARD_W_KEY = 'moka.cardW';
  const W_MIN = 40, W_MAX = 200, W_DEFAULT = 100, H_RATIO = 1.5;   // 2026-11-19 用户定：默认 100（原 90）
  const VERSION = '3.6.13';
  // 与 AndroidManifest 的 versionCode 同步，方便核对安装的构建。
  const BUILD = '433';

  /* ---------------- 新版本红点 / 更新弹窗 ----------------
     检查商店域名下的 app-version.json；比当前新才在版本号旁边亮一个极简红点。
     点红点 → 弹窗显示最新版本号和「下载」；下载中显示进度条 + 百分比；
     下完后弹窗里出现「安装」，由用户手动点，原生层拉起系统安装器。
     下载交给系统 DownloadManager，切到后台/退出 App 都不会中断；
     每次进入设置都读取已有任务，回来接着显示进度或安装按钮。 */
  let updateInfo = null, updateTried = false, updatePromise = null;
  let updState = null, updTimer = null;
  function versionParts(v) {
    return String(v || '').split('.').map(function (x) { return parseInt(x, 10) || 0; });
  }
  function versionGreater(a, b) {
    a = versionParts(a); b = versionParts(b);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }
  function newerThanCurrent(info) {
    if (!info) return false;
    if (info.code) return Number(info.code) > Number(BUILD);
    if (info.version) return versionGreater(info.version, VERSION);
    return false;
  }
  function paintUpdate() {
    const page = document.getElementById('set-page');
    if (!page) return;
    const dot = page.querySelector('#ver-dot');
    if (dot) dot.hidden = !(updateInfo && newerThanCurrent(updateInfo));
  }
  function checkUpdate() {
    if (updatePromise) return updatePromise;
    const shop = global.MoKa.shop;
    if (!shop || typeof shop.latestApp !== 'function') return Promise.resolve(null);
    updatePromise = shop.latestApp().then(function (info) {
      updateInfo = info; paintUpdate(); paintUpdDialog(); return info;
    }).catch(function () { return null; }).then(function (info) {
      updateTried = true;
      updatePromise = null;
      return info;
    });
    return updatePromise;
  }
  function openExternal(url) {
    if (!url) return;
    try {
      if (global.CatCard && typeof global.CatCard.openUrl === 'function') { global.CatCard.openUrl(url); return; }
    } catch (e) {}
    try { global.open(url, '_blank', 'noopener'); } catch (e) {}
  }

  /* 原生层只给版本字符串：旧版本（已装完的）任务一律不弹，避免更新到新版本后
     还弹出上一版的「下载完成」。 */
  function relevantStatus(st) {
    if (!st || !st.state || st.state === 'none') return null;
    if (st.version && !versionGreater(st.version, VERSION)) return null;
    return st;
  }
  function readUpdateStatus() {
    try {
      if (global.CatCardDownloads && typeof global.CatCardDownloads.updateStatus === 'function') {
        const v = JSON.parse(global.CatCardDownloads.updateStatus() || 'null');
        return v && typeof v === 'object' ? v : null;
      }
    } catch (e) {}
    return null;
  }
  function isTransferState(st) {
    return !!st && (st.state === 'running' || st.state === 'paused');
  }
  function updMask() { return document.getElementById('upd-dialog-mask'); }
  function closeUpdDialog() {
    if (updTimer) { clearTimeout(updTimer); updTimer = null; }
    const mask = updMask();
    if (mask) mask.remove();
  }
  function ensureUpdDialog() {
    const old = updMask();
    if (old) return old;
    const root = document.getElementById('overlay-root');
    if (!root) return null;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.id = 'upd-dialog-mask';
    mask.innerHTML =
      '<div class="dialog upd-dialog" id="upd-dialog">' +
        '<div class="dialog-title" id="upd-dialog-title">发现新版本</div>' +
        '<div class="dialog-sub" id="upd-dialog-sub"></div>' +
        '<div class="upd-dialog-body" id="upd-dialog-body">' +
          '<progress class="upd-progress" id="upd-dialog-bar" max="100"></progress>' +
          '<div class="upd-dialog-pct" id="upd-dialog-pct"></div>' +
        '</div>' +
        '<div class="upd-actions">' +
          '<button type="button" class="btn btn-ghost" id="upd-dialog-cancel" hidden>取消下载</button>' +
          '<button type="button" class="btn btn-ghost" id="upd-dialog-close">稍后</button>' +
          '<button type="button" class="btn btn-primary" id="upd-dialog-action">下载</button>' +
        '</div>' +
      '</div>';
    root.appendChild(mask);
    mask.querySelector('#upd-dialog-action').addEventListener('click', function () {
      const st = relevantStatus(updState);
      if (st && st.state === 'done') {
        try {
          if (global.CatCardDownloads && typeof global.CatCardDownloads.installUpdate === 'function'
            && global.CatCardDownloads.installUpdate()) return;
        } catch (e) {}
        UI.toast('没能打开安装器，请点下载完成的通知安装');
        return;
      }
      if (isTransferState(st)) return;
      if (updateInfo && newerThanCurrent(updateInfo)) { startUpdate(updateInfo); return; }
      UI.toast('正在检查更新…');
      checkUpdate().then(function (info) {
        if (info && newerThanCurrent(info)) startUpdate(info);
        else UI.toast('已是最新版本');
      });
    });
    mask.querySelector('#upd-dialog-close').addEventListener('click', closeUpdDialog);
    mask.querySelector('#upd-dialog-cancel').addEventListener('click', function () {
      const st = relevantStatus(updState);
      if (!isTransferState(st)) return;
      try {
        if (global.CatCardDownloads.cancelUpdate(st.version || '')) {
          updState = null;
          closeUpdDialog();
          UI.toast('已取消下载');
          return;
        }
      } catch (_) {}
      pollUpdate(true);
      if (updState?.state !== 'done') UI.toast('未能确认取消，请检查下载状态');
    });
    mask.addEventListener('click', function (e) { if (e.target === mask) closeUpdDialog(); });
    return mask;
  }
  function paintUpdDialog() {
    const dlg = document.getElementById('upd-dialog');
    if (!dlg) return;
    const title = dlg.querySelector('#upd-dialog-title');
    const sub = dlg.querySelector('#upd-dialog-sub');
    const body = dlg.querySelector('#upd-dialog-body');
    const bar = dlg.querySelector('#upd-dialog-bar');
    const pctEl = dlg.querySelector('#upd-dialog-pct');
    const action = dlg.querySelector('#upd-dialog-action');
    const close = dlg.querySelector('#upd-dialog-close');
    const st = relevantStatus(updState);
    const ver = (st && st.version) || (updateInfo && updateInfo.version) || '';
    const transferring = isTransferState(st);
    dlg.querySelector('#upd-dialog-cancel').hidden = !transferring || typeof global.CatCardDownloads?.cancelUpdate !== 'function';
    close.classList.toggle('is-primary', transferring);
    if (st && st.state === 'failed') {
      title.textContent = '下载失败';
      sub.textContent = '网络或存储异常，可以再试一次。';
      body.hidden = true;
      action.hidden = false; action.textContent = '重试';
      close.textContent = '关闭';
      return;
    }
    if (st && st.state === 'done') {
      title.textContent = '下载完成';
      sub.textContent = '猫卡' + (ver ? ' v' + ver : '新版本') + '已下载，点「安装」拉起系统安装器。';
      body.hidden = false;
      bar.value = 100;
      pctEl.textContent = '100%';
      action.hidden = false; action.textContent = '安装';
      close.textContent = '稍后';
      return;
    }
    if (isTransferState(st)) {
      const total = Number(st.total) || 0, got = Number(st.got) || 0;
      const pct = total > 0 ? Math.max(0, Math.min(100, Math.floor(100 * got / total))) : null;
      title.textContent = st.state === 'paused' ? '等待网络' : '正在下载';
      sub.textContent = '猫卡' + (ver ? ' v' + ver : '') + (st.state === 'paused' ? ' · 联网后继续下载' : ' · 支持后台下载');
      body.hidden = false;
      if (pct != null) { bar.value = pct; pctEl.textContent = pct + '%'; }
      else { bar.removeAttribute('value'); pctEl.textContent = '已下载 ' + fmtKB(got); }
      action.hidden = true;
      close.textContent = '后台下载';
      return;
    }
    if (updateInfo && newerThanCurrent(updateInfo)) {
      title.textContent = '发现新版本';
      sub.textContent = '当前 ' + VERSION + ' · 最新 ' + (updateInfo.version || '');
      body.hidden = true;
      action.hidden = false; action.textContent = '下载';
      close.textContent = '稍后';
      return;
    }
    closeUpdDialog();
  }
  function pollUpdate(loop) {
    if (updTimer) { clearTimeout(updTimer); updTimer = null; }
    if (document.hidden) return;
    updState = readUpdateStatus();
    paintUpdDialog();
    if (!loop || !document.getElementById('upd-dialog')) return;
    if (!isTransferState(relevantStatus(updState))) return;
    updTimer = setTimeout(function () { pollUpdate(true); }, 500);
  }
  function openUpdDialog() {
    if (!ensureUpdDialog()) return;
    pollUpdate(true);
    paintUpdDialog();
  }
  function startUpdate(info) {
    if (!info) return;
    try {
      if (info.apk && global.CatCardDownloads && typeof global.CatCardDownloads.startUpdate === 'function') {
        if (global.CatCardDownloads.startUpdate(info.apk, info.version || '')) {
          updState = { state: 'running', got: 0, total: 0, version: info.version || '' };
          paintUpdDialog();
          pollUpdate(true);
          UI.toast('已开始下载最新版');
          return;
        }
      }
    } catch (e) {}
    closeUpdDialog();
    openExternal(info.apk || info.url);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { clearTimeout(updTimer); updTimer = null; }
    else if (updMask()) pollUpdate(true);
  });

  /* ---------------- 牌面默认大小 ---------------- */
  function clampW(v) {
    v = Math.round(parseFloat(v));
    if (!isFinite(v)) v = W_DEFAULT;
    return Math.max(W_MIN, Math.min(W_MAX, v));
  }
  function getCardW() {
    try { const v = localStorage.getItem(CARD_W_KEY); return v ? clampW(v) : W_DEFAULT; }
    catch (e) { return W_DEFAULT; }
  }
  function applyCardW(v) {
    v = clampW(v);
    const r = document.documentElement;
    r.style.setProperty('--card-w', v + 'px');
    r.style.setProperty('--card-h', Math.round(v * H_RATIO) + 'px');
    return v;
  }
  function setCardW(v) {
    v = applyCardW(v);
    try { localStorage.setItem(CARD_W_KEY, String(v)); } catch (e) {}
    let n = 0;
    try { n = (global.MoKa.table && global.MoKa.table.refreshCardSize) ? global.MoKa.table.refreshCardSize() : 0; } catch (e) {}
    return { w: v, n: n };
  }

  /* ---------------- 牌堆圆角（独立于各牌组的牌面圆角） ---------------- */
  const PILE_R_KEY = 'moka.pileRadius';
  const PR_MIN = 0, PR_MAX = 20, PR_DEFAULT = 6;
  function clampPileR(v) {
    if (v == null || String(v).trim() === '') return PR_DEFAULT;
    const r = Math.round(Number(v));
    return Number.isFinite(r) ? Math.max(PR_MIN, Math.min(PR_MAX, r)) : PR_DEFAULT;
  }
  function getPileR() {
    try { return clampPileR(localStorage.getItem(PILE_R_KEY)); }
    catch (e) { return PR_DEFAULT; }
  }
  function applyPileR(r) {
    document.documentElement.style.setProperty('--pile-radius', r + 'px');
  }

  /* ---------------- 方形桌布 ---------------- */
  const CLOTH_KEY = 'moka.tableCloth.v1';
  const cloths = new Map([
    ['default', '默认'], ['night', '星夜'], ['wine', '酒红'], ['pine', '松绿'], ['plum', '暮紫'], ['custom', '自选']
  ]);
  let clothImage = null, clothBusy = false, clothLoaded = false, clothRevision = 0;
  function getCloth() {
    try {
      const key = localStorage.getItem(CLOTH_KEY);
      if (key === 'custom' && clothLoaded && !clothImage) return 'default';
      if (cloths.has(key)) return key;
    } catch (e) {}
    return 'default';
  }
  function setCloth(key, dir = 0) {
    if (!cloths.has(key) || (key === 'custom' && !clothImage)) return false;
    try {
      localStorage.setItem(CLOTH_KEY, key);
      if (localStorage.getItem(CLOTH_KEY) !== key) return false;
    } catch (e) { return false; }
    clothRevision++;
    global.MoKa.table?.refreshCloth?.();
    syncCloth(key, dir);
    return true;
  }

  // 页面每次进入都会重建。异步读图和主题变化只刷新当前节点，不持有旧页面。
  const clothViews = new WeakMap();
  let clothThemeObserver;
  function watchClothTheme() {
    if (clothThemeObserver || !global.MutationObserver) return;
    clothThemeObserver = new global.MutationObserver(() => syncCloth(getCloth()));
    clothThemeObserver.observe(document.documentElement, {attributeFilter:['data-ui-theme']});
  }
  function syncCloth(key, dir = 0) {
    const root = document.getElementById('clothStudio');
    if (root) clothViews.get(root)?.(key, dir);
  }
  function mountCloth(root) {
    const keys = Array.from(cloths.keys());
    const gallery = root.querySelector('.cs-gallery');
    const sample = root.querySelector('.cs-sample');
    const row = root.querySelector('.cs-choices');
    const plain = root.querySelector('template');
    const tools = root.querySelector('#cloth-tools');
    const reduced = global.matchMedia?.('(prefers-reduced-motion: reduce)');
    let index = -1, sources = [];

    function choose(i, dir = Math.sign(i - index)) {
      const key = keys[i];
      if (key === 'custom') {
        if (clothBusy) return;
        if (!clothImage) return pickCloth();
      }
      if (key !== getCloth() && !setCloth(key, dir)) UI.toast('未能保存方形桌布，请稍后重试');
    }
    // 空的自选位只接受显式点选；滑动和键盘不会打开选图器。
    const available = () => clothImage && !clothBusy ? keys.length : keys.length - 1;
    function step(dir) {
      const count = available();
      choose(index >= count ? (dir > 0 ? 0 : count - 1) : (index + dir + count) % count, dir);
    }
    const buttons = keys.map((key, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-pick';
      b.dataset.key = key;
      b.innerHTML = '<span aria-hidden="true" class="cs-chip"></span><span>' + cloths.get(key) + '</span>';
      b.onclick = () => choose(i);
      row.append(b);
      return b;
    });
    const custom = buttons[keys.indexOf('custom')];
    root.querySelectorAll('.cs-arrow').forEach((b, i) => b.onclick = () => step(i ? 1 : -1));
    row.addEventListener('keydown', e => {
      switch (e.key) {
        case 'ArrowLeft': step(-1); break;
        case 'ArrowRight': step(1); break;
        case 'Home': choose(0); break;
        case 'End': choose(available() - 1); break;
        default: return;
      }
      e.preventDefault();
      buttons[index].focus({preventScroll:true});
    });

    function image(src) {
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.src = src;
      return img;
    }
    function renderCloth(key, dir) {
      const mode = document.documentElement.dataset.uiTheme === 'dark' ? 'night' : 'day';
      const next = keys.map(k => {
        if (k === 'default') return '';
        if (k === 'custom') return clothImage || '';
        return `assets/velvet/${mode}-${k}.webp`;
      });
      const i = key === 'custom' && !clothImage ? 0 : keys.indexOf(key);
      const changed = index !== i || next[i] !== sources[i];
      const animate = !!dir && index >= 0 && !reduced?.matches && !!sample.animate && !!sample.getAnimations;
      custom.disabled = clothBusy;
      custom.title = clothImage ? '自选桌布' : '添加自定义桌布';
      custom.setAttribute('aria-label', custom.title);
      tools.hidden = keys[i] !== 'custom' || clothBusy;
      buttons.forEach((b, j) => {
        b.setAttribute('aria-pressed', String(i === j));
        if (next[j] === sources[j]) return;
        const slot = b.firstElementChild;
        slot.className = 'cs-chip';
        if (keys[j] === 'default') slot.classList.add('cs-blank');
        if (keys[j] === 'custom') slot.classList.add(next[j] ? 'cs-photo' : 'cs-plus');
        slot.replaceChildren();
        if (next[j]) slot.append(image(next[j]));
      });
      sources = next;
      if (!changed) return;
      index = i;
      root.classList.toggle('cs-motion', animate);
      row.style.setProperty('--cs-current', i);
      sample.setAttribute('aria-label', cloths.get(keys[i]) + (i === 0 ? ' · 无桌布' : '桌布'));
      const prev = sample.lastElementChild;
      const plate = document.createElement('div');
      plate.className = 'cs-plate';
      if (sources[i]) plate.append(image(sources[i]));
      else {
        plate.classList.add('cs-plain');
        plate.append(plain.content.cloneNode(true));
      }
      if (!animate || !prev) {
        sample.replaceChildren(plate);
        return;
      }
      for (const p of [...sample.children]) {
        p.getAnimations().forEach(a => a.cancel());
        if (p !== prev) p.remove();
      }
      sample.append(plate);
      const rest = {opacity:1, transform:'none'};
      const exit = prev.animate([rest, {
        opacity:0, transform:`translateX(${-dir*14}px) rotate(${-dir*2}deg) scale(.96)`
      }], {duration:175, easing:'ease-out', fill:'forwards'});
      exit.onfinish = () => prev.remove();
      plate.animate([{
        opacity:0, transform:`translateX(${dir*26}px) rotateY(${dir*11}deg) rotate(${dir*2.5}deg) scale(.97)`
      }, rest], {duration:265, easing:'cubic-bezier(.2,.75,.24,1)'});
    }

    let drag = null, suppress = 0;
    gallery.addEventListener('pointerdown', e => {
      suppress = 0;
      drag = e.isPrimary && e.button === 0 ? {id:e.pointerId, x:e.clientX, y:e.clientY} : null;
    });
    gallery.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return;
      const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
      if (dy > 10 && dy > dx) drag = null;
      else if (dx > 10 && !gallery.hasPointerCapture?.(e.pointerId)) gallery.setPointerCapture?.(e.pointerId);
    });
    gallery.addEventListener('pointerup', e => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = null;
      if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy)*1.3) {
        suppress = performance.now() + 400;
        step(dx < 0 ? 1 : -1);
      }
    });
    function cancel(e) {
      // 子按钮将隐式捕获交给画廊时，旧节点也会冒泡一次 lostpointercapture。
      if (drag?.id === e.pointerId && !gallery.hasPointerCapture?.(e.pointerId)) drag = null;
    }
    gallery.addEventListener('pointercancel', cancel);
    gallery.addEventListener('lostpointercapture', cancel);
    gallery.addEventListener('click', e => {
      if (e.detail && performance.now() < suppress) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    clothViews.set(root, renderCloth);
    watchClothTheme();
  }
  // 默认和内置款启动不读图。异步读取完成时只同步当前选择。
  async function restoreCloth() {
    if (clothLoaded || clothBusy || !global.MoKa.velvet) return;
    clothBusy = true;
    try {
      const url = await global.MoKa.velvet.load();
      if (url) {
        if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(url)) throw new Error();
        const img = new Image();
        img.src = url;
        await img.decode();
        clothImage = url;
      }
    } catch (e) {
      UI.toast('自定义桌布读取失败，请重新选图');
    } finally {
      const selected = getCloth() === 'custom';
      clothLoaded = true;
      clothBusy = false;
      if (selected) global.MoKa.table?.refreshCloth?.();
      syncCloth(getCloth());
    }
  }
  function pickCloth() {
    if (clothBusy) return;
    const before = clothRevision;
    global.MoKa.imagecrop.open({ cloth: true, onDone: async function (canvas) {
      if (!canvas || clothBusy || before !== clothRevision) return;
      clothBusy = true;
      syncCloth(getCloth());
      try {
        clothImage = await global.MoKa.velvet.save(canvas);
        clothLoaded = true;
        if (before === clothRevision && !setCloth('custom')) UI.toast('已保存图片，未能切换桌布');
      } catch (e) {
        UI.toast('桌布保存失败，请检查存储空间');
      } finally {
        clothBusy = false;
        syncCloth(getCloth());
      }
    }});
  }
  async function removeCloth() {
    if (clothBusy || !await UI.confirmDialog({title:'移除自定义桌布？', sub:'不会删除相册中的原图。', okText:'移除'})) return;
    clothBusy = true;
    syncCloth(getCloth());
    try {
      await global.MoKa.velvet.clear();
      const selected = getCloth() === 'custom';
      clothImage = null;
      if (selected && !setCloth('default')) global.MoKa.table?.refreshCloth?.();
    } catch (e) { UI.toast('未能移除桌布，请稍后重试'); }
    finally { clothBusy = false; syncCloth(getCloth()); }
  }

  /* ---------------- 操作手势 ---------------- */
  const GESTURE_KEY = 'moka.gestures.v1';
  function classicGestures() {
    try { return localStorage.getItem(GESTURE_KEY) === 'classic'; }
    catch (e) { return false; }
  }

  /* ★ 2026-10-11：「图片清晰度」档位**整块下架**（用户：「运存完全能承受」「不降清晰度」）——
     裁剪输出统一 1080 宽（imagecrop.js 的 outWidth），不再让用户做这个技术选择。
     老的 localStorage 键 moka.imgQuality 留着不读也不写（无害）。 */

  /* ---------------- 工具 ---------------- */
  function esc(v) { return UI.esc(v); }
  function fmtKB(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }
  function dataBytes() {
    /* ★ 2026-09-23：改成**全量**统计 —— 以前只看 4 个键，图片兜底库（moka.img.ls.*，一张可到 1.5MB）
       完全没算进去，于是"数据占用"看着很小、实际已经贴着 5MB 上限，签文就可能写不进去。 */
    if (D.lsBytes) { try { return D.lsBytes(); } catch (e) {} }
    let n = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); n += ((localStorage.getItem(k) || '').length);
      }
    } catch (e) {}
    return n;
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    const page = document.getElementById('set-page');
    if (!page) return;
    const w = getCardW();
    const pr = getPileR();
    const io = global.MoKa.io || {};
    const tpl = io.exportTpl ? io.exportTpl() : '{name}_{date}-{time}';
    const decks = D.listDeckOverviews();
    const cards = decks.reduce(function (a, d) { return a + d.cardCount; }, 0);
    const imgMode = (D.imageStoreMode ? D.imageStoreMode() : 'idb');
    const imgTxt = (imgMode === 'idb') ? 'IndexedDB' : '内嵌（受限）';
    /* ★ 2026-10-15：占用只算**一次** —— dataBytes() 要全量遍历 localStorage 并累加字符串长度，
       原来第 208 行（显示）和第 212 行（判断要不要报警）各算了一遍，等于渲染一次设置页
       白走两遍全库（图片兜底库那个键单张就能到 1.5MB）。 */
    const bytes = dataBytes();
    const LG = global.MoKa.lots || null;
    const lotSt = (LG && LG.stats) ? LG.stats() : { packs: 0, lots: 0, snaps: 0 };

    const toks = [
      ['{name}', '牌组名'], ['{date}', '年月日'], ['{time}', '时分'],
      ['{sec}', '时分秒'], ['{ts}', '时间戳'], ['{n}', '张数']
    ].map(function (t) {
      return '<button type="button" class="chip-tok" data-tok="' + t[0] + '">' + t[0] + '<i>' + t[1] + '</i></button>';
    }).join('');

    page.innerHTML =
      '<div class="lib-head"><div class="lib-title">设置</div></div>' +
      '<div class="lib-scroll">' +

        '<div class="sec">' +
          '<div class="sec-h">占卜桌</div>' +
          '<div class="set-lb">牌面默认大小<span class="dim">宽 × 1.5 = 高</span></div>' +
          '<div class="stepper">' +
            '<button type="button" class="st-btn" id="cw-minus" aria-label="减小">−</button>' +
            '<input class="st-in" id="cw-val" type="number" inputmode="numeric" min="' + W_MIN + '" max="' + W_MAX + '" step="1" value="' + w + '">' +
            '<span class="st-unit">px</span>' +
            '<button type="button" class="st-btn" id="cw-plus" aria-label="增大">＋</button>' +
          '</div>' +
          '<input class="rng" id="cw-range" type="range" min="' + W_MIN + '" max="' + W_MAX + '" step="1" value="' + w + '">' +
          '<div class="cw-preview"><div class="cw-card" id="cw-card"><span>牌面</span></div></div>' +
          '<div class="set-hint" id="cw-size"></div>' +
          '<div class="set-hint">范围 ' + W_MIN + '–' + W_MAX + ' px，可拖动也可直接输入整数。<b>改完立刻生效</b>，桌面上已经发出的牌会一起变。</div>' +
          '<button type="button" class="btn btn-text" id="cw-reset">恢复默认（' + W_DEFAULT + '）</button>' +
        '</div>' +

        '<div class="sec">' +
          '<div class="sec-h" id="pr-label">牌堆圆角</div>' +
          '<div class="stepper">' +
            '<button type="button" class="st-btn" id="pr-minus" aria-label="减小牌堆圆角">−</button>' +
            '<input class="st-in" id="pr-val" aria-labelledby="pr-label" type="number" inputmode="numeric" min="' + PR_MIN + '" max="' + PR_MAX + '" step="1" value="' + pr + '">' +
            '<span class="st-unit">px</span>' +
            '<button type="button" class="st-btn" id="pr-plus" aria-label="增大牌堆圆角">＋</button>' +
          '</div>' +
          '<input class="rng" id="pr-range" aria-labelledby="pr-label" type="range" min="' + PR_MIN + '" max="' + PR_MAX + '" step="1" value="' + pr + '">' +
          '<div class="set-hint" id="pr-hint"></div>' +
          '<div class="set-hint"><b>0 = 直角</b>（方方正正那种），越大越圆。改完立刻生效，只影响占卜桌和周易底部的牌堆缩略图。</div>' +
          '<button type="button" class="btn btn-text" id="pr-reset">恢复默认（' + PR_DEFAULT + '）</button>' +
        '</div>' +

        `<div class="sec" id="cloth-section">
          <section id="clothStudio" aria-labelledby="csHeading">
            <div class="cs-head">
              <h3 class="sec-h" id="csHeading">方形桌布</h3>
              <span id="cloth-tools" hidden>
                <button type="button" id="cloth-replace">换图</button><button type="button" id="cloth-remove">移除</button>
              </span>
            </div>
            <div class="cs-gallery">
              <div class="cs-stage">
                <button type="button" class="cs-arrow" aria-label="上一款桌布">
                  <svg aria-hidden="true" viewBox="8 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 14 10l8 8"/></svg>
                </button>
                <div class="cs-sample" role="img" aria-live="polite" aria-atomic="true"></div>
                <button type="button" class="cs-arrow" aria-label="下一款桌布">
                  <svg aria-hidden="true" viewBox="8 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 14 10l8 8"/></svg>
                </button>
              </div>
              <div class="cs-choices" role="group" aria-labelledby="csHeading" aria-describedby="cloth-hint">
                <span class="cs-thread"></span>
                <span class="cs-marker" aria-hidden="true"><svg viewBox="0 0 27 7" fill="currentColor"><path d="M.5 3.5h9m8 0h9" stroke="currentColor" stroke-linecap="round"/><path d="m13.5 0 3.5 3.5L13.5 7 10 3.5z"/></svg></span>
              </div>
            </div>
            <template>
              <svg aria-hidden="true" viewBox="0 0 128 128" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.3">
                <g fill="var(--paper)"><rect x="19" y="36" width="44" height="66" rx="4" transform="rotate(-17 41 69)"/><rect x="65" y="36" width="44" height="66" rx="4" transform="rotate(17 87 69)"/></g>
                <path d="M34 92 19 43l13-4M94 92l15-49-13-4" stroke-width=".8"/><rect x="40" y="24" width="48" height="72" rx="4" fill="currentColor"/><rect x="44" y="28" width="40" height="64" rx="2" stroke="var(--paper)" stroke-width=".75"/>
                <g fill="var(--paper)" stroke="none"><path d="M69 46a14 14 0 1 0 8 21A13 13 0 0 1 69 46Z"/><path d="M72 48q1 7 6 8-5 1-6 8-1-7-6-8 5-1 6-8M64 31l2 5-2 5-2-5zM64 79l2 5-2 5-2-5z"/></g>
                <path fill="currentColor" stroke="none" d="M26 14Q27 23 33 24Q27 25 26 34Q25 25 19 24Q25 23 26 14M99 15l1.5 5L105 22l-4.5 1.5-1.5 6-1.5-6L93 22l4.5-2zM109 27l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>
              </svg>
            </template>
          </section>
          <div class="set-hint" id="cloth-hint">解锁后桌布放大，可平移和双指缩放。</div>
        </div>` +

        '<div class="sec">' +
          '<div class="sec-h" id="gesture-label">操作手势</div>' +
          '<div class="seg" id="set-gestures" role="group" aria-labelledby="gesture-label" aria-describedby="gesture-hint">' +
            '<button type="button" class="seg-btn" data-gesture="modern">新版手势</button>' +
            '<button type="button" class="seg-btn" data-gesture="classic">经典手势</button>' +
          '</div>' +
          '<div class="set-hint" id="gesture-hint" aria-live="polite"></div>' +
        '</div>' +

        '<div class="sec">' +
          '<div class="sec-h">导出文件命名</div>' +
          '<input class="input" id="tpl-in" spellcheck="false" maxlength="80" value="' + esc(tpl) + '" placeholder="' + esc('{name}_{date}-{time}') + '">' +
          '<div class="tok-row">' + toks + '</div>' +
          '<div class="set-hint">示例：<b id="tpl-prev"></b></div>' +
          '<div class="set-hint">点上面的标签会插到光标处。文件名里的 <code>\\ / : * ? " &lt; &gt; |</code> 与空格会自动换成下划线。</div>' +
          '<button type="button" class="btn btn-text" id="tpl-reset">恢复默认（{name}_{date}-{time}）</button>' +
        '</div>' +

        (LG ?
        '<div class="sec">' +
          '<div class="sec-h">神签</div>' +
          '<div class="kv"><span>签文包 / 签文</span><b>' + lotSt.packs + ' / ' + lotSt.lots + '</b></div>' +
          '<div class="kv"><span>可找回的快照</span><b>' + lotSt.snaps + ' 份</b></div>' +
          '<div class="kv"><span>内置签文包</span><b>' + (LG.builtinInfo ? LG.builtinInfo().text : '—') + '</b></div>' +
          '<div style="height:12px"></div>' +
          '<button type="button" class="btn btn-ghost btn-block" id="lg-restore">找回签文</button>' +
          '<div style="height:8px"></div>' +
          '<button type="button" class="btn btn-ghost btn-block" id="lg-restore-builtin">恢复内置签文包</button>' +
          '<div class="set-hint">每次改动签文（删签、删包、导入）之前，系统会自动留一份底，最多 10 份。' +
            '点「找回签文」挑一份恢复 —— <b>恢复会覆盖当前签文</b>，覆盖前又会再留一份，所以不会越找越少。</div>' +
        '</div>' : '') +

        '<div class="sec">' +
          '<div class="sec-h">关于</div>' +
          '<div class="kv"><span>版本</span><b><button type="button" class="ver-btn" id="ver-btn" title="检查更新">' + VERSION +
            '<i class="ver-dot" id="ver-dot" hidden aria-label="有新版本"></i></button></b></div>' +
          '<div class="kv"><span>构建</span><b>' + BUILD + '</b></div>' +
          '<div class="kv"><span>牌组 / 猫卡</span><b>' + decks.length + ' / ' + cards + '</b></div>' +
          '<div class="kv"><span>签文包 / 签文</span><b>' + lotSt.packs + ' / ' + lotSt.lots + '</b></div>' +
          '<div class="kv"><span>数据占用</span><b id="usage">' + fmtKB(bytes) + '</b></div>' +
          '<div class="kv"><span>图片存储</span><b>' + imgTxt + '</b></div>' +
          /* ★ 2026-11-13 授权核对：Tabler 只在署名里出现过，代码里没有任何 Tabler 图标
             （grep 全文只有这一行）—— 假署名，删掉。Lucide 确实在用（编辑器顶栏那套线条图标）。 */
          '<div class="kv"><span>符号素材</span><b>Lucide（ISC）</b></div>' +
          '<div class="kv"><span>3D 引擎</span><b>three.js（MIT）</b></div>' +
          /* ★ 2026-11-13 授权核对补：这两款也是真在用，之前漏了署名 ——
             JSZip（v3.10.1，MIT/GPLv3 双许可，这里按 MIT）→ io.js 的导出/导入 zip；
             Cropper.js（v1.6.2，MIT）→ imagecrop.js 的图片裁剪。 */
          '<div class="kv"><span>导出压缩</span><b>JSZip（MIT）</b></div>' +
          '<div class="kv"><span>图片裁剪</span><b>Cropper.js（MIT）</b></div>' +
          /* ★ 2026-10-15 两处修：
             ① 颜色写的是浅色主题那个 #c0392b —— 深色主题下面板是 #1b1f24，
                对比度只有 3.05:1（小字要 4.5:1），这条"存储快满了、签文会存不下"的
                救命告警几乎糊进背景。v3.css 早就把 --danger 按主题换过色
                （浅 #c0392b / 深 #e2685f），跟着它走即可。
             ② 正文里的 `**内嵌**` 是 Markdown 写法，HTML 里不会渲染 ——
                用户看到的是带星号的原样文字。改 <b>。 */
          (bytes > 4 * 1024 * 1024
            ? '<div class="set-hint" style="color:var(--danger)">⚠ 存储快满了（localStorage 上限约 5MB）：签文/牌组可能保存失败。' +
              '先导出备份，再删掉不用的牌组或图片。</div>'
            : '') +
          (imgMode === 'idb' ? '' :
            '<div class="set-hint">当前图片是<b>内嵌</b>在 localStorage 里的（清晰度优先、原图直存）：容量只有约 5MB，' +
            '图片特别多时可能存不下（会提示"保存失败：存储异常"）。' +
            '图片库正常时都会进 IndexedDB 的大容量存储，这里只在图片库不可用时的兜底。' +
            '建议定期导出牌组备份。</div>') +
        '</div>' +

        '<div style="height:28px"></div>' +
      '</div>';

    bind(page, w);
  }

  /* ---------------- 交互 ---------------- */
  function bind(page, w) {
    const $ = function (id) { return page.querySelector('#' + id); };
    const valEl = $('cw-val'), rangeEl = $('cw-range');
    const LG = global.MoKa.lots || null;      // 神签：可能还没加载（老版本缓存），要兜底


    function syncCardSize(size, toast) {
      const r = setCardW(size);
      valEl.value = r.w;
      rangeEl.value = r.w;
      $('cw-card').style.width = r.w + 'px';
      $('cw-card').style.height = Math.round(r.w * H_RATIO) + 'px';
      $('cw-size').textContent = '实际尺寸：' + r.w + ' × ' + Math.round(r.w * H_RATIO) + ' px'
        + (r.n ? '　（桌面已发出 ' + r.n + ' 张，已同步）' : '');
      if (toast) UI.toast('牌面大小：' + r.w + ' px');
    }

    ['cw-minus', 'cw-plus'].forEach(function (id) {
      $(id).addEventListener('click', function () {
        syncCardSize(clampW(parseFloat(valEl.value) + (id === 'cw-minus' ? -1 : 1)), true);
      });
    });
    // 输入框：输入过程中就跟着变（但要等有值且合法）
    valEl.addEventListener('input', function () {
      const v = parseFloat(valEl.value);
      if (isFinite(v) && v >= W_MIN && v <= W_MAX) syncCardSize(v, false);
    });
    valEl.addEventListener('change', function () { syncCardSize(valEl.value, true); });
    valEl.addEventListener('blur', function () { syncCardSize(valEl.value, false); });
    rangeEl.addEventListener('input', function () { syncCardSize(rangeEl.value, false); });
    rangeEl.addEventListener('change', function () { syncCardSize(rangeEl.value, true); });
    $('cw-reset').addEventListener('click', function () { syncCardSize(W_DEFAULT, true); });

    const prVal = $('pr-val'), prRange = $('pr-range');
    function showPileR(r) {
      prVal.value = prRange.value = r;
      $('pr-hint').textContent = r === 0 ? '现在是直角'
        : (r <= 4 ? '微微一点圆' : r <= 12 ? '常规圆角' : '圆得很明显') + '（' + r + 'px）';
    }
    function syncPileR(value, toast) {
      const r = clampPileR(value);
      applyPileR(r);
      showPileR(r);
      try { localStorage.setItem(PILE_R_KEY, String(r)); }
      catch (e) {
        if (toast) UI.toast('牌堆圆角已生效，但未能保存');
        return;
      }
      if (toast) UI.toast('牌堆圆角：' + (r === 0 ? '直角' : r + ' px'));
    }
    $('pr-minus').addEventListener('click', function () { syncPileR(prVal.valueAsNumber - 1, true); });
    $('pr-plus').addEventListener('click', function () { syncPileR(prVal.valueAsNumber + 1, true); });
    prVal.addEventListener('input', function () {
      const v = prVal.valueAsNumber;
      if (v >= PR_MIN && v <= PR_MAX) syncPileR(v, false);
    });
    prVal.addEventListener('change', function () { syncPileR(prVal.value, true); });
    prVal.addEventListener('blur', function () { syncPileR(prVal.value, false); });
    prRange.addEventListener('input', function () { syncPileR(prRange.value, false); });
    prRange.addEventListener('change', function () { syncPileR(prRange.value, true); });
    $('pr-reset').addEventListener('click', function () { syncPileR(PR_DEFAULT, true); });
    showPileR(prVal.valueAsNumber);

    mountCloth($('clothStudio'));
    $('cloth-replace').onclick = pickCloth;
    $('cloth-remove').onclick = removeCloth;
    restoreCloth();
    syncCloth(getCloth());

    // 以实际读回的手势为准，不让选中态与牌桌行为分离。
    const gestures = $('set-gestures').querySelectorAll('[data-gesture]');
    function syncGestures() {
      const classic = classicGestures();
      gestures.forEach(function (btn) {
        const selected = btn.dataset.gesture === (classic ? 'classic' : 'modern');
        btn.classList.toggle('is-sel', selected);
        btn.setAttribute('aria-pressed', String(selected));
      });
      $('gesture-hint').innerHTML = (classic
        ? '点牌背翻开，<b>点正面查看牌义</b>，双击撤回到原牌堆。'
        : '单击翻开或盖回，<b>双击查看牌义</b>。') +
        '<br>长按牌堆展开牌扇，长按占卜桌上的正面牌可转向。';
    }
    gestures.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const mode = btn.dataset.gesture;
        let saved = false;
        try {
          localStorage.setItem(GESTURE_KEY, mode);
          saved = localStorage.getItem(GESTURE_KEY) === mode;
        } catch (e) {}
        syncGestures();
        if (!saved) UI.toast('未能保存操作手势，请稍后重试');
      });
    });
    syncGestures();

    // 命名模板
    const tplIn = $('tpl-in');
    function syncPreview() {
      // ★ 必须先存模板、再算预览：buildFileName 是从 localStorage 读模板的，
      //   反过来写会导致预览永远慢一拍（显示上一次的模板结果）。
      try { localStorage.setItem('moka.exportTpl', tplIn.value); } catch (e) {}
      const f = (global.MoKa.io && global.MoKa.io.buildFileName)
        ? global.MoKa.io.buildFileName('星语 · 示例牌组', 12, 'zip')
        : '（预览不可用）';
      $('tpl-prev').textContent = f;
    }
    tplIn.addEventListener('input', syncPreview);
    tplIn.addEventListener('change', syncPreview);
    syncPreview();
    Array.prototype.forEach.call(page.querySelectorAll('.chip-tok'), function (b) {
      b.addEventListener('click', function () {
        const tok = b.dataset.tok;
        const s = tplIn.selectionStart == null ? tplIn.value.length : tplIn.selectionStart;
        const e = tplIn.selectionEnd == null ? s : tplIn.selectionEnd;
        tplIn.value = tplIn.value.slice(0, s) + tok + tplIn.value.slice(e);
        const pos = s + tok.length;
        try { tplIn.setSelectionRange(pos, pos); } catch (err) {}
        tplIn.focus();
        syncPreview();
      });
    });
    $('tpl-reset').addEventListener('click', function () {
      tplIn.value = '{name}_{date}-{time}';
      syncPreview();
      UI.toast('已恢复默认命名');
    });

    // 神签：找回（列表与恢复逻辑都在 lots.js，设置页只给入口）
    if (LG) {
      $('lg-restore').addEventListener('click', function () {
        LG.openRestore(function () { render(); });    // 恢复成功后刷新本页统计
      });
      const rb = $('lg-restore-builtin');
      if (rb) rb.addEventListener('click', function () {
        LG.restoreBuiltin();
        render();
      });
    }

    // 新版本红点：进入设置都重查一次（装完旧版再进来不会错过新推送）
    paintUpdate();
    checkUpdate();
    var verBtn = $('ver-btn');
    if (verBtn) verBtn.addEventListener('click', function () {
      if (!updateInfo) { UI.toast('正在检查更新…'); checkUpdate(); return; }
      if (!newerThanCurrent(updateInfo)) { UI.toast('已是最新版本'); return; }
      openUpdDialog();
    });
    // 进入设置时接回已有更新任务：下载中/已完成都会把弹窗带回来，进度继续显示
    updState = readUpdateStatus();
    const st0 = relevantStatus(updState);
    if (st0 && (isTransferState(st0) || st0.state === 'done')) openUpdDialog();

    // 初始化预览里的牌面尺寸
    syncCardSize(w, false);
  }

  /* ---------------- 对外 ---------------- */
  global.MoKa = global.MoKa || {};
  global.MoKa.settings = {
    init: function () {
      applyCardW(getCardW());
      applyPileR(getPileR());
      if (getCloth() === 'custom') restoreCloth();
    },
    render: render,
    getCardW: getCardW,
    setCardW: setCardW,
    getCloth: getCloth,
    clothImage: () => clothImage,
    setCloth: setCloth,
    classicGestures: classicGestures,
    BUILD: BUILD, VERSION: VERSION
  };
})(window);
