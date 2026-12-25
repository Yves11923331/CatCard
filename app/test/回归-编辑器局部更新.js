/* node app/test/回归-编辑器局部更新.js（jsdom，无需图片解码或原生桥） */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function jsdom() {
  for (const name of ['jsdom', '/tmp/jt/node_modules/jsdom', '/root/dsh-dom/node_modules/jsdom']) {
    try { return require(name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw new Error('请将 NODE_PATH 指向已安装 jsdom 的 node_modules');
}
const { JSDOM } = jsdom();
const www = process.env.WWW || path.join(__dirname, '..', 'www');
const read = file => fs.readFileSync(path.join(www, file), 'utf8');
const slot = deck => 'catcard.editor.draft.v1:' + JSON.stringify([deck, 'same']);
// 同长度、同前缀，换图不能只看长度或截短比较。
const base = 'data:image/jpeg;base64,' + 'A'.repeat(65536);
const first = base + 'AAAA', second = base + 'BBBB', other = base + 'CCCC';

async function fixture(records = {}) {
  const w = new JSDOM(read('index.html'), { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true }).window;
  const errors = [], choices = [];
  w.addEventListener('error', e => errors.push(e.error || e.message));
  for (const file of ['idb', 'builtin-decks', 'random', 'data', 'ui', 'scenes/library', 'scenes/editor']) {
    w.eval(read('js/' + file + '.js'));
  }
  const { data: D, ui: UI, library: L, editor: E } = w.MoKa;
  D.replaceDecks(['a', 'b'].map(id => ({
    id, name: '牌组' + id, faceEdge: true, backEdge: true,
    paper: D.normalizePaper({ mode: 'custom', cut: 'torn', texture: 'linen', color: '#af916b' }),
    cards: [D.withCardStyle({ id: 'same', name: '原名', keyword: '原词', meaning: '',
      image: id === 'a' ? first : other, imageHi: id + '-original.jpg' })]
  })));
  await D.flushPersist();
  const ls = w.localStorage;
  for (const [key, value] of Object.entries(records)) ls.setItem(key, value);
  L.init(); E.init();
  UI.confirmDialog = async options => {
    assert.equal(options.title, choices.shift(), '意外的确认框：' + options.title);
    return true;
  };
  const q = selector => w.document.querySelector(selector);
  const click = selector => { assert.ok(q(selector), '缺少控件 ' + selector); q(selector).click(); };
  const flush = () => w.dispatchEvent(new w.Event('pagehide'));
  const stored = deck => JSON.parse(ls.getItem(slot(deck)));
  function type(value) {
    const el = q('#ed-name'); el.focus(); el.value = value;
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
  }
  async function restore(deck) {
    choices.push('恢复上次未保存的编辑？');
    await E.open(deck, 'same');
    assert.equal(choices.length, 0, '应该询问是否恢复 ' + deck + ' 组草稿');
  }
  function check() {
    assert.deepEqual(errors, [], '页面异常');
    assert.deepEqual(choices, [], '确认框尚未出现');
  }
  return { w, D, E, L, UI, q, click, flush, stored, type, restore, choices, check, ls };
}

async function edit({ w, E, UI, q, click, flush, stored, type, ls, check }) {
  await E.open('a', 'same');
  const face = q('#ed-card .tcard-face'), img = face.querySelector('.fc-img img');
  const rim = face.querySelector('.paper-rim.rim-torn');
  assert.ok(img && rim, '真实渲染器应生成图片和所选纸边');
  let paints = 0;
  const render = UI.faceHTML;
  UI.faceHTML = (...args) => { paints++; return render(...args); };
  function sameFace() {
    assert.equal(paints, 0, '图源未变时不再调用整牌渲染器');
    assert.equal(q('#ed-card .tcard-face'), face);
    assert.equal(face.querySelector('.fc-img img'), img);
    assert.equal(face.lastElementChild, rim, '纸边原节点始终在最上层');
  }
  // 同时防止把大图塞回整份 JSON.stringify，和一份图每次重新编码。
  const stringify = w.JSON.stringify, set = w.Storage.prototype.setItem;
  let encodes = 0, writes = 0;
  w.JSON.stringify = function (...args) {
    const json = stringify(...args);
    if (json && json.includes(first)) encodes++;
    return json;
  };
  w.Storage.prototype.setItem = function (key, value) {
    if (key === slot('a')) writes++;
    return set.call(this, key, value);
  };
  try {
    type('第一笔'); flush();
    assert.equal(stored('a').draft.image, first);
    type('第二笔"\\'); flush();
    q('#ed-name').blur(); flush();
    assert.equal(stored('a').draft.name, '第二笔"\\');
    assert.equal(stored('a').draft.image, first);
    assert.equal(stored('a').draft.imageHi, null);
    assert.equal(encodes, 1, '同一张普通大图只编码一次');
    assert.equal(writes, 2, '两次输入分别刷稿，失焦不再重复写');
  } finally { w.JSON.stringify = stringify; w.Storage.prototype.setItem = set; }
  click('#ed-undo2'); assert.equal(q('#ed-name').value, '原名'); sameFace();
  click('#ed-redo2'); assert.equal(q('#ed-name').value, '第二笔"\\'); sameFace();
  click('#ed-textcolor [data-tc="#c8a45a"]');
  const color = q('#ed-card .fc-name').style.color;
  assert.ok(color); sameFace();
  click('#ed-undo2'); assert.notEqual(q('#ed-card .fc-name').style.color, color); sameFace();
  click('#ed-redo2'); assert.equal(q('#ed-card .fc-name').style.color, color); sameFace();
  click('#ed-themes [data-theme="xingye"]'); click('#ed-apply-yes');
  assert.ok(face.querySelector('.fc-img + .fc-tex.is-tex-nebula')); sameFace();
  click('#ed-undo2'); assert.equal(face.querySelector('.fc-tex'), null); sameFace();
  click('#ed-redo2'); assert.ok(face.querySelector('.fc-tex.is-tex-nebula')); sameFace();
  click('#ed-imgfilter [data-filter="gray"]');
  click('#ed-undo2'); assert.equal(img.style.filter, ''); sameFace();
  click('#ed-redo2'); assert.equal(img.style.filter, 'grayscale(1)'); sameFace();
  UI.faceHTML = render;
  const count = E._undo();
  click('#ed-goto-back');
  assert.ok(q('#lib-back.is-active')); assert.equal(q('#ed-card'), null);
  assert.equal(stored('a').draft.imgFilter, 'gray', '切去牌背立即刷稿');
  click('#btn-back-save');
  assert.ok(q('#lib-editor.is-active')); assert.equal(E._undo(), count);
  assert.equal(E._draft().imageHi, 'a-original.jpg');
  click('#ed-undo2'); assert.equal(E._draft().imgFilter, 'none');
  click('#ed-redo2'); assert.equal(E._draft().imgFilter, 'gray');
  await E.open('b', 'same'); type('另一副'); flush();
  assert.equal(stored('a').draft.image, first);
  assert.equal(stored('b').draft.image, other);
  check();
  return { [slot('a')]: ls.getItem(slot('a')), [slot('b')]: ls.getItem(slot('b')) };
}

async function replace({ w, E, restore, q, click, flush, ls, stored, check }) {
  await restore('a');
  assert.equal(E._draft().name, '第二笔"\\');
  assert.equal(E._draft().imageHi, 'a-original.jpg', '重启后同图续用原图');
  const old = q('#ed-card .fc-img img');
  w.MoKa.imagecrop = { open: ({ onDone }) => onDone(second) };
  click('#ed-pick-img'); flush();
  assert.notEqual(q('#ed-card .fc-img img'), old);
  assert.equal(q('#ed-card .fc-img img').getAttribute('src'), second);
  assert.equal(stored('a').draft.image, second);
  click('#ed-clear-img'); flush();
  assert.equal(q('#ed-card .fc-img'), null); assert.equal(stored('a').draft.image, null);
  click('#ed-undo2'); flush(); assert.equal(stored('a').draft.image, second);
  click('#ed-undo2'); assert.equal(E._draft().imageHi, 'a-original.jpg');
  click('#ed-redo2'); flush(); assert.equal(stored('a').draft.image, second);
  check();
  return { [slot('a')]: ls.getItem(slot('a')), [slot('b')]: ls.getItem(slot('b')) };
}

async function exit({ E, D, restore, q, click, flush, choices, stored, check }) {
  await restore('a');
  assert.equal(E._draft().image, second);
  assert.equal(E._draft().imageHi, null, '换图后重启不误配库内高清图');
  click('#ed-clear-img'); flush(); await restore('a');
  assert.equal(E._draft().image, null); assert.equal(E._draft().imageHi, null);
  assert.equal(q('#ed-card .fc-img'), null, '去图后恢复不复活旧图');
  click('#ed-imgfilter [data-filter="warm"]');
  choices.push('有未保存的修改'); await E.back(); flush();
  assert.equal(stored('a'), null); assert.equal(stored('b').draft.name, '另一副');
  assert.equal(E._draft(), null); assert.equal(E._undo(), 0); assert.equal(E._redo(), 0);
  assert.equal(q('#lib-editor').childElementCount, 0, '真正离页释放控件与图片');
  await restore('b'); assert.equal(E._draft().imageHi, 'b-original.jpg');
  click('#ed-save'); await D.flushPersist(); await Promise.resolve();
  assert.equal(D.findDeck('b').cards[0].name, '另一副');
  assert.equal(E._draft(), null); assert.equal(stored('b'), null);
  check();
}

(async () => {
  // 每轮新建独立窗口，只转移 v1 草稿原文；不共享编辑器缓存、历史或 DOM。
  let records;
  for (const run of [edit, replace, exit]) {
    const f = await fixture(records);
    try { records = await run(f); } finally { f.w.close(); }
  }
  console.log('编辑器局部更新、纸边与牌背往返、大图草稿跨窗口恢复和退场回归通过');
})().catch(e => { console.error(e); process.exitCode = 1; });
