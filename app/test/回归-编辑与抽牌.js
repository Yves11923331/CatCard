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

function fixture() {
  const dom = new JSDOM(fs.readFileSync(path.join(www, 'index.html'), 'utf8'), {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.error || e.message));
  ['idb', 'builtin-decks', 'random', 'data', 'ui', 'scenes/table', 'scenes/library', 'scenes/editor'].forEach(file => {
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
  const stored = () => JSON.parse(w.localStorage.getItem(draftKey));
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
  assert.equal(stored().cardId, null);
  choices.push(true);
  await E.open(a.id);
  assert.equal(E._dirty(), true, '新卡恢复应与空白新卡的基线比较');
  typeName('存成新卡');
  click('#ed-save');
  await wait(560);
  assert.equal(stored(), null, '完成保存仍取消挂起的写盘');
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
  assert.ok(stored(), '目标不存在时保留草稿');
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
  assert.equal(q('#tray-btn-count').textContent, '2');
  D.setOnTable(b.id, true);
  assert.deepEqual(drawIds(b.id), bDrawn, '另一堆也恢复各自的抽牌记录，卡 ID 重名时不串堆');
  D.setOnTable(b.id, false);
  T.trayOpen_();
  assert.deepEqual(traySlots(), afterDraw, '重新上桌保留原来的洗牌及空槽位置');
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

  // 快速双击已发出的牌 = 撤回它，并从来源牌堆的已抽里移除。
  T.resetSession(false);
  T.openTable();
  T.trayOpen_();
  q('#tray-grid .tray-card').click();
  T.trayClose();
  const tapCard = el => {
    el.dispatchEvent(new w.MouseEvent('pointerdown', { clientX: 60, clientY: 80, bubbles: true }));
    el.dispatchEvent(new w.MouseEvent('pointerup', { clientX: 60, clientY: 80, bubbles: true }));
  };
  let tcard = q('#desk-canvas .tcard');
  let pileId = T.snapshot_().activePileId;
  let pulledId = T.snapshot_().tableCardIds[0];
  assert.ok(drawIds(pileId).includes(pulledId), '双击前：牌记在来源牌堆已抽里');
  tapCard(tcard);
  assert.ok(tcard.classList.contains('flipped'), '第一下仍是翻牌');
  tapCard(tcard);
  assert.equal(T.snapshot_().tableCards, 0, '★ 快速双击 → 撤回已经发出的牌');
  assert.ok(!drawIds(pileId).includes(pulledId), '★ 撤回后放回来源牌堆的未抽里');
  assert.equal(q('#desk-canvas .tcard'), null, '桌面 DOM 已移除');

  // 已翻开的牌：单击仍看牌义；两下快按则撤回。
  T.resetSession(false);
  T.openTable();
  T.trayOpen_();
  q('#tray-grid .tray-card').click();
  T.trayClose();
  tcard = q('#desk-canvas .tcard');
  tapCard(tcard);
  await wait(340);
  tapCard(tcard);
  await wait(340);
  assert.ok(!q('#meaning-layer').classList.contains('is-hidden'), '单击已翻开的牌（等过双击窗口）仍能看牌义');
  T.hideMeaning();
  tapCard(tcard);
  tapCard(tcard);
  assert.equal(T.snapshot_().tableCards, 0, '★ 已翻开的牌快速双击也能撤回');
}

(async function main() {
  for (const check of [editor, table]) {
    const f = fixture();
    try {
      await check(f);
      assert.deepEqual(f.errors, [], '无头页面不应报未捕获异常');
      assert.deepEqual(f.choices, [], '确认选择应已全部被消费');
    } finally { f.dom.window.close(); }
  }
  console.log('编辑器草稿与主占卜桌回归通过');
})().catch(e => { console.error(e); process.exitCode = 1; });
