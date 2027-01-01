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
  let dirty = false;
  let shopDeckId = null;
  let currentDeckId = null;   // deck 页正在查看的牌组
  let editingCardId = null;   // card 页正在编辑的猫卡 (null=新建)

  function init() {
    pages.home = document.getElementById('lib-home');
    pages.deck = document.getElementById('lib-deck');
    pages.editor = document.getElementById('lib-editor');
    pages.back = document.getElementById('lib-back');
    guardSwipe(pages.home);
    guardSwipe(pages.deck);

    // 仅勾选上桌不改变牌盒内容；由下方更新勾选和计数，不重建整页。
    D.subscribe(function () {
      if (changingSelection) return;
      dirty = true;
      refreshIfDirty();
    });
    renderHome();
  }

  function refreshIfDirty() {
    if (!dirty) return;
    const scene = document.getElementById('scene-library');
    if (scene && !scene.classList.contains('is-active')) return;
    // 不走 go()，编辑和牌背草稿仍由各自页面持有；退出时照常构建目标页。
    if (pages.home.classList.contains('is-active')) {
      const top = pages.home.scrollTop, inner = pages.home.querySelector('.lib-scroll')?.scrollTop;
      renderHome();
      if (inner) pages.home.querySelector('.lib-scroll').scrollTop = inner;
      pages.home.scrollTop = top;
    } else if (pages.deck.classList.contains('is-active') && currentDeckId) {
      renderDeckList(); // 复用 manager 的搜索、勾选和滚动位置
    }
  }

  /* ---------- 页面栈导航 ---------- */
  function go(name) {
    if (name !== 'deck') manager?.dispose?.();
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
    const more = document.getElementById('deck-more');
    if (more) { more.click(); return true; }
    if (hideManual()) return true;   // 说明弹层开着 → 返回键先关它（不是关整个牌库）
    if (pages.editor.classList.contains('is-active') && global.MoKa.editor) { global.MoKa.editor.back(); return true; }
    if (pages.back.classList.contains('is-active')) { leaveBackGuarded(); return true; }   // 回它进来的地方（有改动先问）
    if (pages.deck.classList.contains('is-active')) { leaveDeck(); return true; }
    return false;
  }
  function leaveDeck() {
    if (manager?.dismiss?.()) return;
    const fromShop = shopDeckId && shopDeckId === currentDeckId;
    goHome();
    if (fromShop) global.MoKa.app.gotoScene('shop');
  }
  function goHome() { shopDeckId = null; currentDeckId = null; go('home'); manager = null; renderHome(); }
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
     dirty 确认的（editor.back()），同一件事两套规矩。 */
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
        || backDraft.cardRadius !== D.cardRadiusOf(d)
        || backDraft.edge !== deckEdge(d)
        || JSON.stringify(paper) !== JSON.stringify(saved)
        || !!backDraft.useRev !== !!d.useRev
        || !!backDraft.hiRes !== !!d.hiRes;
  }
  /* 「‹ 返回」和系统返回键都走这里：有没保存的改动先问一句（「保存牌背」不经过它）。 */
  function leaveBackGuarded() {
    if (!backIsDirty()) { leaveBack(); return true; }
    const pending = backDraft;
    UI.confirmDialog({
      icon: '⚠', title: '牌背还没保存',
      sub: '离开会丢弃这副牌尚未保存的修改。',
      okText: '不保存', cancelText: '留下'
    }).then(function (ok) { if (ok && pending === backDraft) leaveBack(); });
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
  // 滑动后 WebView 偶尔仍派发 click。捕获阶段统一拦在勾选、按钮和牌盒之前；
  // 不抢触摸、不阻断滚动。下一次按下立即重置，键盘点击不受影响。
  function guardSwipe(root) {
    let start = null, swiped = false;
    const listen = (type, fn) => root.addEventListener(type, fn, {capture:true, passive:true});
    listen('pointerdown', e => {
      if (e.isPrimary === false) { swiped = true; return; }
      start = { id:e.pointerId, x:e.clientX, y:e.clientY };
      swiped = false;
    });
    function track(e) {
      if (!start || e.pointerId !== start.id) return;
      if (e.type === 'pointercancel' || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) swiped = true;
      if (e.type !== 'pointermove') start = null;
    }
    listen('pointermove', track);
    listen('pointerup', track);
    listen('pointercancel', track);
    root.addEventListener('click', e => {
      if (!swiped || !e.detail) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  function boxIcon(path) {
    return '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  }
  const boxIcons = {
    back: boxIcon('M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z M12 8l3 4-3 4-3-4z'),
    edit: boxIcon('M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'),
    more: boxIcon('M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2 M12 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2 M19 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2')
  };
  // 已上桌按勾选先后排，未上桌保持牌库原序。只移动牌盒，不调整占卜桌的顺序。
  const boxMoves = new WeakMap();
  function moveBoxes(list, boxes, move, focusBox) {
    const reduce = global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !list.animate) { move(); return; }
    const view = pages.home.getBoundingClientRect();
    const before = boxes.map(box => box.getBoundingClientRect());
    boxes.forEach(box => boxMoves.get(box)?.cancel());
    move();
    const after = boxes.map(box => box.getBoundingClientRect());
    const visible = r => r.bottom > view.top && r.top < view.bottom;
    boxes.forEach((box,i) => {
      const delta = before[i].top - after[i].top;
      if (!visible(before[i]) && !visible(after[i])) return;
      const picked = box === focusBox;
      if (!picked && Math.abs(delta) < 1) return;
      const start = Math.max(-view.height, Math.min(view.height, delta));
      const anim = box.animate([
        {transform:'translateY('+start+'px) scale('+(picked ? '.98' : '1')+')'},
        {transform:'translateY(0) scale(1)'}
      ], {duration: picked ? 255 : 215, easing:'cubic-bezier(.2,.75,.25,1)'});
      boxMoves.set(box,anim);
      if (picked) box.classList.add('is-moving');
      anim.onfinish = anim.oncancel = function () {
        if (boxMoves.get(box) === anim) {
          boxMoves.delete(box); box.classList.remove('is-moving');
        }
      };
    });
  }
  function renderHome() {
    dirty = false;
    const decks = D.listDeckOverviews();
    const byId = new Map(decks.map(d => [d.id,d]));
    const selected = new Set(D.tableDeckIds().filter(id => byId.has(id)));
    const ordered = () => [...Array.from(selected, id => byId.get(id)), ...decks.filter(d => !selected.has(d.id))];
    const tick = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>';
    let html = '';
    if (!decks.length) {
      html = '<div style="text-align:center;padding:60px 20px;color:var(--ink-3)">' +
             '<div style="font-size:44px;margin-bottom:12px">🂡</div>' +
             '还没有牌组，点右上角「新建」开始吧' +
             '</div>';
    } else {
      html = ordered().map(function (deck) {
        const backStyle = UI.backThumbStyle(deck);
        const on = selected.has(deck.id);
        return '<div class="deck-box' + (on ? '' : ' is-off') + '" style="--card-r:' + D.cardRadiusOf(deck) + 'px">' +
          '<div class="deck-box-back' + (UI.backThumbHasImg(deck) ? ' has-img' : '') +
              (UI.backThumbHasTpl(deck) ? ' has-tpl' : '') + '" style="' + backStyle + '">' +
            UI.backThumbInner(deck, 'dbb-tpl', 'dbb-mark') +
            (deck.backEdge ? UI.paperHTML(deck.paper, true) : '') +
          '</div>' +
          '<div class="deck-box-main">' +
            '<div class="deck-box-top">' +
              '<div class="deck-box-name">' + UI.esc(deck.name) + '</div>' +
              '<button type="button" class="deck-check' + (on ? ' is-on' : '') + '" data-check="' + UI.esc(deck.id) + '"' +
                ' role="checkbox" aria-checked="' + (on ? 'true' : 'false') + '" title="勾选上桌" aria-label="' + UI.esc(deck.name) + '上桌">' +
                (on ? tick : '') + '</button>' +
            '</div>' +
            '<div class="deck-box-meta">' + deck.cardCount + ' 张</div>' +
            '<div class="deck-box-actions">' +
              '<button type="button" class="btn btn-soft btn-deck-back" data-id="' + UI.esc(deck.id) + '">' + boxIcons.back + '牌背</button>' +
              '<button type="button" class="btn btn-soft btn-edit" data-id="' + UI.esc(deck.id) + '">' + boxIcons.edit + '管理</button>' +
              '<button type="button" class="btn btn-soft btn-deck-more" aria-label="更多" title="更多" aria-haspopup="dialog" data-id="' + UI.esc(deck.id) + '">' + boxIcons.more + '</button>' +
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
    const list = pages.home.querySelector('.lib-scroll');
    const nodes = new Map();
    pages.home.querySelectorAll('[data-check]').forEach(function (btn) {
      const box = btn.closest('.deck-box');
      nodes.set(btn.dataset.check,box);
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const id = btn.dataset.check;
        changingSelection = true;
        let now;
        try { now = D.setOnTable(id, !selected.has(id)); }
        finally { changingSelection = false; }
        if (now === selected.has(id)) { UI.toast('未能保存上桌设置'); return; }
        if (now) selected.add(id); else selected.delete(id);
        const order = ordered();
        const index = now ? selected.size - 1 : order.findIndex(d => d.id === id);
        const next = order[index+1];
        const anchor = next ? nodes.get(next.id) : null;
        moveBoxes(list,Array.from(nodes.values()),function () {
          updateTick(btn,now);
          if (box.nextElementSibling !== anchor) list.insertBefore(box,anchor);
        },box);
        if (e.detail === 0) btn.focus({preventScroll:true});
        refreshOnTableHead();
      });
    });
    const allBtn = pages.home.querySelector('#btn-check-all');
    if (allBtn) allBtn.addEventListener('click', function () {
      const allOn = selected.size === decks.length && decks.length > 0;
      changingSelection = true;
      try { D.setAllOnTable(!allOn); }
      finally { changingSelection = false; }
      selected.clear();
      D.tableDeckIds().forEach(id => { if (byId.has(id)) selected.add(id); });
      moveBoxes(list,Array.from(nodes.values()),function () {
        let cursor = list.firstElementChild;
        for (const deck of ordered()) {
          const box = nodes.get(deck.id);
          updateTick(box.querySelector('[data-check]'), selected.has(deck.id));
          if (cursor !== box) list.insertBefore(box,cursor);
          else cursor = cursor.nextElementSibling;
        }
      });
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
    // 点在小按钮上时不抢（那是牌背、管理、更多各自的活）。
    function refreshOnTableHead() {
      const el = pages.home.querySelector('#on-table-count');
      if (!el) return;
      const t = decks.length, p = selected.size;
      el.textContent = p + '/' + t + ' 上桌';
      const b = pages.home.querySelector('#btn-check-all');
      if (b) b.textContent = (p === t && t) ? '全不选' : '全选';
    }
    // 用稳定的 id 绑定，重排后不按位置找牌组，也不深拷贝整库。
    nodes.forEach(function (box, id) {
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
    pages.home.querySelectorAll('.btn-deck-more').forEach(function (b) {
      b.addEventListener('click', showDeckMore);
    });
  }

  // 首页和管理页共用；所有动作只认打开时的牌组 ID，不借用管理页的 currentDeckId。
  function showDeckMore(e) {
    const trigger = e.currentTarget, id = trigger.dataset.id;
    const deck = D.findDeck(id);
    if (!deck || document.getElementById('deck-more')) return;
    const mask = document.createElement('div');
    mask.id = 'deck-more';
    mask.className = 'modal-mask';
    const back = UI.backHTML('猫卡', { image:deck.backImage, template:deck.backTemplate,
      color:deck.backColor, edge:deck.backEdge, paper:deck.paper });
    function row(key, title, note, path) {
      return `<button type="button" id="${key}" class="dm-row">
        <span class="dm-icon">${actionIcon(path)}</span>
        <span><b>${title}</b><small>${note}</small></span>
        ${actionIcon('M9 6l6 6-6 6')}</button>`;
    }
    mask.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dm-name">
      <div class="dm-head">
        <div class="dm-back" aria-hidden="true" style="--card-r:${D.cardRadiusOf(deck)}px">${back}</div>
        <div class="dm-title"><div class="dialog-title" id="dm-name">${UI.esc(deck.name)}</div><small>${deck.cards.length} 张猫卡</small></div>
      </div>
      <div class="dm-scroll">
        <div class="dm-group" role="group" aria-label="复制与文件">
          ${row('btn-deck-clone','克隆牌组','创建一副独立的副本','M9 9Q9 7 11 7H19Q21 7 21 9V19Q21 21 19 21H11Q9 21 9 19Z M5 17Q3 17 3 15V5Q3 3 5 3H14Q16 3 16 4')}
          ${row('btn-deck-import','导入','从文件追加猫卡到本组','M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 3v12m-5-5 5 5 5-5')}
          ${row('btn-deck-export','导出','保存或分享整副牌组','M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 15V3M7 8l5-5 5 5')}
        </div>
        ${row('btn-del-deck','删除牌组','删除后无法恢复','M3 6h18M9 6V3h6v3M5.5 6l1 13a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7')}
      </div>
      <button type="button" class="btn btn-ghost btn-cancel">取消</button>
    </div>`;
    function close() {
      mask.remove();
      if (trigger.isConnected) trigger.focus({preventScroll:true});
    }
    guardSwipe(mask);
    mask.addEventListener('click', ev => {
      if (ev.target === mask) { close(); return; }
      const button = ev.target.closest('button');
      if (!button) return;
      close();
      if (!D.findDeck(id)) return;
      switch (button.id) {
        case 'btn-deck-clone': {
          const copy = D.cloneDeck(id);
          if (copy) UI.toast('已克隆：' + copy.name);
          break;
        }
        case 'btn-deck-import': global.MoKa.io?.importTo(id); break;
        case 'btn-deck-export': global.MoKa.io?.exportDeck(id); break;
        case 'btn-del-deck': onDeleteDeck(id); break;
      }
    });
    const first = mask.querySelector('#btn-deck-clone'), cancel = mask.querySelector('.btn-cancel');
    mask.addEventListener('keydown', ev => {
      if (ev.key !== 'Tab' || ev.target !== (ev.shiftKey ? first : cancel)) return;
      ev.preventDefault();
      (ev.shiftKey ? cancel : first).focus();
    });
    document.getElementById('overlay-root').appendChild(mask);
    cancel.focus({preventScroll:true});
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
  const MANAGE_VIEW = 'moka.library.cardView.v1';
  let manager = null, gridMode = false;
  try { gridMode = localStorage.getItem(MANAGE_VIEW) === 'grid'; } catch (_) {}
  const REORDER_HOLD = 360;          // 长按多久算"要拖动"（ms）
  const REORDER_SLOP = 10;           // 提前动了这么多 = 用户在滚列表，放弃长按

  function deckCardHTML(card, i, dk) {
    // ★ 2026-09-21（用户选的方案 B）：牌盒＝**缩小的牌面**，调的就是占卜桌那张牌同一个渲染器
    //   UI.faceHTML(card)。以前这里另拼一套小布局（色条/名字/徽记/关键词各写一遍），于是每加一种
    //   图案都得在这套里再补一行 —— 牌背、自定义牌面图、层级条都是这么补出来的，还漏过。
    //   现在牌面里设计的东西一律自动出现。尺寸由外层 .deck-grid 上的 --card-w 控制（见 renderDeckList）。
    /* ★ 2026-11-29：立体牌面只剩牌组级开关 → 缩略图也按 deck.faceEdge 画，
       否则牌背设定页关了纸边，牌组页的小牌还留着白框。 */
    const name = UI.esc(card.name || '未命名'), kw = UI.esc(card.keyword || '');
    const excerpt = UI.esc(String(card.meaning || '').trim().slice(0,96).replace(/\s+/g, ' '));
    return `<div class="grid-tile deck-card dc-face-tile" data-id="${UI.esc(card.id)}">
      <span class="dc-no" aria-hidden="true">${String(i+1).padStart(2,'0')}</span>
      <div class="mg-face" aria-hidden="true" style="--card-r:${D.cardRadiusOf(dk)}px"><div class="dc-facebox"><div class="tcard-inner">${UI.faceHTML(card, { edge: dk.faceEdge !== false, deck: dk })}</div></div></div>
      <div class="mg-caption"><div><b>${name}</b>${kw ? `<span>${kw}</span>`:''}</div><p>${excerpt || '暂无牌义'}</p></div>
      <button type="button" class="mg-open" aria-label="${name}"></button>
      <button type="button" class="mg-handle" aria-label="拖动排序：${name}" title="拖动排序，或按上下键移动">${actionIcon('M9 5h.2M15 5h.2M9 12h.2M15 12h.2M9 19h.2M15 19h.2')}</button>
      <span class="mg-mark" aria-hidden="true">${actionIcon('M5 12l5 5 9-10')}</span>
    </div>`;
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

  function bindDeckReorder(grid, deck, state, scroll) {
    const tiles = Array.prototype.slice.call(grid.querySelectorAll('.deck-card'));
    // 松手时可能重建网格，尾随 click 仍属于旧手势；新点按不必再等 450ms。
    grid.addEventListener('pointerdown', e => { if (e.isPrimary !== false) state.dragged = false; }, true);
    if (tiles.length < 2) return;

    let drag = null, cancelHold = null;
    // 在触摸开始前挂上非被动监听；仅抬起后阻止页面滚动。
    grid.addEventListener('touchmove', function(e) { if (drag && e.cancelable) e.preventDefault(); }, {passive:false});
    grid.addEventListener('contextmenu', e=>{ if (drag || cancelHold) e.preventDefault(); });

    function stopDrag(commit) {
      if (!drag) return;
      const d = drag; drag = null;
      state.dragged = true;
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
      }
    }

    tiles.forEach(function (el) {
      el.addEventListener('pointerdown', function (e) {
        if (drag || cancelHold || e.isPrimary === false || e.button > 0 || state.selection || state.query.trim()) return;
        const handle = e.target.closest('.mg-handle');
        if (!gridMode && !handle) return;
        const sx = e.clientX, sy = e.clientY;
        let hold;
        function start() {
          quit();
          if (el.isConnected && pages.deck.classList.contains('is-active') && !state.selection && !state.query.trim()) lift(el, sx, sy, e.pointerId);
        }
        const bail = function (ev) {
          if (ev.pointerId !== e.pointerId) return;
          const distance = Math.hypot(ev.clientX - sx, ev.clientY - sy);
          if (handle && distance > 4) start();
          else if (distance > REORDER_SLOP) quit();
        };
        const quit = function () {
          cancelHold = null;
          if (hold) { clearTimeout(hold); hold = null; }
          document.removeEventListener('pointermove', bail, true);
          document.removeEventListener('pointerup', quit, true);
          document.removeEventListener('pointercancel', quit, true);
          window.removeEventListener('blur', quit);
        };
        cancelHold = quit;
        hold = setTimeout(start, REORDER_HOLD);
        document.addEventListener('pointermove', bail, true);
        document.addEventListener('pointerup', quit, true);
        document.addEventListener('pointercancel', quit, true);
        window.addEventListener('blur', quit);
      });
    });

    function lift(el, sx, sy, pointer) {
      // 以抬起前的格子为准，槽位变化不会导致落点在相邻两格间反复跳动。
      const rs = tiles.map(rectOf), beforeScroll = scroll.scrollTop;
      let index = tiles.indexOf(el);
      const r = rs[index];
      const noGeo = !r.w;                               // 无头/异常环境量不到尺寸
      const slot = document.createElement('div');
      slot.className = 'deck-slot';
      if (!noGeo) { slot.style.width = r.w + 'px'; slot.style.height = r.h + 'px'; }
      grid.insertBefore(slot, el);

      drag = { el, slot, sx, sy, noGeo, id: el.dataset.id };
      el.classList.add('is-lift', 'no-anim');
      if (!noGeo) {
        el.style.position = 'fixed';
        el.style.left = r.l + 'px';
        el.style.top = r.t + 'px';
        el.style.width = r.w + 'px';
        el.style.height = r.h + 'px';
      }
      const others = tiles.filter(t => t !== el);
      let pending = null, frame = 0;
      const bounds = rectOf(scroll);
      const move = function (final) {
        frame = 0;
        const ev = pending;
        if (!drag || !ev) return;
        const dx = gridMode ? ev.clientX - drag.sx : 0, dy = ev.clientY - drag.sy;
        drag.el.style.setProperty('transform', 'translate3d(' + dx + 'px,' + dy + 'px,0)', 'important');
        if (drag.noGeo) return;
        const speed = ev.clientY < bounds.t+36 ? -8 : ev.clientY > bounds.b-36 ? 8 : 0;
        if (speed && final !== true) {
          const top = scroll.scrollTop;
          scroll.scrollTop += speed;
          if (scroll.scrollTop !== top) frame = requestAnimationFrame(move);
        }
        const k = dropIndexFromRects(rs, ev.clientX, ev.clientY + scroll.scrollTop - beforeScroll);
        if (k === index) return;
        index = k;
        grid.insertBefore(slot, others[k] || grid.querySelector('.deck-add'));
      };
      const onMove = function (ev) {
        if (ev.pointerId !== pointer) return;
        pending = ev;
        if (!frame) frame = requestAnimationFrame(move);
      };
      const onUp = function (ev) {
        if (ev.pointerId !== pointer) return;
        pending = ev;
        end(true);
      };
      const onCancel = function () { end(false); };
      function end(commit) {
        window.removeEventListener('resize', onCancel);
        window.removeEventListener('blur', onCancel);
        if (frame) cancelAnimationFrame(frame);
        if (commit && pending) move(true);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        stopDrag(commit);
      }
      drag.end = end;
      window.addEventListener('resize', onCancel);
      window.addEventListener('blur', onCancel);
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    }
    return function () { cancelHold?.(); drag?.end(false); };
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
    dirty = false;
    const deck = D.findDeck(currentDeckId);
    if (!deck) { goHome(); return; }
    manager?.dispose?.();
    if (manager?.id !== deck.id || !deck.cards.length) {
      manager = { id: deck.id, top: 0, query: '', selection: false, picked: new Set() };
    }
    const state = manager, page = pages.deck;
    const plus = actionIcon('M12 5v14M5 12h14');
    const empty = !deck.cards.length;
    let html = `<div class="lib-head mg-head">
      <button type="button" id="btn-back-home" aria-label="返回">${actionIcon('M15 5l-7 7 7 7')}</button>
      <button type="button" class="lib-title" id="btn-rename-deck" title="改名" aria-label="改名：${UI.esc(deck.name)}"><span>${UI.esc(deck.name)}</span>${actionIcon('M4 16L17 3l4 4L8 20l-5 1 1-5Zm10-10 4 4')}</button>
      ${deckManual(deck) ? '<button type="button" id="btn-deck-manual">说明</button>' : ''}
      <button type="button" id="btn-deck-settings">牌背</button>
      <button type="button" class="btn-deck-more" data-id="${UI.esc(deck.id)}" aria-haspopup="dialog" aria-label="更多" title="更多">${boxIcons.more}</button>
    </div>`;
    if (!empty) html += `<div class="mg-bar">
      <label class="mg-search">${actionIcon('M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5')}
        <input type="search" id="deck-search" placeholder="搜索卡名、关键词或牌义" aria-label="搜索卡名、关键词或牌义" autocomplete="off">
      </label>
      <button type="button" id="btn-add-card" class="mg-primary" aria-label="添加猫卡">${plus}添加</button>
      <button type="button" id="btn-deck-copy" class="mg-primary" hidden>复制</button>
    </div>
    <div class="mg-tools">
      <strong aria-live="polite"></strong><small></small>
      <button type="button" id="btn-deck-view"></button>
      <button type="button" id="btn-deck-select">选择</button>
    </div>`;
    html += '<div class="lib-scroll mg-scroll">' +
      (empty ? `<div class="mg-empty">这个牌组还没有猫卡</div>
        <div class="card-grid deck-grid"><button type="button" class="grid-tile grid-add-tile deck-add" id="btn-add-card">${plus}添加第一张猫卡</button></div>` :
        `<div class="card-grid deck-grid"></div>
         <div class="mg-empty" hidden>没有匹配的猫卡</div>`) +
      '</div>';

    // 整页重渲染
    pages.deck.innerHTML = html;
    page.querySelector('.deck-grid').style.setProperty('--card-r', D.cardRadiusOf(deck) + 'px');

    pages.deck.querySelector('#btn-back-home').addEventListener('click', leaveDeck);
    pages.deck.querySelector('#btn-rename-deck').addEventListener('click', onRenameDeck);
    pages.deck.querySelector('#btn-deck-settings').addEventListener('click', function () { goBack(currentDeckId, 'deck'); });
    const mnBtn = pages.deck.querySelector('#btn-deck-manual');
    if (mnBtn) mnBtn.addEventListener('click', function () { showManual(deck); });
    pages.deck.querySelector('.btn-deck-more').addEventListener('click', showDeckMore);
    const addBtn = pages.deck.querySelector('#btn-add-card');
    if (addBtn) addBtn.addEventListener('click', function () { goCard(currentDeckId, null); });
    if (!empty) bindManager(page, deck, state);
  }

  function bindManager(page, deck, state) {
    const $ = selector => page.querySelector(selector);
    const grid = $('.deck-grid'), scroll = $('.mg-scroll'), search = $('#deck-search');
    const view = $('#btn-deck-view'), select = $('#btn-deck-select'), copy = $('#btn-deck-copy');
    // 牌面带 dataURL。逐张解析，避免复制/重排时把全组图片再合成一个巨大的 HTML 字符串。
    const cards = deck.cards.map((card, i) => {
      grid.insertAdjacentHTML('beforeend', deckCardHTML(card, i, deck));
      const tile = grid.lastElementChild;
      return { tile, id: card.id, open: tile.querySelector('.mg-open'),
        text: [card.name, card.keyword, card.meaning].join('\n').toLowerCase() };
    });
    state.picked = new Set(cards.filter(c => state.picked.has(c.id)).map(c => c.id));
    search.value = state.query;
    let matches = cards.length;
    const cancelReorder = bindDeckReorder(grid, deck, state, scroll);

    function mark(c) {
      const checked = state.picked.has(c.id);
      c.tile.classList.toggle('mg-picked', checked);
      if (state.selection) c.open.setAttribute('aria-pressed', String(checked));
      else c.open.removeAttribute('aria-pressed');
    }
    function updateCount() {
      const n = state.picked.size;
      $('.mg-tools strong').textContent = state.selection ? `已选择 ${n}` :
        (state.query.trim() ? `搜索结果 ${matches}` : `全部猫卡 ${matches}`);
      copy.disabled = !n;
      copy.textContent = n ? `复制 (${n})` : '复制';
    }
    function refresh() {
      const filtered = !!state.query.trim();
      grid.classList.toggle('mg-list', !gridMode);
      grid.classList.toggle('mg-selecting', state.selection);
      grid.classList.toggle('mg-locked', filtered || state.selection || cards.length < 2);
      const label = gridMode ? '切换到清单' : '切换到宫格';
      view.title = label;
      view.setAttribute('aria-label', label);
      view.innerHTML = actionIcon(gridMode ? 'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13' :
        'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z');
      select.textContent = state.selection ? '取消' : '选择';
      $('#btn-add-card').hidden = state.selection;
      copy.hidden = !state.selection;
      $('.btn-deck-more').hidden = state.selection;
      $('.mg-tools small').textContent = state.selection ? '复制到本组末尾' : filtered || cards.length < 2 ? '' :
        gridMode ? '长按牌面排序' : '拖动手柄排序';
      updateCount();
    }
    function filter() {
      cancelReorder?.();
      state.query = search.value;
      const q = state.query.trim().toLowerCase();
      matches = 0;
      cards.forEach(c => {
        c.tile.hidden = !c.text.includes(q);
        if (!c.tile.hidden) matches++;
      });
      $('.mg-empty').hidden = matches !== 0;
      refresh();
      scroll.scrollTop = 0;
    }
    function sizeFaces() {
      if (!gridMode) return; // 清单的缩略图尺寸由 CSS 控制
      const w = grid.querySelector('.deck-card:not([hidden])')?.getBoundingClientRect().width || 104;
      grid.style.setProperty('--card-w', w + 'px');
      grid.style.setProperty('--card-h', w * 1.5 + 'px');
    }
    function toggleSelection() {
      cancelReorder?.();
      state.selection = !state.selection;
      state.picked.clear();
      cards.forEach(mark);
      refresh();
    }
    cards.forEach((c, i) => {
      mark(c);
      c.tile.addEventListener('click', e => {
        if (e.target.closest('.mg-handle') || (state.dragged && e.detail)) return;
        if (!state.selection) { goCard(deck.id, c.id); return; }
        if (state.picked.has(c.id)) state.picked.delete(c.id);
        else state.picked.add(c.id);
        mark(c);
        updateCount();
      });
      c.tile.querySelector('.mg-handle').addEventListener('keydown', e => {
        if (state.selection || state.query.trim() || gridMode) return;
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const to = i + (e.key === 'ArrowUp' ? -1 : 1);
        if (D.moveCard(deck.id, c.id, to)) page.querySelectorAll('.deck-card .mg-handle')[to]?.focus();
      });
    });
    search.addEventListener('input', filter);
    select.addEventListener('click', toggleSelection);
    view.addEventListener('click', () => {
      cancelReorder?.();
      const top = scroll.getBoundingClientRect().top;
      const first = cards.find(c => !c.tile.hidden && c.tile.getBoundingClientRect().bottom > top);
      gridMode = !gridMode;
      try { localStorage.setItem(MANAGE_VIEW, gridMode ? 'grid' : 'list'); } catch (_) {}
      refresh();
      sizeFaces();
      if (first) scroll.scrollTop += first.tile.getBoundingClientRect().top - top;
    });
    copy.addEventListener('click', () => {
      // 按牌组顺序在末尾追加，避免逐张通知、渲染；新卡获得独立 ID。
      const selected = deck.cards.filter(c => state.picked.has(c.id));
      if (!state.selection || !selected.length) return;
      toggleSelection();
      const ok = D.appendCardsToDeck(deck.id, D.clone(selected));
      UI.toast(ok ? `已复制 ${selected.length} 张到牌组末尾` : '未能复制猫卡');
    });
    const observer = global.ResizeObserver && new ResizeObserver(sizeFaces);
    observer?.observe(grid);
    state.dismiss = () => {
      if (state.selection) toggleSelection();
      else if (search.value) { search.value = ''; filter(); }
      else return false;
      return true;
    };
    state.dispose = () => {
      state.top = scroll.scrollTop;
      observer?.disconnect();
      cancelReorder?.();
      state.dispose = state.dismiss = null;
    };
    filter();
    sizeFaces();
    scroll.scrollTop = state.top;
  }

  async function onRenameDeck() {
    const deck = D.findDeck(currentDeckId);
    const name = await UI.promptDialog({ title: '重命名牌组', value: deck.name, okText: '保存' });
    if (name == null) return;
    if (!name) { UI.toast('名字不能为空'); return; }
    D.renameDeck(currentDeckId, name);
    renderDeckList(); // 订阅也会触发, 这里避免双刷也 OK
  }

  async function onDeleteDeck(id) {
    const deck = D.findDeck(id);
    const ok = await UI.confirmDialog({
      icon: '✕',
      title: '删除牌组？',
      sub: '「' + deck.name + '」及其 ' + deck.cards.length + ' 张猫卡都会被删除，无法恢复。',
      okText: '删除',
      cancelText: '再想想'
    });
    if (!ok || !D.deleteDeck(id)) return;
    // ★ 立刻同步占卜桌的牌堆栏：不然刚删掉的牌组会以"幽灵牌堆"的样子留在牌堆栏里，
    //   点它只会提示「抽完了」。以前是靠切回占卜桌时 openTable→syncPiles 兜的，
    //   这里主动补一次，别依赖"用户一定会切场景"。
    if (global.MoKa.table && global.MoKa.table.syncPiles) global.MoKa.table.syncPiles();
    // 订阅会刷新首页，或在管理中的牌组不存在时自动回首页。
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
  function switchHTML(key, text) {
    return '<button type="button" class="ed-switch bk-switch" role="switch" data-switch="' + key + '"><span>' + text +
      '</span><span class="ed-switch-track"><span class="ed-switch-knob"></span></span></button>';
  }
  function choices(items, key, title) {
    return '<div class="bk-choices bk-' + key + '" role="group" aria-label="' + title + '">' +
      items.map(function ([value, label]) {
        return '<button type="button" data-' + key + '="' + value + '">' + label + '</button>';
      }).join('') + '</div>';
  }
  function renderBackEditor() {
    const deck = D.findDeck(currentDeckId);
    if (!deck) { goHome(); return; }
    const defaultRadius = D.normalizeCardRadius();
    const draft = backDraft = {
      image: deck.backImage || null, template: deck.backTemplate || null,
      color: deck.backColor || '#8a7a3a', paper: D.normalizePaper(deck.paper),
      cardRadius: D.cardRadiusOf(deck), edge: deckEdge(deck),
      useRev: !!deck.useRev, hiRes: !!deck.hiRes
    };
    const root = pages.back;
    root.innerHTML = '<div class="lib-head"><button type="button" class="btn-mini" id="btn-back-home2">' + actionIcon('M15 5l-7 7 7 7') + '返回</button>' +
      '<div class="lib-title">牌背<small>' + UI.esc(deck.name) + '</small></div>' +
      '<button type="button" class="btn-mini btn-done" id="btn-back-save">保存</button></div>' +
      '<div class="lib-scroll"><div class="bk-stage" id="back-pv-wrap" role="group" aria-label="牌背与牌面预览">' +
      '<div class="bk-card" id="bk-back"></div><div class="bk-card" id="bk-face"></div>' +
      '<button type="button" id="btn-pick-img" aria-label="更换牌背图片">' +
      '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="M4 18l5-5 3 3 4-5 5 5"/></svg>更换图片</button>' +
      '<button type="button" id="bk-reverse" aria-pressed="false">' + actionIcon('M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5M21 14a9 9 0 0 1-15 5l-3-3m0 5v-5h5') + '逆位预览</button></div>' +
      '<div class="bk-prefs"><div class="bk-section bk-corners"><label class="ed-lb" for="cr-val">圆角</label>' +
      '<div class="stepper"><button type="button" class="st-btn" id="cr-minus" aria-label="减小圆角">−</button>' +
      '<input class="st-in" id="cr-val" aria-label="牌面圆角（像素）" type="number" inputmode="numeric" min="0" max="20" step="1">' +
      '<button type="button" class="st-btn" id="cr-plus" aria-label="增大圆角">＋</button></div></div>' +
      switchHTML('useRev','正逆位') +
      '<div class="bk-section ed-look">' + switchHTML('edge','立体效果') +
      '<details id="bk-light"><summary>材质与光泽<span id="bk-current"></span>' + actionIcon('M6 9l6 6 6-6') + '</summary>' +
      '<div class="ed-row"><span class="ed-lb">材质</span>' + choices(finishes,'finish','表面材质') + '</div>' +
      edgeSlider('depth','厚度') + edgeSlider('gloss','光泽') +
      '<div id="bk-colors"><div class="ed-row bk-source"><span class="ed-lb">侧边</span>' + choices(modes,'mode','侧边颜色') + '</div>' +
      '<div id="bk-custom" hidden><div class="ed-swatches">' +
      edgeSwatches.map(([name,color]) => '<button type="button" class="ed-swatch" aria-label="' + name + '" data-color="' + color + '" style="--sw:' + color + '"></button>').join('') +
      '<label class="ed-custom-sw"><input type="color" id="bk-color" class="ed-color" aria-label="选择任意侧边颜色"></label></div>' +
      '<output for="bk-color"></output></div>' +
      '<div id="bk-sample" hidden></div></div><small id="bk-flat" hidden>厚度为零，保留光泽和投影</small></details></div>' +
      '<button type="button" id="btn-back-default"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3.5 10a8.5 8.5 0 1 1 1.1 7M3.5 4.5V10H9"/></svg>恢复默认</button></div></div>';
    const $ = s => root.querySelector(s);
    const paper = draft.paper;
    let sample = paper.sample, sampling = false, stamp = 0;
    const stage = $('.bk-stage');
    bindTilt(stage);
    // 圆角只作用于这副牌的双面预览，不重建图片、纸边，也不打断异步取色。
    const radiusValue = $('#cr-val'), minus = $('#cr-minus'), plus = $('#cr-plus');
    function setRadius(value) {
      if (draft !== backDraft) return;
      const radius = draft.cardRadius = D.normalizeCardRadius(value);
      UI.setCardRadius(stage, draft);
      if (radiusValue.value !== String(radius)) radiusValue.value = radius;
      minus.disabled = radius <= Number(radiusValue.min);
      plus.disabled = radius >= Number(radiusValue.max);
    }
    minus.onclick = () => setRadius(draft.cardRadius - 1);
    plus.onclick = () => setRadius(draft.cardRadius + 1);
    radiusValue.oninput = function () {
      if (this.value !== '') setRadius(this.value);
    };
    radiusValue.onchange = radiusValue.onblur = () => setRadius(radiusValue.value || draft.cardRadius);
    setRadius(draft.cardRadius);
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
      for (const key of ['finish','mode']) {
        const v = key === 'finish' && !active ? null : paper[key];
        root.querySelectorAll('[data-' + key + ']').forEach(b => {
          b.setAttribute('aria-pressed', String(b.dataset[key] === v));
          b.classList.toggle('is-sel', b.dataset[key] === v);
        });
      }
      $('#bk-current').textContent = $('[data-finish].is-sel')?.textContent || '';
      $('#bk-light').hidden = !active;
      if (!active) $('#bk-light').open = false;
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
      setRadius(defaultRadius);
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
    refreshIfDirty,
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
