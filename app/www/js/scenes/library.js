/* ============================================================
 * 猫卡 · 牌库 (library.js)
 * ------------------------------------------------------------
 * 页面栈: home(牌组列表) → deck(某牌组的猫卡列表) → card(编辑一张猫卡)
 * 猫卡字段: 卡名 / 关键词(可开关上牌面) / 简洁(不上牌面) / 牌义「说明」
 * 卡面样式: 卡名与关键词的位置(上中下)+文字背景色/透明度(每卡独立); 牌背以牌组为单位
 *          (image 字段已预留, 供后续"上传图片"功能使用)
 * ============================================================ */
(function (global) {
  'use strict';
  const D = global.MoKa.data;
  const UI = global.MoKa.ui;

  const pages = {};
  let shopDeckId = null;
  let currentDeckId = null;   // deck 页正在查看的牌组
  let editingCardId = null;   // card 页正在编辑的猫卡 (null=新建)

  function init() {
    pages.home = document.getElementById('lib-home');
    pages.deck = document.getElementById('lib-deck');
    pages.editor = document.getElementById('lib-editor');
    pages.back = document.getElementById('lib-back');

    // 仅勾选上桌不改变牌盒内容；由下方更新勾选和计数，不重建整页。
    D.subscribe(function () {
      if (changingSelection) return;
      if (pages.home.classList.contains('is-active')) renderHome();
      else if (pages.deck.classList.contains('is-active') && currentDeckId) renderDeckList();
      else if (pages.editor.classList.contains('is-active') && currentDeckId) { /* 编辑态由草稿持有, 不整体刷新 */ }
    });
    renderHome();
  }

  /* ---------- 页面栈导航 ---------- */
  function go(name) {
    if (name !== 'back' && backDraft) { backDraft = null; pages.back.textContent = ''; }
    /* 离开编辑页：收掉它的观察器/定时器，并把底栏交还给普通牌库页。
       编辑页自己占满整屏所以隐藏底栏；以前只在进编辑页时隐藏、没有任何出口恢复，
       保存/删除/返回后底栏会永久消失，直到切一次别的场景。 */
    if (pages.editor && pages.editor.classList.contains('is-active') && name !== 'editor' &&
        global.MoKa.editor && global.MoKa.editor.leave) global.MoKa.editor.leave();
    Object.keys(pages).forEach(function (k) {
      pages[k].classList.toggle('is-active', k === name);
    });
    setTabbar(name !== 'editor');
  }
  /* 系统返回键：编辑页 → 牌组页 → 首页；已在首页返回 false（交给 app 回占卜桌） */
  function back() {
    if (hideManual()) return true;   // 说明弹层开着 → 返回键先关它（不是关整个牌库）
    if (pages.editor.classList.contains('is-active') && global.MoKa.editor) { global.MoKa.editor.back(); return true; }
    if (pages.back.classList.contains('is-active')) { leaveBackGuarded(); return true; }   // 回它进来的地方（有改动先问）
    if (pages.deck.classList.contains('is-active')) { leaveDeck(); return true; }
    return false;
  }
  function leaveDeck() {
    const fromShop = shopDeckId && shopDeckId === currentDeckId;
    goHome();
    if (fromShop) global.MoKa.app.gotoScene('shop');
  }
  function goHome() { shopDeckId = null; currentDeckId = null; go('home'); renderHome(); }
  function goDeck(deckId) { currentDeckId = deckId; go('deck'); renderDeckList(); }
  /* ★ 2026-10-11「鲸造」重构：编辑猫卡整页移交给 scenes/editor.js（单屏编辑器）。
     这里只做转发，牌组页点卡 / 添加猫卡都走这个入口。 */
  function goCard(deckId, cardId) {
    currentDeckId = deckId;
    if (global.MoKa.editor) global.MoKa.editor.open(deckId, cardId);
    else goDeck(deckId);
  }
  /* ★ 2026-09-18 修：牌背设定页有**两个入口** ——
       ① 首页「我的牌组」每张牌盒上的「设定」
       ② 牌组页头里的「设定」
     原来它的「返回」和「保存设定」都写死 goDeck()，于是从首页进去、保存完却掉到牌组页
     （用户报的"设定→保存→竟然返回点击管理之后的那个界面"）。
     现在记下来路，原路返回。系统返回键也走同一个出口。 */
  let backFrom = 'deck';                       // 'home' | 'deck' | 'canvas'
  function goBack(deckId, from) {
    currentDeckId = deckId;
    backFrom = (from === 'home') ? 'home' : (from === 'canvas' ? 'canvas' : 'deck');
    go('back');
    renderBackEditor();
  }
  /* ★★ 2026-10-15：「牌背设定页」原来**没有未保存保护** ——
     这一页的改动只存在 backDraft 里，只有点「保存牌背」才写回数据层；
     而「‹ 返回」和系统返回键都直接走 leaveBack()，一句都不问。
     于是：牌库 → 牌背 → 选择图片 → 裁剪完成（大预览都换新图、主色也取好了）→ 点返回
     → 直接离开，牌背还是旧的，下次进来只能重选重裁重摆。同 App 的编辑页是有
     dirty 确认的（editor.back()），同一件事两套规矩。
     注：同页「缩略牌背」却是一点就写盘生效的，更容易让人以为整页都即时生效。 */
  // 老牌组两面可分别设置。只要一面启用，就按桌上已有的立体效果预览；保存时才统一两面。
  function deckEdge(deck) {
    return deck.backEdge !== false || deck.faceEdge !== false;
  }
  function backIsDirty() {
    const d = D.findDeck(currentDeckId);
    if (!d || !backDraft) return false;
    // 首次进入会自动补取牌背色；取样缓存不是用户改动。
    const paper = D.normalizePaper(backDraft.paper), saved = D.normalizePaper(d.paper);
    delete paper.sample;
    delete saved.sample;
    return (backDraft.image || null) !== (d.backImage || null)
        || (backDraft.template || null) !== (d.backTemplate || null)
        || backDraft.color !== (d.backColor || '#8a7a3a')
        || backDraft.edge !== deckEdge(d)
        || JSON.stringify(paper) !== JSON.stringify(saved)
        || !!backDraft.useRev !== !!d.useRev
        || !!backDraft.hiRes !== !!d.hiRes;
  }
  /* 「‹ 返回」和系统返回键都走这里：有没保存的改动先问一句（「保存牌背」不经过它）。 */
  function leaveBackGuarded() {
    if (!backIsDirty()) { leaveBack(); return true; }
    UI.confirmDialog({
      icon: '⚠', title: '牌背还没保存',
      sub: '图片、立体效果或正逆位的修改还没保存。',
      okText: '不保存', cancelText: '留下'
    }).then(function (ok) { if (ok) leaveBack(); });
    return true;
  }
  function leaveBack() {                       // 「返回」/「保存」/ 系统返回键 共用
    if (backFrom === 'home') { goHome(); return; }
    if (backFrom === 'canvas') {              // 从编辑页进来的，原路回编辑页（草稿还在）
      if (global.MoKa.editor) global.MoKa.editor.resume();
      else goDeck(currentDeckId);
      return;
    }
    goDeck(currentDeckId);
  }

  /* ============================================================
   * home: 牌组列表
   * ============================================================ */
  let changingSelection = false;
  function renderHome() {
    const decks = D.listDeckOverviews();
    const selected = new Set(D.tableDecks().map(d => d.id));
    const tick = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>';
    let html = '';
    if (!decks.length) {
      html = '<div style="text-align:center;padding:60px 20px;color:var(--ink-3)">' +
             '<div style="font-size:44px;margin-bottom:12px">🂡</div>' +
             '还没有牌组，点右上角「新建」开始吧' +
             '</div>';
    } else {
      html = decks.map(function (deck) {
        // 牌盒缩略背(默认蓝背 / 有 backImage 用图)
        // ★ 走 UI.backThumbStyle()：它认设置页那个「缩略牌背」开关（默认/个性图片）
        const backStyle = UI.backThumbStyle(deck);
        const on = selected.has(deck.id);
        return '<div class="deck-box' + (on ? '' : ' is-off') + '">' +
          '<div class="deck-box-back' + (UI.backThumbHasImg(deck) ? ' has-img' : '') +
              (UI.backThumbHasTpl(deck) ? ' has-tpl' : '') + '" style="' + backStyle + '">' +
            UI.backThumbInner(deck, 'dbb-tpl', 'dbb-mark') +
            (deck.backEdge ? UI.paperHTML(deck.paper, true) : '') +
          '</div>' +
          '<div class="deck-box-main">' +
            '<div class="deck-box-top">' +
              '<div class="deck-box-name">' + UI.esc(deck.name) + '</div>' +
              '<button type="button" class="deck-check' + (on ? ' is-on' : '') + '" data-check="' + UI.esc(deck.id) + '"' +
                ' role="checkbox" aria-checked="' + (on ? 'true' : 'false') + '" title="勾上才会出现在占卜桌" aria-label="上占卜桌">' +
                (on ? tick : '') + '</button>' +
            '</div>' +
            '<div class="deck-box-meta">' + deck.cardCount + ' 张猫卡</div>' +
            '<div class="deck-box-actions">' +
              '<button type="button" class="btn btn-soft btn-deck-back" data-id="' + UI.esc(deck.id) + '">牌背</button>' +
              '<button type="button" class="btn btn-soft btn-edit" data-id="' + UI.esc(deck.id) + '">管理</button>' +
              '<button type="button" class="btn btn-soft btn-clone" data-id="' + UI.esc(deck.id) + '">克隆</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    // 头部：已选计数 + 全选/全不选
    const total = decks.length;
    const picked = selected.size;
    pages.home.innerHTML =
      '<div class="lib-head">' +
        '<div class="lib-title">我的牌组<span class="lib-sub" id="on-table-count">' +
          picked + '/' + total + ' 上桌</span></div>' +
        '<button type="button" class="btn-mini" id="btn-check-all">' + (picked === total && total ? '全不选' : '全选') + '</button>' +
        '<button type="button" class="btn-mini" id="btn-new-deck">＋ 新建</button>' +
      '</div>' +
      '<div class="lib-scroll">' + html + '</div>';

    pages.home.querySelector('#btn-new-deck').addEventListener('click', onCreateDeck);
    // 勾选「上占卜桌」：只切换状态，点别处照旧进牌组页
    pages.home.querySelectorAll('[data-check]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const id = btn.dataset.check;
        changingSelection = true;
        try { updateTick(btn, D.setOnTable(id, !D.isOnTable(id))); }
        finally { changingSelection = false; }
        refreshOnTableHead();
      });
    });
    const allBtn = pages.home.querySelector('#btn-check-all');
    if (allBtn) allBtn.addEventListener('click', function () {
      const allOn = D.tableDecks().length === decks.length && decks.length > 0;
      changingSelection = true;
      try { D.setAllOnTable(!allOn); }
      finally { changingSelection = false; }
      pages.home.querySelectorAll('[data-check]').forEach(btn => updateTick(btn, !allOn));
      refreshOnTableHead();
    });
    function updateTick(btn, now) {
      btn.classList.toggle('is-on', now);
      btn.setAttribute('aria-checked', String(now));
      btn.innerHTML = now ? tick : '';
      btn.closest('.deck-box').classList.toggle('is-off', !now);
    }
    // 点牌组盒子本体（牌背缩略图/名字那块"牌面"）也进牌组页：以前只有里面那三个小按钮能点，
    // 点盒子本身完全没反应（真机上传来的"点击牌面没反应"）。
    // 点在小按钮上时不抢（那是 设定/管理/克隆 各自的活）。
    function refreshOnTableHead() {
      const el = pages.home.querySelector('#on-table-count');
      if (!el) return;
      const t = decks.length, p = D.tableDecks().length;
      el.textContent = p + '/' + t + ' 上桌';
      const b = pages.home.querySelector('#btn-check-all');
      if (b) b.textContent = (p === t && t) ? '全不选' : '全选';
    }
    /* ★ 2026-10-15：牌组的 id 先取一次 —— 原来 `D.listDecks()[i]` 写在 forEach 回调里，
       而 listDecks() 每次都是**整份牌组数组的 JSON 深拷贝**（data.js: clone = JSON.parse(JSON.stringify)），
       运行时每张卡的 image 又是完整 base64 dataURL：N 副牌组就白拷 N 遍全库，
       再叠上 renderHome/refreshOnTableHead 里另外那两三次，勾一下"上占卜桌"要拷 3 遍以上，
       牌一多就掉帧。这里只按顺序取 id 数组，语义与原来完全一致。 */
    const homeIds = decks.map(function (d) { return d.id; });
    pages.home.querySelectorAll('.deck-box').forEach(function (box, i) {
      const id = homeIds[i];
      if (!id) return;
      box.addEventListener('click', function (e) {
        if (e.target.closest && (e.target.closest('.deck-box-actions') || e.target.closest('.deck-check'))) return;
        goDeck(id);
      });
    });
    pages.home.querySelectorAll('.btn-deck-back').forEach(function (b) {
      b.addEventListener('click', function () { goBack(b.dataset.id, 'home'); });
    });
    pages.home.querySelectorAll('.btn-edit').forEach(function (b) {
      b.addEventListener('click', function () { goDeck(b.dataset.id); });
    });
    pages.home.querySelectorAll('.btn-clone').forEach(function (b) {
      b.addEventListener('click', function () {
        const deck = D.cloneDeck(b.dataset.id);
        if (deck) UI.toast('已克隆：' + deck.name);
      });
    });
  }

  async function onCreateDeck() {
    const name = await UI.promptDialog({
      title: '新建牌组', placeholder: '给牌组起个名字', okText: '创建',
      // ★ 2026-12-03：新建弹窗里并列一个「导入」—— 导入本来只有牌组页里那条
      //   「追加到当前牌组」，想直接开一副新牌组只能先建空的再导。
      extraText: '导入', extraValue: '\u0000import'
    });
    if (name == null) return;
    if (name === '\u0000import') {
      // 不带目标牌组 = 文件里的牌组原样新建一副（牌背 / 纸边 / 牌义都跟着走）
      if (global.MoKa.io) global.MoKa.io.importTo(null);
      return;
    }
    if (!name) { UI.toast('名字不能为空'); return; }
    const deck = D.createDeck(name);
    goDeck(deck.id);
  }

  /* ============================================================
   * deck: 某个牌组的猫卡列表
   * ============================================================ */
  /* ============================================================
     牌组页：牌面缩略网格 + 长按拖动排序（2026-09-18，用户选 B+G）
     ------------------------------------------------------------
     B：白瓷砖 → **1:1.45 的牌面比例**小牌（顶上一道卡色条 + 名字 + symbol + 关键词）。
        原来白底里再套一层白卡，两层白框挤在一起，一堵"名字墙"；现在一眼是"一副牌"。
     G：长按 360ms 抬起 → 拖动换位（虚线槽位占位）→ 松手写回牌库顺序（D.moveCard）。
     ★ 几何全靠 getBoundingClientRect 现取；量不到就**只抬起、不重排** —— 宁可不动也别乱动。
     ============================================================ */
  const REORDER_HOLD = 360;          // 长按多久算"要拖动"（ms）
  const REORDER_SLOP = 10;           // 提前动了这么多 = 用户在滚列表，放弃长按
  let deckLastDragAt = 0;            // 刚拖完的时间戳：用来吃掉尾随的那次 click

  function deckCardHTML(card, i) {
    // ★ 2026-09-21（用户选的方案 B）：牌盒＝**缩小的牌面**，调的就是占卜桌那张牌同一个渲染器
    //   UI.faceHTML(card)。以前这里另拼一套小布局（色条/名字/徽记/关键词各写一遍），于是每加一种
    //   图案都得在这套里再补一行 —— 牌背、自定义牌面图、层级条都是这么补出来的，还漏过。
    //   现在牌面里设计的东西一律自动出现。尺寸由外层 .deck-grid 上的 --card-w 控制（见 renderDeckList）。
    /* ★ 2026-11-29：立体牌面只剩牌组级开关 → 缩略图也按 deck.faceEdge 画，
       否则牌背设定页关了纸边，牌组页的小牌还留着白框。 */
    const dk = D.findDeck(currentDeckId);
    return '<div class="grid-tile deck-card dc-face-tile" data-id="' + UI.esc(card.id) + '">' +
      '<div class="dc-facebox"><div class="tcard-inner">' +
        UI.faceHTML(card, { edge: !dk || dk.faceEdge !== false, deck: dk }) + '</div></div>' +
      '<span class="dc-no">' + (i + 1) + '</span>' +
    '</div>';
  }

  function rectOf(el) {
    const r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }
  // 落点索引 = "离手指最近的那一格"（纯函数，方便自跑测试直接喂坐标）
  function dropIndexFromRects(rs, x, y) {
    let best = 0, bd = Infinity;
    rs.forEach(function (r, i) {
      const cx = (r.l + r.r) / 2, cy = (r.t + r.b) / 2;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function bindDeckReorder(grid, deck) {
    const tiles = Array.prototype.slice.call(grid.querySelectorAll('.deck-card'));
    if (tiles.length < 2) return;                       // 一两张就别折腾了

    let drag = null;          // { el, slot, sx, sy, noGeo, id }

    function stopDrag(commit) {
      if (!drag) return;
      const d = drag; drag = null;
      deckLastDragAt = Date.now();
      if (d.scrollBlock) {
        document.removeEventListener('touchmove', d.scrollBlock, { passive: false });
        d.scrollBlock = null;
      }
      d.el.classList.remove('is-lift', 'no-anim');
      // ★ 只清我加的那几个属性，别用 cssText='' —— 会把行内的 --ck（卡色）一起抹掉
      ['position', 'left', 'top', 'width', 'height', 'transform'].forEach(function (k) { d.el.style[k] = ''; });
      let to = -1;
      if (commit && !d.noGeo && d.slot.parentNode) {
        // 槽位前面有多少张"别的牌"，就是新位置
        to = 0;
        for (let i = 0; i < grid.children.length; i++) {
          const ch = grid.children[i];
          if (ch === d.slot) break;
          if (ch !== d.el && ch.classList && ch.classList.contains('deck-card')) to++;
        }
      }
      if (d.slot.parentNode) d.slot.parentNode.removeChild(d.slot);
      if (to >= 0) {
        const moved = D.moveCard(deck.id, d.id, to);    // 写回数据 → 订阅会重渲这一页
        if (moved) UI.toast('顺序已保存');
      } else {
        renderDeckList();                               // 没提交/量不到：重渲回原样
      }
    }

    tiles.forEach(function (el) {
      el.addEventListener('pointerdown', function (e) {
        if (drag) return;
        const sx = e.clientX, sy = e.clientY;
        let hold = setTimeout(function () {
          hold = null;
          lift(el, sx, sy);
        }, REORDER_HOLD);
        const bail = function (ev) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > REORDER_SLOP) quit();
        };
        const quit = function () {
          if (hold) { clearTimeout(hold); hold = null; }
          el.removeEventListener('pointermove', bail);
          el.removeEventListener('pointerup', quit);
          el.removeEventListener('pointercancel', quit);
        };
        el.addEventListener('pointermove', bail);
        el.addEventListener('pointerup', quit);
        el.addEventListener('pointercancel', quit);
      });
    });

    function lift(el, sx, sy) {
      const r = rectOf(el);
      const noGeo = !r.w;                               // 无头/异常环境量不到尺寸
      const slot = document.createElement('div');
      slot.className = 'deck-slot';
      if (!noGeo) { slot.style.width = r.w + 'px'; slot.style.height = r.h + 'px'; }
      grid.insertBefore(slot, el);

      drag = { el: el, slot: slot, sx: sx, sy: sy, noGeo: noGeo, id: el.dataset.id, scrollBlock: null };
      el.classList.add('is-lift', 'no-anim');
      if (!noGeo) {
        el.style.position = 'fixed';
        el.style.left = r.l + 'px';
        el.style.top = r.t + 'px';
        el.style.width = r.w + 'px';
        el.style.height = r.h + 'px';
      }
      // 拖动期间按住滚动：WebView 里 touchmove 不拦掉的话，手指一动列表就跟着滚
      drag.scrollBlock = function (ev) { ev.preventDefault(); };
      document.addEventListener('touchmove', drag.scrollBlock, { passive: false });

      const others = tiles.filter(t => t !== el);
      let pending = null, frame = 0, rs = null;
      const invalidate = () => { rs = null; };
      window.addEventListener('resize', invalidate);
      document.addEventListener('scroll', invalidate, true);
      const move = function () {
        frame = 0;
        const ev = pending;
        pending = null;
        if (!drag) return;
        const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
        if (!drag.noGeo && !rs) rs = others.map(rectOf);
        drag.el.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
        if (drag.noGeo) return;
        const k = dropIndexFromRects(rs, ev.clientX, ev.clientY);
        const target = others[k], tr = rs[k];
        if (!target || !tr) return;
        const after = ev.clientX > (tr.l + tr.r) / 2;
        const next = after ? target.nextSibling : target;
        if (next === slot || slot.nextSibling === next) return;
        grid.insertBefore(slot, next);
        invalidate();
      };
      const onMove = function (ev) {
        pending = ev;
        if (!frame) frame = requestAnimationFrame(move);
      };
      const onUp = function () { end(true); };
      const onCancel = function () { end(false); };
      function end(commit) {
        window.removeEventListener('resize', invalidate);
        document.removeEventListener('scroll', invalidate, true);
        if (frame) cancelAnimationFrame(frame);
        if (commit && pending) move();
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        stopDrag(commit);
      }
      drag.end = end;
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    }
  }

  /* ★ 牌组「使用说明」弹层（2026-10-06）——
     完全通用：谁有 deck.manual 就显示谁，本文件里没有写死任何一副牌的名字。
     数据来源 = decks/<key>/deck.json 的 manual 字段（经 tools/内置牌组.py 生成进注册表）。 */
  /* 说明书从**注册表实时取**（不写进 deck 对象、也就不落盘）——
     理由：它是"这副内置牌"的说明，不该占用户的 localStorage；
     克隆/导入出来的牌组没有 builtinKey，自然就没有说明书，正合语义。 */
  function deckManual(deck) {
    if (!deck) return null;
    if (deck.manual) return deck.manual;          // 商店 / 导入牌组自带说明
    if (!deck.builtinKey) return null;
    const B = global.MoKaBuiltinDecks || [];
    for (let i = 0; i < B.length; i++) {
      if (B[i] && B[i].key === deck.builtinKey) return B[i].manual || null;
    }
    return null;
  }
  function renderSpread(layouts) {
    let h = '';
    (layouts || []).forEach(function (L) {
      const slots = L.slots || [];
      h += '<div class="spread-row">' +
        (L.name ? '<div class="spread-name">' + UI.esc(L.name) + '</div>' : '') +
        '<div class="spread ' + (L.shape === 'diamond' ? 'is-diamond' : 'is-row') + '">' +
        slots.map(function (x) { return '<div class="spread-slot">' + UI.esc(x) + '</div>'; }).join('') +
        '</div></div>';
    });
    return h;
  }
  /* 说明正文的**轻标记**（按行套样式，省得靠全角空格对齐）：
       `#` 小标题 · `-` 说明项 · `>` 批注 · 空行 = 段间隔 · 其余 = 正文 */
  function renderManualBody(body) {
    const lines = String(body || '').split('\n');
    let h = '';
    lines.forEach(function (ln) {
      const t = ln.trim();
      if (!t) { h += '<div class="ml-gap"></div>'; return; }
      const c = t.charAt(0), rest = t.slice(1).trim();
      if (c === '#') h += '<div class="ml-h">' + UI.esc(rest) + '</div>';
      else if (c === '-') h += '<div class="ml-i">' + UI.esc(rest) + '</div>';
      else if (c === '>') h += '<div class="ml-note">' + UI.esc(rest) + '</div>';
      else h += '<div class="ml-p">' + UI.esc(t) + '</div>';
    });
    return h;
  }
  function showManual(deck) {
    const mn = deckManual(deck);
    if (!mn) return false;
    let el = document.getElementById('manual-layer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'manual-layer';
      el.className = 'manual-layer';
      document.body.appendChild(el);
      el.addEventListener('pointerdown', function (e) { if (e.target === el) hideManual(); });
    }
    let body = '';
    (mn.sections || []).forEach(function (sec) {
      body += '<div class="manual-sec">';
      if (sec.title) body += '<div class="manual-sec-h">' + UI.esc(sec.title) + '</div>';
      if (sec.kind === 'spread' && Array.isArray(sec.layouts)) body += renderSpread(sec.layouts);
      if (sec.body) body += '<div class="manual-sec-b">' + renderManualBody(sec.body) + '</div>';
      body += '</div>';
    });
    el.innerHTML =
      '<div class="manual-panel">' +
        '<div class="manual-head">' +
          '<div class="manual-title">' + UI.esc(mn.title || (deck.name + ' · 说明')) + '</div>' +
        '</div>' +
        '<div class="manual-scroll">' + body + '</div>' +
        '<div class="manual-foot">' +
          '<button type="button" class="btn btn-ghost btn-block" id="btn-manual-close">收起</button>' +
        '</div>' +
      '</div>';
    el.classList.add('is-on');
    const cb = el.querySelector('#btn-manual-close');
    if (cb) cb.addEventListener('click', hideManual);
    return true;
  }
  function hideManual() {
    const el = document.getElementById('manual-layer');
    if (!el || !el.classList.contains('is-on')) return false;   // 没开着 → 别吃返回键
    el.classList.remove('is-on');
    return true;
  }

  function actionIcon(path) {
    return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
  }
  function renderDeckList() {
    const deck = D.findDeck(currentDeckId);
    if (!deck) { goHome(); return; }
    let html =
      '<div class="lib-head">' +
        '<button type="button" class="btn-mini" id="btn-back-home">‹ 返回</button>' +
        '<div class="lib-title">' + UI.esc(deck.name) + '</div>' +
        (deckManual(deck) ? '<button type="button" class="btn-mini" id="btn-deck-manual">说明</button>' : '') +
        '<button type="button" class="btn-mini" id="btn-deck-settings">牌背</button>' +
        '<button type="button" class="btn-mini" id="btn-rename-deck">改名</button>' +
      '</div>';

    const addTile = '<button type="button" class="grid-tile grid-add-tile deck-add" id="btn-add-card">' +
      actionIcon('M12 5v14M5 12h14') + (deck.cards.length ? '添加猫卡' : '添加第一张猫卡') + '</button>';
    let grid;
    if (!deck.cards.length) {
      grid = '<div style="text-align:center;padding:30px 20px 18px;color:var(--ink-3)">' +
             '<div style="font-size:38px;margin-bottom:10px">🂮</div>' +
             '这个牌组还没有猫卡' +
             '</div>' +
             '<div class="card-grid deck-grid">' + addTile + '</div>';
    } else {
      grid = '<div class="deck-hint">' + deck.cards.length + ' 张 · 长按可拖动排序</div>' +
        '<div class="card-grid deck-grid">' +
          deck.cards.map(deckCardHTML).join('') + addTile +
        '</div>';
    }

    html += '<div class="lib-scroll">' + grid +
      '<div class="deck-actions" role="group" aria-label="牌组管理">' +
        '<button type="button" id="btn-deck-import">' + actionIcon('M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 3v12m-5-5 5 5 5-5') + '导入</button>' +
        '<button type="button" id="btn-deck-export">' + actionIcon('M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 15V3M7 8l5-5 5 5') + '导出</button>' +
        '<button type="button" id="btn-del-deck" aria-label="删除整个牌组">' + actionIcon('M3 6h18M9 6V3h6v3M5.5 6l1 13a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7') + '删除牌组</button>' +
      '</div>' +
      '</div>';

    // 整页重渲染
    pages.deck.innerHTML = html;

    pages.deck.querySelector('#btn-back-home').addEventListener('click', leaveDeck);
    pages.deck.querySelector('#btn-rename-deck').addEventListener('click', onRenameDeck);
    pages.deck.querySelector('#btn-deck-settings').addEventListener('click', function () { goBack(currentDeckId, 'deck'); });
    const mnBtn = pages.deck.querySelector('#btn-deck-manual');
    if (mnBtn) mnBtn.addEventListener('click', function () { showManual(deck); });
    const exd = pages.deck.querySelector('#btn-deck-export');
    if (exd) exd.addEventListener('click', function () { if (global.MoKa.io) global.MoKa.io.exportDeck(currentDeckId); });
    const imd = pages.deck.querySelector('#btn-deck-import');
    if (imd) imd.addEventListener('click', function () { if (global.MoKa.io) global.MoKa.io.importTo(currentDeckId); });
    const addBtn = pages.deck.querySelector('#btn-add-card');
    if (addBtn) addBtn.addEventListener('click', function () { goCard(currentDeckId, null); });
    const gridEl = pages.deck.querySelector('.deck-grid');
    if (gridEl) {
      // 牌面的尺寸全都按 --card-w 算，所以这里量一次第一个格子的宽度，设给整栏。
      // ★ jsdom / 隐藏时量不到（getBoundingClientRect 全 0）→ 兜底 104px，别写死成 0。
      const first = gridEl.querySelector('.dc-face-tile');
      const measured = first ? Math.round(first.getBoundingClientRect().width) : 0;
      const w = measured > 40 ? measured : 104;
      gridEl.style.setProperty('--card-w', w + 'px');
      gridEl.style.setProperty('--card-h', Math.round(w * 1.45) + 'px');
      bindDeckReorder(gridEl, deck);
    }
    pages.deck.querySelectorAll('.grid-tile[data-id]').forEach(function (t) {
      t.addEventListener('click', function () {
        // 刚长按拖过一次就别顺手把编辑页打开了（长按完松手也会补一次 click）
        if (Date.now() - deckLastDragAt < 450) return;
        goCard(currentDeckId, t.dataset.id);
      });
    });
    pages.deck.querySelector('#btn-del-deck').addEventListener('click', onDeleteDeck);
  }

  async function onRenameDeck() {
    const deck = D.findDeck(currentDeckId);
    const name = await UI.promptDialog({ title: '重命名牌组', value: deck.name, okText: '保存' });
    if (name == null) return;
    if (!name) { UI.toast('名字不能为空'); return; }
    D.renameDeck(currentDeckId, name);
    renderDeckList(); // 订阅也会触发, 这里避免双刷也 OK
  }

  async function onDeleteDeck() {
    const deck = D.findDeck(currentDeckId);
    const ok = await UI.confirmDialog({
      icon: '✕',
      title: '删除牌组？',
      sub: '「' + deck.name + '」及其 ' + deck.cards.length + ' 张猫卡都会被删除，无法恢复。',
      okText: '删除',
      cancelText: '再想想'
    });
    if (!ok) return;
    D.deleteDeck(currentDeckId);
    // ★ 立刻同步占卜桌的牌堆栏：不然刚删掉的牌组会以"幽灵牌堆"的样子留在牌堆栏里，
    //   点它只会提示「抽完了」。以前是靠切回占卜桌时 openTable→syncPiles 兜的，
    //   这里主动补一次，别依赖"用户一定会切场景"。
    if (global.MoKa.table && global.MoKa.table.syncPiles) global.MoKa.table.syncPiles();
    goHome();
  }

  /* ============================================================
   * back: 编辑牌背和立体效果
   * ============================================================ */
  // 牌背图片（包含内置图）和立体效果是两个互不覆盖的属性。
  let backDraft = null;
  const finishes = [['classic','哑光'],['game','镭射'],['crystal','玻璃']];
  const modes = [['natural','材质色'],['auto','随牌背'],['custom','自选色']];
  const edgeSwatches = [['瓷白','#f4f1eb'],['银灰','#b1b3b6'],['香槟金','#d4b885'],['玫瑰金','#bd8e80'],['松绿','#40645d'],['墨黑','#302f33']];
  function edgeSlider(key, label) {
    const id = 'bk-' + key;
    return '<div class="ed-row bk-slider"><label class="ed-lb" for="' + id + '">' + label + '</label>' +
      '<input id="' + id + '" type="range" min="0" max="100"><output class="ed-vv" for="' + id + '"></output></div>';
  }
  // 横拖只改变视角，不写入牌组。纵向滚动交给浏览器，松手回到桌上的观感。
  function bindTilt(stage) {
    let pointer = null, start;
    function reset(e) {
      if (pointer !== e.pointerId) return;
      pointer = null;
      stage.classList.remove('is-tilting');
      UI.resetLight(stage);
    }
    stage.onpointerdown = function (e) {
      if (pointer !== null || e.button !== 0 || !e.target.closest('.bk-card')?.querySelector('.is-edge')) return;
      pointer = e.pointerId;
      start = e.clientX;
      stage.setPointerCapture(pointer);
    };
    stage.onpointermove = function (e) {
      if (pointer !== e.pointerId) return;
      const dx = e.clientX - start;
      if (Math.abs(dx) < 4 && !stage.classList.contains('is-tilting')) return;
      stage.classList.add('is-tilting');
      UI.tiltLight(stage, Math.sign(dx) * Math.max(0, Math.abs(dx) - 4) / 90, 0);
    };
    stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = reset;
  }
  function switchHTML(key, text, note) {
    return '<button type="button" class="ed-switch bk-switch" role="switch" data-switch="' + key + '"><span>' + text +
      (note ? '<small>' + note + '</small>' : '') + '</span><span class="ed-switch-track"><span class="ed-switch-knob"></span></span></button>';
  }
  function choices(items, key, title, id) {
    const texture = key === 'finish';
    const group = texture ? 'ed-texes' : 'seg is-mini';
    return '<div class="' + group + ' bk-' + key + '" role="group" aria-label="' + title + '"' + (id ? ' id="' + id + '"' : '') + '>' +
      items.map(function ([value, label]) {
        const dot = key === 'mode' ? '<i class="bk-dot" aria-hidden="true"></i>' : '';
        const content = texture ? '<span class="ed-tex-pv bk-chip"></span><em>' + label + '</em>' : dot + label;
        return '<button type="button" class="' + (texture ? 'ed-tex' : 'seg-btn') + '" data-' + key + '="' + value + '">' + content + '</button>';
      }).join('') + '</div>';
  }
  function renderBackEditor() {
    const deck = D.findDeck(currentDeckId);
    if (!deck) { goHome(); return; }
    const draft = backDraft = {
      image: deck.backImage || null, template: deck.backTemplate || null,
      color: deck.backColor || '#8a7a3a', paper: D.normalizePaper(deck.paper),
      edge: deckEdge(deck),
      useRev: !!deck.useRev, hiRes: !!deck.hiRes
    };
    const root = pages.back;
    root.innerHTML = '<div class="lib-head"><button type="button" class="btn-mini" id="btn-back-home2">‹ 返回</button>' +
      '<div class="lib-title">牌背 · ' + UI.esc(deck.name) + '</div><button type="button" class="btn-mini btn-done" id="btn-back-save"><span>' + actionIcon('M4 12l5 5L20 6') + '保存</span></button></div>' +
      '<div class="lib-scroll"><div class="bk-stage" id="back-pv-wrap">' +
      '<div class="bk-card" id="bk-back"></div><div class="bk-card" id="bk-face"></div></div>' +
      '<div class="bk-prefs"><div class="bk-line"><span>牌背图片</span><button type="button" id="btn-pick-img">' +
      '<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="M4 18l5-5 3 3 4-5 5 5"/></svg>更换图片</button></div>' +
      '<div class="bk-section ed-look">' + switchHTML('edge','立体效果','牌背与牌面同步') +
      '<div class="ed-row"><span class="ed-lb">材质</span>' + choices(finishes,'finish','表面材质') +
      '<div class="bk-actions"><button type="button" id="bk-reverse" aria-pressed="false">逆位预览</button><small id="bk-help"></small></div></div>' +
      '<div id="bk-light">' + edgeSlider('depth','厚度') + edgeSlider('gloss','光泽') +
      '<div id="bk-colors"><div class="ed-row bk-source"><span class="ed-lb">侧边</span>' + choices(modes,'mode','侧边颜色') + '</div>' +
      '<div id="bk-custom" hidden><div class="ed-swatches">' +
      edgeSwatches.map(([name,color]) => '<button type="button" class="ed-swatch" aria-label="' + name + '" data-color="' + color + '" style="--sw:' + color + '"></button>').join('') +
      '<label class="ed-custom-sw"><input type="color" id="bk-color" class="ed-color" aria-label="选择任意侧边颜色"></label></div>' +
      '<output for="bk-color"></output></div>' +
      '<div id="bk-sample" hidden></div></div><small id="bk-flat" hidden>厚度为零，保留光泽和投影</small></div></div>' + switchHTML('useRev','正逆位','建议搭配上下对称的牌背') +
      '<div class="bk-line"><span>缩略牌背<small>所有牌组 · 立即生效</small></span>' + choices([['own','个性图片'],['default','默认']],'tb','缩略牌背','tb-seg') + '</div>' +
      '<button type="button" id="btn-back-default"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3.5 10a8.5 8.5 0 1 1 1.1 7M3.5 4.5V10H9"/></svg>恢复默认</button></div></div>';
    const $ = s => root.querySelector(s);
    const paper = draft.paper;
    let sample = paper.sample, sampling = false, stamp = 0;
    const stage = $('.bk-stage');
    bindTilt(stage);
    $('#bk-reverse').onclick = function () {
      const reversed = stage.classList.toggle('is-rev');
      this.setAttribute('aria-pressed', String(reversed));
    };
    let lastImage, lastTemplate;
    function preview() {
      const back = $('#bk-back'), face = $('#bk-face');
      if (!back.firstChild || lastImage !== draft.image || lastTemplate !== draft.template) {
        back.innerHTML = UI.backHTML('猫卡', draft);
        lastImage = draft.image;
        lastTemplate = draft.template;
      } else {
        back.firstElementChild.style.setProperty('--bk', draft.color);
        UI.updateEdge(back.firstElementChild, draft.edge, paper);
      }
      if (!face.firstChild) {
        face.innerHTML = UI.faceHTML(deck.cards[0] || {name: deck.name}, {turnable:true, edge:draft.edge, deck: { ...deck, paper }});
      } else UI.updateEdge(face.firstElementChild, draft.edge, paper);
    }
    const sliders = ['depth','gloss'];
    function displayValues() {
      $('#bk-colors').hidden = !paper.depth;
      $('#bk-flat').hidden = !!paper.depth;
      $('output[for="bk-color"]').textContent = paper.color.toUpperCase();
      $('[data-mode=custom] i').style.background = paper.color;
      $('[data-mode=natural] i').style.background = UI.edgeColor({finish:paper.finish});
      $('[data-mode=auto] i').style.background = sample ? sample.color : draft.color;
      $('#bk-custom .ed-custom-sw').style.setProperty('--sw', paper.color);
      root.querySelectorAll('[data-color]').forEach(b => {
        const selected = b.dataset.color === paper.color;
        b.setAttribute('aria-pressed', String(selected));
        b.classList.toggle('is-sel', selected);
      });
      sliders.forEach(k => {
        $('output[for="bk-' + k + '"]').textContent = paper[k] + '%';
      });
    }
    function sync() {
      if (draft !== backDraft) return;
      root.querySelectorAll('[data-switch]').forEach(b => b.setAttribute('aria-checked', String(draft[b.dataset.switch])));
      const active = draft.edge;
      for (const key of ['finish','mode','tb']) {
        const v = key === 'tb' ? D.getThumbBack() : key === 'finish' && !active ? null : paper[key];
        root.querySelectorAll('[data-' + key + ']').forEach(b => {
          b.setAttribute('aria-pressed', String(b.dataset[key] === v));
          b.classList.toggle('is-sel', b.dataset[key] === v);
        });
      }
      $('#bk-help').textContent = active ? '左右拖动看光泽' : '选材质即可开启';
      $('#bk-light').hidden = !active;
      $('#bk-custom').hidden = paper.mode !== 'custom';
      $('#bk-color').value = paper.color;
      sliders.forEach(k => { $('#bk-' + k).value = paper[k]; });
      displayValues();
      $('#bk-sample').hidden = paper.mode !== 'auto';
      if (paper.mode === 'auto' && sample) paper.sample = sample;
      else delete paper.sample;
      $('#bk-sample').textContent = sampling ? '正在取色…' : sample ?
        (draft.image || draft.template ? '牌背边缘 ' : '牌背底色 ') + sample.color.toUpperCase() : '';
      $('#btn-back-save').disabled = sampling;
      preview();
    }
    function sampleBack(replacing = false) {
      const n = ++stamp;
      sampling = true;
      sample = null;
      sync();
      UI.samplePaper(draft, value => {
        if (backDraft !== draft || n !== stamp) return;
        sampling = false;
        sample = value;
        if (replacing) draft.color = value.color;
        sync();
      });
    }
    root.querySelectorAll('[data-switch]').forEach(b => b.onclick = function () {
      const k = b.dataset.switch;
      draft[k] = !draft[k];
      sync();
    });
    for (const key of ['finish','mode']) {
      root.querySelectorAll('[data-' + key + ']').forEach(b => b.onclick = function () {
        if (key === 'finish') draft.edge = true;
        paper[key] = b.dataset[key];
        if (paper.mode === 'auto' && !sample && !sampling) sampleBack();
        else sync();
      });
    }
    // 只改预览层的数值，不重建图片或中断取色。
    function paintMaterial() {
      paper.color = $('#bk-color').value;
      sliders.forEach(k => { paper[k] = Number($('#bk-' + k).value); });
      displayValues();
      root.querySelectorAll('.bk-card .paper-rim').forEach(el => {
        if (paper.mode === 'custom') el.style.setProperty('--stock', paper.color);
        el.style.setProperty('--thickness', paper.depth / 100);
        el.style.setProperty('--gloss', paper.gloss / 100);
      });
    }
    root.querySelectorAll('[data-color]').forEach(b => b.onclick = function () {
      $('#bk-color').value = b.dataset.color;
      paintMaterial();
    });
    $('#bk-light').querySelectorAll('input').forEach(input => {
      input.oninput = input.onchange = paintMaterial;
    });
    root.querySelectorAll('#tb-seg button').forEach(b => b.onclick = function () {
      D.setThumbBack(b.dataset.tb);
      const t = global.MoKa.table;
      if (t) { t.renderPileStrip(); t.refreshTray(); }
      renderHome();
      sync();
      UI.toast('缩略牌背：' + b.textContent);
    });
    $('#btn-back-home2').onclick = leaveBackGuarded;
    $('#btn-pick-img').onclick = function () {
      if (!global.MoKa.imagecrop) { UI.toast('裁剪组件未加载'); return; }
      global.MoKa.imagecrop.open({ onDone: function (url, err) {
        if (draft !== backDraft) return;
        if (!url) { if (err && err.message !== '已取消') UI.toast('未选择图片'); return; }
        draft.image = url;
        sampleBack(true);
      }});
    };
    $('#btn-back-default').onclick = function () {
      ++stamp; sampling = false; sample = null;
      stage.classList.remove('is-rev');
      $('#bk-reverse').setAttribute('aria-pressed','false');
      const entry = (global.MoKaBuiltinDecks || []).find(x => x.key === deck.builtinKey);
      draft.image = null;
      draft.template = entry && entry.back ? entry.back.template : deck.backTemplate;
      draft.color = entry && entry.back ? entry.back.color : '#8a7a3a';
      draft.edge = !entry || deckEdge(entry);
      Object.assign(paper, D.normalizePaper());
      sampleBack();
    };
    $('#btn-back-save').onclick = function () {
      if (backDraft !== draft || sampling) return;
      if (!D.setDeckBack(currentDeckId, { ...draft, faceEdge: draft.edge })) { UI.toast('牌组已不存在'); return; }
      UI.toast('牌背已保存');
      leaveBack();
    };
    $('.lib-scroll').scrollTop = 0;
    if (!sample && (!draft.image || paper.mode === 'auto')) sampleBack();
    else sync();
  }

  /* ---------- 对外接口 ---------- */
  global.MoKa = global.MoKa || {};
  /* ★ 2026-10-11「鲸造」重构：编辑猫卡整页移交给 scenes/editor.js。
     这里把页面切换与底栏开关借给它（_go / _setTabbar），
     牌组页点卡仍走 goCard（内部转发 editor.open）。 */
  function setTabbar(on) {
    const tb = document.getElementById('tabbar');
    if (tb) tb.style.display = on ? '' : 'none';
  }
  global.MoKa.library = {
    init,
    goHome,
    goDeck,
    fromShop(id) { shopDeckId = id; goDeck(id); },
    clearShopOrigin() { shopDeckId = null; },
    goCard,
    goBack, leaveBack,
    showManual, hideManual,
    back,
    renderHome,
    _go: go,
    _setTabbar: setTabbar,
    // 自跑测试用：落点索引是纯函数，直接喂坐标就能验
    _dropIndex: dropIndexFromRects
  };
})(window);
