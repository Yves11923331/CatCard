/* ============================================================
 * 猫卡 · 单屏编辑器「鲸造」(editor.js)
 * ------------------------------------------------------------
 * 2026-10-11 重构：把旧的「信息屏 + 全屏画布页」两屏合并成**一个全屏编辑页**。
 * 定位 = 图片制作器（感觉翻译器）：先挑底子、填内容、再微调、能带走。
 *
 *   上：画布 —— 一整屏就是一张牌。点文字选中、拖动挪位置、
 *       双击改字、双指捏合缩放字号；图片模式下拖动图片、捏合缩放图片。
 *   下：工具坞 —— 第一个常显组「底子」（17 个主题色卡预览 + 让整副都这样），
 *       位置/字号常显；字体/样式/牌面/图片/内容与牌义/更多 分组折叠。
 *
 * 相对旧版的**根本性增量**：
 *   1. 撤销 / 重做（50 步命令栈，所有改动可回退）
 *   2. 草稿自动保存到 localStorage（中途退出/闪退可恢复）
 *   3. 双击文字块直接改字（不再回"信息屏"改内容）
 *   4. 双指捏合缩放字号（不再只靠滑条）
 *   5. 39 款样式改**实况预览网格**（与台面共用 ui.js chipHTMLFor —— 预览即台面）
 *   6. 起手式「挑底子」：主题一键套用（牌面底色+质感+两块文字样式打包）
 *   7. 牌面底色可单卡设定（faceBg）；纸边由牌组统一设定（牌背设定页）
 *   8. 图片 = 真图层：拖动平移 / 捏合缩放 / 滤镜（imgScale/imgX/imgY/imgFilter）
 *   9. 复制这张卡（cloneCard）
 *   10. 导出牌面 / 牌背为高清 PNG（Java 端 WebView 截图 → Download，不溢出相册）
 *
 * ★ 渲染铁律：编辑页牌面**只用 UI.faceHTML**（与台面同一函数），
 *   拖动/滑条高频路径才走 paintBlock 局部改 style（不重建 DOM）。
 *   "编辑页 = 台面"由构造保证，不再有两份拷贝。
 * ============================================================ */
(function (global) {
  'use strict';
  const D = global.MoKa.data;
  const UI = global.MoKa.ui;
  const L = global.MoKa.library;

  /* ============================================================
   * 常量表（模块级 —— 别塞进函数体：构建 120 的线上报错就是这么来的）
   * ============================================================ */
  /* 样式大类（2026-10-02 定的 6 组，沿用） */
  const BGSTYLE_GROUPS = [
    ['素净', ['none', 'plain', 'underline', 'twinline', 'outline']],
    ['药丸', ['soft', 'pill', 'tag', 'plate', 'ribbon', 'ribbon2']],
    ['框架', ['double', 'sqring', 'hex', 'notch', 'sidebar', 'stripe', 'dotgrid', 'gridpaper']],
    ['材质', ['scroll', 'bamboo', 'rice', 'ledger', 'label', 'stitch', 'velvet', 'papercut', 'leather', 'mist']],
    ['光影', ['neon', 'halo', 'spot', 'glass', 'holo']],
    ['雕金', ['carve', 'emboss', 'deboss', 'gold', 'copper']]
  ];
  const BGSTYLE_NAMES = { none: '无底', plain: '素字', underline: '下划线', twinline: '双下划线', outline: '描边',
    soft: '柔光', pill: '胶囊', tag: '方签', plate: '压暗条', ribbon: '缎带', ribbon2: '燕尾',
    double: '双框', sqring: '方框', hex: '六边', notch: '缺角', sidebar: '侧条', stripe: '斜纹', dotgrid: '点阵', gridpaper: '格纸',
    scroll: '卷轴', bamboo: '竹简', rice: '宣纸', ledger: '账簿', label: '挂牌', stitch: '缝线', velvet: '绒面', papercut: '剪纸', leather: '皮革', mist: '雾面',
    neon: '霓虹', halo: '光环', spot: '追光', glass: '玻璃', holo: '镭射',
    carve: '阴刻', emboss: '浮雕', deboss: '凹刻', gold: '金线', copper: '铜牌' };
  /* 第二批 30 款 = 自带配色（颜色/深浅对它不起作用 → 置灰） */
  const FIXED_STYLE = { plain: 1, scroll: 1, bamboo: 1, rice: 1, carve: 1, ledger: 1, label: 1, neon: 1,
    halo: 1, spot: 1, glass: 1, hex: 1, notch: 1, stripe: 1, dotgrid: 1, gridpaper: 1, sidebar: 1,
    double: 1, stitch: 1, ribbon2: 1, sqring: 1, twinline: 1, emboss: 1, deboss: 1, gold: 1,
    copper: 1, velvet: 1, papercut: 1, holo: 1, leather: 1, mist: 1 };
  const NO_BG_STYLE = Object.assign({ outline: 1, underline: 1, none: 1 }, FIXED_STYLE);
  const WHITE_TXT_STYLE = { outline: 1, underline: 1, none: 1 };

  /* 主题：一键套用 = 牌面底色 + 质感 + 两块文字的样式打包（应用后仍可微调）。
     纸边不参与（2026-11-29：卡级 faceEdge 已删，纸边只由牌背设定页管）。
     ★ 命名 = 感觉（人话），不是参数名。 */
  /* ============================================================
   * 主题库（2026-10-11 升级：6 → 17 个，8 路风格）
   * ------------------------------------------------------------
   * 用户拍板的 8 路：星象神谕 / 东方古籍 / 黑金暗夜 / 复古版画 /
   *                  自然植物 / 月光银蓝 / 现代极简 / 矿物重彩。
   * 每个主题 = 牌面底色 + 质感层 + 字色 + 字体 + 文字样式 的打包；
   * 套用后仍可逐项微调（主题只是"一键到位的底子"，不是锁死的模板）。
   * ⚠ patch 里**不含位置/字号** —— 用户摆好的版式不该被主题改掉。
   * ============================================================ */
  const THEMES = [
    /* ① 星象神谕 */
    { id: 'xingye', name: '星野', patch: { faceBg: '#141a2e', faceTex: 'nebula', faceTexA: 55,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: null, kwColor: null, nameFont: 'song', kwFont: 'song' } },
    { id: 'yinhe', name: '银河', patch: { faceBg: '#0e1220', faceTex: 'stars', faceTexA: 72,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: null, kwColor: null, nameFont: 'ming', kwFont: 'ming' } },
    /* ② 东方古籍 */
    { id: 'xuanzhi', name: '宣纸', patch: { faceBg: '#f6f1e2', faceTex: 'paper', faceTexA: 42,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: null, kwColor: null, nameFont: 'kai', kwFont: 'kai' } },
    { id: 'zhushatie', name: '朱砂帖', patch: { faceBg: '#f3ead5', faceTex: 'grain', faceTexA: 38,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#a8302a', kwColor: '#8a2b26', nameFont: 'mao', kwFont: 'mao' } },
    /* ③ 黑金暗夜 */
    { id: 'heijin', name: '黑金', patch: { faceBg: '#15171c', faceTex: 'brushed', faceTexA: 45,
      nameBgStyle: 'gold', kwBgStyle: 'gold', nameColor: null, kwColor: null, nameFont: 'ming', kwFont: 'ming' } },
    { id: 'yaoshi', name: '曜石', patch: { faceBg: '#0e1014', faceTex: 'stone', faceTexA: 52,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: null, kwColor: null, nameFont: 'song', kwFont: 'song' } },
    /* ④ 复古版画 */
    { id: 'jiuzhi', name: '旧纸', patch: { faceBg: '#e8dbc0', faceTex: 'crack', faceTexA: 46,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#4a3a22', kwColor: '#6b5637', nameFont: 'ming', kwFont: 'ming' } },
    { id: 'tongban', name: '铜版', patch: { faceBg: '#2a2318', faceTex: 'crack', faceTexA: 44,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: '#d3b273', kwColor: '#b99a63', nameFont: 'song', kwFont: 'song' } },
    /* ⑤ 自然植物 */
    { id: 'chenwu', name: '晨雾', patch: { faceBg: '#eef1ea', faceTex: 'watercolor', faceTexA: 42,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#37503e', kwColor: '#4d6b52', nameFont: 'you', kwFont: 'you' } },
    { id: 'taihen', name: '苔痕', patch: { faceBg: '#1d2a22', faceTex: 'fiber', faceTexA: 40,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: '#cfe3d2', kwColor: '#a8c4ad', nameFont: 'kai', kwFont: 'kai' } },
    /* ⑥ 月光银蓝 */
    { id: 'yueguang', name: '月光', patch: { faceBg: '#eaf0f7', faceTex: 'watercolor', faceTexA: 38,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#2b3d5c', kwColor: '#44597a', nameFont: 'song', kwFont: 'song' } },
    { id: 'yeshuang', name: '夜霜', patch: { faceBg: '#182031', faceTex: 'frost', faceTexA: 50,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: '#dbe6f5', kwColor: '#a9bbd4', nameFont: 'ming', kwFont: 'ming' } },
    /* ⑦ 现代极简 */
    { id: 'jingbai', name: '净白', patch: { faceBg: '#ffffff', faceTex: 'grain', faceTexA: 14,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: null, kwColor: null, nameFont: 'deyi', kwFont: 'deyi' } },
    { id: 'mohui', name: '墨灰', patch: { faceBg: '#e9ebee', faceTex: null, faceTexA: 0,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#1b1f24', kwColor: '#3d444d', nameFont: 'hei', kwFont: 'hei' } },
    /* ⑧ 矿物重彩 */
    { id: 'chensha', name: '辰砂', patch: { faceBg: '#f2e8da', faceTex: 'grain', faceTexA: 46,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#a62f24', kwColor: '#8c3a2c', nameFont: 'mao', kwFont: 'mao' } },
    { id: 'qingjin', name: '青金', patch: { faceBg: '#16224a', faceTex: 'grain', faceTexA: 50,
      nameBgStyle: 'none', kwBgStyle: 'none', nameColor: '#e8c87a', kwColor: '#c9a75f', nameFont: 'song', kwFont: 'song' } },
    { id: 'shilv', name: '石绿', patch: { faceBg: '#e6efe6', faceTex: 'watercolor', faceTexA: 44,
      nameBgStyle: 'plain', kwBgStyle: 'plain', nameColor: '#2f6b52', kwColor: '#417a5f', nameFont: 'wei', kwFont: 'wei' } }
  ];

  /* 字体库（11 款；'sys' 之外的名字都是内嵌字体的短标签）。
     ★ ui.js 的 FONT_CLS / v3.css 的 .is-ft-<id> 必须同步 —— 三处一气改全。 */
  const FONT_LIST = [
    { id: 'sys',  name: '系统' }, { id: 'kai',  name: '书卷' }, { id: 'song', name: '庄宋' },
    { id: 'ming', name: '明朝' }, { id: 'mao',  name: '毛笔' }, { id: 'xing', name: '行书' },
    { id: 'shou', name: '手写' }, { id: 'you',  name: '悠哉' }, { id: 'deyi', name: '设计' },
    { id: 'hei',  name: '黑体' }, { id: 'wei',  name: '清秀' }
  ];
  const FONT_NAME = (function () { const o = {}; FONT_LIST.forEach(function (f) { o[f.id] = f.name; }); return o; })();

  /* 字色预设（null = 自动：按底色样式取对比色） */
  const TEXT_COLORS = [
    { v: null, name: '自动' }, { v: '#ffffff', name: '白' }, { v: '#1b1f24', name: '墨' },
    { v: '#c8a45a', name: '金' }, { v: '#b0392b', name: '朱' }, { v: '#2f6b52', name: '绿' },
    { v: '#2c3e5c', name: '靛' }
  ];

  /* 质感预设（与 assets/tex/<id>.png 一一对应） */
  const TEX_LIST = [
    { id: null, name: '无' }, { id: 'paper', name: '纸纹' }, { id: 'grain', name: '砂粒' },
    { id: 'stone', name: '石纹' }, { id: 'crack', name: '裂纹' }, { id: 'fiber', name: '布纹' },
    { id: 'brushed', name: '拉丝' }, { id: 'watercolor', name: '水彩' }, { id: 'stars', name: '星点' },
    { id: 'nebula', name: '星云' }, { id: 'frost', name: '霜花' }
  ];

  /* 牌面底色色板（null = 默认：纸白 / 深色主题深底） */
  const FACE_SWATCHES = [
    { v: null, name: '默认' },
    { v: '#ffffff', name: '纸白' },
    { v: '#f5efdc', name: '米' },
    { v: '#e9edf2', name: '雾灰' },
    { v: '#dce6f2', name: '天青' },
    { v: '#16233d', name: '夜蓝' },
    { v: '#1c2536', name: '墨' },
    { v: '#14181f', name: '黑' }
  ];
  function faceBgName(v) {
    if (v == null || v === '') return '默认';
    for (var i = 0; i < FACE_SWATCHES.length; i++) { if (FACE_SWATCHES[i].v === v) return FACE_SWATCHES[i].name; }
    return String(v).toUpperCase();
  }
  const IMG_FILTER_NAMES = { none: '原图', dim: '压暗', dark: '更暗', blur: '模糊', gray: '黑白', warm: '暖调' };
  /* 局部样式剪贴板：只带外观字段，绝不带卡名 / 关键词 / 牌义 / 图片。
     字段来源是数据层的样式默认值（与 STYLE_KEYS 同一份语义），再补上 kwWrap2，
     这样将来加样式字段时不会只跟一部分。 */
  const STYLE_CLIP_KEY = 'catcard.editor.styleclip.v1';
  const STYLE_COPY_KEYS = Object.keys(D.cardStyleDefaults()).concat(['kwWrap2']);
  function readStyleClip() {
    try {
      const raw = localStorage.getItem(STYLE_CLIP_KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      o.kwWrap2 = o.kwWrap2 === true; // 旧剪贴板省略此字段时代表单行
      return o;
    } catch (e) { return null; }
  }
  let styleClip = readStyleClip();

  /* ============================================================
   * 状态
   * ============================================================ */
  let pageEl = null;            // #lib-editor
  let deckId = null;
  let cardId = null;            // null = 新建
  let editSession = null;      // 区分重开同一张卡；写入尚未确认的新卡也只分配一次 ID
  let draft = null;             // 唯一草稿（withCardStyle 补齐过的整卡）
  let sel = 'name';             // 'name' | 'kw'
  let scene = 'write';          // 内容、外观、校对共享同一份 draft
  const MODE_KEY = 'catcard.editor.mode.v1';
  let quickMode = false, detailMode = false;
  const steps = ['write','look','review'];
  const icon = (path, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const arrow = icon('M9 5l7 7-7 7',16);
  const eyeIcon = icon('M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',21);
  const adjustIcon = icon('M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0');
  let bgCat = '素净';           // 样式网格当前分组
  let imgMode = false;          // 图片调整模式
  let sheetOpen = false;        // 顶栏 ⋯「更多」面板开着没
  let undoStack = [], redoStack = [];
  let cleanSnap = null;         // 打开时的快照（判"是否已回到原状"）
  let dirty = false;
  let draftTimer = null;
  let sheetHideTimer = null;   // ⋯ 面板收起后的隐藏定时器
  const MAX_UNDO = 50;
  const DRAFT_KEY = 'catcard.editor.draft.v1';

  /* 手势状态（window 级监听 move/up —— 捏合跨元素也稳） */
  let gPtr = {};      // pointerId → { x, y, wrap|null, img|null }
  let gDrag = null;   // 文字块拖动: { wrap, kind, pointerId, sx, sy, baseVy, dragging, before }
  let gPinch = null;  // 文字块捏合: { wrap, kind, dist0, fs0, before }
  let iDrag = null;   // 图片拖动: { pointerId, sx, sy, baseX, baseY, dragging, before }
  let iPinch = null;  // 图片捏合: { img, dist0, scale0, before }   ← ★ img 必填，见 pinchPtrs()
  let lastTap = { t: 0, x: 0, y: 0, kind: null };
  let showHint = false;      // 操作教程行：新卡首屏显示一次，一动就收起
  let pointerFrame = 0;
  let latestPointerEvent = null;
  let cardBaseW = 0;         // 牌面排版宽度：牌义展开时只缩放、不改它
  let cardScale = 1;

  /* ============================================================
   * 草稿
   * ============================================================ */
  function buildDraft(deck, card, inheritFrom) {
    if (card) return D.withCardStyle(Object.assign({}, card));
    /* 新建：沿用上一张的**样式、符号与图片**，文字/牌义/牌面句清空。
       ⚠ 内容字段（faceText/art/band）是内容不是样式，不许从上一张带过来；
       symbol/symbolImg 按牌组身份沿用（与下方显式赋值保持一致）；
       builtinHash 等内置指纹不许带——新卡是用户卡，不是内置卡。 */
    const last = inheritFrom || (deck.cards.length ? deck.cards[deck.cards.length - 1] : null);
    const base = D.withCardStyle(Object.assign({}, last || {}));
    delete base.builtinHash; delete base.builtinImgHash; delete base.renamedFrom;
    return D.withCardStyle(Object.assign({}, base, {
      id: null, name: '', keyword: '', meaning: '',
      faceText: '', art: null, band: null,
      nameOn: true,             /* 新卡默认让卡名上牌面（与 kwOn 同一口径：上一张隐藏过，不该连累新卡） */
      kwOn: true,               /* 新卡默认让关键词上牌面（上一张若隐藏过，不该把新卡也藏起来） */
      symbol: base.symbol,
      symbolImg: base.symbolImg,
      image: (last && last.image) ? last.image : null,
      imageHi: (last && last.image) ? (last.imageHi || null) : null
    }));
  }
  function snap() {
    const { image, imageHi, ...fields } = D.withCardStyle(draft);
    return { image: image || null, imageHi: imageHi || null, fields: JSON.stringify(fields) };
  }
  function restore(s) {
    draft = D.withCardStyle(Object.assign(JSON.parse(s.fields), { image: s.image, imageHi: s.imageHi }));
  }
  function matchesSnapshot(s) {
    if (!s) return false;
    const now = snap();
    return now.image === s.image && now.imageHi === s.imageHi && now.fields === s.fields;
  }
  function sameAsClean() { return matchesSnapshot(cleanSnap); }
  function refreshDirty() { dirty = !sameAsClean(); }

  /* 命令栈：每次**离散操作**（按钮/滑条松手/拖动结束/捏合结束/输入框失焦）提交一步 before 快照 */
  function commit(before, fromText) {
    if (!before) return;
    /* 第一次动手 → 收起操作教程行（它会了，别一直占一行） */
    if (showHint) {
      showHint = false;
      const h = pageEl && pageEl.querySelector('#ed-guide');
      if (h) h.remove();
    }
    undoStack.push(before);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
    refreshDirty();
    syncUndoBtns();
    // 输入时已安排写盘。停笔后再失焦只记一步历史，未存成功则照旧重试。
    if (!fromText || !editSession.draftStored) persistSoon();
  }
  function applyHistoryState(state) {
    if (state && state.deckStyles) {
      const ok = D.restoreDeckStyles(deckId, state.deckStyles, cardId);
      if (!ok) UI.toast('部分牌组已变化，无法恢复全部样式');
      /* ★ 2026-11-29：统一字号会连**当前卡的草稿**一起改（否则它就是唯一不一致的那张），
         所以这类快照里还带着 fields —— 撤销时一起回滚。只改库的（「让整副都这样」）没有 fields。 */
      if (state.fields) restore(state);
      return;
    }
    restore(state);
  }
  function historyState(state) {
    if (state && state.deckStyles) {
      const o = { deckStyles: D.takeDeckStyles(deckId, cardId) };
      if (state.fields) Object.assign(o, snap());
      return o;
    }
    return snap();
  }
  function undo() {
    commitActiveText();
    if (!undoStack.length) return;
    const previous = draft;
    const state = undoStack.pop();
    redoStack.push(historyState(state));
    applyHistoryState(state);
    repaintAll(previous);
    refreshDirty();
    syncUndoBtns();
    persistSoon();
  }
  function redo() {
    commitActiveText();
    if (!redoStack.length) return;
    const previous = draft;
    const state = redoStack.pop();
    undoStack.push(historyState(state));
    applyHistoryState(state);
    repaintAll(previous);
    refreshDirty();
    syncUndoBtns();
    persistSoon();
  }
  function syncUndoBtns() {
    if (!pageEl) return;
    ['#ed-undo', '#ed-undo2'].forEach(function (q) {
      const b = pageEl.querySelector(q); if (b) b.disabled = !undoStack.length;
    });
    ['#ed-redo', '#ed-redo2'].forEach(function (q) {
      const b = pageEl.querySelector(q); if (b) b.disabled = !redoStack.length;
    });
  }

  /* 草稿自动保存：debounce 写 localStorage（剥离大图防 QuotaExceeded） */
  function persistSoon() {
    if (draftMuted) return;
    editSession.draftStored = false;
    cancelDraftWrite();
    showDraftStatus('编辑中');
    draftTimer = setTimeout(writeDraft, 500);
  }
  function showDraftStatus(text, warn) {
    const label = pageEl && pageEl.querySelector('#ed-draft-status');
    if (!label) return;
    if (label.textContent !== text) label.textContent = text;
    label.classList.toggle('is-warn', !!warn);
  }
  function flushDraft() {
    if (draftTimer === null || draftMuted) return;
    cancelDraftWrite();
    writeDraft();
  }
  /* ★ 2026-10-15 修：清草稿必须**连挂起的定时器一起清**。
     原来只 removeItem、不管 draftTimer —— 于是"改动 → 500ms 内点保存/选不保存/删卡"
     这条路上，迟到的 writeDraft() 又把草稿写回去了（writeDraft 读的是外层那个还在的 draft）：
       · 保存后草稿复活 → localStorage 长期多压一份带 base64 的草稿，白占配额；
       · 选「不保存」后草稿复活 → 用户明明放弃了，下次进来还弹「恢复上次未保存的编辑？」，
         点恢复就把刚放弃的改动装回来 —— 用户明确说"不要"，App 却说"给你留着"。
     走查那两条草稿断言都在 debounce 早跑完之后才断言，所以这个竞态一直没被验到。 */
  let draftMuted = false;      // 放弃/保存之后：连"已经排上队"的那次写盘也不再算数
  function cancelDraftWrite() {
    if (draftTimer !== null) { clearTimeout(draftTimer); draftTimer = null; }
  }
  // 已有卡按「牌组 + 卡」分槽，新卡按牌组分槽。旧版单槽只在归属匹配时读/删。
  function draftSlot(id = cardId) { return DRAFT_KEY + ':' + JSON.stringify([deckId, id]); }
  function matchingDraft(key, id = cardId) {
    try {
      const o = JSON.parse(localStorage.getItem(key));
      return o && o.deckId === deckId && o.cardId === id && o.draft &&
        typeof o.draft === 'object' && !Array.isArray(o.draft) ? o : null;
    } catch (e) { return null; }
  }
  function finishDraftTransfer() {
    // 新卡写入期间继续输入：新 ID 槽成功后再释放原槽。失败时原稿仍可恢复。
    if (editSession.rekey) {
      localStorage.removeItem(draftSlot(null));
      editSession.rekey = false;
    }
    if (editSession.legacy) {
      if (matchingDraft(DRAFT_KEY, editSession.legacy.id)) localStorage.removeItem(DRAFT_KEY);
      editSession.legacy = null;
    }
  }
  function removeMatchingDraft() {
    editSession.draftStored = false;
    editSession.encodedImage = null;
    try {
      localStorage.removeItem(draftSlot());
      finishDraftTransfer();
    } catch (e) { showDraftStatus('草稿未清除', true); }
  }
  function clearDraft() {
    cancelDraftWrite();
    draftMuted = true;
    removeMatchingDraft();
  }
  // 草稿仍是可独立恢复的 v1 记录，整条一次 setItem；不引用可能被换掉或删掉的库内图。
  // 只缓存当前一张大图的 JSON 字符串，所有用户数据（包括图片）都由 JSON.stringify 转义。
  function encodeDraft() {
    const slim = Object.assign({}, draft, { imageHi: null });
    const image = slim.image;
    if (typeof image !== 'string' || image.length < 32768) {
      editSession.encodedImage = null;
      return JSON.stringify({ deckId, cardId, draft: slim, t: Date.now() });
    }
    let cached = editSession.encodedImage;
    if (!cached || cached.image !== image) {
      cached = editSession.encodedImage = { image, json: JSON.stringify(image) };
    }
    delete slim.image;
    // 分别在非空对象的末尾补入 draft 与 image，避免再扫描大图；不按占位字符串替换。
    const meta = JSON.stringify({ deckId, cardId, t: Date.now() });
    return meta.slice(0, -1) + ',"draft":' + JSON.stringify(slim).slice(0, -1) + ',"image":' + cached.json + '}}';
  }
  function writeDraft() {
    draftTimer = null;
    if (draftMuted) return false;
    if (sameAsClean()) {
      // 撤销或手动改回库内原状：清掉这张卡的旧草稿，但不静音之后的编辑。
      removeMatchingDraft();
      showDraftStatus('');
      return true;
    }
    try {
      localStorage.setItem(draftSlot(), encodeDraft());
      finishDraftTransfer();
      editSession.draftStored = true;
      showDraftStatus('草稿已存');
      return true;
    } catch (e) { editSession.draftStored = false; showDraftStatus('草稿未存', true); return false; }
  }
  function readDraft() {
    const legacy = matchingDraft(DRAFT_KEY);
    if (legacy) editSession.legacy = { id: cardId };
    return matchingDraft(draftSlot()) || legacy;
  }

  function commitActiveText() {
    if (!pageEl) return;
    const active = document.activeElement;
    if (/^ed-(name|keyword|meaning)$/.test(active && active.id || '')) active.blur();
  }

  /* ============================================================
   * 页面生命周期
   * ============================================================ */
  let stageRO = null;      // ResizeObserver：画布尺寸一变就重新收敛大牌（主防线）

  function init() {
    pageEl = document.getElementById('lib-editor');
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flushDraft(); });
    if (document.fonts && document.fonts.addEventListener) {
      document.fonts.addEventListener('loadingdone', function () {
        if (!draft || !pageEl.classList.contains('is-active')) return;
        paintBlock('name'); paintBlock('kw'); syncFsDock(); refreshPreviews();
      });
    }
    baseVH = window.innerHeight || 0;
    baseVW = window.innerWidth || 0;
    function resize() {
      if (!draft || !pageEl.classList.contains('is-active')) return;
      syncKb(); fitBigCard(); syncMeaningFull(); scheduleMeaningMeasure();
    }
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', resize);
      window.visualViewport.addEventListener('scroll', function () {
        if (!draft || !pageEl.classList.contains('is-active')) return;
        syncKb(); fitBigCard();
      });
    }
  }
  /* ★ 软键盘：WebView 调 adjustResize 后可视高会明显变矮。
     ★ 键盘只改 --ed-vh 这一个高度输入；坞高由 CSS 跟内容走（height:auto）。
     焦点被键盘挡住的那部分交给 .ed-scroll 自己滚（见 bindEvents 的 focusin）。 */
  let baseVH = 0;      // 打开编辑器时的整屏可视高：键盘弹出后 innerHeight 也会缩，不能拿它当基准
  let baseVW = 0;
  let revealTimer = null;   // 焦点滚动的合并定时器（键盘动画期间会连续 resize）
  let meaningMeasureTimer = null;
  let meaningLong = false;     // 缓存：牌义在当前普通高度下是否放不下
  let meaningMeasured = false;

  /* 离开编辑页 / 重建页面前，把挂起的测量与定时器收干净（半屏/铺满坞高状态机已下线） */
  function cancelMeaningMeasure() {
    if (meaningMeasureTimer !== null) { clearTimeout(meaningMeasureTimer); meaningMeasureTimer = null; }
  }
  function teardown() {
    closeProof(false);
    sheetOpen = false;
    lastTap = { t: 0, x: 0, y: 0, kind: null };
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = 0; latestPointerEvent = null;
    gPtr = {}; gDrag = gPinch = iDrag = iPinch = null;
    cancelMeaningMeasure();
    if (stageRO) { try { stageRO.disconnect(); } catch (e) {} stageRO = null; }
    if (revealTimer !== null) { clearTimeout(revealTimer); revealTimer = null; }
    if (sheetHideTimer !== null) { clearTimeout(sheetHideTimer); sheetHideTimer = null; }
  }
  // library 离页和 render 重画都需 teardown；只有真正离页才释放常驻页内的 DOM 与历史。
  function leave() {
    commitActiveText();
    flushDraft();
    teardown();
    if (pageEl) pageEl.textContent = '';
    if (editSession) editSession.encodedImage = null;
    if (editSession && editSession.visitingBack) return; // resume 会用原草稿、原快照和历史重画
    cancelDraftWrite();
    draftMuted = true;
    draft = cleanSnap = editSession = null;
    undoStack = []; redoStack = [];
    dirty = imgMode = false;
    deckId = cardId = null;
  }
  function syncKb() {
    if (!pageEl) return;
    const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    // 转屏或分屏改变了布局宽度，不要拿竖屏高度推断横屏键盘。
    if (Math.abs(window.innerWidth - baseVW) > 32) {
      baseVW = window.innerWidth;
      baseVH = window.innerHeight || h;
    }
    const typing = pageEl.classList.contains('is-editing') || pageEl.classList.contains('is-kb-mz');
    const wasKb = pageEl.classList.contains('is-kb');
    // 桌面拖动窗口下边缘不是软键盘。手机失焦后保留键盘态直到高度恢复。
    if (!baseVH || h > baseVH || (!typing && !wasKb)) baseVH = h;
    const kb = (typing || wasKb) && h < baseVH * 0.82;
    pageEl.style.setProperty('--ed-vh', Math.round(h) + 'px');
    pageEl.classList.toggle('is-kb', kb);
    if (!kb && pageEl.classList.contains('is-active')) syncComposeLayout();
    if (kb) revealActiveInScroll();                   // 焦点控件交给 .ed-scroll 滚进可见区
    // 键盘刚收起：按缓存的「长牌义」状态恢复满高判断（键盘态期间由 is-kb 负责）
    if (wasKb && !kb) { syncMeaningFull(); scheduleMeaningMeasure(); }
  }

  /* ============================================================
   * 长牌义满高（2026-12-15）
   * ------------------------------------------------------------
   * 用户要的是：短牌义保持现在展开的小高度；长牌义时像键盘弹起
   * 那样把牌义框吃满到顶部栏，但不真的聚焦、不召唤键盘。
   *
   * 做法是独立状态 is-mz-full（不复用 is-kb）：
   *   · is-mz-open 管展开/收起，is-mz-full 管长牌义满高；
   *   · 是否放不下只在内容变化/尺寸变化后由 measureMeaningLong()
   *     用绝对定位的隐藏探针测一次并缓存，点开/收起不再同步读布局；
   *   · 已经是满高且正在牌义框里输入时保持满高（不边打字边缩回去）；
   *     原本不满高、内容超长时仍会切满高；键盘弹出时由 is-kb 接管；
   *   · 键盘真的弹起时由现成的 is-kb 规则接管，这里让位。
   * ============================================================ */
  function syncMeaningFull() {
    if (!pageEl) return false;
    const was = pageEl.classList.contains('is-mz-full');
    const body = pageEl.querySelector('#ed-mz-body');
    const ta = pageEl.querySelector('#ed-meaning');
    if (!body || !ta || scene !== 'write' || !pageEl.classList.contains('is-mz-open')) {
      pageEl.classList.remove('is-mz-full');
      return was;
    }
    // 键盘态自己就有牌义满高规则；等键盘收起再由 syncKb 叫回来重判。
    if (pageEl.classList.contains('is-kb')) return false;
    // 宽屏已经有独立的右侧写作区，不需要再把画布让出去做「仿键盘满高」。
    if (wideCompose()) {
      if (was) pageEl.classList.remove('is-mz-full');
      return was;
    }
    // 正在改卡名/关键词时，布局该让给输入条（CSS 也会用 :not(.is-editing) 挡住）。
    if (pageEl.classList.contains('is-editing')) return false;

    // 已经满高时正在打字：先保持满高，失焦后再按缓存判断要不要缩回。
    const full = (meaningMeasured && meaningLong) || (was && document.activeElement === ta);
    pageEl.classList.toggle('is-mz-full', !!full);
    return !!full !== was;
  }
  /* 用绝对定位的隐藏探针测量正常展开高度，不牵动画布尺寸 */
  function measureMeaningLong() {
    if (!pageEl || scene !== 'write') { meaningMeasured = false; meaningLong = false; return false; }
    if (pageEl.classList.contains('is-kb')) return meaningLong;
    const body = pageEl.querySelector('#ed-mz-body');
    const ta = pageEl.querySelector('#ed-meaning');
    if (!body || !ta) { meaningMeasured = false; meaningLong = false; return false; }
    const hadProbe = body.classList.contains('is-probe');
    body.classList.add('is-probe');
    let long = false;
    try {
      long = !!ta.clientHeight && ta.scrollHeight > ta.clientHeight + 1;
    } finally {
      if (!hadProbe) body.classList.remove('is-probe');
    }
    meaningLong = long;
    meaningMeasured = true;
    return long;
  }
  function scheduleMeaningMeasure(delay) {
    cancelMeaningMeasure();
    meaningMeasureTimer = setTimeout(function () {
      meaningMeasureTimer = null;
      if (!pageEl || scene !== 'write' || pageEl.classList.contains('is-kb')) return;
      measureMeaningLong();
      syncMeaningFull();
    }, delay == null ? 140 : delay);
  }
  function setMeaningOpen(open) {
    if (!pageEl) return;
    const btn = pageEl.querySelector('#ed-mz-toggle');
    pageEl.classList.toggle('is-mz-open', !!open);
    if (btn) {
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.classList.toggle('is-open', open);
    }
    if (!open) pageEl.classList.remove('is-mz-full');
    else syncMeaningFull();
    if (open && !meaningMeasured) scheduleMeaningMeasure(0);
  }
  const composeMedia = window.matchMedia && window.matchMedia('(min-width: 700px), (min-width: 520px) and (max-height: 540px)');
  function wideCompose() { return !!(composeMedia && composeMedia.matches); }
  let composeWide = null;
  function syncComposeLayout() {
    const wide = wideCompose();
    if (wide === composeWide) return;
    composeWide = wide;
    cardBaseW = 0;
    // 仅跨断点时切换默认状态，不在同一布局内反复覆盖手动折叠或收起正在输入的牌义。
    setMeaningOpen(wide || pageEl.classList.contains('is-kb-mz'));
  }

  async function open(deckId0, cardId0, opts) {
    opts = opts || {};
    if (editSession) {
      editSession.visitingBack = false;
      leave();
    }
    const deck = D.findDeck(deckId0);
    if (!deck) { L.goHome(); return; }
    // 新开会话时，别让上一个编辑器挂起的定时器写到这次的草稿里。
    cancelDraftWrite();
    draftMuted = true;
    deckId = deckId0;
    cardId = cardId0 || null;
    const session = editSession = { pendingId: null, saving: false, visitingBack: false, draftStored: false, encodedImage: null };

    /* 草稿恢复：上次编辑没保存（闪退/误退）→ 问一句 */
    const saved = readDraft();
    let restored = false;
    if (saved) {
      restored = await UI.confirmDialog({
        icon: '↩', title: '恢复上次未保存的编辑？',
        sub: '你上次编辑这张卡时没有保存，要接着改吗？（草稿里新选的高清大图需重选）',
        okText: '恢复', cancelText: '不要了', distinguishDismiss: true
      });
      if (session !== editSession) return;
      if (restored === null) { leave(); L.goDeck(deckId0); return; }
      if (!restored) removeMatchingDraft();
    }
    const card = cardId ? deck.cards.find(function (c) { return c.id === cardId; }) : null;
    draft = buildDraft(deck, card, restored ? null : opts.inheritFrom);
    // 普通「添加」仍沿用上张图片；连续创作只带视觉设置，不复制图片内容。
    if (opts.fromSave && !card && !restored) { draft.image = null; draft.imageHi = null; }
    cleanSnap = snap(); // 即便恢复了草稿，也要与库内原状（或新卡初始状态）比较
    if (restored) {
      draft = D.withCardStyle(saved.draft);
      // 只在预览图完全相同时沿用库内高清图；同时复用库内字符串，避免每次判脏都逐字比大图。
      if ((draft.image || null) === cleanSnap.image) {
        draft.image = cleanSnap.image;
        draft.imageHi = cleanSnap.imageHi;
      } else draft.imageHi = null;
    }
    refreshDirty();
    draftMuted = false;
    baseVH = window.innerHeight || baseVH;
    undoStack = []; redoStack = [];
    sel = 'name'; scene = 'write'; bgCat = '素净'; imgMode = false;
    detailMode = false;
    try { quickMode = localStorage.getItem(MODE_KEY) === 'quick'; } catch (_) { quickMode = false; }
    showHint = !cardId && !opts.fromSave;      // 新卡才显示操作教程（保存后连续新建不再重复打扰）
    L._go('editor');
    render();
    if (restored && dirty) showDraftStatus('已恢复草稿');
    /* 从「保存并新建下一张」进来时，光标直接落到卡名 —— 连做卡片少点一次。 */
    if (opts.focusName) {
      requestAnimationFrame(function () {
        if (session !== editSession || !pageEl || !pageEl.classList.contains('is-active')) return;
        focusInput('name');
      });
    }
  }

  /* 从牌背设定页回来：草稿还在，直接重画（别重建草稿） */
  function resume() {
    if (editSession) editSession.visitingBack = false;
    if (!draft || !deckId || !D.findDeck(deckId)) { leave(); L.goHome(); return; }
    L._go('editor');
    render();
  }

  /* 系统返回键 / 「‹」按钮：有未保存改动先确认 */
  async function back() {
    if (exporting || !draft) return true;
    if (closeProof()) return true;
    if (editSession && editSession.saving) { UI.toast('正在写入，请稍等'); return true; }
    /* ★★ 2026-10-15 修（这一条会**静默吃掉用户刚敲的字**）：
       dirty 只在 commit()/undo()/redo() 里刷新，而卡名 / 关键词 / 牌义三个输入框
       要**失焦（blur）**才会走到 commit。系统返回键**不会让输入框失焦** ——
       于是：编辑一张已有的卡 → 在卡名框里打字 → 按系统返回键／手势返回，
       dirty 还停在打开编辑器那一刻的值（false）→ 没有「有未保存的修改」确认框，
       直接退回牌组页，**刚敲的字无声消失**，草稿也没存（persistSoon 只在 commit 里调）。
       点左上角「‹」按钮时输入框会先 blur，所以这条洞只在系统返回键/手势返回上出现。
       正解：进 back() 先按**当前 draft** 重算一次 dirty，别信那个可能过期的布尔值。 */
    if (sheetOpen) { setSheet(false); return true; }   // ⋯ 面板开着 → 先关面板
    commitActiveText();
    if (scene==='write' && !wideCompose() && pageEl.classList.contains('is-mz-open')) {setMeaningOpen(false);return true;}
    if (scene==='look' && imgMode) {setImgMode(false);return true;}
    if (scene==='look' && detailMode) {setDetail(false);return true;}
    if (scene!=='write') {setScene(scene==='review'?'look':'write');return true;}
    refreshDirty();
    if (dirty) {
      const session = editSession;
      const ok = await UI.confirmDialog({
        icon: '⚠', title: '有未保存的修改',
        sub: '离开后这些改动会丢失（或恢复上次的草稿）。',
        okText: '不保存', cancelText: '留下'
      });
      if (!ok || session !== editSession) return true;    // 留下 → 吃掉这次返回
      clearDraft();            // 主动放弃 → 草稿也别再弹
    } else {
      cancelDraftWrite();
      draftMuted = true;
      removeMatchingDraft();
    }
    if (deckId && D.findDeck(deckId)) L.goDeck(deckId);
    else L.goHome();
    return true;
  }

  /* ============================================================
   * 渲染
   * ============================================================ */
  const P = function () { return sel === 'kw' ? 'kw' : 'name'; };
  /* 字号适配唯一入口：wrap2 / wide 必须和台面同一口径（漏传会让标签失真、两行关键词退成单行） */
  function fitOf(kind, auto) {
    const text = kind === 'kw' ? (draft.keyword || '关键词') : (draft.name || '卡名');
    return UI.fitCardText(draft, kind, text, auto);
  }

  function render() {
    const deck = D.findDeck(deckId);
    if (!deck || !draft) { L.goHome(); return; }
    teardown();
    // 画布、校对和预览共用编辑页容器；从牌背设置返回时也会重读。
    UI.setCardRadius(pageEl, deck);
    const isNew = !cardId;
    /* #lib-editor 是常驻节点，类不会随 innerHTML 重建，先把上一张可能留下的状态清掉。 */
    pageEl.classList.remove('is-mz-open', 'is-mz-full', 'is-editing', 'is-kb-mz');
    meaningLong = false; meaningMeasured = false; cardBaseW = 0; cardScale = 1;
    pageEl.innerHTML =
      '<div class="lib-head ed-head">' +
        /* ★ 2026-10-11：顶栏图标改成 **Lucide 线条 SVG**（与 App 其它图标同一套语言）——
           原来用文字符号 ‹ ↶ ↷，字形粗细/基线各不相同，跟「完成」放一起看着不齐。 */
        '<button type="button" class="btn-mini ed-ico" id="ed-back" aria-label="返回">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>' +
        '</button>' +
        '<div class="lib-title ed-title">' +
          '<span class="ed-title-main">' + (isNew ? '新猫卡' : '编辑猫卡') + '</span>' +
          '<span class="ed-head-meta">' +
            '<em class="ed-head-sub">' + UI.esc(deck.name || '') + '</em>' +
            '<span class="ed-index">第 ' + (isNew ? deck.cards.length + 1 : deck.cards.findIndex(c => c.id === cardId) + 1) + ' 张</span>' +
            '<span id="ed-draft-status" role="status"></span>' +
          '</span>' +
        '</div>' +
        '<button type="button" id="ed-mode"></button>' +
        '<button type="button" class="btn-mini ed-ico" id="ed-more" aria-label="更多操作" title="更多" aria-expanded="false">' +
          '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5.4" cy="12" r="1.35"/><circle cx="12" cy="12" r="1.35"/><circle cx="18.6" cy="12" r="1.35"/></svg>' +
        '</button>' +
      '</div>' +

      '<div class="ed-scenes" id="ed-scenes" role="tablist" aria-label="编辑阶段">' +
        steps.map((key,i)=>`<button type="button" class="ed-scene" role="tab" data-scene="${key}"><i>${i+1}</i>${['内容','外观','校对'][i]}</button>`).join('<span></span>')+
      '</div>' +

      '<div class="ed-body">' +
        '<div class="cv-stage ed-stage" id="ed-stage">' +
          '<div class="cv-guide v" id="ed-g-l" style="left:35%"></div>' +
          '<div class="cv-guide v" id="ed-g-r" style="left:65%"></div>' +
          '<div class="cv-guide h" id="ed-g-h" style="top:50%"></div>' +
          /* ★ 2026-11-14（第三轮）：位置尺从"跟牌一样高的长尺"改成**紧凑竖滑条** ——
             手指可以直接在尺上上下拖（和拖牌面上的字等价），值同步；不再占满整张牌的高度。 */
          '<div class="ed-yruler" id="ed-yruler" role="slider" tabindex="0" aria-orientation="vertical" aria-label="上下位置" aria-valuemin="4" aria-valuemax="96" aria-valuenow="14">' +
            '<span class="ed-yr-ln"></span>' +
            /* 当前值就是这颗游标：它的 ::after 里**常显**「52%」（v3.css，值取自 data-v）。
               数值不在 DOM 里另存一份 —— syncYRuler() 写 data-v，气泡跟着它走。 */
            '<span class="ed-yr-cur" id="ed-yr-cur" data-v="14" style="top:11%"></span>' +
          '</div>' +
          '<div class="cv-card cv-big" id="ed-card"></div>' +
          /* ★ 2026-11-29（用户：「位置那个组件参考着画布上调整高度的那个组件，也坐在画布上，
             正好做一个在牌面下方的横的，参数写在旁边」）：位置从工具面板搬到画布 ——
             牌面下方一条横的，左边三档、右边读数 + 回到默认。 */
          '<div class="ed-posbar" id="ed-posbar">' +
            /* ★ 2026-11-29（用户：「位置的样件直接做成一个有 5 个刻度的横尺」）：
               五道刻度 + 一根游标；点/拖尺子吸附到 左 / 中 / 右。 */
            /* ★ 2026-11-29（用户：「在尺子的左边显示参数」）：连续的位置看不出"现在百分之几"，
               所以在尺子左边挂一个读数（不占尺宽 —— 尺子仍与牌面等宽居中）。 */
            '<b class="ed-pb-v" id="ed-pos-v">50%</b>' +
            '<div class="ed-hr" id="ed-align" role="slider" tabindex="0" aria-label="左右位置（0 到 100，五道刻度是参考标记）"' +
              ' aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">' +
              '<span class="ed-hr-ln"></span>' +
              /* ★ 2026-11-29（用户：「把三个位置增加到 5 个」）：位置从 3 档扩成 5 档，
                 尺上 5 道刻度**每一道都是一个能停的位置**（0 / 25 / 50 / 75 / 100），
                 不再是"只有左右中、另外两道是假的"。 */
              '<i class="ed-hr-tick" style="left:0%"></i>' +
              '<i class="ed-hr-tick" style="left:25%"></i>' +
              '<i class="ed-hr-tick is-mid" style="left:50%"></i>' +
              '<i class="ed-hr-tick" style="left:75%"></i>' +
              '<i class="ed-hr-tick" style="left:100%"></i>' +
              '<span class="ed-hr-cur" id="ed-hr-cur" style="left:50%"></span>' +
            '</div>' +
            '<button type="button" class="ed-pb-reset" id="ed-pos-reset" aria-label="回到默认位置" title="回到默认位置">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5A7.5 7.5 0 1 1 6 15.4"/><path d="M4 5.5v5h5"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +

        `<div class="ec-info"><b>${UI.esc(deck.name)}</b><span>${isNew ? '新建猫卡' : '第 '+(deck.cards.findIndex(c=>c.id===cardId)+1)+' 张 · 共 '+deck.cards.length+' 张'}</span>
          <div><button type="button" id="ec-preview">${icon('M4 9V4h5M15 4h5v5m0 6v5h-5M9 20H4v-5',16)}预览</button><button type="button" id="ec-look">${adjustIcon}外观</button></div></div>
        <div class="ec-assets"><button type="button" id="ec-image">${icon('M3 3h18v18H3zM3 17l6-6 6 6 3-3 3 3M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0')}<span>选择插画</span>${arrow}</button>
        <button type="button" id="ec-back">${icon('M6 2h12v20H6zM12 8l3 4-3 4-3-4z')}牌背${arrow}</button></div>
        <section id="ec-review"><div class="ec-compare" ${isNew?'hidden':''}><button type="button" data-original="1">原卡</button><button type="button" data-original="0">当前效果</button></div>
          <div id="ec-proof-area"><div class="cv-card" id="ec-proof"></div></div>
          <button type="button" id="ec-actual" aria-pressed="false">按桌面大小查看</button>
          <div class="ec-meaning"><div><b>牌义</b><button type="button" id="ec-revise">修改 ${icon('M4 16L17 3l4 4L8 20l-5 1 1-5ZM14 6l4 4',15)}</button></div><p></p></div>
        </section>`+
        '<div class="ed-write" id="ed-write">' +
          (showHint && deck.cards.length ? '<div class="et-tip ed-guide" id="ed-guide">' + (draft.image ? '已沿用上一张的样式和图片。' : '已沿用上一张的样式。') + '</div>' : '') +
          '<button type="button" class="ed-write-mz" id="ed-mz-toggle" aria-expanded="false" aria-controls="ed-mz-body">' +
            '<span>牌义</span><em id="ed-mz-count">0 字</em>' +
            '<svg class="ed-write-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' +
          '</button>' +
          '<div class="ed-write-body" id="ed-mz-body">' +
            '<textarea class="textarea" id="ed-meaning" rows="4" placeholder="这张卡的含义、想说的话…">' + UI.esc(draft.meaning || '') + '</textarea>' +
          '</div>' +
        '</div>' +

        '<div class="ed-dock" id="ed-dock">' +
          /* ★ 2026-11-28（方案 A）：抓手取消 —— 坞不再上下拉。
             抽屉要两步（先拉、再找），工具只有四组，直接摆出来更快。 */
          /* ★ 图片调整条改为坞内固定行（P0-04）：不再插在画布与坞之间，画布尺寸保持 224 恒定 */
          '<div class="ed-imgbar" id="ed-imgbar">' +
            '<span>正在调整图片：拖动挪位置 · 双指缩放' +
              '<b class="ed-img-sca" id="ed-img-sca"></b></span>' +
            '<button type="button" class="btn-mini btn-done" id="ed-img-done">完成</button>' +
          '</div>' +
          /* ★ P1：坞顶固定区「改字」—— 卡名/关键词目标 + 当前输入框 + 是否上牌面。
             永远不滚，解决「改字要滚 2.5–3 屏」。 */
          /* ★ 2026-11-28：改成**一行** —— 目标分段 + 输入框 + 一个「上牌面」眼睛开关。
             原来目标占一行、输入占一行、开关是个长文案按钮，光改字就吃掉 110px。 */
          '<div id="ed-quick" class="ed-quick">' +
            '<div class="ec-fields-title">牌面文字<span>在牌面显示</span></div>' +
            '<label for="ed-name">卡名</label><label for="ed-keyword">关键词</label>' +
            ['name','kw'].map(k=>`<button type="button" class="ec-eye" data-eye="${k}">${eyeIcon}</button>`).join('')+
            '<span class="seg ed-quick-tabs" id="ed-target">' +
              '<button type="button" class="seg-btn" data-target="name">卡名</button>' +
              '<button type="button" class="seg-btn" data-target="kw">关键词</button>' +
            '</span>' +
            '<input class="input ed-quick-in" id="ed-name" aria-label="卡名，最多12字" maxlength="12" placeholder="这张卡的名字" value="' + UI.esc(draft.name || '') + '" enterkeyhint="next" autocomplete="off" spellcheck="false" autocapitalize="off">' +
            '<input class="input ed-quick-in" id="ed-keyword" aria-label="关键词，最多8字" maxlength="8" placeholder="一个词或短语" value="' + UI.esc(draft.keyword || '') + '" enterkeyhint="done" autocomplete="off" spellcheck="false" autocapitalize="off" hidden>' +
            '<button type="button" class="ed-qon" id="ed-kw-toggle" aria-pressed="true" title="这块字上不上牌面" aria-label="这块字上不上牌面">' +
              '<svg class="ed-qon-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S5.8 5.8 12 5.8 21.5 12 21.5 12 18.2 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>' +
              '<svg class="ed-qon-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S5.8 5.8 12 5.8 21.5 12 21.5 12 18.2 18.2 12 18.2 2.5 12 2.5 12Z"/><path d="M4 4l16 16"/></svg>' +
            '</button>' +
          '</div>' +
          `<div class="ec-layout"><div><b>排版</b><button type="button" id="ec-detail">${adjustIcon}精细调整</button></div>
          <div class="ec-presets">${['原始','上方','居中','下方','无字'].map((text,i)=>`<button type="button" data-placement="${i}"><i></i>${text}</button>`).join('')}</div></div>`+
          '<div class="ed-scroll">' +
            /* ★ 2026-11-28（方案 A）：四组工具，一次只开一组。
               老版把所有组摊在一条长滚动里（最多 8 屏），找「质感」得先猜它在哪一页；
               现在点哪个图标就只露那一组，画布永远在上头看得见。 */
            '<div class="ed-groups" id="ed-tabs" role="tablist">' +
              '<button type="button" class="ed-group is-on" role="tab" data-pane="theme" aria-selected="true">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 15.5l5-4.5 4 3.5 3-2.5 5 4"/></svg>' +
                '底子</button>' +
              '<button type="button" class="ed-group" role="tab" data-pane="text" aria-selected="false">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19V6h7M8.5 19H14M12 6v13"/><path d="M16 6h4v5"/></svg>' +
                '字体</button>' +
              '<button type="button" class="ed-group" role="tab" data-pane="style" aria-selected="false">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M7.5 9.5h9M7.5 13.5h5.5"/></svg>' +
                '样式</button>' +
              '<button type="button" class="ed-group" role="tab" data-pane="face" aria-selected="false">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.5"/><circle cx="12" cy="12" r="3.4"/></svg>' +
                '牌面</button>' +
              '<button type="button" class="ed-group" role="tab" data-pane="img" aria-selected="false">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l5-4 3.5 3 3-2.5 2.5 3"/></svg>' +
                '图片</button>' +
            '</div>' +
            '<div class="ed-pane" data-pane="text" hidden>' +
            /* —— 字号（常显） —— */
            '<section class="ed-sec">' +
              '<div class="ed-sec-h is-static"><button type="button" class="ed-sec-t" id="ed-size-target">卡名字号</button><b class="ed-sec-v" id="ed-fs-v"></b></div>' +
              '<div class="ed-sec-b">' +
                /* ★ 2026-11-29（用户：「自动适配和手动整合成一个开关」）：
                   两个 44 高的分段按钮换成一颗开关 —— 开 = 自动适配，关 = 手动。 */
                '<div class="ed-row ed-fsrow">' +
                  '<input type="range" id="ed-fs" min="20" max="200" step="1" aria-label="字号">' +
                  /* ★ 2026-11-29（用户：「统一字号按钮又放的比较突兀」）：
                     收进字号这一行 —— 它是"对这张卡做的动作"，不该另起一行飘在右边。 */
                  /* ★ 2026-11-29（用户：「把自动的开关和统一做成一个组合样件」）：
                     「统一」和「自动」合成一颗双段控件 —— 同一圈边、一条分隔线。 */
                  '<span class="ed-fscombo">' +
                    '<button type="button" class="ed-fsact" id="ed-unify-fs" title="整副统一字号" aria-label="整副统一字号">' +
                      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="4" width="11" height="15.5" rx="2.2"/><path d="M5.5 7.5v10A2 2 0 0 0 7.5 20h7.5"/></svg>' +
                      '统一</button>' +
                    '<i class="ed-fscombo-sep" aria-hidden="true"></i>' +
                    /* ★ 2026-11-29（用户：组合件很漂亮，但「自动」两个字可以删掉）：
                       状态由组件上方那行小字反馈（「78% 自动」/「78% 手动」），开关自己不再写字。 */
                    '<button type="button" class="ed-switch" id="ed-fit" role="switch" aria-checked="true"' +
                      ' aria-label="自动适配字号" title="按实际字宽适配；手动时也会保护牌面边界">' +
                      '<span class="ed-switch-track"><span class="ed-switch-knob"></span></span>' +
                    '</button>' +
                  '</span>' +
                '</div>' +
                '<button type="button" id="ed-wrap-two" aria-pressed="false" hidden>长关键词允许两行</button>' +
              '</div>' +
            '</section>' +

            /* —— 字体（常显 · 2026-11-14 第三轮去折叠） —— */
            '<section class="ed-sec" id="ed-sec-font">' +
              '<div class="ed-sec-h is-static"><span class="ed-sec-t">字体</span><b class="ed-sec-v" id="ed-font-v"></b></div>' +
              '<div class="ed-sec-b">' +
                /* 11 款字体：横滑选择，**每个按钮用该字体自己的字形写字**（所见即所得的选择器） */
                '<div class="ed-fonts" id="ed-font">' +
                  FONT_LIST.map(function (f) {
                    return '<button type="button" class="ed-font' + (f.id === 'sys' ? ' is-sys' : ' is-ft-' + f.id) +
                      '" data-font="' + f.id + '">' + f.name + '</button>';
                  }).join('') +
                '</div>' +
                '<span class="seg" id="ed-weight">' +
                  '<button type="button" class="seg-btn" data-w="400">常规</button>' +
                  '<button type="button" class="seg-btn" data-w="600">中</button>' +
                  '<button type="button" class="seg-btn" data-w="700">粗</button>' +
                '</span>' +
              '</div>' +
            '</section>' +

                        '</div>' +

            '<div class="ed-pane" data-pane="style" hidden>' +
            /* ★ 2026-11-29（用户）：样式从「字」组拆出来单列一组 ——
               39 款格子原来和字号/位置/字体挤在一条滚动里，找一款边框要翻很久。
               现在「字」只管字号/位置/字体，「样式」只管这一块字长什么样。 */
            /* —— 样式：6 类 × 39 款实况预览（5 列网格，格子里就是牌面上的样子） —— */
            '<section class="ed-look" id="ed-look-style">' +
              '<div class="ed-look-h"><span class="ed-look-t">样式</span><b class="ed-look-v" id="ed-style-v"></b></div>' +
              '<span class="seg is-mini seg-wrap" id="ed-bgcat">' +
                BGSTYLE_GROUPS.map(function (g) { return '<button type="button" class="seg-btn" data-bgcat="' + g[0] + '">' + g[0] + '</button>'; }).join('') +
              '</span>' +
              '<div class="ed-bggrid" id="ed-bgstyle">' + styleGridHTML() + '</div>' +
              '<div class="ed-row" id="ed-bgrow">' +
                '<span class="ed-lb">颜色</span>' +
                '<span class="ed-custom-sw"><input type="color" class="ed-color" id="ed-bg" aria-label="底色颜色"></span>' +
                '<input type="range" id="ed-bga" min="0" max="100" step="1" aria-label="底色深浅">' +
                '<span class="ed-vv" id="ed-bga-v"></span>' +
              '</div>' +
              '<div class="et-tip" id="ed-bg-tip"></div>' +
              /* 字色：朱砂 / 烫金 / 墨绿……「自动」= 按底色取对比色 */
              '<div class="ed-row" id="ed-textrow">' +
                '<span class="ed-lb">字色</span>' +
                '<span class="ed-colors" id="ed-textcolor">' +
                  /* ★ 2026-11-29（用户：「第一个禁用和最后一个调色 看不出来意义」）：
                     「自动」不是一个颜色，画成色点谁也看不懂 → 改成一颗写着「自动」的小胶囊；
                     末尾的自定义色块加一个「+」角标（未选时还铺彩虹），一眼知道那是"自己调"。 */
                  TEXT_COLORS.map(function (c) {
                    const st = c.v ? ('--sw:' + c.v) : '';
                    return '<button type="button" class="ed-cbtn' + (c.v ? '' : ' is-auto') +
                      '" data-tc="' + (c.v || '') + '" title="' + c.name + '"' +
                      (st ? ' style="' + st + '"' : '') + '>' +
                      (c.v ? '' : '<span class="ed-cbtn-lb">自动</span>') + '</button>';
                  }).join('') +
                  /* ★ 2026-11-29（用户：「一行放不下就向下折叠」）：自定义色块放进色点容器里当最后一项 ——
                     它是 .ed-row 的兄弟时不会跟着换行，360 屏上会被甩到整行最右边、孤立在那儿。 */
                  '<span class="ed-custom-sw"><input type="color" class="ed-color" id="ed-tc-custom" aria-label="自定义字色" title="自定义"></span>' +
                '</span>' +
              '</div>' +
            '</section>' +

            '</div>' +

            '<div class="ed-pane" data-pane="theme">' +
            /* ★ 2026-11-14（第二轮）：外观页**摊平** —— 照预览稿 A2-完整-外观。
               上一轮只是把四个折叠组塞进了「外观」页签，想换质感还得先点「牌面」展开；
               现在四组常显（小标题 + 控件 + 当前值），找东西不用先猜在哪个折叠里。 */
            /* —— 底子：起手式「挑底子」（17 个主题横滑，整卡实况预览） —— */
            '<section class="ed-look" id="ed-look-theme">' +
              '<div class="ed-look-h"><span class="ed-look-t">底子</span><b class="ed-look-v" id="ed-base-v"></b></div>' +
              /* ★ 2026-11-28：底子一键改 4 项（底色/质感/字色/字体），点了先出确认条再套用 */
              '<div class="ed-apply" id="ed-apply" hidden>' +
                '<span>将改动 <b>底色 · 质感 · 字色 · 字体</b></span>' +
                '<button type="button" class="ed-apply-no" id="ed-apply-no">取消</button>' +
                '<button type="button" class="ed-apply-yes" id="ed-apply-yes">套用</button>' +
              '</div>' +
              '<div class="ed-row ed-themes" id="ed-themes">' +
                THEMES.map(function (t) {
                  return '<button type="button" class="ed-theme" data-theme="' + t.id + '" title="' + t.name + '">' +
                    themeMiniHTML(t) +
                    '<em>' + t.name + '</em></button>';
                }).join('') +
              '</div>' +
              '<button type="button" class="ed-mini" id="ed-theme-all">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="4" width="11" height="15.5" rx="2.2"/><path d="M5.5 7.5v10A2 2 0 0 0 7.5 20h7.5"/></svg>' +
                '让整副都这样</button>' +
            '</section>' +
            '</div>' +

            '<div class="ed-pane" data-pane="face" hidden>' +
            /* —— 牌面：底色 / 质感（每张卡独立）。纸边已移到牌背设定页（牌组级） —— */
            '<section class="ed-look" id="ed-look-face">' +
              '<div class="ed-look-h"><span class="ed-look-t">牌面</span><b class="ed-look-v" id="ed-face-v"></b></div>' +
              '<div class="ed-row" id="ed-swatches">' +
                '<span class="ed-lb">底色</span>' +
                '<span class="ed-swatches" id="ed-swatch-list">' +
                  FACE_SWATCHES.map(function (s) {
                    const bg = s.v == null
                      ? '--sw:linear-gradient(135deg,#fff 0 45%,#dfe3e8 45% 55%,#fff 55% 100%)'
                      : '--sw:' + s.v;
                    return '<button type="button" class="ed-swatch" data-facebg="' + (s.v == null ? '' : s.v) + '" title="' + s.name + '" style="' + bg + '"></button>';
                  }).join('') +
                  '<span class="ed-custom-sw"><input type="color" class="ed-color" id="ed-facebg-custom" aria-label="自定义底色" title="自定义"></span>' +
                '</span>' +
              '</div>' +
              /* 质感：10 张程序生成的纹理（缩略图直接看效果，「无」= 平色） */
              '<div class="ed-row ed-texrow">' +
                '<span class="ed-lb">质感</span>' +
                '<div class="ed-texes" id="ed-texes">' +
                  TEX_LIST.map(function (t) {
                    const inner = t.id
                      ? '<span class="ed-tex-img' + ((t.id === 'stars' || t.id === 'nebula') ? ' is-lt' : '') +
                        '" style="background-image:url(assets/tex/' + t.id + '.png)"></span>'
                      : '';
                    return '<button type="button" class="ed-tex" data-tex="' + (t.id || '') + '" title="' + t.name + '">' +
                      '<span class="ed-tex-pv">' + inner + '</span><em>' + t.name + '</em></button>';
                  }).join('') +
                '</div>' +
              '</div>' +
              /* 质感强度只在真的选了纹理后出现 —— 默认保持简单，需要微调时再露出来。 */
              '<div class="ed-row" id="ed-texa-row" hidden>' +
                '<span class="ed-lb">强度</span>' +
                '<input type="range" id="ed-texa" min="0" max="100" step="1" aria-label="质感强度">' +
                '<span class="ed-vv" id="ed-texa-v"></span>' +
              '</div>' +
              '<div class="et-tip">底色 / 质感每张卡独立；整副统一去「底子」。立体效果在牌背设定页调整。</div>' +
            '</section>' +
            '</div>' +

            '<div class="ed-pane" data-pane="img" hidden>' +
            /* —— 图片：选择 / 滤镜 / 调整（预览缩略图下线 —— 画布上的牌就是预览） —— */
            '<section class="ed-look" id="ed-look-img">' +
              '<div class="ed-look-h"><span class="ed-look-t">图片</span><b class="ed-look-v" id="ed-img-v"></b></div>' +
              '<div class="ed-row ed-imgbtns">' +
                '<button type="button" class="ed-mini" id="ed-pick-img">选择图片</button>' +
                '<button type="button" class="ed-mini" id="ed-clear-img">清除</button>' +
              '</div>' +
              '<div class="ed-row">' +
                '<span class="ed-lb">滤镜</span>' +
                '<span class="seg is-mini" id="ed-imgfilter">' +
                  Object.keys(IMG_FILTER_NAMES).map(function (f) {
                    return '<button type="button" class="seg-btn" data-filter="' + f + '">' + IMG_FILTER_NAMES[f] + '</button>';
                  }).join('') +
                '</span>' +
              '</div>' +
              /* ★ 2026-11-29（用户：「图片界面左下角的小字位置不对」）：
                 提示和按钮并成一行 —— 左边一句、右边那颗按钮。 */
              '<div class="ed-tiprow">' +
                '<span class="et-tip">有图后直接拖 / 捏合调整</span>' +
                '<button type="button" class="ed-mini" id="ed-img-adjust">' +
                  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5v15M4.5 12h15"/><path d="M9 7.5L12 4.5l3 3M9 16.5l3 3 3-3M7.5 9l-3 3 3 3M16.5 9l3 3-3 3"/></svg>' +
                  '调整图片位置与大小</button>' +
              '</div>' +
            '</section>' +
            '</div>' +
          '</div>' +
        '</div>' +

        /* 外观竖屏复用整组按钮，切换位置时不重建监听器和撤销状态。 */
        '<div class="ed-foot" id="ed-foot">' +
          '<div id="ec-tools" role="group" aria-label="编辑工具">' +
            '<button type="button" class="ed-fico" id="ed-undo2" aria-label="撤销" title="撤销">' + icon('M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',21) + '</button>' +
            '<button type="button" class="ed-fico" id="ed-redo2" aria-label="重做" title="重做">' + icon('M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',21) + '</button>' +
            '<button type="button" id="ed-proof-open" aria-haspopup="dialog" aria-label="预览" title="预览">' + eyeIcon + '<span>预览</span></button>' +
          '</div>' +
          '<button type="button" id="ec-prev">上一步</button>' +
          '<button type="button" id="ec-continue">保存并新建</button>' +
          '<button type="button" class="btn-mini btn-done ed-foot-next" id="ed-scene-next">下一步：外观</button>' +
          '<button type="button" class="btn-mini btn-done" id="ed-save">保存猫卡</button>' +
        '</div>' +
        '<dialog id="ed-proof" aria-label="牌面预览">' +
          '<div id="ed-proof-top">' +
            '<div class="ed-proof-head"><strong>牌面预览</strong><span id="ed-proof-note">当前效果</span></div>' +
            '<button type="button" id="ed-proof-close">返回编辑</button>' +
          '</div>' +
          '<div id="ed-proof-stage"><div class="cv-card" id="ed-proof-card"></div></div>' +
          '<div id="ed-proof-tools">' +
            '<span class="ed-proof-seg" role="group" aria-label="对照对象">' +
              '<button type="button" id="ed-proof-current" aria-pressed="true">当前</button>' +
              '<button type="button" id="ed-proof-original" aria-pressed="false"' + (isNew ? ' hidden' : '') + '>原卡</button>' +
            '</span>' +
            '<button type="button" id="ed-proof-small" aria-pressed="false">实际大小</button>' +
          '</div>' +
        '</dialog>' +

        /* ★ 2026-11-14（第三轮）：顶栏 ⋯ 打开的「更多」底部面板。
           原来它是内容页最底下的一条折叠组 —— 位置不对：导出/复制/删卡是全局动作，
           跟「牌义」不是一类东西。现在照预览稿放进顶栏 ⋯，用底部动作面板承载。 */
        '<div class="ed-sheet" id="ed-sheet" hidden>' +
          '<button type="button" class="ed-sheet-mask" id="ed-sheet-mask" aria-label="关闭"></button>' +
          '<div class="ed-sheet-box" role="dialog" aria-label="更多操作">' +
            '<div class="ed-sheet-h"><i></i></div>' +
            /* ★ 2026-11-28（用户要求）：撤销/重做从顶栏收进这里，并排一行；
               顶栏只剩 返回 / 标题 / ⋯ / 完成 —— 360 宽标题也能完整显示。 */
            '<div class="ed-sheet-hist">' +
              '<button type="button" class="ed-sheet-hist-btn" id="ed-undo" aria-label="撤销">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>' +
                '撤销' +
              '</button>' +
              '<button type="button" class="ed-sheet-hist-btn" id="ed-redo" aria-label="重做">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>' +
                '重做' +
              '</button>' +
            '</div>' +
            '<button type="button" class="ed-sheet-item ed-sheet-lead" id="ed-save-new">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="4" width="11" height="15.5" rx="2.2"/><path d="M5.5 7.5v10A2 2 0 0 0 7.5 20h7.5"/><path d="M14 12h4M16 10v4"/></svg>' +
              '保存并新建下一张</button>' +
            '<button type="button" class="ed-sheet-item" id="ed-export-face">导出牌面图</button>' +
            '<button type="button" class="ed-sheet-item" id="ed-export-back">导出牌背图</button>' +
            '<div class="ed-sheet-style">' +
              '<button type="button" class="ed-sheet-chip" id="ed-copy-style">复制卡面样式</button>' +
              '<button type="button" class="ed-sheet-chip" id="ed-paste-style">粘贴样式</button>' +
            '</div>' +
            (cardId ? '<button type="button" class="ed-sheet-item" id="ed-clone-card">复制这张卡</button>' : '') +
            '<button type="button" class="ed-sheet-item" id="ed-goto-back">设置牌背</button>' +
            (cardId ? '<button type="button" class="ed-sheet-item is-danger" id="ed-del-card">删除这张卡</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>';

    bindEvents();
    paintFace();
    syncStyleClipUi();
    fitBigCard();
    dockSync();
    syncUndoBtns();
    setImgMode(false);
    setScene(scene, true);
    syncKb();
    /* 宽屏：把牌义默认摊开，右侧成为真正的写作区，而不是一大片空白面板。
       窄屏仍然默认收起（让牌面占满视觉）；jsdom 没有 matchMedia 时不会触发。 */
    composeWide = null;
    syncComposeLayout();
    /* ★ 首帧校正 + 自动收敛：工具坞内容（底子横条 / 展开的组）会把画布挤矮，
       必须等这一帧布局落定后再算一次，并让 ResizeObserver 接管后续变化。 */
    requestAnimationFrame(function () {
      fitBigCard();
      watchStage();
      requestAnimationFrame(fitBigCard);
    });
    scheduleMeaningMeasure(100);   // 首帧之后在后台量一次，点开时直接命中缓存
  }

  /* 只建立按钮骨架。真正打开样式时才绘制当前分类，不在每次改字、切字体时重建 39 格。 */
  function styleGridHTML() {
    return BGSTYLE_GROUPS.map(function (g) {
      return g[1].map(function (id) {
        return '<button type="button" class="ed-bgcell" data-bgstyle="' + id + '" data-bgcat="' + g[0] + '">' +
          '<span class="ed-bgcell-pv" style="--card-w:56px" aria-hidden="true"></span>' +
          '<em>' + (BGSTYLE_NAMES[id] || id) + '</em></button>';
      }).join('');
    }).join('');
  }

  /* ★ 2026-11-28：主题缩略图从「整张小牌」改成**色卡** ——
     56×85 的整卡把「底子」这行的标题挤出了屏幕（实测），而且缩略图里的字小到看不清。
     现在只交代三件事：底色、质感、这主题的字色（用主题名第一个字示意）。 */
  /* ★ 2026-11-29（用户：「直接用他下面的小字名字来表示」）：
     微缩牌里**什么都不放** —— 只有底色 + 质感 + 一圈纸边高光，
     主题名只出现在牌下面那行小字里。牌面不叠字，比色卡多一点"牌"的形状而已。 */
  function themeMiniHTML(t) {
    const p = t.patch || {};
    const bg = (p.faceBg != null ? p.faceBg : '#ffffff');
    const tex = p.faceTex ? '<span class="fc-tex is-tex-' + p.faceTex + '" style="background-image:url(assets/tex/' +
      p.faceTex + '.png);opacity:' + (p.faceTexA / 100) + '"></span>' : '';
    return '<span class="ed-theme-pv" style="background:' + bg + '">' + tex +
    '</span>';
  }
  function themeIsActive(t) {
    return Object.keys(t.patch).every(function (k) { return draft[k] === t.patch[k]; });
  }

  /* 画布牌面：和台面同一个 faceHTML。空文字打占位标记，选中块打 is-sel。
     ★ 重建 DOM 后手势监听也会丢 → 每次都在这里重绑。 */
  function paintFace() {
    if (!pageEl) return;
    const node = pageEl.querySelector('#ed-card');
    if (!node) return;
    // 纸边和徽记由共享渲染器按牌组判定，画布、预览、台面、导出同源。
    const deck = D.findDeck(deckId);
    const p = Object.assign({}, D.withCardStyle(draft));
    if (!p.name) p.name = '卡名';
    if (!p.keyword) p.keyword = '关键词';
    /* ★ 2026-11-19：编辑页卡名/关键词**一律渲染**（否则关掉的那块没法调样式/拖位置），
       关没关只体现为压暗（.is-off，样式在 v3.css）。台面/导出仍走 faceHTML 的真值。 */
    p.nameOn = true;
    p.kwOn = true;
    node.innerHTML = UI.faceHTML(p, { deck });
    node._editorImage = p.image || null; // 不从 DOM 读回/复制大段 data URL
    if (editSession.encodedImage && editSession.encodedImage.image !== node._editorImage) editSession.encodedImage = null;
    if (!draft.name) { const c = node.querySelector('.fc-chip.fc-name'); if (c) c.classList.add('is-ph'); }
    if (!draft.keyword) { const c = node.querySelector('.fc-chip.fc-keyword'); if (c) c.classList.add('is-ph'); }
    applySel();
    /* P1-03 / 2026-11-19：关掉的块压暗 + title 说明；状态类由 v3.css 画，不再写行内 opacity。 */
    paintOnOff();
    bindGestures();
  }

  function applySel() {
    if (!pageEl) return;
    pageEl.querySelectorAll('#ed-card .fc-wrap').forEach(function (w) {
      w.classList.toggle('is-sel', w.dataset.kind === sel);
    });
  }

  /* 拖动/滑条路径：只改已有节点的 style，绝不重建 DOM（手势三原则） */
  function paintBlock(kind, cachedFit, wrapEl, chipEl) {
    if (!pageEl || !draft) return;
    const wrap = wrapEl || pageEl.querySelector('#ed-card .fc-wrap[data-kind="' + kind + '"]');
    if (!wrap) return;
    const Pk = kind === 'kw' ? 'kw' : 'name';
    /* 位置必须和台面用同一份算法（UI.effNameVy / UI.wrapPosStyle） */
    const fit0 = cachedFit || fitOf(kind);
    const vy0 = (kind === 'name') ? UI.effNameVy(draft, draft) : draft.kwVy;
    const PS = UI.wrapPosStyle(kind, vy0, fit0.wrap, fit0.pin);
    wrap.style.top = PS.top; wrap.style.bottom = PS.bottom; wrap.style.transform = PS.transform;
    const hs = UI.hStyle(draft[Pk + 'H'], draft[Pk + 'BgStyle']);
    wrap.style.justifyContent = hs.jc;
    const chip = chipEl || wrap.querySelector('.fc-chip');
    if (chip) {
      chip.style.transform = hs.shift;
      if (chip.matches('.is-bar, .is-bg-plate')) chip.style.setProperty('--fc-align', UI.hPct(draft[Pk + 'H']));
      UI.setChipSize(chip, kind, fit0);
    }
  }

  /* 改样式 / 字体 / 字重时只替换这一块字，不重建整张牌：图片与质感层保持原节点，
     不会因为调一个边框就重新解析 img、闪一下。字块仍由 UI.previewChip 生成 ——
     与台面同一份渲染，不会出现"编辑器里一个样、台面上另一个样"。 */
  function paintChip(kind) {
    if (!pageEl || !draft) return;
    const wrap = pageEl.querySelector('#ed-card .fc-wrap[data-kind="' + kind + '"]');
    if (!wrap) { paintFace(); return; }
    const text = kind === 'kw' ? (draft.keyword || '关键词') : (draft.name || '卡名');
    const tpl = document.createElement('template');
    tpl.innerHTML = UI.previewChip(kind, draft, text);
    const next = tpl.content.firstElementChild;
    if (!next) { paintFace(); return; }
    const old = wrap.querySelector('.fc-chip');
    if (old) old.replaceWith(next); else wrap.appendChild(next);
    next.classList.toggle('is-ph', !(kind === 'kw' ? draft.keyword : draft.name));
    paintBlock(kind);
  }

  /* 「上牌面」开关只改压暗态：编辑页始终把两块字画出来，没必要为此重建牌面。 */
  function paintOnOff() {
    if (!pageEl || !draft) return;
    [['name', 'nameOn', '卡名'], ['kw', 'kwOn', '关键词']].forEach(function (it) {
      const w = pageEl.querySelector('#ed-card .fc-wrap[data-kind="' + it[0] + '"]');
      if (!w) return;
      const off = draft[it[1]] === false;
      w.classList.toggle('is-off', off);
      w.title = off ? (it[2] + '不上牌面（编辑页仍显示，方便调样式）') : '';
    });
  }

  function paintTextureAlpha() {
    if (!pageEl || !draft) return;
    const face = pageEl.querySelector('#ed-card .tcard-face');
    if (!face) return;
    const a = Math.max(0, Math.min(100, parseFloat(draft.faceTexA)));
    const op = (isNaN(a) ? 45 : a) / 100;
    const layer = face.querySelector('.fc-tex');
    if (layer && layer.className === 'fc-tex is-tex-' + draft.faceTex) {
      layer.style.opacity = op.toFixed(2);
      layer.style.display = op > 0 ? '' : 'none';
      return;
    }
    if (layer) layer.remove();
    if (draft.faceTex && op > 0) {
      // 纹理紧随图片，没有图片则排第一；不覆盖徽记、字块和最上方的纸边。
      const image = face.querySelector('.fc-img');
      (image || face).insertAdjacentHTML(image ? 'afterend' : 'afterbegin', UI.texHTML(draft));
    }
  }

  function paintText(kind) {
    const wrap = pageEl.querySelector('#ed-card .fc-wrap[data-kind="' + kind + '"]');
    const chip = wrap && wrap.querySelector('.fc-chip');
    const value = kind === 'name' ? draft.name : draft.keyword;
    if (!chip) { paintFace(); return; }
    chip.textContent = value || (kind === 'name' ? '卡名' : '关键词');
    chip.classList.toggle('is-ph', !value);
    paintBlock(kind, null, wrap, chip);
    if (sel === kind) syncFsDock(kind);
  }

  /* 三个 44px 按钮只用牌面左侧的留白。横屏、宽屏或画布放不下时回到底栏。 */
  function syncCanvasTools(stage) {
    const tools = pageEl.querySelector('#ec-tools');
    const foot = pageEl.querySelector('#ed-foot');
    const side = scene === 'look' && !wideCompose() && window.innerHeight >= window.innerWidth &&
      stage.clientWidth >= 300 && stage.clientHeight >= 144;
    const host = side ? stage : foot;
    if (tools.parentElement === host) return;
    host.prepend(tools);
    foot.classList.toggle('ec-nav-only', side);
  }

  /* 画布大牌尺寸跟着可用高度收敛（防"面板一开，大牌顶出去"的老毛病）。
     ★ 2026-10-11 实测修（小屏 360×640）：光"面板开合时算一次"不够 ——
     工具坞**内容撑高**（底子组常显 + 展开别的组）时画布会变矮，而牌面不会自己缩，
     于是溢出画布**盖住顶栏的返回/撤销**。现在除了面板开合，还挂 ResizeObserver
     盯着画布本身：只要画布尺寸变了（布局完成 / 键盘弹出 / 旋转屏）就重新收敛。
     另外留 14px 余量（原来是 18px 除以 1.5 之后只剩几像素，容易贴着边）。 */
  function fitBigCard() {
    if (!pageEl) return;
    const stage = pageEl.querySelector('#ed-stage');
    if (!stage) return;
    syncCanvasTools(stage);
    if (pageEl.classList.contains('is-mz-full')) return cardBaseW || 0;
    const h = stage.clientHeight || Math.round((window.innerHeight || 600) * 0.36);
    /* ★ 键盘态：画布只剩 ~92px，84 的下限会让牌 84×127 被裁掉上下两头。
       这时允许缩到 56（约 56×85，完整装进画布）；键盘收起立即回到 224。 */
    const kb = pageEl.classList.contains('is-kb');
    /* 只扣横尺本体和实际行距；上下各留 7px，容纳横尺扩展触区。 */
    const posGap = (kb || scene !== 'look' || !detailMode) ? 0 :
      (pageEl.querySelector('#ed-posbar').offsetHeight || 30) + (parseFloat(window.getComputedStyle(stage).rowGap) || 12);
    const avail = Math.max(1, h - posGap - (kb ? 8 : (scene === 'write' ? 8 : 14)));
    /* ★ 2026-11-28（方案 A）：文字场景的牌是**主角**，让它吃到屏幕宽度的 3/4；
       外观场景要让位给工具，仍旧回到 224 的克制尺寸。
       牌面所有字号都按 --card-w 等比算（红线），所以放大不会让字走形。 */
    /* ★ 2026-11-29（用户：「牌再放大点。你看放多大比较好」）：文字场景的牌从 330/0.86
       放到「屏宽 88%、上限 460」—— 412 屏 330→362、360 屏 310→316，上下留白仍对称
       （412 屏 71px），比原来饱满一档；再往上就该左右贴边了，留这点呼吸它才像张牌。
       牌面所有字号都按 --card-w 等比算（红线），放大不会走形。 */
    /* 宽屏两栏时牌面所在的画布变窄：按「画布宽度」而不是窗口宽度收敛，
       否则横屏/平板上牌会横向撑出画布。外观页也允许在宽屏长得更像一张牌。 */
    const cap = (scene === 'write' && !kb) ? 470 : 320;
    const ratio = (scene === 'write' && !kb) ? 0.92 : 0.66;
    const stageW = stage.clientWidth || window.innerWidth || 360;
    const rulerLimit = scene === 'look' && detailMode && !kb ? stageW - 108 : stageW;
    const w = Math.max(1, Math.floor(Math.min(cap, stageW * ratio, rulerLimit, avail / 1.5)));
    const card = pageEl.querySelector('#ed-card');
    /* 牌义展开时牌面排版宽度保持不变，只整体缩放：卡名/关键词不重排、字体重栅格化 */
    const meaningOpen = scene === 'write' && pageEl.classList.contains('is-mz-open');
    if (meaningOpen && !wideCompose() && cardBaseW > 0 && card) {
      const scale = Math.min(1, w / cardBaseW);
      stage.style.setProperty('--card-w', cardBaseW + 'px');
      card.style.setProperty('--card-w', cardBaseW + 'px');
      card.style.transform = scale < 0.999 ? ('scale(' + scale.toFixed(4) + ')') : '';
      cardScale = scale;
      return w;
    }
    cardBaseW = w; cardScale = 1;
    /* ⚠ 必须写在大牌**自己**的行内 style 上（行内优先级最高）——
       只写 stage 上的话会被 .cv-big 的元素自身声明压掉（这就是小屏溢出的根因）。
       stage 上再写一份是为了参考线/将来的子元素也能拿到。 */
    stage.style.setProperty('--card-w', w + 'px');
    if (card) { card.style.setProperty('--card-w', w + 'px'); card.style.transform = ''; }

    /* ★ 2026-11-14（第三轮）：尺子不再跟着牌的高度撑满 —— 改成固定 120px 的紧凑竖滑条，
       垂直居中（CSS 定位）。用户原话：「画布上那个尺子做的也很丑 做那么长干嘛？」 */
    return w;
  }

  /* 画布尺寸变化 → 自动收敛（ResizeObserver 比"猜时机"可靠） */
  function watchStage() {
    const stage = pageEl && pageEl.querySelector('#ed-stage');
    if (!stage || typeof ResizeObserver === 'undefined') return;
    if (stageRO) { try { stageRO.disconnect(); } catch (e) {} stageRO = null; }
    let last = '';
    let fitRaf = 0;
    stageRO = new ResizeObserver(function () {
      const h = stage.clientWidth + 'x' + stage.clientHeight;
      if (h === last) return;
      last = h;
      if (fitRaf) return;
      fitRaf = requestAnimationFrame(function () {
        fitRaf = 0;
        if (stage.isConnected) fitBigCard();
      });
    });
    try { stageRO.observe(stage); } catch (e) {}
  }

  /* 工具坞全量同步（值 → 控件） */
  /* 位置尺：把草稿里的 vy 画到画布右边那根尺上（纯展示，不接手势）
     ★ 2026-11-17（返工）：尺子上那颗游标**常显**「52%」—— 气泡内容就是 data-v
       （v3.css 的 `.ed-yr-cur::after{content: attr(data-v) "%"}`），所以这里只写一次
       data-v + top，数字和游标不可能各走各的。
       三条改位置的路径全都经过这个函数（dockSync / 拖尺 applyY / 直接拖牌面上的字），
       4~96 → 0~100% 的映射也只在这里算一次。 */
  function syncYRuler(vy, refs) {
    var cur = (refs && refs.yrCur) || (pageEl && pageEl.querySelector('#ed-yr-cur'));
    if (!cur) return;
    var v = Math.max(4, Math.min(96, Math.round(vy || 0)));
    /* ★ 第三轮：尺子变短了，4..96 铺满整条轨道（这样手指和圆点 1:1，不会越拖越偏） */
    cur.style.top = (((v - 4) / 92) * 100).toFixed(2) + '%';
    cur.setAttribute('data-v', v);              /* ← 游标旁那个常显数字的唯一来源 */
    var ruler = (refs && refs.yrRl) || pageEl.querySelector('#ed-yruler');
    if (ruler) ruler.setAttribute('aria-valuenow', v);
  }

  /* 横尺游标：H 三档 → 0% / 50% / 100%（和竖尺同一套「一个函数管位置」） */
  function syncHRuler(h, refs) {
    const cur = (refs && refs.hrCur) || (pageEl && pageEl.querySelector('#ed-hr-cur'));
    const rl = (refs && refs.hrRl) || (pageEl && pageEl.querySelector('#ed-align'));
    const val = (refs && refs.posV) || (pageEl && pageEl.querySelector('#ed-pos-v'));
    if (!cur) return;
    const pct = UI.hPct(h);
    cur.style.left = pct + '%';
    if (rl) rl.setAttribute('aria-valuenow', String(pct));
    if (val) val.textContent = Math.round(pct) + '%';
  }
  /* 一次拖动里这些参照元素不会变：按下时取一次，拖动帧里不再逐帧 querySelector。 */
  function captureDragRefs() {
    return {
      yrCur: pageEl.querySelector('#ed-yr-cur'),
      yrRl: pageEl.querySelector('#ed-yruler'),
      hrCur: pageEl.querySelector('#ed-hr-cur'),
      hrRl: pageEl.querySelector('#ed-align'),
      posV: pageEl.querySelector('#ed-pos-v'),
      gL: pageEl.querySelector('#ed-g-l'),
      gR: pageEl.querySelector('#ed-g-r'),
      gH: pageEl.querySelector('#ed-g-h')
    };
  }

  /* ★ 2026-11-17：字号滑条 + 标签的**唯一**口径（dockSync 与「文字块捏合」共用）。
     手动模式下滑条绑**草稿值**，不再被拽回实际值 —— 实际画出来的字号可能被
     UI.fitFs 的宽度上限压住（这是故意的，别放开），压住时标签两个数都给：
     「200% 手动 · 实际 179%」，滑条停在 200。自动模式和以前一样显示实际适配值。
     捏合路径每帧都调这里，所以别塞整个 dockSync 进去（那要扫十几组控件）。 */
  function syncFsDock(kind) {
    if (!pageEl || !draft) return;
    const Pk = (kind === 'kw' || (!kind && sel === 'kw')) ? 'kw' : 'name';
    const auto = draft.autoFit !== false;
    const fit = fitOf(Pk);
    const real = Math.round(fit.fs);
    /* 标签用 clamp 过的 stored 而不是裸 draft：草稿万一越界，滑条与标签也不会打架 */
    const raw = Math.round(parseFloat(draft[Pk + 'Fs']));
    const stored = Math.max(20, Math.min(200, isNaN(raw) ? (Pk === 'kw' ? 76 : 100) : raw));
    const fs = pageEl.querySelector('#ed-fs');
    if (fs) fs.value = auto ? real : stored;
    const lab = pageEl.querySelector('#ed-fs-v');
    if (lab) lab.textContent = auto ? (real + '% 自动')
      : (stored + '% 手动' + (real < stored ? ' · 实际 ' + real + '%' : ''));
    const target = Pk === 'kw' ? '关键词' : '卡名';
    setTxtNow('#ed-size-target', target + '字号');
    pageEl.querySelector('#ed-size-target').setAttribute('aria-label', target + '字号，切换到' + (Pk === 'kw' ? '卡名' : '关键词'));
    if (fs) fs.setAttribute('aria-valuetext', target + ' ' + lab.textContent + (fit.wrap ? '，换行' : ''));
    const two = pageEl.querySelector('#ed-wrap-two');
    two.hidden = Pk !== 'kw';
    two.setAttribute('aria-pressed', String(auto && draft.kwWrap2 === true));
    two.textContent = !auto ? '启用自动适配并允许两行' :
      (draft.kwWrap2 ? (fit.wrap ? '允许两行 · 已换行' : '允许两行 · 当前一行') : '长关键词允许两行');
  }

  function dockSync() {
    if (!pageEl || !draft) return;
    const Pk = P();
    const auto = draft.autoFit !== false;
    const setTxt = function (id, v) { const n = pageEl.querySelector(id); if (n) n.textContent = v; };

    /* 坞顶固定区（P1）：目标切换 + 当前输入框 + 关键词上牌面 */
    pageEl.querySelectorAll('#ed-target .seg-btn').forEach(function (b) {
      const on = b.dataset.target === sel;
      b.classList.toggle('is-sel', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const nameIn = pageEl.querySelector('#ed-name');
    const kwIn = pageEl.querySelector('#ed-keyword');
    if (nameIn) nameIn.hidden = scene!=='write' && sel!=='name';
    if (kwIn) kwIn.hidden = scene!=='write' && sel!=='kw';
    pageEl.querySelectorAll('[data-eye]').forEach(b=>{
      const k=b.dataset.eye, on=draft[k+'On']!==false;
      b.setAttribute('aria-pressed',String(on));
      b.setAttribute('aria-label',(k==='name'?'卡名':'关键词')+'显示在牌面上');
    });
    setTxt('#ec-image span', draft.image?'更换插画':'选择插画');
    if (scene==='review') paintReview(false);
    if (scene==='look') syncPlacement();
    /* ★ 撤销/重做 / 双击改字后把输入框拉回草稿值（别在用户正在打字时抢光标） */
    if (nameIn && document.activeElement !== nameIn) nameIn.value = draft.name || '';
    if (kwIn && document.activeElement !== kwIn) kwIn.value = draft.keyword || '';
    /* ★ 2026-11-19：按钮跟当前目标走 —— 目标=卡名就显示/控制 nameOn，
       目标=关键词就显示/控制 kwOn。一个按钮、两个字段，别再写成只认 kwOn。 */
    const kwTog = pageEl.querySelector('#ed-kw-toggle');
    if (kwTog) {
      const isName = sel === 'name';
      const onNow = (isName ? draft.nameOn : draft.kwOn) !== false;
      const label = isName ? '卡名' : '关键词';
      /* ★ 2026-11-28：按钮不再写文字（写了会把输入框挤出去），只切眼睛图标与状态 */
      kwTog.setAttribute('aria-pressed', onNow ? 'true' : 'false');
      kwTog.setAttribute('aria-label', label + (onNow ? '显示在牌面上，点一下关掉' : '不在牌面上，点一下打开'));
      kwTog.setAttribute('title', label + (onNow ? '：上牌面' : '：不上牌面'));
    }

    /* 底子：主题选中态 + 摘要 */
    const activeTheme = THEMES.filter(themeIsActive)[0] || null;
    setTxt('#ed-base-v', activeTheme ? activeTheme.name : '自定义');
    pageEl.querySelectorAll('#ed-themes .ed-theme').forEach(function (b) {
      const t = THEMES.filter(function (x) { return x.id === b.dataset.theme; })[0];
      b.classList.toggle('is-sel', !!t && themeIsActive(t));
    });

    /* 摘要值 */
    syncFsDock();                     /* ★ 滑条 + 字号标签统一口径（手动模式绑草稿值） */
    const targetName = Pk === 'kw' ? '关键词' : '卡名';
    setTxt('#ed-font-v', targetName + ' · ' + (FONT_NAME[String(draft[Pk + 'Font'] || 'sys')] || '系统') + ' · ' +
      ({ 400: '常规', 600: '中', 700: '粗' }[draft[Pk + 'Weight'] || 700]));
    setTxt('#ed-style-v', targetName + ' · ' + (BGSTYLE_NAMES[String(draft[Pk + 'BgStyle'] || 'soft')] || '柔光'));
    const texObj = TEX_LIST.filter(function (t) { return t.id === (draft.faceTex || null); })[0];
    setTxt('#ed-face-v', faceBgName(draft.faceBg) + ' · ' + (texObj ? texObj.name : '平色'));
    setTxt('#ed-img-v', draft.image ? ('有图 · ' + (IMG_FILTER_NAMES[draft.imgFilter] || '原图')) : '无图');
    setTxt('#ed-mz-count', (draft.meaning || '') ? ((draft.meaning || '').length + ' 字') : '未填');

    /* 位置 */
    syncYRuler(draft[Pk + 'Vy']);
    syncHRuler(draft[Pk + 'H']);

    /* 字号 */
    /* ★ P0-03：滑条永远可拖；自动适配时第一次拖动会自己转手动（见 bindEvents） */
    /* ★ 2026-11-17：滑条的值已由上面的 syncFsDock() 写好（手动模式 = 草稿值），这里别再覆盖 */
    const fitSw = pageEl.querySelector('#ed-fit');
    if (fitSw) {
      fitSw.setAttribute('aria-checked', auto ? 'true' : 'false');
      fitSw.setAttribute('aria-label', auto ? '自动适配字号：已开，点一下转手动' : '自动适配字号：已关（手动），点一下转自动');

    }

    /* 字体 */
    const curFont = String(draft[Pk + 'Font'] || 'sys');
    pageEl.querySelectorAll('#ed-font .ed-font').forEach(function (b) {
      b.classList.toggle('is-sel', b.dataset.font === curFont);
    });
    pageEl.querySelectorAll('#ed-weight .seg-btn').forEach(function (b) {
      b.classList.toggle('is-sel', parseInt(b.dataset.w, 10) === (draft[Pk + 'Weight'] || 700));
    });

    /* 样式 */
    const curStyle = String(draft[Pk + 'BgStyle'] || 'soft');
    pageEl.querySelectorAll('#ed-bgcat .seg-btn').forEach(function (b) {
      b.classList.toggle('is-sel', b.dataset.bgcat === bgCat);
    });
    pageEl.querySelectorAll('#ed-bgstyle .ed-bgcell').forEach(function (b) {
      b.style.display = (b.dataset.bgcat === bgCat) ? '' : 'none';
      b.classList.toggle('is-sel', b.dataset.bgstyle === curStyle);
    });
    const bgrow = pageEl.querySelector('#ed-bgrow');
    if (bgrow) bgrow.classList.toggle('is-off', !!NO_BG_STYLE[curStyle]);
    const btip = pageEl.querySelector('#ed-bg-tip');
    if (btip) {
      btip.textContent = (curStyle === 'plain')
        ? '素字：不画底、不要影，文字是深墨色 —— 白卡牌面用这个，「颜色 / 深浅」不起作用。'
        : (FIXED_STYLE[curStyle]
            ? '这款样式自带配色、而且是通条（不管几个字都是同一条）——「颜色 / 深浅」对它不起作用。'
            : (WHITE_TXT_STYLE[curStyle]
                ? '这种样式不画底色 ——「颜色 / 深浅」不起作用，文字固定白字 + 光晕。'
                : '「颜色 / 深浅」决定底块的颜色与透明度。'));
    }
    const bg = pageEl.querySelector('#ed-bg');
    if (bg) { bg.value = draft[Pk + 'Bg'] || '#ffffff'; setCustomSw(bg, bg.value); }
    const bga = pageEl.querySelector('#ed-bga'); if (bga) bga.value = draft[Pk + 'BgA'];
    setTxt('#ed-bga-v', Math.round(draft[Pk + 'BgA']) + '%');

    /* 牌面 */
    pageEl.querySelectorAll('#ed-swatches .ed-swatch').forEach(function (b) {
      b.classList.toggle('is-sel', (b.dataset.facebg || null) === (draft.faceBg || null));
    });
    const fbc = pageEl.querySelector('#ed-facebg-custom');
    if (fbc) {
      fbc.value = (draft.faceBg && draft.faceBg.charAt(0) === '#') ? draft.faceBg : '#ffffff';
      setCustomSw(fbc, fbc.value);
    }
    /* 字色：当前字块的强制色（null = 自动） */
    const curTc = (Pk === 'kw' ? draft.kwColor : draft.nameColor) || null;
    pageEl.querySelectorAll('#ed-textcolor .ed-cbtn').forEach(function (b) {
      b.classList.toggle('is-sel', (b.dataset.tc || null) === curTc);
    });
    const tcc = pageEl.querySelector('#ed-tc-custom');
    if (tcc) {
      tcc.value = (curTc && curTc.charAt(0) === '#') ? curTc : '#ffffff';
      const isPreset = !curTc || TEXT_COLORS.some(function (c) { return c.v === curTc; });
      if (tcc.parentElement) tcc.parentElement.classList.toggle('is-rainbow', isPreset);
      setCustomSw(tcc, isPreset ? null : tcc.value);
    }
    /* 质感（缩略图底色跟着牌面底色走 → 在底色上预览纹理） */
    pageEl.querySelectorAll('#ed-texes .ed-tex').forEach(function (b) {
      b.classList.toggle('is-sel', (b.dataset.tex || null) === (draft.faceTex || null));
    });
    /* 质感强度只在选了纹理时出现；数值用 0~100，与渲染层的 opacity 同一口径。 */
    const texARow = pageEl.querySelector('#ed-texa-row');
    if (texARow) texARow.hidden = !draft.faceTex;
    const texA = pageEl.querySelector('#ed-texa');
    if (texA) texA.value = (draft.faceTexA == null ? 45 : draft.faceTexA);
    setTxt('#ed-texa-v', Math.round(draft.faceTexA == null ? 45 : draft.faceTexA) + '%');
    /* ★ 2026-11-14：缩略图底色改由 CSS 给中性纸张底（见 v3.css），不再跟着 faceBg 走 ——
       faceBg 是纯白时 soft-light 会把纹理整片抹平，选纹理会变成一排白方块。 */

    /* 图片（2026-11-14：54×82 缩略图下线，画布上的牌就是预览） */
    pageEl.querySelectorAll('#ed-imgfilter .seg-btn').forEach(function (b) {
      b.classList.toggle('is-sel', b.dataset.filter === String(draft.imgFilter || 'none'));
    });
  }

  function refreshPreviews() {
    if (!pageEl || scene !== 'look' || !pageEl.querySelector('#ed-tabs [data-pane="style"].is-on')) return;
    const kind = P();
    const text = kind === 'kw' ? (draft.keyword || '关键词') : (draft.name || '卡名');
    const sample = Object.assign({}, draft);
    pageEl.querySelectorAll('#ed-bgstyle .ed-bgcell').forEach(function (b) {
      if (b.dataset.bgcat !== bgCat) return;
      const pv = b.querySelector('.ed-bgcell-pv');
      sample[kind + 'BgStyle'] = b.dataset.bgstyle;
      pv.style.background = draft.faceBg || '';
      pv.innerHTML = UI.previewChip(kind, sample, text);
    });
  }

  // 历史恢复替换 draft 对象，previous 即旧值；批量套用原地改字段，不传 previous。
  // 仅换图/删图会改变徽记及图片结构。其余复用画布、图片和手势绑定。
  function repaintAll(previous) {
    const node = pageEl.querySelector('#ed-card');
    if (!node || node._editorImage !== (draft.image || null) || !node.querySelector('.tcard-face')) {
      paintFace();
    } else {
      const changed = key => !previous || previous[key] !== draft[key];
      if (changed('faceBg')) paintFaceColor();
      if (changed('faceTex') || changed('faceTexA')) paintTextureAlpha();
      if (draft.image && ['imgScale', 'imgX', 'imgY', 'imgFilter'].some(changed)) paintImg();
      if (changed('nameOn') || changed('kwOn')) paintOnOff();
      ['name', 'kw'].forEach(function (kind) {
        if (['Font', 'Weight', 'BgStyle'].some(k => changed(kind + k))) {
          paintChip(kind);
          return;
        }
        if (['Bg', 'BgA', 'Color'].some(k => changed(kind + k))) paintChipColors(kind);
        if (changed(kind === 'kw' ? 'keyword' : 'name')) paintText(kind);
        else if (changed('autoFit') || ['Vy', 'H', 'Fs', 'Wrap2'].some(k => changed(kind + k))) paintBlock(kind);
      });
    }
    if (imgMode) setImgMode(!!draft.image);
    refreshPreviews();
    dockSync();
    const meIn = pageEl.querySelector('#ed-meaning');
    if (meIn && document.activeElement !== meIn && meIn.value !== (draft.meaning || '')) {
      meIn.value = draft.meaning || '';
      scheduleMeaningMeasure(0);
    }
    // 坞高变化由 ResizeObserver 合并处理，旧 WebView 才需要主动收敛。
    if (!stageRO) requestAnimationFrame(fitBigCard);
  }

  function paintChipColors(kind = P()) {
    const chip = pageEl.querySelector('#ed-card .fc-wrap[data-kind="' + kind + '"] .fc-chip');
    if (!chip) return;
    const sample = document.createElement('template');
    const text = kind === 'kw' ? (draft.keyword || '关键词') : (draft.name || '卡名');
    sample.innerHTML = UI.previewChip(kind, draft, text);
    const style = sample.content.firstElementChild.style;
    chip.style.background = style.background;
    chip.style.color = style.color;
  }

  function paintFaceColor() {
    const face = pageEl.querySelector('#ed-card .tcard-face');
    if (!face) return;
    if (draft.faceBg) {
      face.style.setProperty('--fc-face', draft.faceBg);
      face.style.setProperty('--fc-plain-ink', UI.textOn(draft.faceBg));
    } else {
      face.style.removeProperty('--fc-face');
      face.style.removeProperty('--fc-plain-ink');
    }
  }

  /* ---------- 卡面样式剪贴板（只复制外观，不动内容） ---------- */
  function syncStyleClipUi() {
    if (!pageEl) return;
    const paste = pageEl.querySelector('#ed-paste-style');
    if (!paste) return;
    paste.disabled = !styleClip;
    paste.title = styleClip ? '把最近复制的卡面样式套到这张卡' : '还没有复制过样式';
  }
  function copyStyleClip() {
    if (!draft) return;
    const copied = { kwWrap2: false };
    STYLE_COPY_KEYS.forEach(function (k) { if (draft[k] !== undefined) copied[k] = draft[k]; });
    styleClip = copied;
    try { localStorage.setItem(STYLE_CLIP_KEY, JSON.stringify(copied)); } catch (e) {}
    syncStyleClipUi();
    UI.toast('已复制卡面样式');
  }
  function pasteStyleClip() {
    if (!draft || !styleClip) { UI.toast('还没有复制过样式'); return; }
    const before = snap();
    STYLE_COPY_KEYS.forEach(function (k) {
      if (styleClip[k] !== undefined) draft[k] = styleClip[k];
    });
    repaintAll();
    commit(before);
    UI.toast('已套用复制的样式');
  }

  /* 自定义色输入框的"外观"：原生控件整个透明，颜色画在外层那个圆点上（见 v3.css） */
  function setCustomSw(input, color) {
    const w = input && input.parentElement;
    if (w && w.classList.contains('ed-custom-sw')) w.style.setProperty('--sw', color || '#ffffff');
  }
  function bindLiveColor(input, apply, paint) {
    let before = null;
    function update() {
      if (!before) before = snap();
      apply(input.value);
      setCustomSw(input, input.value);
      paint();
    }
    input.addEventListener('input', update);
    input.addEventListener('change', function () {
      if (!before) update();
      refreshPreviews();
      dockSync();
      commit(before);
      before = null;
    });
  }

  /* ============================================================
   * 事件
   * ============================================================ */
  // 文件选择器可能在换卡后才返回，不要让回调持有 bindEvents 的控件树或污染新会话。
  function pickImage() {
    if (!global.MoKa.imagecrop) { UI.toast('裁剪组件未加载'); return; }
    const session = editSession;
    global.MoKa.imagecrop.open({
      onDone: function (dataURL) {
        if (!dataURL || session !== editSession || session.visitingBack) return;
        const before = snap();
        draft.image = dataURL;
        draft.imageHi = null;      // 高清大图下架（老数据里的 imageHi 仍可读，只是不再新生成）
        repaintAll();
        commit(before);
        // 表单只换图，避免调整条叠在输入框上；精调中仍可立即拖图。
        if (scene === 'look' && detailMode) setImgMode(true);
      }
    });
  }
  function bindEvents() {
    const session = editSession;
    bindProof();
    /* ★ 2026-11-14（第三轮）：面板铺满 —— 点击 / **上滑铺满** / **下滑收回** 都行。
       用户实测「上滑铺满没生效」：上一版只绑了 click，手势一个都没接。 */
    /* ★ 2026-11-14（第三轮）：位置尺本身也能拖 —— 上下拖它 = 调当前文字块的上下位置
       （和直接拖牌面上的字等价）。用户原话：「画布的那个尺子理论上应该也能滑动操作」。 */
    const yrEl = pageEl.querySelector('#ed-yruler');
    if (yrEl) {
      let yrId = null, yrBefore = null;
      const applyY = function (clientY) {
        const r = yrEl.getBoundingClientRect();
        if (!r.height) return;
        let ratio = (clientY - r.top) / r.height;
        ratio = Math.max(0, Math.min(1, ratio));
        const vy = Math.round(4 + ratio * 92);
        draft[P() + 'Vy'] = vy;
        paintBlock(sel);
        syncYRuler(vy);
      };
      yrEl.addEventListener('pointerdown', function (e) {
        if (imgMode) return;
        yrId = e.pointerId; yrBefore = snap();
        /* ★ 2026-11-17：`.ed-yruler` 从来没有过 is-dragging 这个类（只有 `.cv-stage` 会挂），
           于是 v3.css 里 `.ed-yruler.is-dragging ...` 那几条一直是**死代码**。
           这里补上：按下挂、松手/取消摘。它现在管的是「拖动中把数值强调一下」——
           尺子上的数字是**常显**的（.ed-yr-cur::after），静止态 --ink-2，拖动中变墨色 + 加粗。 */
        yrEl.classList.add('is-dragging');
        try { yrEl.setPointerCapture(e.pointerId); } catch (err) {}
        applyY(e.clientY);
        e.preventDefault();
        e.stopPropagation();
      });
      yrEl.addEventListener('pointermove', function (e) {
        if (yrId !== e.pointerId) return;
        applyY(e.clientY);
        e.preventDefault();
      });
      const yrEnd = function (e) {
        if (yrId !== e.pointerId) return;
        yrId = null;
        yrEl.classList.remove('is-dragging');       // 与 pointerdown 的 add 成对，见那里的注释
        if (yrBefore) { commit(yrBefore); yrBefore = null; }
      };
      yrEl.addEventListener('pointerup', yrEnd);
      yrEl.addEventListener('pointercancel', yrEnd);
      yrEl.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const before = snap();
        const cur = Math.round(draft[P() + 'Vy'] || 0);
        draft[P() + 'Vy'] = Math.max(4, Math.min(96, cur + (e.key === 'ArrowUp' ? -1 : 1)));
        paintBlock(sel); dockSync();
        commit(before);
      });
    }

    /* ★ 2026-11-14：三个页签。切页只改 hidden，不重建 DOM —— 滚动位置和正在编辑的输入框都留着。 */
    const tabsEl = pageEl.querySelector('#ed-tabs');
    if (tabsEl) {
      const offsets = Object.create(null);
      const sc = pageEl.querySelector('.ed-scroll');
      tabsEl.addEventListener('click', function (e) {
        const b = e.target.closest('.ed-group');
        if (!b) return;
        const want = b.dataset.pane;
        const previous = tabsEl.querySelector('.is-on');
        if (previous === b) return;
        if (sc && previous) offsets[previous.dataset.pane] = sc.scrollTop;
        pageEl.querySelectorAll('#ed-tabs .ed-group').forEach(function (t) {
          const on = t === b;
          t.classList.toggle('is-on', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        pageEl.querySelectorAll('.ed-pane').forEach(function (pn) {
          pn.hidden = (pn.dataset.pane !== want);
        });
        if (want === 'style') refreshPreviews();
        if (sc) sc.scrollTop = offsets[want] || 0;
      });
    }

    bindWorkflow();
    pageEl.querySelectorAll('#ed-scenes .ed-scene').forEach(function (b) {
      b.addEventListener('click', function () {
        commitActiveText();
        if (b.dataset.scene === scene) return;
        setScene(b.dataset.scene);
      });
    });
    const sceneNext = pageEl.querySelector('#ed-scene-next');
    if (sceneNext) sceneNext.addEventListener('click', function () {
      commitActiveText();
      setScene(scene === 'write' ? 'look' : 'review');
    });
    /* 牌义折叠：文字场景里默认收起，点开才占画布 */
    const mzBtn = pageEl.querySelector('#ed-mz-toggle');
    if (mzBtn) mzBtn.addEventListener('click', function () {
      const open = !pageEl.classList.contains('is-mz-open');
      setMeaningOpen(open);
      /* ★ 2026-12-15 用户：展开牌义只是「看」——不能顺手弹键盘。
         键盘只跟焦点走：想看就展开看，想改再点一下正文框。 */
    });

    pageEl.querySelector('#ed-back').addEventListener('click', function () { back(); });
    const u2 = pageEl.querySelector('#ed-undo2'), r2 = pageEl.querySelector('#ed-redo2');
    if (u2) u2.addEventListener('click', undo);
    if (r2) r2.addEventListener('click', redo);
    pageEl.querySelector('#ed-undo').addEventListener('click', undo);
    pageEl.querySelector('#ed-redo').addEventListener('click', redo);
    pageEl.querySelector('#ed-save').addEventListener('click', function () {
      commitActiveText();
      saveCard();
    });

    /* 坞顶固定区：点「卡名/关键词」切目标（与画布点选同一套） */
    pageEl.querySelectorAll('#ed-target .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        const kind = (b.dataset.target === 'kw') ? 'kw' : 'name';
        commitActiveText();
        select(kind);
        /* ★ t11：切目标时焦点跟着走（切到关键词就聚焦关键词框，少一次点击） */
        const inp = pageEl.querySelector(kind === 'kw' ? '#ed-keyword' : '#ed-name');
        if (inp) {
          inp.hidden = false;
          try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
        }
      });
    });
    /* 「上牌面」= 当前目标（卡名或关键词）是否显示在牌面上。
       按钮文案/状态由 dockSync 跟着 sel 走；这里只写**当前目标**那个字段。 */
    pageEl.querySelector('#ed-kw-toggle').addEventListener('click', function () {
      const before = snap();
      const key = (sel === 'name') ? 'nameOn' : 'kwOn';
      draft[key] = (draft[key] === false);
      paintOnOff(); dockSync(); commit(before);
    });

    /* —— 底子：主题 ——
       ★ 2026-11-28（方案 A）：点一下先**预览高亮 + 出确认条**，点「套用」才真改。
       底子会一次改 4 项（底色 / 质感 / 字色 / 字体），原来一点就静默改掉，改错了只能靠撤销。 */
    const applyBar = pageEl.querySelector('#ed-apply');
    let pendingTheme = null;
    const clearPendingTheme = function () {
      pendingTheme = null;
      if (applyBar) applyBar.hidden = true;
      pageEl.querySelectorAll('#ed-themes .ed-theme').forEach(function (x) { x.classList.remove('is-pending'); });
    };
    pageEl.querySelectorAll('#ed-themes .ed-theme').forEach(function (b) {
      b.addEventListener('click', function () {
        const t = THEMES.filter(function (x) { return x.id === b.dataset.theme; })[0];
        if (!t) return;
        /* 再点同一个 = 取消待套用 */
        if (pendingTheme && pendingTheme.id === t.id) { clearPendingTheme(); return; }
        pendingTheme = t;
        pageEl.querySelectorAll('#ed-themes .ed-theme').forEach(function (x) {
          x.classList.toggle('is-pending', x === b);
        });
        if (applyBar) {
          applyBar.hidden = false;
          // 主题横滑后再点选，避免确认条被上方吸顶的分组栏遮挡。
          const sc = pageEl.querySelector('.ed-scroll');
          if (sc) sc.scrollTop = 0;
        }
      });
    });
    const applyYes = pageEl.querySelector('#ed-apply-yes');
    if (applyYes) applyYes.addEventListener('click', function () {
      if (!pendingTheme) return;
      const before = snap();
      Object.keys(pendingTheme.patch).forEach(function (k) { draft[k] = pendingTheme.patch[k]; });
      clearPendingTheme();
      repaintAll(); commit(before);
      UI.toast('底子已套用 · 改了 4 项');
    });
    const applyNo = pageEl.querySelector('#ed-apply-no');
    if (applyNo) applyNo.addEventListener('click', clearPendingTheme);
    pageEl.querySelector('#ed-theme-all').addEventListener('click', async function () {
      commitActiveText();
      const ok = await UI.confirmDialog({
        icon: '⇄', title: '让整副都这样？',
        sub: '把这张卡的「底子 / 字号 / 字重 / 位置 / 样式 / 图片排版 / 上牌面开关」应用到这副牌的其它所有卡。每张卡自己的名字、关键词、牌义、图片不动。',
        okText: '应用', cancelText: '再想想'
      });
      if (!ok || session !== editSession) return;
      // 在应用前取快照；撤销/重做以卡片 id 对齐，不因列表顺序变化串位。
      const beforeDeckStyles = D.takeDeckStyles(deckId, cardId);
      const n = D.applyStyleToDeck(deckId, D.withCardStyle(draft), cardId);
      if (n) {
        // 编辑器撤销栈跨卡快照；一次撤销完整回滚本次牌组样式应用。
        undoStack.push({ deckStyles: beforeDeckStyles });
        if (undoStack.length > MAX_UNDO) undoStack.shift();
        redoStack.length = 0;
        syncUndoBtns();
      }
      UI.toast(n ? ('已应用到 ' + n + ' 张') : '这副牌还没有别的卡');
    });

    /* —— 位置：横尺点 / 拖 / ←→ —— */
    const hrEl = pageEl.querySelector('#ed-align');
    if (hrEl) {
      /* ★ 2026-11-29（用户：「严格来说每一个位置都能停。只不过那 5 个位置进行了再次标记而已」）：
         尺子是**连续**的 —— 拖到哪儿停哪儿（存 0–100 的百分比）；
         那 5 道刻度只是"左 / 左中 / 中 / 右中 / 右"的参考标记，不是五个档位。
         旧的 'l' / 'c' / 'r' 仍然认（hPct 里映射成 0 / 50 / 100）。 */
      let hrId = null, hrBefore = null;
      const applyH = function (clientX) {
        const r = hrEl.getBoundingClientRect();
        if (!r.width) return;
        const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
        const h = Math.round(ratio * 100);
        if (UI.hPct(draft[P() + 'H']) === h) return;
        draft[P() + 'H'] = h;
        paintBlock(sel);
        syncHRuler(h);
      };
      hrEl.addEventListener('pointerdown', function (e) {
        if (imgMode) return;
        hrId = e.pointerId; hrBefore = snap();
        try { hrEl.setPointerCapture(e.pointerId); } catch (err) {}
        applyH(e.clientX);
        e.preventDefault(); e.stopPropagation();
      });
      hrEl.addEventListener('pointermove', function (e) {
        if (hrId !== e.pointerId) return;
        applyH(e.clientX);
        e.preventDefault();
      });
      const hrEnd = function (e) {
        if (hrId !== e.pointerId) return;
        hrId = null;
        if (hrBefore) { commit(hrBefore); hrBefore = null; }
      };
      hrEl.addEventListener('pointerup', hrEnd);
      hrEl.addEventListener('pointercancel', hrEnd);
      hrEl.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const before = snap();
        const cur = UI.hPct(draft[P() + 'H']);
        draft[P() + 'H'] = Math.max(0, Math.min(100, cur + (e.key === 'ArrowRight' ? 5 : -5)));
        paintBlock(sel); dockSync();
        commit(before);
      });
    }
    const posResetEl = pageEl.querySelector('#ed-pos-reset');
    posResetEl.addEventListener('click', function () {
      /* ★ 2026-11-29 二轮（用户：「点击那个回到默认的按钮再加一个回到默认的反馈」
         →「就弹出字说 已回到默认 即可」）：只弹一行提示，不加动效。 */
      const before = snap();
      draft[P() + 'Vy'] = (sel === 'kw') ? 84 : 14;
      draft[P() + 'H'] = 'c';
      paintBlock(sel); dockSync();
      commit(before);
      UI.toast('已回到默认');
    });

    /* —— 字号 —— */
    const fsEl = pageEl.querySelector('#ed-fs');
    pageEl.querySelector('#ed-size-target').addEventListener('click', function () {
      select(sel === 'name' ? 'kw' : 'name');
    });
    pageEl.querySelector('#ed-wrap-two').addEventListener('click', function () {
      if (sel !== 'kw') return;
      const before = snap();
      draft.kwWrap2 = draft.autoFit === false || !draft.kwWrap2;
      draft.autoFit = true;
      paintBlock('name'); paintBlock('kw');
      dockSync(); refreshPreviews(); commit(before);
    });
    let fsBefore = null;
    fsEl.addEventListener('input', function () {
      if (!fsBefore) fsBefore = snap();
      /* ★ P0-03：自动适配时也能直接拖 —— 第一下拖动就切手动，
         基准 = 当前实际字号（与捏合同一套算法，画面不跳）。 */
      if (draft.autoFit !== false) {
        draft.nameFs = Math.round(fitOf('name', true).fs);
        draft.kwFs = Math.round(fitOf('kw', true).fs);
        draft.autoFit = false;
      }
      draft[P() + 'Fs'] = parseFloat(this.value) || 100;
      paintBlock('name'); paintBlock('kw');
      syncFsDock();
      pageEl.querySelector('#ed-fit').setAttribute('aria-checked', 'false');
    });
    fsEl.addEventListener('change', function () { commit(fsBefore); fsBefore = null; dockSync(); });
    const fitSwEl = pageEl.querySelector('#ed-fit');
    if (fitSwEl) {
      fitSwEl.addEventListener('click', function () {
        const before = snap();
        const goingManual = draft.autoFit !== false;   // 现在自动 → 点一下转手动
        if (goingManual) {
          /* 切手动：把"当前实际字号"接过来当基准 —— 画面不跳 */
          draft.nameFs = Math.round(fitOf('name', true).fs);
          draft.kwFs = Math.round(fitOf('kw', true).fs);
        }
        draft.autoFit = !goingManual;
        paintBlock('name'); paintBlock('kw');
        dockSync();
        commit(before);
      });
    }
    /* ★ 统一字号：只动 nameFs / kwFs / autoFit，字体、字色、位置、底色一概不碰 */
    const unifyBtn = pageEl.querySelector('#ed-unify-fs');
    if (unifyBtn) {
      unifyBtn.addEventListener('click', async function () {
        commitActiveText();
        const nDeck = D.findDeck(deckId);
        if (!nDeck) return;
        const others = nDeck.cards.filter(function (c) { return c && c.id !== cardId; }).length;
        if (!others) { UI.toast('这副牌只有这一张卡，不用统一'); return; }
        /* ★ 2026-11-29（用户：「统一按钮 你就按照当前牌字体的字号来改」）：
           取**这张牌实际画出来的字号**（fitFs 的结果，也就是滑条旁边那个「78% 自动」在说的值），
           原样写进整副的 nameFs / kwFs，autoFit 跟着当前状态走。不做任何"按最长卡名收窄"的推算。
           ⚠ 长名字的卡仍会被 fitFs 的宽度上限压小一点（不然会冲出牌面），那是渲染层的保护，
           不是这儿在改它的字号 —— 确认框里写了这句。 */
        /* ★ 2026-11-29（用户：「统一按钮确认 默认把自动适配给关掉 不然跟没效果似的」）：
           统一 = 固定字号。自动适配必须一起关掉 —— 留着它，每张卡还是会按自己的字数再缩一次，
           整副看着就跟没统一一样。所以这里一律写 autoFit: false，当前卡也切手动。 */
        const fsN = Math.max(20, Math.round(fitOf('name').fs));
        const fsK = Math.max(20, Math.round(fitOf('kw').fs));
        const ok = await UI.confirmDialog({
          icon: '⇄', title: '整副统一字号？',
          sub: '把其它 ' + others + ' 张卡的卡名 / 关键词字号，统一成这张牌当前的 ' +
               fsN + '% / ' + fsK + '%，并把「自动适配」关掉（否则每张卡还会按字数各缩一遍，看着没统一）。' +
               '字体、字色、位置都不动；特别长的卡名仍会被宽度上限压一点，免得冲出牌面。',
          okText: '统一', cancelText: '再想想'
        });
        if (!ok || session !== editSession) return;
        const beforeDraft = snap();
        const beforeDeckStyles = D.takeDeckStyles(deckId, cardId);
        draft.autoFit = false;          // 当前这张也跟着切手动（开关立刻变灰）
        const n = D.applyStylePatchToDeck(deckId, { nameFs: fsN, kwFs: fsK, autoFit: false }, cardId);
        paintBlock('name'); paintBlock('kw');
        refreshPreviews(); dockSync();
        commit(Object.assign({ deckStyles: beforeDeckStyles }, beforeDraft));
        UI.toast(n ? ('已统一 ' + n + ' 张卡的字号 · ' + fsN + '%') : '没有可统一的卡');
      });
    }

    /* —— 字体 —— */
    pageEl.querySelectorAll('#ed-font .ed-font').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft[P() + 'Font'] = b.dataset.font;
        paintChip(sel); refreshPreviews(); dockSync(); commit(before);
      });
    });
    pageEl.querySelectorAll('#ed-weight .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft[P() + 'Weight'] = parseInt(b.dataset.w, 10);
        paintChip(sel); refreshPreviews(); dockSync(); commit(before);
      });
    });

    /* —— 样式 —— */
    pageEl.querySelectorAll('#ed-bgcat .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        /* ★ 2026-10-05 的坑：分类切换绝不能把"用户刚点的分组"重置回卡片当前分组 */
        bgCat = b.dataset.bgcat;
        dockSync();
        refreshPreviews();
      });
    });
    pageEl.querySelector('#ed-bgstyle').addEventListener('click', function (e) {
      const b = e.target.closest('.ed-bgcell');
      if (!b) return;
      const before = snap();
      draft[P() + 'BgStyle'] = b.dataset.bgstyle;
      paintChip(sel); refreshPreviews(); dockSync(); commit(before);
    });
    bindLiveColor(pageEl.querySelector('#ed-bg'), function (value) { draft[P() + 'Bg'] = value; }, paintChipColors);
    bindLiveColor(pageEl.querySelector('#ed-bga'), function (value) {
      const amount = parseFloat(value) || 0;
      draft[P() + 'BgA'] = amount;
      setTxtNow('#ed-bga-v', Math.round(amount) + '%');
    }, paintChipColors);

    /* —— 牌面：底色色板 / 自定义（纸边已移到牌背设定页） —— */
    pageEl.querySelectorAll('#ed-swatches .ed-swatch').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft.faceBg = b.dataset.facebg || null;
        paintFaceColor(); refreshPreviews(); dockSync(); commit(before);
      });
    });
    bindLiveColor(pageEl.querySelector('#ed-facebg-custom'), function (value) { draft.faceBg = value; }, paintFaceColor);
    /* —— 字色（当前字块的强制色；空 = 自动） —— */
    pageEl.querySelectorAll('#ed-textcolor .ed-cbtn').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft[P() + 'Color'] = b.dataset.tc || null;
        paintChipColors(); refreshPreviews(); dockSync(); commit(before);
      });
    });
    bindLiveColor(pageEl.querySelector('#ed-tc-custom'), function (value) { draft[P() + 'Color'] = value; }, paintChipColors);
    /* —— 质感（纹理 id；从"无"切到某张时给个默认强度） —— */
    pageEl.querySelectorAll('#ed-texes .ed-tex').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft.faceTex = b.dataset.tex || null;
        if (draft.faceTex && !(draft.faceTexA > 0)) draft.faceTexA = 45;
        repaintAll(); commit(before);
      });
    });
    const texAEl = pageEl.querySelector('#ed-texa');
    if (texAEl) {
      let texBefore = null;
      texAEl.addEventListener('input', function () {
        if (!draft.faceTex) return;
        if (!texBefore) texBefore = snap();
        draft.faceTexA = Math.max(0, Math.min(100, parseFloat(this.value) || 0));
        setTxtNow('#ed-texa-v', Math.round(draft.faceTexA) + '%');
        paintTextureAlpha();
      });
      texAEl.addEventListener('change', function () {
        if (!texBefore) return;
        const before = texBefore; texBefore = null;
        refreshPreviews(); dockSync(); commit(before);
      });
    }

    /* —— 图片 —— */
    pageEl.querySelector('#ed-pick-img').addEventListener('click', pickImage);
    pageEl.querySelector('#ed-clear-img').addEventListener('click', function () {
      const before = snap();
      draft.image = null;
      draft.imageHi = null;
      if (imgMode) setImgMode(false);      // 图没了就别留在图片模式（防"空手拖动"的假死）
      repaintAll();
      commit(before);
    });
    pageEl.querySelectorAll('#ed-imgfilter .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        const before = snap();
        draft.imgFilter = b.dataset.filter;
        paintImg(); dockSync();
        commit(before);
      });
    });
    pageEl.querySelector('#ed-img-adjust').addEventListener('click', function () {
      /* ★ 2026-10-11 实测修：没有图片时进图片模式 = **假死**（文字块被禁用、却没有东西可拖，
         用户点完像卡住）。现在直接提示，让他先选图。 */
      if (!draft.image) { UI.toast('先选一张图片，再来调整位置'); return; }
      setImgMode(true);
    });
    pageEl.querySelector('#ed-img-done').addEventListener('click', function () { setImgMode(false); });

    /* —— 内容与牌义 —— */
    const nameEl = pageEl.querySelector('#ed-name');
    const kwEl = pageEl.querySelector('#ed-keyword');
    const meEl = pageEl.querySelector('#ed-meaning');
    let txtBefore = null;
    let composing = false;
    [nameEl, kwEl].forEach(function (el) {
      el.addEventListener('compositionstart', function () { composing = true; });
      el.addEventListener('compositionend', function () { composing = false; });
      el.addEventListener('keydown', function (e) {
        /* 输入法组字中的 Enter 是「选词」，不能当成「完成」把输入框收掉 */
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !composing) {
          e.preventDefault();
          el.blur();
          if (el === nameEl && scene === 'write' && nameEl.value.trim()) {
            select('kw'); kwEl.focus({ preventScroll: true });
          }
        }
      });
    });
    function armTxt() { if (!txtBefore) txtBefore = snap(); }
    function disarmTxt() {
      const before = txtBefore; txtBefore = null;
      if (before && !matchesSnapshot(before)) commit(before, true);
    }
    /* ★ 2026-11-29：不管是从牌面上双击进来的，还是直接点输入条，
       只要焦点落在卡名/关键词上，就算「正在改字」——
       牌上那块打编辑框、键盘态收起牌义行（见 v3.css 的 is-kb.is-editing）。 */
    [nameEl, kwEl].forEach(function (el) {
      el.addEventListener('focus', function () {
        if (!pageEl) return;
        pageEl.classList.add('is-editing');
        if (scene==='write') select(el===nameEl?'name':'kw');
      });
      el.addEventListener('blur', function () {
        if (pageEl) pageEl.classList.remove('is-editing');
        syncMeaningFull();
      });
    });
    nameEl.addEventListener('focus', armTxt);
    nameEl.addEventListener('input', function () {
      draft.name = this.value;
      persistSoon();          // ★ 见下方 back() 的注释：敲进去的字也要进草稿
      paintText('name');
    });
    nameEl.addEventListener('blur', disarmTxt);
    kwEl.addEventListener('focus', armTxt);
    kwEl.addEventListener('input', function () {
      draft.keyword = this.value;
      persistSoon();
      paintText('kw');
    });
    kwEl.addEventListener('blur', disarmTxt);
    meEl.addEventListener('focus', armTxt);
    /* ★ 2026-11-29：写牌义时键盘态收起画布、把高度全给输入框；
   改卡名/关键词时反过来 —— 牌留着，牌义行让位（见 v3.css 的 is-kb 一组规则） */
    meEl.addEventListener('focus', function () { if (pageEl) pageEl.classList.add('is-kb-mz'); });
    meEl.addEventListener('blur', function () { if (pageEl) pageEl.classList.remove('is-kb-mz'); });
    meEl.addEventListener('input', function () {
      draft.meaning = this.value;
      persistSoon();
      setTxtNow('#ed-mz-count', this.value ? this.value.length + ' 字' : '未填');
      scheduleMeaningMeasure();
    });
    meEl.addEventListener('blur', function () {
      disarmTxt();
      scheduleMeaningMeasure(0);
    });

    /* —— 更多（顶栏 ⋯ → 底部动作面板） —— */
    const moreBtn = pageEl.querySelector('#ed-more');
    if (moreBtn) moreBtn.addEventListener('click', function () { setSheet(!sheetOpen); });
    const sheetMask = pageEl.querySelector('#ed-sheet-mask');
    if (sheetMask) sheetMask.addEventListener('click', function () { setSheet(false); });
    /* ★ 第五轮：面板可以**按住往下拖**关闭（抽屉该有的手感）。
       只在非按钮区域起拖，避免把「导出/删除」的点击吃掉。 */
    const sheetBox = pageEl.querySelector('#ed-sheet .ed-sheet-box');
    if (sheetBox) {
      let sy0 = null, sdy = 0;
      const sheetMaskEl = pageEl.querySelector('#ed-sheet-mask');
      sheetBox.addEventListener('pointerdown', function (e) {
        if (!sheetOpen) return;
        /* 内容可滚动后只从顶部抓手起拖：手指在按钮/内容区下滑，应该滚内容而不是关面板。 */
        if (!e.target.closest('.ed-sheet-h')) return;
        sy0 = e.clientY; sdy = 0;
        sheetBox.classList.add('is-drag');
        try { sheetBox.setPointerCapture(e.pointerId); } catch (err) {}
      });
      sheetBox.addEventListener('pointermove', function (e) {
        if (sy0 == null) return;
        sdy = Math.max(0, e.clientY - sy0);
        sheetBox.style.transform = 'translateY(' + sdy + 'px)';
        if (sheetMaskEl) sheetMaskEl.style.opacity = String(Math.max(0, 1 - sdy / 260));
      });
      const sheetEnd = function () {
        if (sy0 == null) return;
        sy0 = null;
        sheetBox.classList.remove('is-drag');
        if (sdy > 88) {
          /* 过阈值：顺着手指的方向滑下去，再真正关闭 */
          sheetBox.style.transform = 'translateY(100%)';
          if (sheetMaskEl) sheetMaskEl.style.opacity = '';
          setSheet(false);
        } else {
          /* 没到阈值：回弹 */
          sheetBox.style.transform = '';
          if (sheetMaskEl) sheetMaskEl.style.opacity = '';
        }
        sdy = 0;
      };
      sheetBox.addEventListener('pointerup', sheetEnd);
      sheetBox.addEventListener('pointercancel', sheetEnd);
    }
    pageEl.querySelector('#ed-export-face').addEventListener('click', () => exportCard(false));
    pageEl.querySelector('#ed-export-back').addEventListener('click', () => exportCard(true));
    pageEl.querySelector('#ed-save-new').addEventListener('click', function () {
      commitActiveText();
      setSheet(false);
      saveCard(true);
    });
    pageEl.querySelector('#ed-copy-style').addEventListener('click', function () {
      commitActiveText();
      copyStyleClip();
    });
    pageEl.querySelector('#ed-paste-style').addEventListener('click', function () {
      commitActiveText();
      pasteStyleClip();
      setSheet(false);
    });
    const cloneBtn = pageEl.querySelector('#ed-clone-card');
    if (cloneBtn) cloneBtn.addEventListener('click', function () {
      commitActiveText();
      setSheet(false);
      const c = D.cloneCard(deckId, cardId);
      UI.toast(c ? ('已复制「' + c.name + '」') : '复制失败');
    });
    pageEl.querySelector('#ed-goto-back').addEventListener('click', function () {
      if (session.saving) { UI.toast('正在写入，请稍等'); return; }
      commitActiveText();
      setSheet(false);
      session.visitingBack = true;
      L.goBack(deckId, 'canvas');
    });
    const delBtn = pageEl.querySelector('#ed-del-card');
    if (delBtn) delBtn.addEventListener('click', async function () {
      commitActiveText();
      setSheet(false);
      const ok = await UI.confirmDialog({
        icon: '✕', title: '删除这张猫卡？', sub: '「' + (draft.name || '') + '」将被删除，无法恢复。',
        okText: '删除', cancelText: '再想想'
      });
      if (!ok || session !== editSession) return;
      D.deleteCard(deckId, cardId);
      clearDraft();
      L.goDeck(deckId);
    });

    /* ★ 2026-11-19：焦点进入滚动区 → 把控件滚进可见区。
       键盘只改"可用高度"，不再靠压坞让人看见；这里补上另一半。 */
    const scEl = pageEl.querySelector('.ed-scroll');
    if (scEl) scEl.addEventListener('focusin', function (e) {
      const t = e.target;
      /* 等一帧/等键盘动画：刚 focus 时可视区还没缩，立刻量会量早 */
      setTimeout(function () { revealInScroll(scEl, t); }, 60);
    });
  }

  /* 把 el 滚进 .ed-scroll 的可见区（block:'nearest' 语义；不用 scrollIntoView 以免连带滚页面）。
     jsdom 没有布局（rect 全 0）→ 退回 scrollIntoView，两边都不会报错。 */
  function revealInScroll(sc, el) {
    if (!sc || !el || !sc.contains || !sc.contains(el)) return;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const sr = sc.getBoundingClientRect ? sc.getBoundingClientRect() : null;
    const pad = 10;
    if (r && sr && r.height && sr.height) {
      if (r.top < sr.top + pad) sc.scrollTop -= (sr.top + pad - r.top);
      else if (r.bottom > sr.bottom - pad) sc.scrollTop += (r.bottom - sr.bottom + pad);
      return;
    }
    try { if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
  /* 键盘弹起后重新把当前焦点滚进可见区（同步合并 80ms，避免拖键盘时每帧找节点） */
  function revealActiveInScroll() {
    if (!pageEl) return;
    const sc = pageEl.querySelector('.ed-scroll');
    const a = document.activeElement;
    if (!sc || !a || !sc.contains(a)) return;
    if (revealTimer) clearTimeout(revealTimer);
    revealTimer = setTimeout(function () { revealTimer = null; revealInScroll(sc, a); }, 80);
  }

  function setTxtNow(id, v) { const n = pageEl.querySelector(id); if (n) n.textContent = v; }

  /* 顶栏 ⋯「更多」面板：开/关只切 hidden + is-open，动作都在 DOM 里常驻（测试也方便） */
  function setSheet(on) {
    if (!pageEl) return;
    const sheet = pageEl.querySelector('#ed-sheet');
    if (!sheet) return;
    if (sheetHideTimer !== null) { clearTimeout(sheetHideTimer); sheetHideTimer = null; }
    const box = sheet.querySelector('.ed-sheet-box');
    const mask = sheet.querySelector('#ed-sheet-mask');
    const more = pageEl.querySelector('#ed-more');
    sheetOpen = !!on;
    if (sheetOpen) {
      /* 清掉拖拽留下的行内样式（拖到一半又点开时，别从半空开始） */
      if (box) box.style.transform = '';
      if (mask) mask.style.opacity = '';
      if (box) box.scrollTop = 0;
      syncStyleClipUi();
      sheet.hidden = false;
      syncUndoBtns();   // ★ 2026-11-28：撤销/重做搬进面板后，开面板先对一次可用态
      /* ★ 2026-11-14（第五轮）：先强制回流，再双 rAF 加 is-open ——
         单 rAF 在 WebView 里有时和"取消 hidden"落在同一帧，起始位移没被画出来，
         看起来就是"啪一下出现、一点动效都没有"。 */
      void sheet.offsetHeight;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { if (sheetOpen) sheet.classList.add('is-open'); });
      });
    } else {
      sheet.classList.remove('is-open');
      sheetHideTimer = setTimeout(function () {
        sheetHideTimer = null;
        if (!sheetOpen && sheet) sheet.hidden = true;
      }, 280);
    }
    if (more) more.setAttribute('aria-expanded', sheetOpen ? 'true' : 'false');
  }

  /* ============================================================
   * ★ 2026-11-28（流程重设计 · 方案 A）：两个场景
   * ------------------------------------------------------------
   * 文字：只露「输入条 + 牌义」，画布放大给到眼睛，工具坞退成一条输入条。
   * 外观：只露工具坞，点牌面选目标；回到文字页再输入。
   * ============================================================ */
  function paintReview(original) {
    const src=original ? Object.assign(JSON.parse(cleanSnap.fields),{image:cleanSnap.image}) : draft;
    pageEl.querySelectorAll('[data-original]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.original==='1')===original)));
    pageEl.querySelector('#ec-proof').innerHTML=UI.faceHTML(previewFields(src),{deck:D.findDeck(deckId)});
    pageEl.querySelector('.ec-meaning p').textContent=(src.meaning||'').trim()||'还没有填写牌义';
    pageEl.querySelector('.ec-meaning p').scrollTop=0;
  }
  function setDetail(on) {
    detailMode=on;
    if (!on && imgMode) setImgMode(false);
    pageEl.classList.toggle('ec-fine',on);
    pageEl.querySelector('#ec-detail').innerHTML=on?'返回排版':adjustIcon+'精细调整';
    pageEl.querySelector('#ec-detail').setAttribute('aria-expanded',String(on));
    if (on) refreshPreviews();
    fitBigCard();
  }
  // 快捷排版只改位置和可见性，字体、颜色、图片与文本均保留。
  const positionFields=['nameVy','kwVy','nameH','kwH','nameOn','kwOn'];
  function placement(i) {
    if (!i) return JSON.parse(cleanSnap.fields);
    if (i===4) return {nameOn:false,kwOn:false};
    const pair=[[0,0],[13,26],[44,57],[76,89]][i];
    // 从「无字」切回有字排版时恢复两行；只单独关闭关键词则保留该选择。
    const kwOn=draft.kwOn!==false || draft.nameOn===false;
    const hasKeyword=kwOn && !!(draft.keyword||'').trim();
    return {nameOn:true,kwOn,nameH:'c',kwH:'c',nameVy:i===2 && !hasKeyword?50:pair[0],kwVy:pair[1]};
  }
  function syncPlacement() {
    let matched=false;
    pageEl.querySelectorAll('[data-placement]').forEach(b=>{
      const target=placement(+b.dataset.placement);
      const active=!matched && positionFields.every(k=>!(k in target)||draft[k]===target[k]);
      if (active) matched=true;
      b.setAttribute('aria-pressed',String(active));
    });
  }
  function bindWorkflow() {
    const q=s=>pageEl.querySelector(s);
    const click=(s,fn)=>q(s).addEventListener('click',fn);
    click('#ed-mode',()=>{
      commitActiveText();quickMode=!quickMode;
      try {localStorage.setItem(MODE_KEY,quickMode?'quick':'steps');} catch (_) {}
      setScene('write');
    });
    click('#ec-preview',()=>q('#ed-proof-open').click());
    click('#ec-back',()=>q('#ed-goto-back').click());
    click('#ec-image',()=>q('#ed-pick-img').click());
    click('#ec-look',()=>setScene('look'));
    click('#ec-detail',()=>setDetail(!detailMode));
    click('#ec-prev',()=>setScene(scene==='review'?'look':'write'));
    click('#ec-continue',()=>{commitActiveText();saveCard(true);});
    click('#ec-revise',()=>{setScene('write');setMeaningOpen(true);});
    click('#ec-actual',()=>{
      const b=q('#ec-actual'), small=b.getAttribute('aria-pressed')!=='true';
      b.setAttribute('aria-pressed',String(small));
      b.textContent=small?'恢复大图':'按桌面大小查看';
      q('#ec-proof').style.setProperty('--ec-size',small?(global.MoKa.settings?.getCardW()||100)+'px':'100vw');
    });
    pageEl.querySelectorAll('[data-original]').forEach(b=>b.addEventListener('click',()=>paintReview(b.dataset.original==='1')));
    pageEl.querySelectorAll('[data-eye]').forEach(b=>b.addEventListener('click',()=>{
      commitActiveText();select(b.dataset.eye);q('#ed-kw-toggle').click();
    }));
    pageEl.querySelectorAll('[data-placement]').forEach(b=>b.addEventListener('click',()=>{
      const before=snap(),target=placement(+b.dataset.placement);
      for (const k of positionFields) if(k in target) draft[k]=target[k];
      paintBlock('name');paintBlock('kw');paintOnOff();dockSync();commit(before);
    }));
  }
  function setScene(next, silent) {
    if (!pageEl) return;
    commitActiveText();
    if (imgMode) setImgMode(false);
    scene=steps.includes(next)?next:'write';
    if (!wideCompose()) setMeaningOpen(false);
    pageEl.classList.toggle('is-review',scene==='review');
    pageEl.classList.toggle('ec-quick',quickMode);
    const mode=pageEl.querySelector('#ed-mode');
    mode.textContent=quickMode?'分步制作':'快速表单';
    mode.setAttribute('aria-label','切换到'+mode.textContent);
    pageEl.querySelector('#ec-prev').hidden=scene==='write';
    pageEl.querySelector('#ec-continue').hidden=!quickMode || scene!=='write';
    pageEl.querySelector('#ed-save').hidden=!quickMode && scene!=='review';
    pageEl.querySelector('#ed-scene-next').hidden=quickMode || scene==='review';
    pageEl.querySelector('#ed-save').textContent=quickMode?'保存':'保存猫卡';
    pageEl.querySelector('#ec-prev').textContent=quickMode?'返回表单':'上一步';
    pageEl.querySelector('.ed-body').scrollTop=0;
    if (scene!=='review') pageEl.querySelector('#ec-proof').textContent='';
    pageEl.classList.toggle('is-write', scene === 'write');
    pageEl.classList.toggle('is-look', scene === 'look');
    pageEl.querySelectorAll('#ed-scenes .ed-scene').forEach(function (b) {
      const on = b.dataset.scene === scene;
      b.classList.toggle('is-on', on);
      const i=steps.indexOf(b.dataset.scene);
      b.querySelector('i').textContent=i<steps.indexOf(scene)?'✓':String(i+1);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const nx = pageEl.querySelector('#ed-scene-next');
    if (nx) nx.textContent = scene === 'write' ? '下一步：外观' : '下一步：校对';
    const wr = pageEl.querySelector('#ed-write');
    if (wr) wr.hidden = scene !== 'write';
    pageEl.classList.remove('is-editing', 'is-kb-mz');   /* 换场景时别把"正在编辑"带过去 */
    cardBaseW = 0;   // 场景切换后牌面本来就要按新布局重算一次
    /* 场景切换会改变可用高度 —— 坞高与画布缩放都得按新布局重算一次，
       否则从「外观」回到「文字」时牌面还是上次缩过的那个尺寸。 */
    requestAnimationFrame(function () {
      syncMeaningFull();
      fitBigCard();
    });
    if (scene === 'write' && !meaningMeasured) scheduleMeaningMeasure(60);
    if (scene === 'look') refreshPreviews();   // 写场景跳过的预览刷新，切开时补上
    setDetail(scene==='look' && detailMode);
    dockSync();
  }

  function setImgMode(on) {
    imgMode = !!on;
    if (!pageEl) return;
    const stage = pageEl.querySelector('#ed-stage');
    if (stage) stage.classList.toggle('is-imgmode', imgMode);
    const bar = pageEl.querySelector('#ed-imgbar');
    if (bar) bar.classList.toggle('is-on', imgMode);
    if (imgMode) { setImgScaleNow(parseFloat(draft && draft.imgScale) || 100); }
  }

  /* 图片缩放的实时读数（imgbar 里那个百分比） */
  function setImgScaleNow(s) {
    const n = pageEl && pageEl.querySelector('#ed-img-sca');
    if (n) n.textContent = '　' + Math.round(s) + '%';
  }

  /* ============================================================
   * 手势：单击选中 / 拖动定位 / 双击改字 / 双指捏合缩放（文字块）
   *       图片模式：拖动平移 / 双指捏合缩放（图片层）
   * ------------------------------------------------------------
   * wrap 只挂 pointerdown；move/up 在 window 上统一处理，
   * 这样"第二根手指落在任何地方"都能正确进入捏合，不会丢事件。
   * ============================================================ */
  function bindGestures() {
    const cardEl = pageEl.querySelector('#ed-card');
    const stage = pageEl.querySelector('#ed-stage');
    if (!cardEl) return;
    cardEl.querySelectorAll('.fc-wrap').forEach(function (wrap) {
      wrap.addEventListener('pointerdown', onWrapDown);
    });
    if (stage && !stage._imgBound) {
      stage._imgBound = true;
      stage.addEventListener('pointerdown', onStageImgDown);
    }
  }

  function onWrapDown(e) {
    const wrap = e.currentTarget;
    const kind = wrap.dataset.kind;
    e.stopPropagation();
    /* ★ 2026-11-29 真机 bug：不加这句，浏览器在 touchend 之后会把焦点从输入框抢回 body
       （点的是不可聚焦的 div），聚焦刚生效就被 blur —— 键盘一闪不弹，正是用户报的
       「点牌名唤不起键盘」。取消 pointerdown 的默认行为就不会再合成那套鼠标/焦点处理。 */
    e.preventDefault();

    /* 双击检测（同块、420ms 内、位移 < 12px）→ 改字 */
    const now = Date.now();
    if (lastTap.kind === kind && (now - lastTap.t) < 420 &&
        Math.abs(e.clientX - lastTap.x) < 12 && Math.abs(e.clientY - lastTap.y) < 12) {
      lastTap = { t: 0, x: 0, y: 0, kind: null };
      gDrag = null; gPinch = null; gPtr = {};
      if (scene === 'write') editText(kind);
      else select(kind);
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY, kind: kind };

    select(kind);
    gPtr[e.pointerId] = { x: e.clientX, y: e.clientY, wrap: wrap, img: null };
    const ids = Object.keys(gPtr);

    if (ids.length === 1) {
      /* 第一根手指：进入拖动 */
      const dragCard = pageEl.querySelector('#ed-card');
      gDrag = { wrap: wrap, kind: kind, pointerId: e.pointerId,
                sx: e.clientX, sy: e.clientY,
                baseVy: draft[(kind === 'kw' ? 'kw' : 'name') + 'Vy'],
                dragging: false, before: null,
                /* 一次拖动里牌面尺寸与字号适配都不变：按下时取一次，拖动帧里只做纯样式更新。 */
                cardRect: dragCard ? dragCard.getBoundingClientRect() : null,
                fit: fitOf(kind), chip: wrap.querySelector('.fc-chip'),
                refs: captureDragRefs(), guideKey: '', lastH: null };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
    } else if (ids.length === 2) {
      /* 第二根手指：若按在同一块上 → 放弃拖动转捏合缩放 */
      const a = gPtr[ids[0]], b = gPtr[ids[1]];
      if (gDrag && a.wrap && a.wrap === b.wrap) {
        const wrap0 = a.wrap;
        const kind0 = wrap0.dataset.kind;
        gDrag = null;
        /* 自动适配开着 → 捏合直接切手动，起点 = 当前实际字号（画面不跳） */
        const fit0 = fitOf(kind0);
        gPinch = { wrap: wrap0, kind: kind0,
                    dist0: Math.hypot(a.x - b.x, a.y - b.y),
                   fs0: fit0.fs, before: null, chip: wrap0.querySelector('.fc-chip') };
        const stage = pageEl.querySelector('#ed-stage');
        if (stage) stage.classList.add('is-pinching');
      }
    }
  }

  /* 图片模式：按下图片层 → 拖动/捏合 */
  function onStageImgDown(e) {
    if (!imgMode || e.target.closest('#ec-tools')) return;
    flushPendingPointer();
    const t = e.target;
    const fcimg = (t && t.closest) ? t.closest('#ed-card .fc-img') : null;
    /* ★ 2026-10-12：第二指压在牌外的灰底上也放行（牌只有巴掌大，双指一撑就出界）。
       只认「已经有一根手指出现在图上」为前提的落点，空手按灰底依旧什么都不发生
       （不然点着空白也能凭空挪图）。 */
    const onImg = Object.keys(gPtr).some(function (id) { return gPtr[id] && gPtr[id].img; });
    if (!fcimg && !onImg) return;
    e.stopPropagation();
    gPtr[e.pointerId] = { x: e.clientX, y: e.clientY, wrap: null, img: fcimg };
    const ids = Object.keys(gPtr);
    if (ids.length === 1) {
      /* 走到这里 fcimg 必定非空（灰底落点只在"已有手指压在图上"时才放行） */
      const dragCard = pageEl.querySelector('#ed-card');
      iDrag = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY,
                baseX: draft.imgX || 0, baseY: draft.imgY || 0, dragging: false, before: null,
                cardRect: dragCard ? dragCard.getBoundingClientRect() : null };
      try { fcimg.setPointerCapture(e.pointerId); } catch (err) {}
    } else if (ids.length === 2) {
      const a = gPtr[ids[0]], b = gPtr[ids[1]];
      /* ★ 2026-10-12 修「双指缩放无效」：这里原来要求**两指都命中同一张图**
         （a.img === b.img）。图铺满整张牌，但牌外那一圈灰底也是 #ed-stage ——
         用户的手一大半时候是搭在牌外/压在图片边缘的，第二指一 outside 就永远进不了捏合。
         现在改成：**只要第一指已经在图上（iDrag 在），第二指落在画布哪里都算**。
         （图片模式下 .fc-wrap 是 pointer-events:none，不会误抓文字块。） */
      const imgEl = a.img || b.img;
      if (iDrag && imgEl) {
        const before = iDrag.before || snap();   // 已经拖过一段 → 沿用那次快照，一次手势 = 一步撤销
        iDrag = null;
        iPinch = { img: imgEl, dist0: Math.hypot(a.x - b.x, a.y - b.y),
                   scale0: draft.imgScale || 100, before: before };
      }
    }
  }

  /* 捏合期间"算数的手指"：命中这张图的，或落在画布空白处的（见上）
     ⚠ iPinch.img 是这套过滤的钥匙：丢了它 = 捏合永远凑不齐两根手指，缩放静默失效。 */
  function pinchPtrs(p) {
    return Object.keys(gPtr).filter(function (id) {
      const q = gPtr[id];
      if (!q) return false;
      return q.img === p.img || (!q.img && !q.wrap);
    }).sort(function (x, y) {            // 压在图上那根排前面，取前两个算距离才不会取偏
      return (gPtr[x].img === p.img ? 0 : 1) - (gPtr[y].img === p.img ? 0 : 1);
    });
  }

  function onWindowMove(e) {
    if (!gPtr[e.pointerId]) return;
    gPtr[e.pointerId].x = e.clientX;
    gPtr[e.pointerId].y = e.clientY;
    latestPointerEvent = e;
    if (!pointerFrame) pointerFrame = requestAnimationFrame(flushPointerFrame);
    if (gPinch || iPinch || (gDrag && gDrag.pointerId === e.pointerId) || (iDrag && iDrag.pointerId === e.pointerId)) e.preventDefault();
  }

  function flushPendingPointer() {
    if (!pointerFrame) return;
    cancelAnimationFrame(pointerFrame);
    flushPointerFrame();
  }

  function flushPointerFrame() {
    pointerFrame = 0;
    let e = latestPointerEvent;
    latestPointerEvent = null;
    if (!e || !gPtr[e.pointerId]) return;
    const drag = gDrag || iDrag;
    if (!gPinch && !iPinch && drag && gPtr[drag.pointerId]) {
      const p = gPtr[drag.pointerId];
      e = { pointerId: drag.pointerId, clientX: p.x, clientY: p.y };
    }

    /* 文字块捏合 */
    if (gPinch) {
      const ids = Object.keys(gPtr).filter(function (id) { return gPtr[id].wrap === gPinch.wrap; });
      if (ids.length < 2) return;
      const a = gPtr[ids[0]], b = gPtr[ids[1]];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (gPinch.dist0 < 1) return;
      if (!gPinch.before) {
        if (Math.abs(dist - gPinch.dist0) < 4) return;
        gPinch.before = snap();
        if (draft.autoFit !== false) {
          draft.nameFs = Math.round(fitOf('name', true).fs);
          draft.kwFs = Math.round(fitOf('kw', true).fs);
          draft.autoFit = false;
          paintBlock(gPinch.kind === 'kw' ? 'name' : 'kw');
        }
      }
      let fs = gPinch.fs0 * dist / gPinch.dist0;
      fs = Math.max(20, Math.min(200, Math.round(fs)));
      draft[(gPinch.kind === 'kw' ? 'kw' : 'name') + 'Fs'] = fs;
      paintBlock(gPinch.kind, null, gPinch.wrap, gPinch.chip);
      /* ★ 2026-11-17：捏合和滑条共用一个字号字段 —— 统一走 syncFsDock()，
         否则滑条停在旧值、标签也只有裸 fs 一个数（被宽度上限压住时看不出「实际」）。
         只调这一个函数、不调整个 dockSync：这是每帧都跑的高频路径。 */
      syncFsDock(gPinch.kind);
      return;
    }

    /* 文字块拖动 */
    if (gDrag && gDrag.pointerId === e.pointerId) {
      const dx = e.clientX - gDrag.sx, dy = e.clientY - gDrag.sy;
      if (!gDrag.dragging) {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;   // 4px 内算点击
        gDrag.dragging = true;
        if (!gDrag.before) gDrag.before = snap();
        const stage = pageEl.querySelector('#ed-stage');
        if (stage) stage.classList.add('is-dragging');
      }
      const Pk = gDrag.kind === 'kw' ? 'kw' : 'name';
      const r = gDrag.cardRect;
      if (!r) return;
      if (r.height < 1) return;
      let vy = Math.max(4, Math.min(96, gDrag.baseVy + dy / r.height * 100));
      const snapY = Math.abs(vy - 50) < 4;
      if (snapY) vy = 50;
      const relX = (e.clientX - r.left) / r.width;
      /* 与画布下的横尺同一套五档：拖过左/左中/中/右中/右就换一档。
         以前直接拖字只有 0/50/100 三档，尺子却能停五档，两边各说各话。 */
      const h = relX < .12 ? 'l' : (relX < .37 ? 'lm' : (relX > .88 ? 'r' : (relX > .63 ? 'rm' : 'c')));
      draft[Pk + 'Vy'] = Math.round(vy);
      draft[Pk + 'H'] = h;
      paintBlock(gDrag.kind, gDrag.fit, gDrag.wrap, gDrag.chip);
      syncYRuler(vy, gDrag.refs);
      if (gDrag.lastH !== h) {
        gDrag.lastH = h;
        syncHRuler(h, gDrag.refs);
      }
      const guideKey = (snapY ? '1' : '0') + h;
      if (gDrag.guideKey !== guideKey) {
        gDrag.guideKey = guideKey;
        guideOn(snapY, h, gDrag.refs);
      }
      return;
    }

    /* 图片捏合 */
    if (iPinch) {
      const ids = pinchPtrs(iPinch);
      if (ids.length < 2) return;
      const a = gPtr[ids[0]], b = gPtr[ids[1]];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (iPinch.dist0 < 1) return;
      if (!iPinch.moved && Math.abs(dist - iPinch.dist0) > 3) iPinch.moved = true;
      let s = iPinch.scale0 * dist / iPinch.dist0;
      s = Math.max(50, Math.min(400, Math.round(s)));
      draft.imgScale = s;
      paintImg();
      setImgScaleNow(s);
      return;
    }

    /* 图片拖动 */
    if (iDrag && iDrag.pointerId === e.pointerId) {
      const dx = e.clientX - iDrag.sx, dy = e.clientY - iDrag.sy;
      if (!iDrag.dragging) {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        iDrag.dragging = true;
        if (!iDrag.before) iDrag.before = snap();
      }
      const r = iDrag.cardRect;
      if (!r) return;
      if (r.width < 1) return;
      const x = Math.max(-100, Math.min(100, iDrag.baseX + dx / r.width * 100));
      const y = Math.max(-100, Math.min(100, iDrag.baseY + dy / r.height * 100));
      draft.imgX = Math.round(x);
      draft.imgY = Math.round(y);
      paintImg();
    }
  }

  /* 图片层的局部更新（不改 DOM 结构，只改 img 的 transform/filter） */
  function paintImg() {
    const img = pageEl.querySelector('#ed-card .fc-img img');
    if (!img) return;
    const s = Math.max(50, Math.min(400, parseFloat(draft.imgScale) || 100));
    const x = Math.max(-100, Math.min(100, parseFloat(draft.imgX) || 0));
    const y = Math.max(-100, Math.min(100, parseFloat(draft.imgY) || 0));
    img.style.transform = 'translate(' + x + '%,' + y + '%) scale(' + (s / 100) + ')';
    const f = String(draft.imgFilter || 'none');
    img.style.filter = (UI.IMG_FILTERS && UI.IMG_FILTERS[f]) || '';
  }

  function onWindowUp(e) {
    if (!gPtr[e.pointerId] && !gDrag && !gPinch && !iDrag && !iPinch) return;
    flushPendingPointer();
    delete gPtr[e.pointerId];
    const stage = pageEl.querySelector('#ed-stage');
    if (gPinch) {
      if (Object.keys(gPtr).filter(function (id) { return gPtr[id] && gPtr[id].wrap === gPinch.wrap; }).length < 2) {
        const before = gPinch.before;
        gPinch = null;
        if (stage) stage.classList.remove('is-pinching');
        dockSync();
        if (before) {
          commit(before);
        }
      }
      return;
    }
    if (gDrag && gDrag.pointerId === e.pointerId) {
      const before = gDrag.before;
      const wasDragging = gDrag.dragging;
      const tapKind = gDrag.kind;
      gDrag = null;
      if (stage) stage.classList.remove('is-dragging');
      guideOff();
      if (wasDragging) {
        dockSync();
        if (before) commit(before);
      } else if (scene === 'write' && (tapKind === 'name' || tapKind === 'kw')) {
        /* ★ 2026-11-29（用户要：点一下就唤起键盘）
           点牌名 / 关键词 = 选中它并直接把光标放进输入条。
           到 pointerup 才聚焦：手指要是拖动了（>4px）上面 already 走拖动分支，
           不会「想拖字却弹出键盘」。
           只在「文字」页这么做 ——「外观」页的输入条整条收掉了（#ed-quick 隐藏），
           那里点字就是选中，改字回文字页。 */
        focusInput(tapKind);
      }
      return;
    }
    if (iPinch) {
      if (pinchPtrs(iPinch).length < 2) {
        const before = iPinch.before, moved = iPinch.moved;
        iPinch = null;
        dockSync();
        if (moved && before) {
          commit(before);
        }
      }
      return;
    }
    if (iDrag && iDrag.pointerId === e.pointerId) {
      const before = iDrag.before;
      const wasDragging = iDrag.dragging;
      iDrag = null;
      if (wasDragging) {
        dockSync();
        if (before) commit(before);
      }
    }
  }

  function guideOn(snapY, h, refs) {
    if (!pageEl) return;
    const gL = (refs && refs.gL) || pageEl.querySelector('#ed-g-l');
    const gR = (refs && refs.gR) || pageEl.querySelector('#ed-g-r');
    const gH = (refs && refs.gH) || pageEl.querySelector('#ed-g-h');
    if (gH) gH.classList.toggle('on', !!snapY);
    if (gL) gL.classList.toggle('on', h === 'l');
    if (gR) gR.classList.toggle('on', h === 'r');
  }
  function guideOff() {
    if (!pageEl) return;
    pageEl.querySelectorAll('.cv-guide').forEach(function (g) { g.classList.remove('on'); });
  }

  function select(kind) {
    const changed = sel !== kind;
    sel = kind;
    applySel();
    dockSync();
    if (changed && scene === 'look') refreshPreviews();
  }

  // 预览只读取草稿和打开时的快照，不替换编辑画布，不写牌库，也不进撤销栈。
  function closeProof(restoreFocus) {
    const dlg = pageEl && pageEl.querySelector('#ed-proof');
    if (!dlg || !dlg.hasAttribute('open')) return false;
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
    dlg.querySelector('#ed-proof-card').textContent = '';
    if (restoreFocus !== false) pageEl.querySelector('#ed-proof-open').focus({ preventScroll: true });
    return true;
  }
  function previewFields(src) {
    return Object.assign({}, src, { name: (src.name || '').trim(), keyword: (src.keyword || '').trim() });
  }
  function bindProof() {
    const dlg = pageEl.querySelector('#ed-proof');
    const card = dlg.querySelector('#ed-proof-card');
    const original = dlg.querySelector('#ed-proof-original');
    const current = dlg.querySelector('#ed-proof-current');
    const note = dlg.querySelector('#ed-proof-note');
    const small = dlg.querySelector('#ed-proof-small');
    function paint(originalOn) {
      original.setAttribute('aria-pressed', String(originalOn));
      if (current) current.setAttribute('aria-pressed', String(!originalOn));
      if (note) note.textContent = originalOn ? '原卡 · 打开时' : '当前牌面';
      const src = originalOn ? Object.assign(JSON.parse(cleanSnap.fields), { image: cleanSnap.image }) : draft;
      card.innerHTML = UI.faceHTML(previewFields(src), { deck: D.findDeck(deckId) });
    }
    pageEl.querySelector('#ed-proof-open').addEventListener('click', function () {
      commitActiveText();
      paint(false);
      small.setAttribute('aria-pressed', 'false');
      card.removeAttribute('style');
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      dlg.querySelector('#ed-proof-close').focus({ preventScroll: true });
    });
    original.addEventListener('click', () => paint(true));
    if (current) current.addEventListener('click', () => paint(false));
    small.addEventListener('click', function () {
      const on = small.getAttribute('aria-pressed') !== 'true';
      small.setAttribute('aria-pressed', String(on));
      if (on) card.style.setProperty('--card-w', (global.MoKa.settings ? global.MoKa.settings.getCardW() : 100) + 'px');
      else card.style.removeProperty('--card-w');
    });
    dlg.querySelector('#ed-proof-close').addEventListener('click', () => closeProof());
    dlg.addEventListener('cancel', e => { e.preventDefault(); closeProof(); });
    dlg.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation(); // 别让壳层再退一层，误弹「不保存」
      closeProof();
    });
  }

  /* ============================================================
   * ★ 2026-11-29（用户定：就地改，牌面必须一直看得见）
   * ------------------------------------------------------------
   * 原来双击牌面上的字会弹 `UI.promptDialog` —— 一个盖在牌上的输入弹窗，
   * 键盘一弹整张牌就被挡掉了，打完才知道长什么样。
   *
   * 现在**单击**牌名 / 关键词（双击等同）就直接聚焦**坞里那条常驻输入条**：
   *   · 不弹窗、不遮牌；
   *   · 键盘弹起时牌面缩到键盘上方、仍然完整可见（见 v3.css 的 is-kb 规则）；
   *   · 光标落在原文末尾，接着改就行。
   * 真在牌面上打字是不行的：中文输入法组字阶段会把拼音字母（ni hao）画进牌里，
   * 业界（Canva / 黄油相机这类）也都是「牌上选中 + 底部一行输入」。
   * ============================================================ */
  function editText(kind) {
    focusInput(kind);
  }

  /* 把光标放进坞里那条常驻输入条（牌面不动、不弹窗）。
     ★ 2026-11-29 真机修：点牌面后的聚焦会被浏览器在 touchend 抢走 → 这里
       ①先 select 让输入框显现；②立即 focus；③下一帧再兜一次（若焦点又被抢）。 */
  function focusInput(kind) {
    if (!pageEl || !draft) return;
    select(kind);                       // 选中该块（牌面会打 is-sel 框），并让对应输入框显现
    const inp = pageEl.querySelector(kind === 'kw' ? '#ed-keyword' : '#ed-name');
    if (!inp) return;
    pageEl.classList.add('is-editing');
    const put = function () {
      if (!pageEl || document.activeElement === inp) return;
      /* 已经点到别的可聚焦元素上了就别抢（只兜「被浏览器退回 body」这一种） */
      const ae = document.activeElement;
      if (ae && ae !== document.body && ae !== document.documentElement) return;
      try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
      const n = (inp.value || '').length;
      try { inp.setSelectionRange(n, n); } catch (e) {}
    };
    put();
    /* 兜底：真机上有浏览器会在 pointerup/click 后把焦点移回 body，下一帧补一次 */
    requestAnimationFrame(put);
    /* 收键盘 / 失焦就把"正在编辑"的标记摘掉 */
    const off = function () {
      if (!pageEl) return;
      if (document.activeElement === inp) return;
      pageEl.classList.remove('is-editing');
      inp.removeEventListener('blur', off);
    };
    inp.addEventListener('blur', off);
  }

  // 原生截的是窗口，不是 DOM。用独立、不透明的顶层画布隔开菜单动画、选框、提示和满高牌义。
  let exporting = false;
  async function exportCard(back) {
    if (exporting) return;
    commitActiveText(); setSheet(false);
    if (!window.CatCard || typeof window.CatCard.capturePNG !== 'function') {
      UI.toast('导出需在猫卡 App 内使用'); return;
    }
    const deck = D.findDeck(deckId);
    if (!deck) return;
    const session = editSession;
    const stage = document.createElement('div');
    const card = document.createElement('div');
    stage.id = 'ed-export-stage'; card.className = 'cv-card';
    UI.setCardRadius(card, deck);
    stage.appendChild(card);
    const view = previewFields(draft);
    const name = '猫卡-' + (view.name || (back ? deck.name : '未命名')) + (back ? '-牌背.png' : '-牌面.png');
    let timeout;
    exporting = true;
    try {
      card.innerHTML = back ? UI.backHTML(deck.name, {
        image: deck.backImage, template: deck.backTemplate,
        color: deck.backColor || '#8a7a3a', edge: deck.backEdge !== false, paper: deck.paper
      }) : UI.faceHTML(view, { deck });
      document.body.appendChild(stage);
      const dpr = window.devicePixelRatio || 1;
      // 取设备像素的 2:3 整数倍，避免独立取整引入白边；不再受外观页工具区高度限制。
      const unit = Math.floor(Math.min((stage.clientWidth - 4) / 2, (stage.clientHeight - 4) / 3) * dpr);
      card.style.setProperty('--card-w', (unit * 2 / dpr) + 'px');
      const images = Array.from(card.querySelectorAll('img'));
      const bg = back ? deck.backImage : (card.querySelector('.fc-tex') && 'assets/tex/' + draft.faceTex + '.png');
      if (bg) { const img = new Image(); img.src = bg; images.push(img); }
      card.getBoundingClientRect(); // 触发字体请求后再等 fonts.ready
      await Promise.race([
        Promise.all([document.fonts && document.fonts.ready, ...images.map(img => img.decode())]),
        new Promise((_, reject) => { timeout = setTimeout(reject, 5000); })
      ]);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (editSession !== session || !pageEl.classList.contains('is-active') || document.hidden) return;
      const r = card.getBoundingClientRect();
      const x = Math.round(r.left * dpr), y = Math.round(r.top * dpr);
      if (unit < 16 || Math.round(r.width * dpr) !== unit * 2 || Math.round(r.height * dpr) !== unit * 3 ||
          x < 0 || y < 0 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5 ||
          !stage.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) {
        UI.toast('导出失败：请待画面稳定后重试'); return;
      }
      const result = window.CatCard.capturePNG(name, x, y, unit * 2, unit * 3);
      UI.toast(result === name ? '已导出：' + name : '导出失败，请检查存储空间后重试');
    } catch (_) {
      UI.toast('导出失败，请检查图片并重试');
    } finally {
      clearTimeout(timeout);
      stage.remove(); exporting = false;
    }
  }

  /* ============================================================
   * 保存
   * ============================================================ */
  async function saveCard(continueNew) {
    const session = editSession;
    if (!session || session.saving) return;
    /* ★ P0-08：新建空白卡不许静默入库（60→61 且 name="" 那种）。
       只拦「真的一张白纸」：卡名/关键词/牌义/图片全空；编辑已有卡不拦。 */
    const targetDeck = D.findDeck(deckId);
    if (!targetDeck || (cardId && !targetDeck.cards.some(function (c) { return c.id === cardId; }))) {
      persistSoon();
      UI.toast('保存失败：这张卡或牌组已不存在，草稿仍保留');
      return;
    }
    const nm0 = (draft.name || '').trim();
    /* ★ 2026-11-28（方案 A）：卡名空着就不许「完成」——
       不是弹框问，而是直接把你送回「文字」并聚焦卡名框（空卡在这副牌里没有意义）。 */
    if (!nm0) {
      setScene('write');
      select('name');
      const inp = pageEl && pageEl.querySelector('#ed-name');
      if (inp) {
        try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
        inp.classList.add('is-warn');
        setTimeout(function () { inp.classList.remove('is-warn'); }, 1600);
      }
      UI.toast('先给这张卡起个名字');
      return;
    }
    const submitted = snap();
    const button = pageEl.querySelector('#ed-save');
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    session.saving = true;
    try {
    /* ★ 手写白名单（红线：卡片字段漏一处 = 保存后丢字段，历史上漏过 6 次）：
       id/name/keyword/symbol/symbolImg/faceText/meaning/color/image/imageHi/art/band
       + 全部样式字段 + faceBg/faceTex/faceTexA/imgScale/imgX/imgY/imgFilter（2026-10-11） */
    const fields = {
      name: (draft.name || '').trim(),
      keyword: (draft.keyword || '').trim(),
      meaning: (draft.meaning || '').trim(),
      kwOn: draft.kwOn !== false,
      nameOn: draft.nameOn !== false,
      nameVy: draft.nameVy, nameH: draft.nameH, nameFs: draft.nameFs,
      nameBg: draft.nameBg, nameBgA: draft.nameBgA,
      kwVy: draft.kwVy, kwH: draft.kwH, kwFs: draft.kwFs,
      kwBg: draft.kwBg, kwBgA: draft.kwBgA,
      autoFit: draft.autoFit !== false,
      nameWeight: draft.nameWeight || 700,
      kwWeight: draft.kwWeight || 700,
      nameFont: draft.nameFont || 'sys',
      nameBgStyle: draft.nameBgStyle || 'soft',
      kwFont: draft.kwFont || 'sys',
      kwBgStyle: draft.kwBgStyle || 'soft',
      image: draft.image || null,
      imageHi: draft.imageHi || null,
      symbol: draft.symbol || '',
      symbolImg: draft.symbolImg || null,
      faceText: draft.faceText || '',
      art: draft.art || null,
      band: draft.band || null,
      faceBg: draft.faceBg || null,
      faceTex: draft.faceTex || null,
      faceTexA: (draft.faceTexA == null ? 45 : draft.faceTexA),
      nameColor: draft.nameColor || null,
      kwColor: draft.kwColor || null,
      imgScale: draft.imgScale || 100,
      imgX: draft.imgX || 0,
      imgY: draft.imgY || 0,
      imgFilter: draft.imgFilter || 'none'
    };
    /* 新卡从上一张继承的特殊字段：白名单必须一起带上，否则保存后静默消失。
       （color 只在草稿真有值时写，空着时让 addCard 用调色板默认色） */
    if (draft.kwWrap2 !== undefined) fields.kwWrap2 = draft.kwWrap2;
    if (draft.styleKey !== undefined) fields.styleKey = draft.styleKey;
    if (draft.fx !== undefined) fields.fx = draft.fx;
    if (draft.fxStamp !== undefined) fields.fxStamp = draft.fxStamp;
    if (draft.color) fields.color = draft.color;
    const id = cardId || session.pendingId;
    const saved = id ? D.updateCard(deckId, id, fields) : D.addCard(deckId, fields);
    if (!saved) {
      UI.toast('保存失败：这张卡或牌组已不存在，草稿仍保留');
      return;
    }
    // addCard 在持久化前已推入内存，失败后重试必须更新同一张，不能再次追加。
    if (!cardId) session.pendingId = saved.id;
    let status;
    try { status = await D.flushPersist(); } catch (_) { status = null; }
    if (session !== editSession || draftMuted) return;
    if (!status || !status.ok || status.unresolvedImgs) {
      cancelDraftWrite();
      UI.toast(writeDraft() ? '保存未能完整写入手机，草稿仍保留；请检查存储提示后重试' :
        '保存失败，最新修改未能暂存。请勿退出，检查存储空间后重试', 4000);
      return;
    }
    if (!matchesSnapshot(submitted)) {
      if (!cardId) { session.rekey = true; cardId = saved.id; }
      cleanSnap = submitted;
      refreshDirty(); cancelDraftWrite();
      UI.toast(writeDraft() ? '已保存上一版，刚才的新修改仍在草稿中' :
        '已保存上一版，最新修改未能暂存。请勿退出，再次保存');
      return;
    }
    clearDraft();
    dirty = false;
    if (continueNew) {
      UI.toast('已保存，继续下一张');
      await open(deckId, null, { inheritFrom: saved, fromSave: true, focusName: true });
      return;
    }
    UI.toast('已保存');
    L.goDeck(deckId);
    } finally {
      session.saving = false;
      button.disabled = false; button.removeAttribute('aria-busy');
    }
  }

  /* ---------- 对外接口 ---------- */
  global.MoKa = global.MoKa || {};
  global.MoKa.editor = {
    init, open, resume, back,
    leave,
    _buildDraft: buildDraft,
    // 自跑测试用
    _draft: function () { return draft; },
    _sel: function () { return sel; },
    _undo: function () { return undoStack.length; },
    _redo: function () { return redoStack.length; },
    _dirty: function () { return dirty; },
    _imgMode: function () { return imgMode; }
  };
})(window);
