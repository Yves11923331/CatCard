/* 用法：node app/test/回归-编辑与抽牌.js（需要 jsdom，同项目无头走查） */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function jsdom() {
  for (const name of ['jsdom', '/tmp/jt/node_modules/jsdom', '/root/dsh-dom/node_modules/jsdom']) {
    try { return require(name); }
    catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw new Error('找不到 jsdom；请用 NODE_PATH 指向已安装 jsdom 的 node_modules');
}
const { JSDOM } = jsdom();
const www = process.env.WWW || path.join(__dirname, '..', 'www');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const draftKey = 'catcard.editor.draft.v1';
const slot = (deckId, cardId = null) => draftKey + ':' + JSON.stringify([deckId, cardId]);

function fixture() {
  const dom = new JSDOM(fs.readFileSync(path.join(www, 'index.html'), 'utf8'), {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error || e.message));
  ['idb', 'builtin-decks', 'random', 'data', 'ui', 'fan', 'viewer', 'scenes/table', 'scenes/library', 'scenes/editor'].forEach(file => {
    w.eval(fs.readFileSync(path.join(www, 'js', file + '.js'), 'utf8'));
  });
  const { data: D, ui: UI, editor: E, table: T, library: L } = w.MoKa;
  const card = (id, name, extra) => D.withCardStyle({ id, name, keyword: '', meaning: '', ...extra });
  const a = { id: 'deck-a', name: '甲组', cards: [
    card('a1', '库内原名', { image: 'preview.jpg', imageHi: 'hi.jpg' }), card('a2', '甲二'), card('a3', '甲三')
  ] };
  const b = { id: 'deck-b', name: '乙组', cards: [card('a1', '乙一'), card('b2', '乙二')] };
  D.replaceDecks([a, b]);
  D.setAllOnTable(true);
  D.setActiveDeckId(a.id);
  w.localStorage.setItem(T._pullTutKey, '1');
  L.init(); E.init(); T.init();
  const choices = [];
  const dialogs = [];
  UI.confirmDialog = opts => {
    dialogs.push(opts.title);
    assert.ok(choices.length, '意外出现确认框：' + opts.title);
    return Promise.resolve(choices.shift());
  };
  return { dom, w, D, T, E, a, b, card, choices, dialogs, errors };
}

async function editor({ w, D, E, a, choices, dialogs }) {
  const q = sel => w.document.querySelector(sel);
  const click = sel => q(sel).click();
  const stored = (id = 'a1') => JSON.parse(w.localStorage.getItem(slot(a.id, id)) || w.localStorage.getItem(draftKey));
  const put = (name, image = 'preview.jpg') => w.localStorage.setItem(draftKey, JSON.stringify({
    deckId: a.id, cardId: 'a1', draft: { ...D.findDeck(a.id).cards[0], name, image, imageHi: null }
  }));
  function typeName(value, blur = true) {
    const input = q('#ed-name');
    input.focus();
    input.value = value;
    input.dispatchEvent(new w.Event('input', { bubbles: true }));
    if (blur) input.blur();
  }

  put('被拒绝的草稿');
  choices.push(false);
  await E.open(a.id, 'a1');
  assert.equal(dialogs.at(-1), '恢复上次未保存的编辑？');
  assert.equal(stored(), null);
  assert.equal(q('#ed-name').value, '库内原名');
  assert.equal(E._dirty(), false);
  typeName('新草稿', false);
  await wait(560);
  assert.equal(stored().draft.name, '新草稿', '拒绝恢复后，同一编辑页仍应自动保存新输入');
  q('#ed-name').blur();

  choices.push(true);
  await E.open(a.id, 'a1');
  assert.equal(q('#ed-name').value, '新草稿');
  assert.equal(E._dirty(), true);
  assert.equal(E._draft().imageHi, 'hi.jpg', '仅恢复文字不应丢掉原有高清图');
  choices.push(false);
  await E.back();
  assert.equal(dialogs.at(-1), '有未保存的修改');
  assert.ok(q('#lib-editor').classList.contains('is-active'));
  typeName('库内原名');
  assert.equal(E._dirty(), false, 'dirty 应与库内内容比较，而不是与恢复内容比较');
  click('#ed-undo');
  assert.equal(E._dirty(), true);
  click('#ed-redo');
  assert.equal(E._dirty(), false);
  await E.back();
  await wait(560);
  assert.equal(stored(), null, '干净退出后，不能留下旧草稿或让迟到的写盘复活它');

  put('库内原名');
  choices.push(true);
  await E.open(a.id, 'a1');
  assert.equal(E._dirty(), false, '恢复与原卡相同的旧草稿不产生未保存警告');
  await E.back();
  assert.equal(stored(), null);

  put('尚未存库', 'different.jpg');
  choices.push(true);
  await E.open(a.id, 'a1');
  assert.equal(E._draft().imageHi, null, '换过预览图的草稿不能错配原图的高清版本');
  typeName('放弃此次改动', false);
  choices.push(true);
  await E.back();
  await wait(560);
  assert.equal(stored(), null, '主动不保存仍取消挂起的写盘');

  await E.open(a.id);
  typeName('新建草稿');
  await wait(560);
  assert.equal(stored(null).cardId, null);
  choices.push(true);
  await E.open(a.id);
  assert.equal(E._dirty(), true, '新卡恢复应与空白新卡的基线比较');
  typeName('存成新卡');
  click('#ed-save');
  await wait(560);
  assert.equal(stored(null), null, '完成保存仍取消挂起的写盘');
  assert.ok(D.findDeck(a.id).cards.some(c => c.name === '存成新卡'));

  // 批量样式作为单个跨卡历史命令；当前卡内容和样式不属于该命令。
  D.updateCard(a.id, 'a1', { nameVy: 31, faceBg: '#ffffff' });
  D.updateCard(a.id, 'a2', { nameVy: 22, faceBg: '#eeeeee' });
  await D.flushPersist();
  await E.open(a.id, 'a1');
  const face = q('#ed-card .tcard-face');
  const image = q('#ed-card .fc-img img');
  const styleCell = q('#ed-bgstyle .ed-bgcell');
  typeName('<新卡名>', false);
  assert.equal(q('#ed-card .fc-name').textContent, '<新卡名>');
  assert.equal(q('#ed-card .tcard-face'), face, '输入不替换牌面');
  assert.equal(q('#ed-card .fc-img img'), image, '输入不重建图片图层');
  await wait(150);
  assert.equal(q('#ed-bgstyle .ed-bgcell'), styleCell, '预览刷新保留样式按钮');
  q('#ed-name').blur();
  /* ★ 2026-11-28（方案 A）：工具抽屉的抓手没了（#ed-grab 已删、坞高固定），
     这里原来靠"点抓手铺满 → 调图自动回半屏"验画布让位，改成直接验图片模式进出。 */
  click('#ed-img-adjust');
  assert.equal(E._imgMode(), true, '调图按钮进入图片模式');
  click('#ed-img-done');
  await wait(300);
  const initialCards = D.findDeck(a.id).cards.map(c => ({ id: c.id, name: c.name, keyword: c.keyword,
    meaning: c.meaning, image: c.image, nameVy: c.nameVy, faceBg: c.faceBg }));
  typeName('未保存的当前名字');
  const edited = E._draft();
  edited.nameVy = 31;
  edited.faceBg = '#ffffff';
  choices.push(true);
  q('#ed-theme-all').click();
  await wait(20);
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a2').nameVy, 31);
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a2').faceBg, '#ffffff');
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a1').name, '库内原名', '批量应用不提交当前卡未保存内容');
  click('#ed-undo');
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a2').nameVy, initialCards.find(c => c.id === 'a2').nameVy);
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a2').faceBg, initialCards.find(c => c.id === 'a2').faceBg);
  click('#ed-redo');
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === 'a2').nameVy, 31, '跨卡重做恢复样式');
  assert.equal(E._draft().name, '未保存的当前名字', '跨卡撤销重做不覆盖当前编辑草稿');
  await wait(560);
  assert.ok(stored(), '当前卡未保存草稿仍保留');
  choices.push(true);
  await E.back();
  await wait(560);
  assert.equal(stored(), null);

  // 目标卡在编辑期间被删除时，不能清草稿或误报已保存。
  const recreated = D.addCard(a.id, { name: '恢复测试卡', keyword: '', meaning: '' });
  await D.flushPersist();
  await E.open(a.id, recreated.id);
  typeName('卡片被删除后的改动', false);
  D.deleteCard(a.id, recreated.id);
  click('#ed-save');
  await wait(20);
  await wait(560);
  assert.ok(stored(recreated.id), '目标不存在时保留草稿');
  assert.ok(q('#lib-editor').classList.contains('is-active'), '保存失败仍留在编辑器');
  assert.ok(!dialogs.includes('这张卡还是空白'), '已有卡不能被误判成空白新卡');

  // 牌义：短内容保持普通高度；长内容切到仿键盘满高；都不自动聚焦。
  await E.open(a.id, 'a1');
  const mz = q('#ed-meaning');
  const edPage = q('#lib-editor');
  let mzScroll = 80;
  Object.defineProperty(mz, 'clientHeight', { configurable: true, get: () => 88 });
  Object.defineProperty(mz, 'scrollHeight', { configurable: true, get: () => mzScroll });

  click('#ed-mz-toggle');
  await wait(40);
  assert.ok(edPage.classList.contains('is-mz-open'), '牌义可以展开');
  assert.notEqual(w.document.activeElement, q('#ed-meaning'), '★ 展开牌义不自动聚焦（不弹键盘）');
  assert.ok(!q('#lib-editor').classList.contains('is-kb-mz'), '展开牌义不进入牌义键盘态');
  assert.ok(!edPage.classList.contains('is-mz-full'), '★ 短牌义保持现在的普通展开高度');

  click('#ed-mz-toggle');                       // 收起，换成「内容放不下」再展开
  mz.value = '很长的牌义';
  mzScroll = 300;
  mz.dispatchEvent(new w.Event('input', { bubbles: true }));
  await wait(200);                              // 缓存测量（内容变化后重算）
  click('#ed-mz-toggle');
  await wait(40);
  assert.ok(edPage.classList.contains('is-mz-full'), '★ 长牌义自动切到仿键盘满高布局');
  assert.ok(!edPage.classList.contains('is-kb'), '★ 不真的召唤键盘（不挂 is-kb）');
  assert.notEqual(w.document.activeElement, mz, '★ 满高布局同样不自动聚焦');

  mz.focus();
  assert.equal(w.document.activeElement, mz, '点进牌义正文仍然可以编辑');
  mz.value = '短';
  mzScroll = 80;
  mz.dispatchEvent(new w.Event('input', { bubbles: true }));
  await wait(200);
  assert.ok(edPage.classList.contains('is-mz-full'), '正在改牌义时不突然缩回（避免打字时跳动）');
  mz.blur();
  await wait(40);
  assert.ok(!edPage.classList.contains('is-mz-full'), '★ 失焦且内容变短后恢复普通高度');

  // 牌义展开只整体缩放牌面：--card-w / 字号不变，不重排卡名关键词
  mzScroll = 80;
  mz.dispatchEvent(new w.Event('input', { bubbles: true }));
  await wait(200);
  if (edPage.classList.contains('is-mz-open')) click('#ed-mz-toggle');
  await wait(20);
  const stage = q('#ed-stage');
  const card = q('#ed-card');
  let stageH = 600;
  Object.defineProperty(stage, 'clientHeight', { configurable: true, get: () => stageH });
  w.dispatchEvent(new w.Event('resize'));
  const baseW = card.style.getPropertyValue('--card-w');
  click('#ed-mz-toggle');
  await wait(20);
  stageH = 400;
  w.dispatchEvent(new w.Event('resize'));
  assert.equal(card.style.getPropertyValue('--card-w'), baseW, '牌义展开：牌面排版宽度 --card-w 不变');
  assert.ok(/scale\(/.test(card.style.transform), '牌义展开：只整体缩放牌面');
  assert.ok(!edPage.classList.contains('is-mz-full'), '短牌义不进入满高');
  stageH = 600;
  w.dispatchEvent(new w.Event('resize'));
  assert.ok(!/scale\(/.test(card.style.transform), '牌义区域尺寸恢复后牌面回到原尺寸');
  click('#ed-mz-toggle');
  await wait(20);
  assert.ok(!edPage.classList.contains('is-mz-open'), '牌义可以收起');
  delete stage.clientHeight;
}

async function separateDrafts({ w, D, E, a, b, choices }) {
  const q = s => w.document.querySelector(s);
  const ls = w.localStorage;
  const write = value => {
    const n = q('#ed-name'); n.focus(); n.value = value;
    n.dispatchEvent(new w.Event('input', { bubbles: true })); n.blur();
    w.dispatchEvent(new w.Event('pagehide'));
  };
  const legacy = JSON.stringify({ deckId: a.id, cardId: null, draft: { name: '旧版续稿' } });
  ls.setItem(draftKey, legacy);
  choices.push(null); await E.open(a.id);
  assert.equal(ls.getItem(draftKey), legacy, '系统返回或点遮罩不等于放弃旧稿');
  await E.open(a.id, 'a1'); write('甲组修改');
  assert.equal(ls.getItem(draftKey), legacy, '编辑另一张卡不能覆盖旧版新卡草稿');
  await E.open(b.id, 'a1'); write('乙组修改');
  assert.equal(JSON.parse(ls.getItem(slot(a.id, 'a1'))).draft.name, '甲组修改', '跨组同 ID 草稿独立');
  choices.push(true); await E.back();
  assert.equal(ls.getItem(slot(b.id, 'a1')), null, '主动放弃仅清本卡');
  choices.push(true); await E.open(a.id, 'a1');
  assert.equal(E._draft().name, '甲组修改');
  choices.push(true); q('#ed-save-new').click(); await D.flushPersist(); await wait(50);
  assert.equal(E._draft().name, '旧版续稿', '连续新建遇到已有新卡草稿应先恢复');
  assert.equal(ls.getItem(slot(a.id, 'a1')), null);
  write('新版续稿');
  assert.equal(ls.getItem(draftKey), null, '新版写入成功才清对应旧槽');
  await E.open(a.id, 'a2'); q('#ed-save').click(); await D.flushPersist(); await wait(40);
  assert.equal(JSON.parse(ls.getItem(slot(a.id))).draft.name, '新版续稿', '保存无改动的其他卡不能误删新卡草稿');
  choices.push(true); await E.open(a.id); q('#ed-save').click(); await D.flushPersist(); await wait(40);
  assert.equal(ls.getItem(slot(a.id)), null, '新卡保存成功后清理的是新卡槽');
}

async function transferFailure({ w, D, E, a }) {
  const q = s => w.document.querySelector(s);
  const write = text => {
    const n = q('#ed-name'); n.focus(); n.value = text;
    n.dispatchEvent(new w.Event('input', { bubbles: true })); n.blur();
    w.dispatchEvent(new w.Event('pagehide'));
  };
  await E.open(a.id); write('已提交的内容');
  let finish;
  const original = D.flushPersist;
  D.flushPersist = () => new Promise(resolve => { finish = resolve; });
  q('#ed-save').click(); write('写入期间的编辑');
  const id = D.findDeck(a.id).cards.at(-1).id;
  const set = w.Storage.prototype.setItem;
  w.Storage.prototype.setItem = function (key, value) {
    if (key === slot(a.id, id)) throw new w.DOMException('已满', 'QuotaExceededError');
    return set.call(this, key, value);
  };
  finish({ ok: true }); await wait(30);
  assert.equal(JSON.parse(w.localStorage.getItem(slot(a.id))).draft.name, '写入期间的编辑');
  assert.equal(q('#ed-draft-status').textContent, '草稿未存');
  w.Storage.prototype.setItem = set; D.flushPersist = original;
  write('再次写入');
  assert.equal(w.localStorage.getItem(slot(a.id)), null);
  assert.equal(JSON.parse(w.localStorage.getItem(slot(a.id, id))).draft.name, '再次写入');
}

async function editorSafety({ w, D, E, a }) {
  const q = s => w.document.querySelector(s);
  const name = value => {
    const n = q('#ed-name'); n.focus(); n.value = value;
    n.dispatchEvent(new w.Event('input', { bubbles: true })); n.blur();
  };
  await E.open(a.id, 'a1');
  name('修改后'); q('#ed-undo2').click();
  for (const id of ['#ed-name', '#ed-meaning']) { q(id).focus(); q(id).blur(); }
  const redo = E._redo();
  await E.open(a.id);
  const before = D.findDeck(a.id).cards.length;
  const flush = D.flushPersist;
  name('初稿');
  D.flushPersist = async () => ({ ok: false });
  q('#ed-save').click(); await wait(10);
  const firstId = D.findDeck(a.id).cards.at(-1).id;
  let finish;
  D.flushPersist = () => new Promise(r => { finish = r; });
  name('重试'); q('#ed-save').click();
  name('写入中又修改'); finish({ ok: true }); await wait(10);
  const added = D.findDeck(a.id).cards.length - before;
  const stayed = q('#lib-editor').classList.contains('is-active');
  assert.deepEqual({ redo, added, stayed }, { redo: 1, added: 1, stayed: true },
    '无改动失焦不清重做；写入失败重试不重复加卡；写入中的新改动不能丢');
  assert.equal(E._draft().name, '写入中又修改');
  assert.equal(E._dirty(), true);
  assert.equal(w.localStorage.getItem(slot(a.id)), null);
  assert.equal(JSON.parse(w.localStorage.getItem(slot(a.id, firstId))).draft.name, '写入中又修改');
  D.flushPersist = flush;
  q('#ed-save').click(); await flush(); await wait(10);
  assert.equal(D.findDeck(a.id).cards.length, before + 1);
  assert.equal(D.findDeck(a.id).cards.find(c => c.id === firstId).name, '写入中又修改');
  assert.equal(w.localStorage.getItem(slot(a.id, firstId)), null);
  assert.equal(w.localStorage.getItem(draftKey), null);
}

async function editorUpgrade({ w, D, E, a, choices }) {
  const q = s => w.document.querySelector(s);
  const click = s => q(s).click();
  const input = (el, value) => {
    el.value = value;
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const styleClipKey = 'catcard.editor.styleclip.v1';
  D.updateCard(a.id, 'a1', {
    image: 'preview.jpg', imageHi: null, faceTex: 'paper', faceTexA: 45,
    nameFont: 'kai', nameColor: '#c8a45a', imgFilter: 'none'
  });
  await D.flushPersist();
  await E.open(a.id, 'a1');

  // 牌面底色：色板切换只改牌面变量，不重建整张牌；回默认要真的把行内变量摘掉。
  const faceColorNode = q('#ed-card .tcard-face');
  click('#ed-swatches .ed-swatch[data-facebg="#f5efdc"]');
  assert.equal(q('#ed-card .tcard-face').style.getPropertyValue('--fc-face'), '#f5efdc',
    '色板底色写进牌面变量');
  assert.equal(q('#ed-card .tcard-face'), faceColorNode, '改底色不重建牌面');
  click('#ed-swatches .ed-swatch[data-facebg=""]');
  assert.equal(q('#ed-card .tcard-face').style.getPropertyValue('--fc-face'), '',
    '回默认底色后不残留行内变量');

  // 质感强度：只有选了纹理才出现，拖动只改这一个图层，不整张重建。
  assert.equal(q('#ed-texa-row').hidden, false, '选了纹理 → 质感强度出现');
  assert.equal(String(q('#ed-texa').value), '45');
  const texNode = q('#ed-card .fc-tex');
  const texA = q('#ed-texa');
  input(texA, '80');
  texA.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(E._draft().faceTexA, 80, '质感强度写进草稿');
  assert.equal(q('#ed-card .fc-tex'), texNode, '拖动质感强度不重建质感层');
  assert.equal(Number(q('#ed-card .fc-tex').style.opacity), .8, '质感透明度实时跟随');
  click('#ed-undo');
  assert.equal(E._draft().faceTexA, 45, '质感强度可撤销');

  // 换样式 / 换滤镜：只换该换的节点，图片不被重新创建。
  click('#ed-scene-next');
  await wait(20);
  const faceNode = q('#ed-card .tcard-face');
  const imgNode = q('#ed-card .fc-img img');
  const nameWrap = q('#ed-card .fc-wrap[data-kind="name"]');
  click('#ed-bgstyle [data-bgstyle="soft"]');
  assert.equal(q('#ed-card .tcard-face'), faceNode, '换字样式不重建整张脸');
  assert.equal(q('#ed-card .fc-img img'), imgNode, '换字样式不重新创建图片');
  assert.equal(q('#ed-card .fc-wrap[data-kind="name"]'), nameWrap, '换字样式保留字块容器');
  click('#ed-imgfilter [data-filter="gray"]');
  await wait(20);
  assert.equal(E._draft().imgFilter, 'gray', '图片滤镜写进草稿');
  assert.equal(q('#ed-card .fc-img img'), imgNode, '换滤镜不重建图片节点');
  assert.equal(q('#ed-card .fc-img img').style.filter, 'grayscale(1)', '滤镜实时生效');

  // 样式剪贴板：只带外观，不带内容；跨卡粘贴保留目标卡自己的文字。
  assert.equal(q('#ed-paste-style').disabled, true, '没有复制过时粘贴不可用');
  click('#ed-more');
  await wait(30);
  click('#ed-copy-style');
  const copied = JSON.parse(w.localStorage.getItem(styleClipKey) || 'null');
  assert.ok(copied && copied.faceTex === 'paper' && copied.nameFont === 'kai', '样式写入本地剪贴板');
  assert.equal('name' in copied, false, '样式剪贴板不含卡名');
  assert.equal('keyword' in copied, false, '样式剪贴板不含关键词');
  assert.equal('meaning' in copied, false, '样式剪贴板不含牌义');
  assert.equal(copied.kwWrap2, false, '默认单行也要明确复制');
  D.updateCard(a.id, 'a2', { kwWrap2: true });
  await E.open(a.id, 'a2');
  click('#ed-more');
  await wait(30);
  assert.equal(q('#ed-paste-style').disabled, false, '复制过之后粘贴可用');
  click('#ed-paste-style');
  await wait(20);
  assert.equal(E._draft().name, '甲二', '粘贴样式不改目标卡名');
  assert.equal(E._draft().kwWrap2, false, '粘贴单行样式必须覆盖两行');
  click('#ed-undo2'); assert.equal(E._draft().kwWrap2, true);
  click('#ed-redo2'); assert.equal(E._draft().kwWrap2, false);
  assert.equal(E._draft().keyword, '', '粘贴样式不改目标关键词');
  assert.ok(!E._draft().image, '粘贴样式不把源卡图片带过来');
  assert.equal(E._draft().faceTex, 'paper', '粘贴后拿到源卡的质感');
  assert.equal(E._draft().nameFont, 'kai', '粘贴后拿到源卡字体');
  assert.equal(E._draft().nameColor, '#c8a45a', '粘贴后拿到源卡字色');
  assert.equal(q('#ed-card .fc-img'), null, '目标卡没图时不会凭空长图');

  // 保存并新建：已保存的卡不改；当前编辑器切到下一张空白草稿，沿用刚保存的样式。
  choices.push(true);
  await E.open(a.id, 'a1');
  assert.equal(E._draft().imgFilter, 'gray', '快速切卡也保留防抖写入前的最后一次修改');
  click('#ed-more');
  await wait(30);
  click('#ed-save-new');
  await wait(650);
  assert.ok(q('#lib-editor').classList.contains('is-active'), '保存并新建后留在编辑器');
  assert.equal(q('.ed-title-main').textContent, '新猫卡', '保存并新建后进入新卡标题');
  assert.equal(w.document.activeElement, q('#ed-name'), '保存并新建后光标直接进入卡名输入框');
  assert.equal(E._draft().name, '', '新草稿不继承卡名');
  assert.equal(E._draft().image, null, '连续新建只沿用样式，不重复上一张的图片');
  assert.equal(E._draft().imageHi, null);
  assert.equal(E._draft().faceTex, 'paper', '新草稿沿用刚保存的质感');
  assert.equal(E._draft().nameFont, 'kai', '新草稿沿用刚保存的字体');
  assert.equal(D.findDeck(a.id).cards.length, 3, '空白新草稿不提前入库');
  input(q('#ed-name'), '续作');
  q('#ed-name').blur();
  click('#ed-save');
  await wait(650);
  const cards = D.findDeck(a.id).cards;
  assert.equal(cards.length, 4, '保存并新建后新卡正常入库');
  assert.equal(cards.at(-1).name, '续作');
  assert.equal(cards.at(-1).faceTex, 'paper', '新卡带着继承样式保存');
}

function trayRendering({ w, D, T, a, b }) {
  const q = sel => w.document.querySelector(sel);
  const grid = q('#tray-grid');
  const mutations = new w.MutationObserver(() => {});
  mutations.observe(grid, { childList: true, subtree: true });
  const counts = (deck, left) => {
    const active = q('#pile-strip .pile-item.is-active');
    assert.equal(active.dataset.id, deck.id, '剩牌角标对应当前牌堆');
    assert.equal(active.querySelector('.ps-left').textContent, String(left));
    assert.equal(q('#tray-layer').classList.contains('is-hidden'), left === 0);
    assert.equal(grid.children.length, left, '抽走后不留空槽');
    assert.equal(grid.querySelectorAll(':scope > button.tray-card:not([hidden])').length, Math.min(left, 9));
    const { drawnIds } = T.snapshot_().piles.find(p => p.deckId === deck.id);
    assert.deepEqual(Array.from(grid.children, el => el.dataset.id).sort(),
      Array.from(D.findDeck(deck.id).cards, c => c.id).filter(id => !drawnIds.includes(id)).sort());
  };
  T.openTable();
  const initialWrites = mutations.takeRecords().length;
  T.trayOpen_();
  const otherPile = q(`#pile-strip [data-id="${b.id}"]`);
  const other = q('#tray-grid [data-id="a2"]');
  q('#tray-grid [data-id="a1"]').click();
  counts(a, 2);
  const keptOther = q('#tray-grid [data-id="a2"]') === other;
  T.trayClose();
  mutations.takeRecords();
  q('#pile-strip .is-active').click();
  const hiddenWrites = mutations.takeRecords().length;
  const keptPile = q(`#pile-strip [data-id="${b.id}"]`) === otherPile;
  assert.equal(q('#pile-strip .is-active .ps-left').textContent, '1', '收扇后随机抽牌仍更新角标');
  T.trayOpen_();
  counts(a, 1);
  const extra = D.addCard(a.id, { name: '甲四' });
  counts(a, 2);
  q(`#tray-grid [data-id="${extra.id}"]`).click();
  counts(a, 1);
  q(`#pile-strip [data-id="${b.id}"]`).click();
  counts(b, 2);
  q('#pile-strip .is-active').click();
  counts(b, 1);
  const added = D.addCard(b.id, { name: '乙三' });
  counts(b, 2);
  q(`#tray-grid [data-id="${added.id}"]`).click();
  counts(b, 1);
  q('#tray-grid .tray-card').click();
  counts(b, 0);
  mutations.disconnect();
  assert.deepEqual({ initialWrites, keptOther, hiddenWrites, keptPile },
    { initialWrites: 0, keptOther: true, hiddenWrites: 0, keptPile: true },
    '首次进桌和隐藏期间不写选牌台，手选保留其余牌节点');
}

function tapCard(w, el) {
  el.dispatchEvent(new w.MouseEvent('pointerdown', { clientX: 60, clientY: 80, bubbles: true }));
  el.dispatchEvent(new w.MouseEvent('pointerup', { clientX: 60, clientY: 80, bubbles: true }));
}

function pileRendering({ w, D, T, a, b, card }) {
  const q = sel => w.document.querySelector(sel);
  const pile = deck => q(`#pile-strip .pile-item[data-id="${deck.id}"]`);
  const decks = D.exportDecks();
  const large = decks.find(d => d.id === a.id);
  large.backImage = 'first.jpg';
  for (let n = 4; n <= 12; n++) large.cards.push(card('a' + n, '甲' + n));
  D.replaceDecks(decks);
  T.openTable();
  const first = pile(a), second = pile(b), image = first.querySelector('.ps-img');
  assert.ok(image && second.querySelector('.ps-mark'));
  const check = (deck, left, active) => {
    const item = pile(deck);
    const ref = w.document.createElement('div');
    ref.innerHTML = w.MoKa.ui.pileItemHTML(D.findDeck(deck.id), { left, active });
    for (const attr of ['aria-label', 'aria-current']) {
      assert.equal(item.getAttribute(attr), ref.firstElementChild.getAttribute(attr));
    }
    assert.equal(item.classList.contains('is-active'), active);
    assert.equal(item.classList.contains('pile-item-empty'), left === 0);
    assert.equal(item.querySelector('.ps-left').textContent, String(left));
    assert.equal(item.querySelector('.ps-mark')?.textContent, ref.querySelector('.ps-mark')?.textContent);
    assert.equal(item.querySelector('.pile-stack').dataset.depth, ref.querySelector('.pile-stack').dataset.depth);
    assert.equal(item.querySelectorAll('.ps-layer').length, ref.querySelectorAll('.ps-layer').length);
  };
  first.click();
  check(a, 11, true);
  const dealt = q('#desk-canvas .tcard');
  second.focus();
  for (const left of [2, 1, 0]) {
    w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(w.document.activeElement, second, '切堆后可连续按 Enter 抽牌');
    check(b, left, true);
    check(a, 11, false);
  }
  w.MoKa.settings = { classicGestures: () => true };
  tapCard(w, dealt);
  tapCard(w, dealt);
  check(a, 12, false);
  check(b, 0, true);
  first.click();
  check(a, 12, true);
  check(b, 0, false);
  assert.equal(pile(a), first);
  assert.equal(pile(b), second);
  assert.equal(first.querySelector('.ps-img'), image, '抽牌、切堆及撤回保留牌背图');
  D.setDeckBack(a.id, { image: 'changed.jpg' });
  assert.match(pile(a).querySelector('.ps-img').style.backgroundImage, /changed\.jpg/);
  D.addCard(b.id, { name: '乙三' });
  check(b, 1, false);
}

async function table({ w, D, T, a, b, card, choices, dialogs }) {
  const q = sel => w.document.querySelector(sel);
  const clickPile = id => q(`.pile-item[data-id="${id}"]`).click();
  const deckState = id => T.snapshot_().piles.find(p => p.deckId === id);
  const drawIds = id => Array.from(deckState(id).drawnIds);
  const traySlots = () => Array.from(q('#tray-grid').children, el => el.dataset.id || null);
  T.openTable();
  T.trayOpen_();
  q('#tray-grid .tray-card[data-id="a1"]').click();
  const afterDraw = traySlots();
  const firstCard = q('#desk-canvas .tcard');
  T.trayClose();
  clickPile(b.id);
  assert.equal(T.snapshot_().tableCards, 1, '切到另一堆不能自动抽牌');
  clickPile(b.id);
  const bDrawn = drawIds(b.id);
  assert.equal(bDrawn.length, 1);
  D.setOnTable(a.id, false);
  assert.equal(deckState(a.id), undefined);
  D.setAllOnTable(false);
  assert.equal(T.snapshot_().tableCards, 2, '撤下最后一副牌组也不能清桌');
  D.setOnTable(a.id, true);
  T.openTable();
  assert.deepEqual(drawIds(a.id), ['a1']);
  assert.equal(q('#desk-canvas .tcard'), firstCard, '桌上牌的 DOM 及位置应保持');
  assert.equal(q('#pile-strip .is-active .ps-left').textContent, '2', '重新上桌后显示这堆的剩牌数');
  D.setOnTable(b.id, true);
  assert.deepEqual(drawIds(b.id), bDrawn, '另一堆也恢复各自的抽牌记录，卡 ID 重名时不串堆');
  D.setOnTable(b.id, false);
  T.trayOpen_();
  assert.deepEqual(traySlots(), afterDraw, '重新上桌保留洗牌后的剩牌顺序');
  T.trayClose();
  clickPile(a.id);
  assert.equal(drawIds(a.id).length, 2);
  assert.notEqual(drawIds(a.id)[1], 'a1', '随机抽不能重复抽到已抽走的卡');

  // 撤下时用同样张数替换卡，缺失 ID 必须清掉、未删除的已抽卡必须保留。
  const retained = drawIds(a.id)[1];
  D.setOnTable(a.id, false);
  const decks = D.exportDecks();
  const cards = decks.find(d => d.id === a.id).cards;
  cards[cards.findIndex(c => c.id === 'a1')] = card('replacement', '新甲一');
  D.replaceDecks(decks);
  D.setOnTable(a.id, true);
  assert.deepEqual(drawIds(a.id), [retained]);
  assert.equal(T.snapshot_().tableCards, 3, '编辑牌库不收回已发出的实体牌');

  choices.push(false);
  T.resetSession(true);
  await Promise.resolve();
  assert.equal(dialogs.at(-1), '重新开始？');
  assert.equal(T.snapshot_().tableCards, 3, '取消重来保留桌面和进度');
  choices.push(true);
  T.resetSession(true);
  await Promise.resolve();
  assert.equal(T.snapshot_().tableCards, 0);
  assert.deepEqual(drawIds(a.id), []);
  D.setOnTable(b.id, true);
  assert.deepEqual(drawIds(b.id), [], '重来要清除暂时撤下的牌堆进度');

  // 用两张真实抽出的牌测双击窗口，避免慢机把 300ms 边界测成偶发失败。
  T.resetSession(false);
  T.openTable();
  T.trayOpen_();
  q('#tray-grid .tray-card').click();
  q('#tray-grid .tray-card').click();
  const remaining = traySlots();
  T.trayClose();
  const tap = el => tapCard(w, el);
  const [one, two] = w.document.querySelectorAll('#desk-canvas .tcard');
  const beforeTap = T.snapshot_();
  const pileId = beforeTap.activePileId;
  const drawn = drawIds(pileId);
  assert.deepEqual(drawn, Array.from(beforeTap.tableCardIds), '两张桌面牌均记在来源牌堆');
  const name = D.findDeck(pileId).cards.find(c => c.id === drawn[0]).name;
  const front = el => el.classList.contains('flipped');
  const hidden = () => q('#meaning-layer').classList.contains('is-hidden');
  const realNow = w.Date.now;
  let now = realNow();
  w.Date.now = () => now;
  try {
    tap(one);
    assert.ok(front(one) && hidden(), '单击背面立即翻到正面');
    now += 80;
    tap(two);
    assert.ok(front(two) && hidden(), '快速点不同的牌只各翻一次');
    now += 301;
    tap(one);
    assert.ok(!front(one) && hidden(), '超过窗口再点正面立即翻回背面');
    now += 301;
    for (const startFront of [false, true]) {
      assert.equal(front(one), startFront);
      tap(one);
      assert.ok(front(one) !== startFront && hidden(), '第一下立即翻面，不提前打开牌义');
      now += 300;
      tap(one);
      assert.ok(front(one) && !hidden(), '同牌间隔 300ms：第二下立即打开牌义且保留正面');
      assert.equal(q('#meaning-layer .mh-name').textContent, name, '显示的是所点牌的牌义');
      T.hideMeaning();
      assert.ok(front(one) && one.isConnected && two.isConnected, '关掉牌义后两张原牌仍在桌上');
      assert.equal(T.snapshot_().tableCards, 2);
      assert.deepEqual(T.snapshot_().tableCardIds, beforeTap.tableCardIds, '发牌顺序不变');
      assert.deepEqual(drawIds(pileId), drawn, '已抽记录不变');
      now += 301;
    }
    tap(one);
    assert.ok(!front(one) && hidden(), '双击结束后仍可单击翻回背面');
  } finally { w.Date.now = realNow; }
  await wait(340);
  assert.ok(!front(one) && hidden(), '单击正面不会延迟弹出牌义');
  T.trayOpen_();
  assert.deepEqual(traySlots(), remaining, '重新开扇，剩牌及顺序不变');
  T.trayClose();
}

(async function main() {
  for (const check of [separateDrafts, transferFailure, editorSafety, editor, editorUpgrade, table, trayRendering, pileRendering]) {
    const f = fixture();
    try {
      await check(f);
      assert.deepEqual(f.errors, [], '无头页面不应报未捕获异常');
      assert.deepEqual(f.choices, [], '确认选择应已全部被消费');
    } finally { f.dom.window.close(); }
  }
  console.log('编辑器草稿与主占卜桌回归通过');
})().catch(e => { console.error(e); process.exitCode = 1; });
