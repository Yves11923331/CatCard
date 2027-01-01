/* ============================================================
 * 猫卡 · 占卜桌 (table.js) —— 多牌堆 + 地图式画布桌面
 * ------------------------------------------------------------
 * 会话模型:
 *   - 桌面(画布)上的牌全局保留, 与来自哪副堆无关
 *   - 牌库里的每一副牌都是一个「牌堆」, 各自记录已抽走的牌
 *   - 底部牌堆栏: 点其它堆=切换待抽堆(桌面不动);
 *     点当前激活堆=从它随机抽一张
 *   - 长按任意牌堆开扇，轻点选牌或直接拖到桌面
 * 桌面 = 地图式: 单指拖空白平移, 双指捏合缩放, 牌永不缩字。
 * ============================================================ */
(function (global) {
  'use strict';
  const D = global.MoKa.data;
  const UI = global.MoKa.ui;
  const RND = global.MoKa.random;   // 洗牌 / 抽牌 / 正逆位：统一走 crypto 随机源

  /* ---------- 会话 ---------- */
  let session = null;
  // session = {
  //   tableCards: [tcard],         桌面上的牌(跨牌堆保留)
  //   piles: [pile],               当前勾选上桌的牌堆
  //   pilesById: Map<deckId, pile>, 本局牌堆进度，撤下后仍保留
  //   activePileId: string
  // }

  const els = {};
  let fieldRect = null;
  let zTop = 10;
  /* 抬到全局最上层 —— **发牌 / 点击 / 拖动** 共用的唯一入口。
     ★ 必须写内联 z-index：每张牌发下来时都写死了内联值，CSS 里的 z-index 压不过它。
     ★ 放在 pointerdown（手指一落下）而不是拖动阈值之后：这样"轻点一下"和"拖动"
       天然走同一条路径，不用为点击再写一套分支。 */
  function bringToFront(el) { zTop += 1; el.style.zIndex = zTop; }

  let cam = { x: 0, y: 0, scale: 1 };
  const SCALE_MIN = 0.35, SCALE_MAX = 3;
  const PAD = 12, GRID_GAP = 14;

  /* ---------- 初始化 ---------- */
  function init() {
    els.playfield = document.getElementById('playfield');
    els.canvas = document.getElementById('desk-canvas');
    els.hint = document.getElementById('field-tip');
    els.cover = document.getElementById('table-cover');
    els.coverTitle = document.getElementById('cover-title');
    els.coverSub = document.getElementById('cover-sub');
    els.coverIcon = document.getElementById('cover-icon');
    els.btnCoverAction = document.getElementById('btn-cover-action');
    els.btnCoverSecondary = document.getElementById('btn-cover-secondary');
    // 桌面右侧栏整条删掉了（2026-09，连 #btn-reset 一起）—— 重来搬进左边缘「拉线」抽屉。
    //   走过的弯路记一笔：低频动作先后试过「长按浮层 #tray-tools」「双击唤出」「桌面右栏」，都不好用；
    //   模式切换搬去顶栏、起点改成全自动之后，右栏只剩一颗「重来」，索性收进抽屉。
    els.btnNavLock = document.getElementById('btn-nav-lock');
    els.ground = document.createElement('div');
    els.ground.className = 'world-ground';
    els.canvas.appendChild(els.ground);
    els.meaningLayer = document.getElementById('meaning-layer');
    els.pileStrip = document.getElementById('pile-strip');
    els.deckName = document.getElementById('table-deck-name');   // P5-B：顶栏当前牌堆名
    els.trayLayer = document.getElementById('tray-layer');
    els.trayGrid = document.getElementById('tray-grid');

    bindEdgePull();
    global.MoKa.fan.bind(els.trayLayer, els.pileStrip, {
      open: openFanForPile, close: trayClose, drop: dropFanCard
    });
    els.trayGrid.addEventListener('click', onTrayCardClick);
    els.pileStrip.addEventListener('click', function (e) {
      const item = e.target.closest('.pile-item');
      if (item) onPileItemClick(item.dataset.id);
    });
    bindTableTools();
    refreshCloth();
    /* ⚠ 2026-09-21 修的坑：这里原来还有一条
         els.btnCoverAction.addEventListener('click', function () { hideCover(); resetSession(true); });
       而 showCover() 每次都把主按钮的动作写成 `btnCoverAction.onclick = onAction` ——
       于是引导层的主按钮**挂了两个监听**：点「去牌库勾选」会先切到牌库、紧接着再弹一次
       「重新开始？桌面上的牌会被收回」，点「收回重来」就把刚摆好的牌清空了；
       点「这个牌堆是空的 / 知道了」同样会莫名弹出"重新开始"。
       引导层的主按钮**只该做它写的那件事**，"重来"是抽屉里 #pd-reset 的活（table.js:650）。 */
    els.btnCoverSecondary.addEventListener('click', hideCover);
    // 点面板外面关掉。★ 用 pointerdown，不能用 click：
    // 真机点一下牌 = pointerdown → pointerup → click 一串，而面板正是在这一串里才铺满全屏的，
    // 于是末尾那个 click 会落在面板遮罩上 → 刚弹出就被关掉（用户报的"点牌面弹窗不跳"）。
    els.meaningLayer.addEventListener('pointerdown', function (e) {
      if (e.target !== els.meaningLayer || !fieldVisible()) return;
      if (Date.now() - _meaningOpenedAt < 350) return;   // 双保险
      hideMeaning();
    });

    // ★ 牌组数据一变就同步牌堆（加/删卡、删牌组、导入、克隆…）。
    //   以前 table.js **完全不订阅数据变化**，全靠"切回占卜桌时 openTable→syncPiles"兜底 ——
    //   只要有任何一条路径在占卜桌场景下改了牌组（比如确认弹窗开着时切走场景、回来再确定），
    //   牌堆栏就会停在旧数字上，"已抽出"里还会留着已经删掉的卡 id
    //   （自跑测试种子 100 抓到的）。syncPiles 在没有会话时自己会 return，订阅是安全的。
    // 隐藏时仍需逐次同步选堆，避免撤下后又勾回的牌堆抢回当前状态。
    D.subscribe(syncPiles);

    bindViewportGestures();
    /* ★ 尺寸变化：占卜桌**没显示**的时候不量也不应用镜头。
       那时 .scene 是 display:none，playfield 量出来是 0×0，拿它算镜头会把"居中"那两项
       （fieldRect.width/2、height/2）算成 0 —— 切回占卜桌整个桌面偏掉半屏。
       触发场景很日常：在牌库点「导入」，选文件回来后 WebView 会发一次 resize（用户报的就是这个）。
       回到占卜桌时 openTable() 会重新量 + 重新应用，不会漏。 */
    window.addEventListener('resize', function () {
      if (!fieldVisible()) return;
      measureField(); clampCam(); applyCam();
    });
    measureField();
    layoutGround();
    resetCamera(false);
  }
  function layoutGround() {
    if (!els.ground) return;
    els.ground.style.width = (WORLD_HALF * 2) + 'px';
    els.ground.style.height = (WORLD_HALF * 2) + 'px';
    els.ground.style.left = (-WORLD_HALF) + 'px';
    els.ground.style.top = (-WORLD_HALF) + 'px';
  }

  // 占卜桌当前是不是显示着（切场景时 app.js 会给 .scene 加/去 is-active）
  function fieldVisible() {
    const sc = (els.playfield && els.playfield.closest) ? els.playfield.closest('.scene') : null;
    return !sc || sc.classList.contains('is-active');
  }

  function measureField() {
    if (!els.playfield) return fieldRect;
    const r = els.playfield.getBoundingClientRect();
    /* ★ 尺寸为 0 一律不算数，保留上一次量到的好值。
       占卜桌隐藏时（display:none）量出来必然是 0×0；一旦存进去，镜头就把"居中"算成 0
       （切回桌面整个偏半屏），而且没人会主动再量一次。
       从没量到过（fieldRect 还是 null）就用窗口尺寸兜个底，别让下游拿到 null。 */
    if (!r || !r.width || !r.height) {
      if (!fieldRect) {
        fieldRect = { left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0,
                      width: (typeof window !== 'undefined' && window.innerWidth) || 0,
                      height: (typeof window !== 'undefined' && window.innerHeight) || 0 };
      }
      return fieldRect;
    }
    if (els.cloth && (r.width !== fieldRect?.width || r.height !== fieldRect?.height)) sizeCloth(r);
    fieldRect = r;
    return fieldRect;
  }
  // 世界地面: 一张足够大的"桌布"(网格层), 与牌同在画布内随镜头移动
  const WORLD_HALF = 4200;

  /* ============================================================
   * 牌堆管理
   * ============================================================ */
  function syncPiles() {
    if (!session) return;
    const visible = fieldVisible();
    // 上桌勾选只影响可见牌堆，不重置本局进度或移动桌上已经发出的牌。
    const byId = session.pilesById;
    byId.forEach(function (pile, id) {
      const deck = D.findDeck(id);
      if (!deck) { byId.delete(id); return; }
      pile.name = deck.name;
      pile.cardCount = deck.cards.length;
      if (!visible || (!pile.drawn.size && !pile.trayOrder.length)) return;
      // 即使张数没变，名单也可能已换；撤下的牌堆也要同步已删除的卡。
      const alive = new Set(deck.cards.map(function (c) { return c.id; }));
      pile.drawn.forEach(function (cardId) { if (!alive.has(cardId)) pile.drawn.delete(cardId); });
      pile.trayOrder = pile.trayOrder.filter(function (cardId) { return alive.has(cardId); });
    });
    const merged = D.tableDecks().map(function (d) {
      if (!byId.has(d.id)) {
        byId.set(d.id, { deckId: d.id, name: d.name, cardCount: d.cards.length, drawn: new Set(),
                        trayOrder: [], autoShuffled: false });
      }
      return byId.get(d.id);
    });
    const hadVisiblePiles = session.piles.length > 0;
    session.piles = merged;
    if (!merged.length) session.activePileId = null;
    else if (!merged.find(p => p.deckId === session.activePileId)) {
      // 当前牌堆被撤下时，提示用户已切换到第一副。
      const previousId = session.activePileId;
      const from = previousId && D.findDeck(previousId);
      session.activePileId = merged[0].deckId;
      const to = D.findDeck(session.activePileId);
      if (hadVisiblePiles && previousId) {
        try {
          UI.toast('「' + ((from && from.name) || '原来那副') + '」已不在桌上，当前牌堆换成「'
            + ((to && to.name) || '第一副') + '」', 3200);
        } catch (e) {}
      }
    }
    if (!visible) {
      // 名单、牌面和角标留到 openTable；最后一副被撤下时收起牌扇。
      if (!merged.length && trayOpen) trayClose();
      return;
    }
    // 只换纸边节点，不重建牌、图片和手势。撤下但仍在牌库的来源牌组也要跟随。
    session.tableCards.forEach(function (tc) {
      const deck = tc.deckId && D.findDeck(tc.deckId);
      if (deck) refreshCardPaper(tc, deck);
    });
    renderPileStrip();
    if (merged.length) refreshTray();
    // 一个都不勾：桌上有牌就只给引导（★不动已发出的牌），桌上没牌才走 renderNoDeck（它会清桌）
    if (!merged.length) {
      if (session.tableCards.length) {
        promptForDeck(false);
      } else {
        renderNoDeck();
      }
      trayClose();
    } else if (!hadVisiblePiles) {
      hideCover();
    }
    showFieldTip();
  }

  function refreshCardPaper(tc, deck) {
    UI.setCardRadius(tc.el, deck);
    if (tc.paper === deck.paper && tc.faceEdge === deck.faceEdge && tc.backEdge === deck.backEdge) return;
    tc.paper = deck.paper;
    tc.faceEdge = deck.faceEdge;
    tc.backEdge = deck.backEdge;
    UI.updateEdge(tc.el.querySelector('.tcard-face'), deck.faceEdge !== false, deck.paper);
    UI.updateEdge(tc.el.querySelector('.tcard-back'), deck.backEdge !== false, deck.paper);
    UI.setCardDepth(tc.el, deck);
  }

  function activePile() {
    if (!session) return null;
    return session.piles.find(p => p.deckId === session.activePileId) || null;
  }
  // 当前激活堆剩余可抽的牌
  function pileRemainingCards(pile) {
    const d = D.findDeck(pile.deckId);
    if (!d) return [];
    return d.cards.filter(c => !pile.drawn.has(c.id));
  }

  /* ---------- 底部牌堆栏 ---------- */
  // 只计数时不分配剩余牌数组。与随机抽牌一样按实时名单判断，不用 cardCount 快照。
  function remainingCount(pile, deck) {
    if (!deck) return 0;
    if (!pile.drawn.size) return deck.cards.length;
    let left = 0;
    for (const card of deck.cards) if (!pile.drawn.has(card.id)) left++;
    return left;
  }

  function pileHTML(pile, deck, left) {
    return UI.pileItemHTML(deck, {
      left, active: pile.deckId === session.activePileId, name: pile.name, id: pile.deckId
    });
  }

  function renderPileStrip() {
    if (!session || !els.pileStrip || !fieldVisible()) return;
    const html = session.piles.map(function (p) {
      const d = D.findDeck(p.deckId);
      return pileHTML(p, d, remainingCount(p, d));
    }).join('');
    els.pileStrip.innerHTML = html || '<div class="pile-empty">先去「牌库」建一副牌</div>';
    updateDeckName();
  }

  // 局内按渲染顺序定位，不拼接用户牌组 id。结构不符时交回完整渲染。
  function updatePile(pile, left) {
    const items = els.pileStrip?.children;
    if (!pile || !items || items.length !== session.piles.length) return false;
    const item = items[session.piles.indexOf(pile)];
    if (!item || item.dataset?.id !== pile.deckId || !item.classList.contains('pile-item')) return false;
    if (left == null) left = remainingCount(pile, D.findDeck(pile.deckId));
    return UI.updatePileItem(item, pile.name, left, pile.deckId === session.activePileId);
  }

  function selectPile(deckId) {
    if (!session || !session.piles.some(p => p.deckId === deckId)) return false;
    if (deckId !== session.activePileId) {
      const previous = activePile();
      session.activePileId = deckId;
      if (fieldVisible()) {
        if (updatePile(previous) && updatePile(activePile())) updateDeckName();
        else renderPileStrip();
      }
    }
    hideCover();
    return true;
  }

  function onPileItemClick(deckId) {
    if (!session) return;
    if (deckId === session.activePileId) onDraw();
    else if (selectPile(deckId)) refreshTray();
  }

  /* ---------- 顶栏「当前牌堆名」（P5-B，2026-11-06） ----------
     为什么要有：牌堆栏的名字框只有 52px（v3 §6），内置第一副
     「Love & Armour 六十张爱情与护甲」要 154px —— 靠省略号永远看不全；
     原来的 title 属性在触摸端没有 hover，等于没有全名入口。顶栏给两行。
     周易页同构（zy-table-deck-name），两页必须一起维护。 */
  function updateDeckName() {
    if (!els.deckName) return;
    const p = activePile();
    const d = p ? D.findDeck(p.deckId) : null;
    const txt = d ? (d.name || '') : '';
    if (els.deckName.textContent !== txt) els.deckName.textContent = txt;
    els.deckName.title = txt;
    els.deckName.style.display = txt ? '' : 'none';
  }

  /* ---------- 新局 ---------- */
  function openTable() {
    global.MoKa.viewer.cancelTap();
    // 只在真正进桌时启动；已有拉线记录的用户从手势图接着看。
    if (!onTable) {
      onTable = true;
      global.MoKa.gestureGuide?.enter(guideIdle, { first: pullTutSeen() ? null : showPullTut });
    }
    if (session) {
      /* ★ 2026-09-21 修的坑：hideCover() 原来排在 syncPiles() **后面** ——
         而"一个牌组都没勾"的引导层正是在 syncPiles → renderNoDeck 里弹出来的，
         于是刚弹出就被这一行关掉：用户切回占卜桌只看到空桌面，引导层一闪而过（实测 is-hidden=true）。
         收起"上一轮的引导"要发生在**这一轮 syncPiles 决定弹什么之前**。 */
      hideCover();
      // 牌库结构变了 → 重对齐牌堆; 桌面牌保留
      syncPiles();
      measureField();
      /* ★ 量完必须**重新应用**一次镜头：画布上的居中量是"上一次 applyCam 时的 fieldRect"，
         中途尺寸可能变过（最典型：在牌库点导入、选文件回来时 WebView 发 resize，而那时占卜桌是隐藏的）。
         不重应用，就会带着旧的居中量画出来 —— 整个桌面偏半屏（用户报的就是这个）。 */
      applyCam();
      // 切回桌面时保留当前镜头位置与摆好的牌, 不重排、不弹回
      ensureOrigin();
      const p = activePile();
      if (p && p.cardCount === 0) {
        showCover('✦', '这个牌堆是空的', '去牌库给它添加猫卡再来占卜，或换一副牌。', '知道了');
      }
      return;
    }
    playDeck(D.getActiveDeckId());
  }

  function playDeck(deckId) {
    const preferred = deckId && D.findDeck(deckId);
    const deck = preferred && !preferred.hidden ? preferred : D.listDeckSummaries()[0];
    if (deck) D.setActiveDeckId(deck.id);
    startSession(deck && deck.id);  // 空库也建立会话，随后新增牌组可由订阅直接接管
  }

  function startSession(preferDeckId) {
    global.MoKa.viewer.cancelTap();
    trayClose();
    session = {
      tableCards: [],
      piles: [],
      pilesById: new Map(),
      activePileId: preferDeckId || D.getActiveDeckId() || null,
      spawnOrigin: null,  // 发牌出生点(世界坐标)。用户不设了 —— 发牌前若视野动过就自动锚到视野中心
      originCam: null,    // 上次锚定时的摄像头 {x,y,scale}，用来判断"视野动过没有"
      spawnCount: 0,      // 从当前出生点已发出的张数(决定下一张的排位)
    };
    clearTableCards();
    applyTableMode();
    syncPiles();
    // 首次填充牌堆栏会改变可用高度。按最终尺寸建立镜头，拖出时才不会偏移。
    measureField();
    if (!session.piles.length) return;
    resetCamera(false);
    if (!viewLocked && els.cloth) anchorCloth();
    const p = activePile();
    if (p && p.cardCount === 0) {
      showCover('✦', '这个牌堆是空的', '去牌库给它添加几张猫卡再来占卜吧。', '去牌库添加', function () {
        global.MoKa.app.gotoScene('library');
        global.MoKa.library.goDeck(p.deckId);
      }, '知道了');
    }
  }

  function resetSession(confirmWarn) {
    if (!session) return;
    global.MoKa.viewer.cancelTap();
    if (confirmWarn && session.tableCards.length === 0) return;
    // ★ 重排前先把抽屉层按「无动画」收起并隐藏 —— 见 pdApply 末尾那段（合成残影）
    const doReset = function () { pdApply(0, false); startSession(activePile() ? activePile().deckId : null); };
    if (confirmWarn && session.tableCards.length > 0) {
      UI.confirmDialog({
        icon: '↺',
        title: '重新开始？',
        sub: '桌面上的 ' + session.tableCards.length + ' 张牌会被收回，各牌堆回到满副状态。',
        okText: '收回重来'
      }).then(function (ok) {
        if (!ok) return;
        const count = session.tableCards.length;
        global.MoKa.sounds?.clear();
        doReset();
        global.MoKa.sounds?.play('shuffle', count);
      });
    } else doReset();
  }

  function renderNoDeck() {
    clearTableCards();
    promptForDeck(!D.listDeckSummaries().length);
  }
  function promptForDeck(noneAtAll) {
    if (els.pileStrip) els.pileStrip.innerHTML = '<div class="pile-empty">' +
      (noneAtAll ? '去牌库新建牌组' : '去牌库选择上桌的牌组') + '</div>';
    showCover('✦', noneAtAll ? '还没有牌组' : '还没有牌组上桌',
      noneAtAll ? '在牌库新建牌组，再添加猫卡。' : '点一下牌组右上角的圆圈，即可上桌。',
      '去牌库', function () { global.MoKa.app && global.MoKa.app.gotoScene('library'); });
    els.cover.classList.add('needs-deck');
  }

  function screenToWorld(sx, sy) {
    return { x: cam.x + (sx - fieldRect.width / 2) / cam.scale, y: cam.y + (sy - fieldRect.height / 2) / cam.scale };
  }
  function applyCam() {
    els.canvas.style.transform =
      'translate3d(' + (-cam.x * cam.scale + fieldRect.width / 2) + 'px,' +
      (-cam.y * cam.scale + fieldRect.height / 2) + 'px,0) scale(' + cam.scale + ')';
  }
  // 镜头边界: 允许在大范围世界内自由平移(类似地图), 避免"拖不动/顶边"
  // 范围足够覆盖正常摆放 + 任意设置的出生点; 找不到用「复位」回出生点
  function clampCam() {
    const HALF = WORLD_HALF - 400; // 别把视野拖到网格地面外
    cam.x = Math.max(-HALF, Math.min(HALF, cam.x));
    cam.y = Math.max(-HALF, Math.min(HALF, cam.y));
    cam.scale = Math.max(SCALE_MIN, Math.min(SCALE_MAX, cam.scale));
  }
  function resetCamera(animate) {
    cam.scale = 1;
    if (session && session.spawnOrigin) {
      // 复位到"发牌起点": 用户设过的出生点, 或发牌时自动落定的起点
      cam.x = session.spawnOrigin.x;
      cam.y = session.spawnOrigin.y;
    } else if (session && session.tableCards.length) {
      const c = centerOfCards();
      cam.x = c.x; cam.y = c.y;
    } else {
      cam.x = PAD + baseCardW() / 2;
      cam.y = PAD + baseCardH() / 2;
    }
    if (animate) els.canvas.classList.add('is-pan-smooth');
    clampCam(); applyCam();
    setTimeout(function () { els.canvas.classList.remove('is-pan-smooth'); }, 340);
  }
  function centerOfCards() {
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    session.tableCards.forEach(function (tc) {
      minX = Math.min(minX, tc.x); minY = Math.min(minY, tc.y);
      maxX = Math.max(maxX, tc.x + tc.w); maxY = Math.max(maxY, tc.y + tc.h);
    });
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
  }

  // 切入绒布只调镜头，不重排牌。设置页里桌面不可见，沿用最后一次有效尺寸。
  function fitClothView() {
    if (!session) return; // 冷启动由 init / startSession 负责第一次测量与定位。
    if (!session.tableCards.length) {
      session.spawnOrigin = null;
      resetCamera(false);
      return;
    }
    const box = centerOfCards();
    const side = clothSide(fieldRect);
    if (cam.scale === 1 && Math.abs(cam.x - box.x) * 2 + box.w <= side &&
        Math.abs(cam.y - box.y) * 2 + box.h <= side) return;
    const fit = Math.min(1, side / Math.max(box.w, box.h));
    // 牌分散到极远时，最小倍率也装不下，避免锁在两组牌之间的空白处。
    const last = session.tableCards[session.tableCards.length - 1];
    cam.x = fit < SCALE_MIN ? last.x + last.w / 2 : box.x;
    cam.y = fit < SCALE_MIN ? last.y + last.h / 2 : box.y;
    cam.scale = fit;
    clampCam(); applyCam();
  }

  function bindViewportGestures() {
    const pointers = new Map();
    let mode = null;
    let pinchPrev = { dist: 0, mx: 0, my: 0 };
    let startWorld = null;
    function rel(e) { return { x: e.clientX - fieldRect.left, y: e.clientY - fieldRect.top }; }

    els.playfield.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('.tcard, #et-layer')) return;
      if (viewLocked) return;
      pointers.set(e.pointerId, rel(e));
      try { els.playfield.setPointerCapture(e.pointerId); } catch (err) {}
      if (pointers.size === 1) {
        mode = 'pan';
        const p = rel(e);
        startWorld = screenToWorld(p.x, p.y);
      } else if (pointers.size === 2) {
        mode = 'pinch';
        const pts = Array.from(pointers.values());
        pinchPrev.dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        pinchPrev.mx = (pts[0].x + pts[1].x) / 2;
        pinchPrev.my = (pts[0].y + pts[1].y) / 2;
      }
    });
    els.playfield.addEventListener('pointermove', function (e) {
      if (viewLocked || !pointers.has(e.pointerId)) return;
      const p = rel(e);
      if (mode === 'pan' && pointers.size === 1) {
        cam.x = startWorld.x - (p.x - fieldRect.width / 2) / cam.scale;
        cam.y = startWorld.y - (p.y - fieldRect.height / 2) / cam.scale;
        pointers.set(e.pointerId, p);
        clampCam(); applyCam();
        return;
      }
      if (mode === 'pinch' && pointers.size >= 2) {
        pointers.set(e.pointerId, p);
        const pts = Array.from(pointers.values()).slice(0, 2);
        const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        if (pinchPrev.dist > 0 && Math.abs(dist - pinchPrev.dist) > 1) {
          const wm = screenToWorld(pinchPrev.mx, pinchPrev.my);
          cam.scale = Math.max(SCALE_MIN, Math.min(SCALE_MAX, cam.scale * (dist / pinchPrev.dist)));
          cam.x = wm.x - (pinchPrev.mx - fieldRect.width / 2) / cam.scale;
          cam.y = wm.y - (pinchPrev.my - fieldRect.height / 2) / cam.scale;
        }
        const dmx = mx - pinchPrev.mx, dmy = my - pinchPrev.my;
        if (Math.abs(dmx) > 0.5 || Math.abs(dmy) > 0.5) {
          cam.x -= dmx / cam.scale;
          cam.y -= dmy / cam.scale;
        }
        pinchPrev = { dist: dist, mx: mx, my: my };
        clampCam(); applyCam();
      }
    });
    function endPointer(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) mode = pointers.size === 1 ? 'pan' : null;
      if (pointers.size === 1) {
        const rest = pointers.entries().next().value;
        if (rest) startWorld = screenToWorld(rest[1].x, rest[1].y);
      }
    }
    els.playfield.addEventListener('pointerup', endPointer);
    els.playfield.addEventListener('pointercancel', endPointer);
  }

  // 默认固界，只锁镜头；两种模式下牌都可以拖动、翻面。
  let viewLocked = true;

  function clothSide(rect) {
    return Math.max(0, Math.min(rect.width, rect.height) - 2 * PAD);
  }

  // 与发牌共用同一个有效视口，不把顶栏、牌堆和底栏算进布面。
  function sizeCloth(rect) {
    if (!rect) return;
    els.playfield.style.setProperty('--cloth-size', clothSide(rect) + 'px');
  }

  // 开放时只锚定一次，平移和缩放直接复用牌的世界坐标变换。换花色不改变锚点。
  function anchorCloth() {
    const side = Math.max(3 * clothSide(fieldRect), Math.max(fieldRect.width, fieldRect.height) * 1.15) / cam.scale;
    els.cloth.style.setProperty('--wide-side', side + 'px');
    els.cloth.style.setProperty('--wide-x', (cam.x - side / 2) + 'px');
    els.cloth.style.setProperty('--wide-y', (cam.y - side / 2) + 'px');
  }

  function placeCloth() {
    els.playfield.classList.toggle('wide-cloth', !!els.cloth && !viewLocked);
    if (!els.cloth) return;
    if (viewLocked) {
      els.playfield.prepend(els.cloth);
      sizeCloth(fieldRect);
      fitClothView();
    } else {
      anchorCloth();
      els.ground.after(els.cloth);
    }
  }

  function refreshCloth() {
    if (!els.playfield) return;
    const key = global.MoKa.settings?.getCloth?.() || 'default';
    const active = key !== 'default';
    if (active) {
      if (!els.cloth) {
        els.cloth = document.createElement('span');
        els.cloth.id = 'table-cloth';
        els.cloth.className = 'velvet-surface';
        els.cloth.innerHTML = '<span class="cloth-print"></span>';
        els.cloth.setAttribute('aria-hidden', 'true');
        placeCloth();
      }
      els.cloth.dataset.cloth = key;
      const image = key === 'custom' && global.MoKa.settings.clothImage();
      if (image) els.cloth.style.setProperty('--cloth-image', 'url("' + image + '")');
      else els.cloth.style.removeProperty('--cloth-image');
      els.cloth.hidden = key === 'custom' && !image;
    } else if (els.cloth) {
      els.cloth.remove();
      els.playfield.style.removeProperty('--cloth-size');
      els.cloth = null;
      els.playfield.classList.remove('wide-cloth');
    }
    els.playfield.classList.toggle('has-cloth', active);
    applyTableMode();
  }

  function applyTableMode() {
    els.btnNavLock.setAttribute('aria-pressed', String(viewLocked));
    els.btnNavLock.setAttribute('aria-label', viewLocked ? '当前固界，点击切换到开放' : '当前开放，点击切换到固界');
  }

  function bindTableTools() {
    els.btnNavLock.addEventListener('click', function () {
      viewLocked = !viewLocked;
      if (els.cloth) placeCloth();
      applyTableMode();
      UI.toast(viewLocked ? '固界模式' : '开放模式');
    });
  }

  /* ---------- 左边缘拉线 →「桌面」抽屉（2026-09-18，用户选定 A 款） ----------
     一条极不显眼的竖线（两端渐隐、中段留断口，箭头嵌在断口里），往右拉出抽屉。
     交互：拖 = 跟手（面板同步露出、遮罩渐显）；点一下 = 开关；点面板外 = 收回。
     ★ 两个必须注意的点（都是踩过类似坑之后写下的）：
       ① 拉线是 #playfield 的子元素，pointerdown 必须 stopPropagation() ——
          不拦的话，事件冒泡到桌面的平移手势上，就成了"一边拉抽屉一边把桌子推走"。
       ② 拖动过程中**不能写 transition**，松手才写；否则跟手会有一层肉眼可见的延迟。 */
  const PD_W = 236;                      // 和 CSS 里的面板宽度保持一致
  const PD_OPEN_AT = 0.4;                // 松手时超过 40% 就展开
  const PD_ANIM_MS = 240;                // 与 pdApply 里那条 .24s transition 对齐
  let pdOpen = false, pdDrag = null, pdHideTimer = null;

  function pdParts() {
    return {
      wrap: document.getElementById('pull-drawer'),
      mask: document.getElementById('pd-mask'),
      panel: document.getElementById('pd-panel'),
      count: document.getElementById('pd-cnt'),
      handle: document.getElementById('edge-pull')
    };
  }
  // p: 0 = 全收起，1 = 全展开
  function pdApply(p, animate) {
    const e = pdParts();
    if (!e.wrap || !e.panel) return;
    const pct = Math.max(0, Math.min(1, p));
    e.panel.style.transition = animate ? 'transform .24s cubic-bezier(.2,.7,.3,1)' : 'none';
    e.panel.style.transform = 'translateX(' + (-PD_W + pct * PD_W).toFixed(1) + 'px)';
    e.mask.style.transition = animate ? 'opacity .24s ease' : 'none';
    e.mask.style.opacity = String(Math.min(1, pct * 1.2));   // 拉一点就把遮罩带上，手感更实
    e.wrap.style.pointerEvents = pct > 0.002 ? 'auto' : 'none';
    /* ★★ 2026-10-13（用户报的合成残影）：收起动画走完就把整层 visibility:hidden。
       病根：`.pull-drawer` 是 `position: fixed; inset: 0` 的全屏层，里面的面板做过
       transform 动画、还带 box-shadow —— Android WebView 会把它提升成独立合成层，
       并且**动画结束后不会自己撤下来**。紧接着「重来」把桌面整块重排
       （`resetSession` → `startSession`），重绘没覆盖到的底部区域就留着抽屉遮罩的
       旧像素 = 屏幕底部一条灰色残影；切一下底部栏（换场景，整层重绘）才消失。
       用户原话：「占卜桌→任意抽几张牌→侧边栏里的洗牌/重来→屏幕底部会留下侧边栏的残留」。
       不抽牌不复现，是因为 `resetSession(true)` 在桌上没牌时直接 return、压根不重排。
       这里让层在收起后彻底退场，重排就没有"旧像素"可留。 */
    if (pdHideTimer) { clearTimeout(pdHideTimer); pdHideTimer = null; }
    if (pct > 0.002) {
      e.wrap.style.visibility = 'visible';
    } else if (!animate) {
      e.wrap.style.visibility = 'hidden';
    } else {
      pdHideTimer = setTimeout(function () {
        pdHideTimer = null;
        if (pdOpen) return;                  // 动画途中又被拉开了 → 保持可见
        e.wrap.style.visibility = 'hidden';
      }, PD_ANIM_MS + 30);
    }
  }
  function pdRefreshCount() {
    const e = pdParts();
    if (!e.count) return;
    const n = session ? session.tableCards.length : 0;
    // 只写子元素（按钮里还有图标的话写 textContent 会把它抹掉，这个坑踩过三次了）
    e.count.innerHTML = n === 0 ? '桌上还没有牌' : '桌上 <b>' + n + '</b> 张牌';
  }
  /* ---------- 主桌引导：拉线 → 牌桌手势 ---------- */
  const PULL_TUT_KEY = 'moka.tut.pull.v1';
  const showPullTut_ = showPullTut;   // 测试钩子（下划线结尾）
  let onTable = false, followDrawer = false, hasNext = true, pullWriteFailed = false;
  function pullTutSeen() {
    try { return pullWriteFailed || localStorage.getItem(PULL_TUT_KEY) === '1'; } catch (e) { return true; }
  }
  function markPullTutSeen() {
    try { localStorage.setItem(PULL_TUT_KEY, '1'); } catch (e) { pullWriteFailed = true; }
  }
  // 看到拉线提示后先锁 5 秒，锁内按钮、空白、返回均不翻页；实际操作优先。
  const TUT_LOCK_MS = 5000;
  let tutLockUntil = 0, tutTick = null;
  function tutRender() {
    const btn = document.getElementById('et-ok');
    if (!btn) return;
    const left = Math.ceil((tutLockUntil - Date.now()) / 1000);
    const label = hasNext ? '下一步：牌桌手势' : '知道了';
    btn.textContent = label + (left > 0 ? ' · ' + left : '');
    btn.classList.toggle('is-wait', left > 0);
    btn.setAttribute('aria-disabled', String(left > 0));
    if (left <= 0) tutStopTick();
  }
  function tutStopTick() {
    if (tutTick) { clearInterval(tutTick); tutTick = null; }
    tutLockUntil = 0;
  }
  function showPullTut(next = true) {
    const l = document.getElementById('et-layer');
    if (!l) return;
    const scene = document.getElementById('scene-table');
    if (scene && !scene.classList.contains('is-active')) return;   // 人已经走了，下次再说
    hasNext = next;
    l.querySelector('.et-step').hidden = !hasNext;  // 第二步已读时只补拉线提示
    l.classList.remove('is-hidden');
    l.setAttribute('aria-hidden', 'false');
    const h = document.getElementById('edge-pull');
    if (h) { h.classList.remove('is-demo'); void h.offsetWidth; h.classList.add('is-demo'); }  // 让它自己探一下头
    tutStopTick();
    tutLockUntil = Date.now() + TUT_LOCK_MS;
    tutRender();
    tutTick = setInterval(tutRender, 200);
  }
  // 仅用户主动翻页（按钮、点空白、返回）记读并立即接第二步。强收不代表完成。
  function closePullTut(mark, force) {
    const l = document.getElementById('et-layer');
    if (!l || l.classList.contains('is-hidden')) return;
    const locked = Date.now() < tutLockUntil;
    if (!force && locked) return;                         // 锁着：点按钮 / 点空白 / 按返回 一律当没点
    tutStopTick();
    l.classList.add('is-hidden');
    if (l.contains(document.activeElement)) document.activeElement.blur();
    l.setAttribute('aria-hidden', 'true');
    const h = document.getElementById('edge-pull');
    if (h) h.classList.remove('is-demo');
    if (!force && mark !== false) {
      markPullTutSeen();
      if (hasNext) global.MoKa.gestureGuide?.next(guideIdle);
    }
  }
  function guideIdle() {
    const pile = activePile();
    return onTable && pile && pile.cardCount > 0 && !session.tableCards.length && !pdOpen && !pdDrag && !trayOpen;
  }
  function leaveTable() {
    global.MoKa.viewer.cancelTap();
    onTable = followDrawer = false;
    global.MoKa.gestureGuide?.leave();
    closePullTut(false, true);
    if (pdOpen || pdDrag) {
      pdDrag = null;
      pdParts().handle.classList.remove('is-drag');
      closePullDrawer();
    }
  }

  // 抽牌、开扇只让出当前桌面；不代替用户确认第一步，否则下次只剩第二步。
  function startedPlaying() {
    followDrawer = false;
    global.MoKa.gestureGuide?.cancel();
    if (!pullTutSeen()) closePullTut(false, true);
  }

  function openPullDrawer() {
    const e = pdParts();
    if (!e.wrap) return;
    // 真拉开了就越过 5 秒锁；不要让手势图盖住刚打开的抽屉。
    if (!pullTutSeen()) followDrawer = true;
    global.MoKa.gestureGuide?.cancel();
    closePullTut(false, true);
    markPullTutSeen();
    pdOpen = true;
    pdRefreshCount();
    e.wrap.classList.add('is-open');
    e.wrap.setAttribute('aria-hidden', 'false');
    pdApply(1, true);
  }
  function closePullDrawer() {
    const e = pdParts();
    if (!e.wrap) return;
    pdOpen = false;
    e.wrap.classList.remove('is-open');
    e.wrap.setAttribute('aria-hidden', 'true');
    pdApply(0, true);
    if (followDrawer && guideIdle()) {
      global.MoKa.gestureGuide?.enter(guideIdle, { delay: PD_ANIM_MS + 60 });
    }
    followDrawer = false;
  }
  function togglePullDrawer() { if (pdOpen) closePullDrawer(); else openPullDrawer(); }

  function bindEdgePull() {
    const e = pdParts();
    if (!e.handle) return;
    const p0 = function () { return pdOpen ? 1 : 0; };
    const at = function (clientX) {
      const dx = clientX - pdDrag.x;
      return Math.max(0, Math.min(1, pdDrag.p0 + dx / PD_W));
    };
    e.handle.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();                      // ★ 别让桌面跟着一起平移
      try { e.handle.setPointerCapture(ev.pointerId); } catch (err) {}
      pdDrag = { x: ev.clientX, p0: p0(), moved: 0, t: Date.now() };
      e.handle.classList.add('is-drag');
      pdApply(pdDrag.p0, false);
    });
    e.handle.addEventListener('pointermove', function (ev) {
      if (!pdDrag) return;
      ev.stopPropagation();
      const dx = ev.clientX - pdDrag.x;
      if (Math.abs(dx) > pdDrag.moved) pdDrag.moved = Math.abs(dx);
      pdApply(at(ev.clientX), false);
    });
    const finish = function (ev, cancelled) {
      if (!pdDrag) return;
      const dx = (ev.clientX || 0) - pdDrag.x;
      const dt = Date.now() - pdDrag.t;
      const p = at(ev.clientX || pdDrag.x);
      const moved = pdDrag.moved;
      pdDrag = null;
      e.handle.classList.remove('is-drag');
      if (cancelled) { pdOpen ? pdApply(1, true) : pdApply(0, true); return; }
      // 没怎么动、又按得快 → 是"点了一下"，开关一次
      if (moved < 6 && dt < 320) { togglePullDrawer(); return; }
      if (p >= PD_OPEN_AT) openPullDrawer(); else closePullDrawer();
    };
    e.handle.addEventListener('pointerup', function (ev) { finish(ev, false); });
    e.handle.addEventListener('pointercancel', function (ev) { finish(ev, true); });
    // 点遮罩收回（遮罩盖住整个桌面，所以抽屉开着时桌面手势天然不会被打到）
    if (e.mask) e.mask.addEventListener('click', function () { if (pdOpen) closePullDrawer(); });
    // 首次提示：点「下一步」或点提示外，都进入手势图
    const etOk = document.getElementById('et-ok');
    if (etOk) etOk.addEventListener('click', function (ev) { ev.stopPropagation(); closePullTut(true); });
    const etScrim = document.getElementById('et-scrim');
    if (etScrim) etScrim.addEventListener('click', function () { closePullTut(true); });
    const etCard = document.getElementById('et-card');
    if (etCard) etCard.addEventListener('click', function (ev) { ev.stopPropagation(); });
    const row = document.getElementById('pd-reset');
    if (row) row.addEventListener('click', function () {
      closePullDrawer();
      resetSession(true);                        // 原右栏那颗「重来」的活，原样接过来
    });
    pdApply(0, false);                           // 初始收起（不带动画）
  }

  /* ---------- 起点不再需要用户设了（2026-09-18） ----------
     原来是：一颗「起点」按钮，点一下回到起点、长按新建起点。
     现在改成**移到哪儿、就在哪儿开张** —— 你在发牌前把屏幕移到想放牌的位置，
     下一张牌就从当前视野中心开始发（见 ensureOrigin）。
     于是「回到起点」和「新建起点」这两个动作都不需要存在了，按钮整颗删掉。
     顺带把桌面上的「起点十字标记」也删了：新起点永远在视野中心，
     标记就永远停在屏幕正中，等于没有信息，只是噪音。 */

  /* ---------- 尺寸 ---------- */
  function baseCardW() {
    const css = getComputedStyle(document.documentElement);
    const w = parseFloat(css.getPropertyValue('--card-w'));
    return isNaN(w) ? 110 : w;
  }
  function baseCardH() {
    const css = getComputedStyle(document.documentElement);
    const h = parseFloat(css.getPropertyValue('--card-h'));
    return isNaN(h) ? 167 : h;
  }
  // 牌只能在"世界地面"范围内摆放(超出会到网格外)
  function clampToCanvas(x, y, w, h) {
    const lim = WORLD_HALF - 60;
    const mx = lim - w, my = lim - h;
    return {
      x: Math.max(-lim, Math.min(x, mx)),
      y: Math.max(-lim, Math.min(y, my))
    };
  }

  /* ---------- 排布/发牌 ---------- */
  function gridCols() {
    const w = baseCardW() + GRID_GAP;
    return Math.max(1, Math.floor((fieldRect.width - PAD * 2 + GRID_GAP) / w));
  }
  // 起点 = **视野中心那个世界点**（发牌时牌的中心压在它上面，见 dealToDesk）。
  /* 发牌起点（2026-09-18 起**自动**锚定）
     ------------------------------------------------------------------
     规则只有一句：**发牌前，如果视野跟上次锚定时不一样，就把起点重新锚到当前视野中心。**
     （"起点"= 桌面可视区的正中心那个世界点；牌以**自己的中心**对齐它，所以新牌就出现在屏幕正中。）
       · 没动过屏幕 → 起点不动，牌继续从原处向右下错位叠放（保持原来的排布习惯）；
       · 动过屏幕   → 起点 = 新视野中心，错位计数归零，下一张从新地方重新开始叠。
     用"比较摄像头"来判断，而不是去 hook 平移/缩放的每个回调 ——
     后者要改三处手势代码，这里只动一个函数，而且天然覆盖复位、双指捏合、边界钳制等所有路径。 */
  function ensureOrigin() {
    if (!session) return { x: 0, y: 0 };
    const wc = screenToWorld(fieldRect.width / 2, fieldRect.height / 2);
    const o = session.originCam;
    const moved = !session.spawnOrigin || !o ||
      Math.abs(o.x - cam.x) > 1 ||
      Math.abs(o.y - cam.y) > 1 ||
      Math.abs(o.scale - cam.scale) > 0.002;
    if (moved) {
      session.spawnOrigin = { x: wc.x, y: wc.y };
      session.spawnCount = 0;                       // 新起点 → 从第一格重新错位
      session.originCam = { x: cam.x, y: cam.y, scale: cam.scale };
    }
    return session.spawnOrigin;
  }
  // 全桌自动排队(仅"手动收拢整理"时使用; 正常发牌不再调用, 避免挪动玩家摆好的牌)
  function relayoutDesk(animate) {
    if (!session || !session.tableCards.length) return;
    measureField();
    const cols = Math.max(1, gridCols());
    const bw = baseCardW(), bh = baseCardH();
    session.tableCards.forEach(function (tc, i) {
      const col = i % cols, row = Math.floor(i / cols);
      const p = clampToCanvas(PAD + col * (bw + GRID_GAP), PAD + row * (bh + GRID_GAP), bw, bh);
      tc.x = p.x; tc.y = p.y; tc.w = bw; tc.h = bh;
      applyCardRect(tc, animate);
    });
  }
  // 设置页改了「牌面默认大小」后，把桌面上已经发出的牌一起改成新尺寸
  // （位置不动，只改宽高；返回受影响的张数）
  function refreshCardSize() {
    if (!session || !session.tableCards) return 0;
    const w = baseCardW(), h = baseCardH();
    session.tableCards.forEach(function (tc) {
      tc.w = w; tc.h = h;
      applyCardRect(tc, false);
    });
    return session.tableCards.length;
  }

  function applyCardRect(tc, animate) {
    tc.el.style.width = tc.w + 'px';
    tc.el.style.height = tc.h + 'px';
    tc.el.style.left = tc.x + 'px';
    tc.el.style.top = tc.y + 'px';
    if (animate) tc.el.classList.add('is-reloc');
  }

  function cardCenter(drop, w, h) {
    if (drop) {
      // 在屏幕上先给牌留半张的边距，再按当前镜头换算到世界坐标。
      const r = measureField();
      const dx = Math.min(r.width, w * cam.scale) / 2;
      const dy = Math.min(r.height, h * cam.scale) / 2;
      return screenToWorld(
        Math.max(dx, Math.min(r.width - dx, drop.x - r.left)),
        Math.max(dy, Math.min(r.height - dy, drop.y - r.top))
      );
    }
    // 只有自动发牌才占错位格；先锚定再取计数，镜头移动时会重置计数。
    const org = ensureOrigin();
    // 固界时下一格装不下整张牌就从中心重新起叠，开放模式仍可沿桌面铺开。
    if (els.cloth && viewLocked) {
      const side = clothSide(fieldRect) / cam.scale;
      if (w + 2 * session.spawnCount * 10 > side || h + 2 * session.spawnCount * 14 > side) {
        session.spawnCount = 0;
      }
    }
    const n = session.spawnCount++;
    return { x: org.x + n * 10, y: org.y + n * 14 };
  }

  function dealToDesk(card, animate, sourceDeckId, drop) {
    if (!session) return null;
    // 牌背配置: 从来源牌组取(默认当前激活牌堆)
    const srcId = sourceDeckId || (activePile() ? activePile().deckId : null);
    const srcDeck = srcId ? D.findDeck(srcId) : null;
    const back = srcDeck ? {
      image: srcDeck.backImage,
      template: srcDeck.backTemplate,
      color: srcDeck.backColor,
      paper: srcDeck.paper,
      edge: srcDeck.backEdge !== false     // 纸边：默认开
    } : {};
    const useRev = srcDeck ? !!srcDeck.useRev : false;
    const isRev = useRev && RND.bit() === 1;
    const tcard = {
      card: card, x: 0, y: 0, w: baseCardW(), h: baseCardH(),
      flipped: false, moved: !!drop, rev: isRev,
      paper: srcDeck && srcDeck.paper, faceEdge: srcDeck && srcDeck.faceEdge, backEdge: srcDeck && srcDeck.backEdge,
      deckId: srcId || null,        // ★ 2026-11-30：牌面徽记按"这副牌"判身份，随牌记住来源
    };
    const el = document.createElement('div');
    el.className = 'tcard' + (animate ? ' is-spawn' : '') + (isRev ? ' rev' : '');
    const faceOpt = { turnable: true, edge: srcDeck ? (srcDeck.faceEdge !== false) : true, deck: srcDeck };   // 牌面纸边 + 徽记身份
    el.innerHTML = '<div class="tcard-inner">' + UI.faceHTML(card, faceOpt) + UI.backHTML('猫卡', back) + '</div>';
    UI.setCardRadius(el, srcDeck);
    UI.setCardDepth(el, srcDeck || {});
    tcard.el = el;
    session.tableCards.push(tcard);

    const w = tcard.w, h = tcard.h;
    const center = cardCenter(drop, w, h);
    const p = clampToCanvas(center.x - w / 2, center.y - h / 2, w, h);
    tcard.x = p.x; tcard.y = p.y;
    applyCardRect(tcard, false);
    els.canvas.appendChild(el);
    if (drop) global.MoKa.fan.land(el);

    bindCardPointer(el, tcard);
    bringToFront(el);
    if (animate) setTimeout(function () { el.classList.remove('is-spawn'); }, 350);

    els.hint.classList.add('is-hidden');
    // 不重排桌面: 保证玩家已摆好的牌不被挪动
    return tcard;
  }

  function clearTableCards() {
    if (els.canvas) {
      els.canvas.querySelectorAll('.tcard').forEach(function (n) { n.remove(); });
    }
  }

  /* ---------- 抽牌: 从当前激活堆 ---------- */
  function onDraw() {
    if (!session) return;
    startedPlaying();  // 牌堆栏在 #playfield 之外；不能让提示罩住刚抽到的牌。
    const pile = activePile();
    if (!pile) { UI.toast('还没有牌堆'); return; }
    const remaining = pileRemainingCards(pile);
    if (remaining.length === 0) {
      const d = D.findDeck(pile.deckId);
      if (d && d.cards.length === 0) UI.toast('这个牌堆没有猫卡，去牌库添加吧');
      else UI.toast('「' + pile.name + '」抽完了，点「重来」洗回满副');
      return;
    }
    drawCard(pile, RND.pick(remaining));
    hideCover();
  }

  // 手选和随机抽牌共用一次实时计数，只同步当前堆的角标、厚度和语义。
  function drawCard(pile, card, tile, drop) {
    pile.drawn.add(card.id);
    dealToDesk(card, !drop, pile.deckId, drop);
    if (!drop) global.MoKa.sounds?.play('deal', tile ? 'pick' : 'pile');
    const deck = D.findDeck(pile.deckId);
    const left = remainingCount(pile, deck);
    if (!updatePile(pile, left)) renderPileStrip();
    if (!trayOpen) return;
    if (!tile) {
      for (const el of els.trayGrid.children) {
        if (el.dataset.id === card.id) { tile = el; break; }
      }
    }
    if (tile) tile.remove();
    if (!left) trayClose();
    else global.MoKa.fan.layout(els.trayLayer);
  }


  /* ---------- 拖牌 vs 点按 ---------- */
  /* ★ 2026-10-15：拖动 / 点按的**唯一**阈值（屏幕像素）。
     原来 move 里写 6、up 里写 14 —— 两个魔数两处判定，于是 6~14px 那一段成了鬼区间：
     牌已经跟着手指走了（还放大 1.06），抬手却走"点按"分支 → 弹回原位 + 自己翻面。
     用户按着想微调对齐一下，看到的就是"牌不听使唤、老是乱翻"。 */
  const TAP_SLOP = 10;
  function bindCardPointer(el, tc) {
    let sx = 0, sy = 0, ox = 0, oy = 0;
    let dragging = false, moved = false;
    let settleTimer = null;
    function cancelSettle() {
      if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
      el.classList.remove('is-settle', 'no-trans');
    }
    /* ★ 2026-09-21：**认第一根手指**。原来 pointerdown 不判 pointerId ——
       同一张牌上落下第二根手指（想捏合缩放、或拇指搭在牌上）时，sx/sy/ox/oy 被第二根
       直接覆盖，等第一根抬起时 dx 就成了"两根手指之间的距离"（实测 85px）→
       牌被甩到别处；随后第二根手指抬起时位移只有几像素 → 被当成"点按"→ 牌又被翻开。
       现在只接受第一个 pointerId，move/up 也只认它。 */
    let activePid = null, motion = null;
    const wasHeld = global.MoKa.viewer.bindTurn(el, tc, () => tc.flipped && activePid === null).held;
    el.addEventListener('pointerdown', function (e) {
      if (activePid !== null) return;          // 已经有手指在操作这张牌了，忽略后来者
      activePid = e.pointerId;
      motion = global.MoKa.sounds?.trackDrag(e);
      e.preventDefault();
      e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      cancelSettle();
      /* ★ 2026-10-15：**手指一落下就接管 transform**。
         CSS 动画（Animation origin）在级联里高于内联 style，`is-spawn` 存续的 340ms 里
         .tcard 的 transform 归 spawn 动画所有 —— 实测：发牌后立刻写内联
         translate3d(50px,50px,0) scale(1.06)，getComputedStyle 读到的还是 matrix(0.5,…)，
         牌一动不动；340ms 一到动画摘除，内联值立刻生效，牌"啪"地跳到手指当前位置。
         连点抽牌后立刻拖刚发出的那张，就是这个手感（看着像按空了）。 */
      el.classList.remove('is-spawn');
      sx = e.clientX; sy = e.clientY;
      ox = tc.x; oy = tc.y;
      dragging = false; moved = false;
      el.classList.add('is-drag');
      /* ★ 2026-11-13 用户：拖动和点击都要把牌抬到最上面（A/B/C/D 叠着，碰 A 时 A 在最顶）。
         手指一落下就抬 —— 点击、拖动共用这一条，不用两套分支。 */
      bringToFront(el);
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerId !== activePid) return;      // 别理第二根手指
      if (!el.hasPointerCapture) return;
      try { if (!el.hasPointerCapture(e.pointerId)) return; } catch (err) { return; }
      motion?.move(e);
      const dx = (e.clientX - sx) / cam.scale;
      const dy = (e.clientY - sy) / cam.scale;
      if (!moved && Math.hypot(dx, dy) * cam.scale > TAP_SLOP) {
        moved = true; dragging = true;
        global.MoKa.sounds?.cancelFlip(el);
      }
      if (dragging) {
        const p = clampToCanvas(ox + dx, oy + dy, tc.w, tc.h);
        UI.dragLight(tc, dx, dy, TAP_SLOP / cam.scale);
        el.style.transform = 'translate3d(' + (p.x - ox) + 'px,' + (p.y - oy) + 'px,0) scale(1.06)';
      }
    });
    el.addEventListener('pointerup', function (e) {
      if (e.pointerId !== activePid) return;      // 第二根手指抬起 → 什么都不做（更不许当点按翻牌）
      activePid = null;
      const released = motion;
      motion = null;
      el.classList.remove('is-drag');
      UI.resetLight(el);
      /* ★ 2026-10-15：判定口径统一到 TAP_SLOP（原来这里是 14、move 里是 6）。
         轻微手抖（< TAP_SLOP）仍算点按 —— 否则一点牌就"翻面 + 弹不出说明"；
         而只要真的移动过（moved），就**一律提交拖动**，不再拿屏幕位移二次判定。 */
      if (moved) {
        dragging = false;
        global.MoKa.viewer.cancelTap();
        tc.moved = true;
        const dx = (e.clientX - sx) / cam.scale;
        const dy = (e.clientY - sy) / cam.scale;
        const p = clampToCanvas(ox + dx, oy + dy, tc.w, tc.h);
        tc.x = p.x; tc.y = p.y;
        el.style.left = tc.x + 'px';
        el.style.top = tc.y + 'px';
        el.style.transform = '';
        el.classList.add('is-settle', 'no-trans');
        global.MoKa.sounds?.play('drop', released?.release(e));
        settleTimer = setTimeout(function () {
          el.classList.remove('is-settle', 'no-trans');
          settleTimer = null;
        }, 200);
        return;
      }
      el.style.transform = '';
      if (wasHeld()) global.MoKa.viewer.cancelTap();
      else onCardTap(tc, e.clientX, e.clientY);
    });
    el.addEventListener('pointercancel', cancelDrag);
    el.addEventListener('lostpointercapture', cancelDrag);
    function cancelDrag(e) {
      if (e.pointerId !== activePid) return;
      activePid = null;
      global.MoKa.viewer.cancelTap();
      motion = null;
      el.classList.remove('is-drag');
      UI.resetLight(el);
      el.style.transform = '';
      dragging = false; moved = false;
    }
  }

  /* ---------- 点按翻面/牌义 ---------- */
  function onCardTap(tc, x, y) {
    global.MoKa.viewer.tapCard(session, tc, x, y, openMeaning, afterWithdraw);
  }
  function afterWithdraw(deckId) {
    if (fieldVisible() && !updatePile(session.pilesById.get(deckId))) renderPileStrip();
    if (deckId === session.activePileId) refreshTray();
    showFieldTip();
  }
  let _meaningOpenedAt = 0;
  function openMeaning(tc) {
    const { card, rev, deckId } = tc;
    const layer = els.meaningLayer;
    const dk = deckId ? D.findDeck(deckId) : null;
    UI.setCardRadius(layer, dk);
    _meaningOpenedAt = Date.now();
    // 注意: 牌义是用户自由输入 / 可随牌组 ZIP 从外部导入的文本,
    // 必须 esc 后再入模板 —— 否则 <b> 之类会被当 HTML 解析(导入的牌组可以借此注入标签)。
    // 换行不用转 <br>: .meaning-body 有 white-space: pre-wrap, 原样保留。
    layer.innerHTML =
      '<div class="meaning-panel" role="dialog" aria-modal="true">' +
        '<div class="meaning-head">' +
          // 牌面缩略图：点它（或右边那个放大镜）进全屏查看器。
          // 缩略图本身就是"这里能放大"的暗示，比只放一个图标更直白。
          '<div class="mh-face" id="mh-face" role="button" tabindex="0" aria-label="点按放大，长按旋转牌面">' +
            '<div class="cv-card' + global.MoKa.viewer.classes(tc) + '">' + UI.faceHTML(card, { deck: dk, turnable: true }) + '</div>' +
          '</div>' +
          '<div style="flex:1;min-width:0">' +
            '<div class="mh-name">' + UI.esc(card.name || card.keyword || '猫卡') + '</div>' +
            (card.name && card.keyword ? '<div class="mh-keyword">关键词 · <b>' + UI.esc(card.keyword) + '</b></div>' : '') +
            (rev ? '<div class="mh-rev">逆位</div>' : '') +
          '</div>' +
          '<button type="button" class="mh-lens" id="mh-lens" aria-label="放大查看牌面">' +
            '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="meaning-body">' +
          '<div class="meaning-label">牌义「说明」</div>' +
          // 牌面句当索引：有就印在第一段；没有就不印，正文照常从下面开始。
          // 空值是正常状态 —— 索引句与正文第一句重复时就不该印两遍（「对象a」那张，用户有意删的）。
          (card.faceText ? '<div class="meaning-index">' + UI.esc(card.faceText) + '</div>' : '') +
          UI.esc(card.meaning || '（这张卡还没有「说明」，可以去牌库编辑补充。）') +
        '</div>' +
        '<div class="meaning-foot">' +
          '<button type="button" class="btn btn-ghost btn-close" style="flex:1">关闭</button>' +
        '</div>' +
      '</div>';
    layer.classList.remove('is-hidden');
    layer.querySelector('.btn-close').addEventListener('click', hideMeaning);
    global.MoKa.viewer.bindThumb(layer, tc, () => openViewer(card, rev, deckId, tc));
  }

  function openViewer(card, rev, deckId, tc) {
    global.MoKa.viewer.open(els.meaningLayer, tc || {card, rev}, deckId ? D.findDeck(deckId) : null);
  }

  // 关掉查看器；返回 true 表示"确实关了一个"（返回键靠这个决定要不要吃掉这次返回）
  function closeViewer() {
    return global.MoKa.viewer.close(els.meaningLayer);
  }

  function hideMeaning() {
    global.MoKa.viewer.cancelTap();
    closeViewer();                       // 收起弹层时顺手把查看器也收掉
    els.meaningLayer.classList.add('is-hidden');
  }

  /* ============================================================
   * 底部牌扇 (从当前激活堆)
   * ============================================================ */
  let trayOpen = false;
  function openFanForPile(deckId) {
    if (!fieldVisible() || !selectPile(deckId)) return false;
    trayOpen_();
    return trayOpen;
  }
  function trayOpen_() {
    if (!session) return;
    const pile = activePile();
    if (!pile) { UI.toast('还没有牌堆'); return; }
    const cards = pileRemainingCards(pile);
    if (!cards.length) {
      if (trayOpen) trayClose();
      UI.toast(pile.cardCount ? '当前牌堆已抽完，点「重来」或换一副' : '这个牌堆没有猫卡，去牌库添加吧');
      return;
    }
    startedPlaying();
    global.MoKa.viewer.cancelTap();
    renderTrayGrid(cards);
  }
  function trayClose() {
    global.MoKa.fan.hide(els.trayLayer);
    els.trayGrid.style.removeProperty('--tray-back');
    trayOpen = false;
  }
  function refreshTray() { if (trayOpen && fieldVisible()) renderTrayGrid(); }

  function renderTrayGrid(cards) {
    const pile = activePile();
    const deck = pile && D.findDeck(pile.deckId);
    if (!deck) return trayClose();
    if (!cards) cards = pileRemainingCards(pile);
    if (!cards.length) return trayClose();
    autoShuffleIfNeeded(pile, cards);
    const edgeCls = (deck.backEdge !== false) ? ' is-edge' : '';   // 纸边跟着这副牌组的设定
    const url = global.MoKa.fan.backUrl(els.trayLayer,deck);
    els.trayGrid.style.setProperty('--tray-back', url);
    const backMark = (url ? '<span class="tc-img" style="background-image:var(--tray-back)"></span>'
      : UI.backThumbInner(deck, 'tc-tpl', 'tc-logo')) + (edgeCls ? UI.paperHTML(deck.paper, true) : '');
    // 保持本局洗牌顺序；洗牌后新增的牌排在末尾。
    const remaining = new Set(cards.map(c => c.id));
    const ids = pile.trayOrder.filter(id => remaining.delete(id));
    els.trayGrid.innerHTML = ids.concat(Array.from(remaining)).map(id =>
      '<button type="button" class="tray-card' + edgeCls + '" data-id="' + UI.esc(id) +
      '" aria-label="抽牌">' + backMark + '</button>').join('');
    trayOpen = true;
    global.MoKa.fan.show(els.trayLayer, deck);
  }

  // 每副牌堆每局第一次展开时洗一次。
  function autoShuffleIfNeeded(pile, cards) {
    if (pile.autoShuffled) return;
    pile.trayOrder = RND.shuffle(cards.map(c => c.id));
    pile.autoShuffled = true;
  }

  function onTrayCardClick(e) {
    pickFanCard(e.target.closest('.tray-card'));
  }

  function dropFanCard(tile, clientX, clientY) {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
    return pickFanCard(tile, { x: clientX, y: clientY });
  }

  function pickFanCard(tile, drop) {
    // 换堆、刷新或已经取走的旧节点均不可再次取牌。
    if (!trayOpen || !fieldVisible() || !tile || tile.parentNode !== els.trayGrid) return false;
    const pile = activePile();
    const id = tile.dataset.id;
    if (!pile || pile.drawn.has(id)) return false;
    const deck = D.findDeck(pile.deckId);
    const card = deck && deck.cards.find(c => c.id === id);
    if (!card) return false;
    drawCard(pile, card, tile, drop);
    return true;
  }

  /* ---------- UI 同步 ---------- */
  function showFieldTip() {
    if (!session) return;
    if (session.tableCards.length === 0 && session.piles.some(p => p.cardCount > 0)) {
      els.hint && els.hint.classList.remove('is-hidden');
    } else {
      els.hint && els.hint.classList.add('is-hidden');
    }
  }

  /* ---------- 引导覆盖层 ---------- */
  function showCover(icon, title, sub, actionText, onAction, secondaryText) {
    els.cover.classList.remove('needs-deck');
    els.coverIcon.textContent = icon || '✦';
    els.coverTitle.textContent = title || '';
    els.coverSub.textContent = sub || '';
    els.btnCoverAction.textContent = actionText || '好';
    els.btnCoverAction.onclick = onAction || (function () { hideCover(); });
    const sec = els.btnCoverSecondary;
    if (secondaryText) {
      sec.textContent = secondaryText;
      sec.style.display = '';
      sec.onclick = hideCover;
    } else sec.style.display = 'none';
    els.cover.classList.remove('is-hidden');
  }
  function hideCover() { els.cover.classList.add('is-hidden'); }

  /* ---------- 对外接口 ---------- */
  global.MoKa = global.MoKa || {};
  global.MoKa.table = {
    init, openTable, leaveTable, playDeck, resetSession, syncPiles,
    showCover, hideCover, onCardTap,
    // hideMeaning / closeViewer 必须导出：index.html 的系统返回键要靠它们
    // （之前漏了 hideMeaning，返回键那句一直在抛错被 try 吞掉 → 弹层关不掉）
    hideMeaning, openViewer, closeViewer,
    // 左边缘抽屉 + 首次提示：系统返回键要先收它们
    closePullDrawer, openPullDrawer,
    // 自跑测试用（下划线结尾是本项目的测试钩子约定）
    closePullTut, showPullTut_, _pullTutKey: PULL_TUT_KEY,
    _tutLockMs: TUT_LOCK_MS,                                  // 走查断言用
    _tutUnlockNow: function () { tutLockUntil = 0; tutRender(); },  // 走查里把 5 秒拨过去
    trayOpen_: trayOpen_, trayClose, refreshTray, relayoutDesk, dealToDesk, refreshCardSize,
    resetCamera, refreshCloth, renderPileStrip,
    // 自跑测试用：只读快照（下划线结尾 = 本项目的测试钩子约定，和 trayOpen_ 一样）
    snapshot_: function () {
      if (!session) return null;
      return {
        tableCards: session.tableCards.length,
        // 镜头也一起给出去：验证「起点跟着视野走」时，要能拿到真实的平移量
        // （屏幕坐标那套在无头环境里量不出来，只能量 cam 的差）
        cam: { x: cam.x, y: cam.y, scale: cam.scale },
        activePileId: session.activePileId,
        tableCardIds: session.tableCards.map(function (t) { return t.card && t.card.id; }),
        piles: session.piles.map(function (p) {
          const dk = D.findDeck(p.deckId);
          return {
            deckId: p.deckId, name: p.name,
            // ★ cardCount 用**实时**张数：界面早就统一成实时了（§27），
            //   这里的 p.cardCount 是会话快照、会过期，拿它当"模型"会自己骗自己。
            cardCount: dk ? dk.cards.length : 0,
            snapCardCount: p.cardCount,        // 快照值留着，出问题时能对照
            drawn: p.drawn.size, drawnIds: Array.from(p.drawn)
          };
        })
      };
    }
  };
})(window);
