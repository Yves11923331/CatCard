// 用法：node app/test/回归-聊天与备份.js（需要 jsdom；不用等真实的 20/30 秒）
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function jsdom() {
  for (const name of ['jsdom', '/tmp/jt/node_modules/jsdom', '/root/dsh-dom/node_modules/jsdom']) {
    try { return require(name); }
    catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw new Error('请用 NODE_PATH 指向已安装 jsdom 的 node_modules');
}
const { JSDOM } = jsdom();
const www = process.env.WWW || path.join(__dirname, '..', 'www');
const CHAT = 'moka.chat.v1', MAIN = 'moka.lots.packs', BAK = MAIN + '.bak';
const pack = text => JSON.stringify([{ name: '我的签包', lots: [text] }]);

function test(label, run) {
  const { window: w } = new JSDOM('<div id="chat-page"></div><div id="lots-page"></div><div id="overlay-root"></div>',
    { url: 'http://localhost/', runScripts: 'outside-only' });
  const errors = [], tasks = new Map();
  let now = 1000000, seq = 0;
  w.addEventListener('error', e => errors.push(e.error || e.message));
  w.Date.now = () => now;
  w.setTimeout = (fn, ms) => { tasks.set(++seq, { fn, at: now + ms }); return seq; };
  w.clearTimeout = id => tasks.delete(id);
  function tick(ms) {
    const end = now + ms;
    for (let n = 0; ; n++) {
      const next = [...tasks].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      assert.ok(n < 100, '定时器异常循环');
      tasks.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  }
  w.MoKa = {
    ui: { esc: String, toast() {} },
    random: { uid: () => 'new' + (++seq), int: () => 0, float: () => 0.5, range: () => 1, pick: a => a[0] }
  };
  const load = file => w.eval(fs.readFileSync(path.join(www, 'js', 'scenes', file + '.js'), 'utf8'));
  const q = sel => w.document.querySelector(sel);
  try {
    run({ w, q, load, tick, tasks, disk: w.localStorage });
    assert.deepEqual(errors, []);
    console.log('✓ ' + label);
  } finally { w.close(); }
}

function chat({ w, q, load, disk }, count) {
  const history = Array.from({ length: count }, (_, i) => ({ id: 'm' + i, who: 'me', text: '对话' + i }));
  disk.setItem(CHAT, JSON.stringify(history.concat([null, {}])));
  // 旧代码会无限重复 remove 同一快照里的首行；让回归直接失败，不挂死整个测试。
  const remove = w.Element.prototype.remove;
  w.Element.prototype.remove = function () {
    assert.ok(this.parentNode, '重复删除已经脱离列表的节点');
    remove.call(this);
  };
  load('chat');
  const C = w.MoKa.chat;
  C.init(); C.render();
  const ids = () => Array.from(w.document.querySelectorAll('#ch-list > [data-id]'), el => el.dataset.id);
  const send = () => { q('#ch-in').value = '下一条'; C.send(); };
  function check() {
    const current = Array.from(C._msgs(), m => m.id);
    assert.equal(current.length, 200);
    assert.deepEqual(ids(), current);
    assert.deepEqual(JSON.parse(disk.getItem(CHAT)).map(m => m.id), current);
    assert.equal(q('#ch-list').lastElementChild.id, 'ch-typing');
  }
  assert.deepEqual(ids(), history.slice(-200).map(m => m.id));
  return { C, send, check, ids };
}

test('聊天 199 → 200 → 第 201 条回复；继续发送时按顺序淘汰，保留输入提示', f => {
  const { send, check, ids } = chat(f, 199);
  send(); check(); assert.equal(ids()[0], 'm0');
  assert.equal(f.q('#ch-typing').hidden, false);
  f.tick(400); check(); assert.equal(ids()[0], 'm1');
  assert.equal(f.q('#ch-typing').hidden, true);
  send(); check(); assert.equal(ids()[0], 'm2');
});
test('超长旧档首次进页就截断；离开时排队回复仍落库，重进再同步界面', f => {
  const { C, send, check, ids } = chat(f, 250);
  send(); check();
  const before = ids();
  C.leave(); f.tick(400);
  assert.deepEqual(ids(), before, '离开后不应再重绘隐藏页');
  assert.equal(JSON.parse(f.disk.getItem(CHAT)).at(-1).who, 'lot');
  assert.equal(C._round(), false);
  C.render(); check(); assert.equal(ids()[0], 'm52');
});
test('对话新默认：撤回 0.1%，出签 / 出卡 / 签+卡 = 90% / 5% / 5%', f => {
  f.load('chat');
  const C = f.w.MoKa.chat;
  const cfg = C._cfg();
  assert.equal(cfg.ver, 5);
  assert.equal(cfg.set.recallP, 0.1);
  assert.equal(cfg.set.lotP, 90);
  assert.equal(cfg.set.cardP, 5);
  assert.equal(cfg.set.bothP, 5);
  const w1 = C._weights();
  assert.equal(w1.lot, 0.9); assert.equal(w1.card, 0.05); assert.equal(w1.both, 0.05);
  // 三项权重全为 0 时的兜底也要跟新默认一致
  C._set('lotP', 0); C._set('cardP', 0); C._set('bothP', 0);
  const w2 = C._weights();
  assert.equal(w2.lot, 0.9); assert.equal(w2.card, 0.05); assert.equal(w2.both, 0.05);
});
test('老存档里仍是旧默认值时跟着改；改过的值保留', f => {
  f.disk.setItem('moka.chat.cfg.v1', JSON.stringify({ ver: 4, lastAt: 123,
    set: { recallP: 5, lotP: 50, cardP: 45, bothP: 5 } }));
  f.load('chat');
  const cfg = f.w.MoKa.chat._cfg();
  assert.equal(cfg.ver, 5);
  assert.equal(cfg.set.recallP, 0.1);
  assert.equal(cfg.set.lotP, 90);
  assert.equal(cfg.set.cardP, 5);
  assert.equal(cfg.set.bothP, 5);
  assert.equal(cfg.lastAt, 123);
});
test('更老的存档按版本逐级迁移，旧默认 10% 撤回也降到 0.1%', f => {
  f.disk.setItem('moka.chat.cfg.v1', JSON.stringify({ ver: 2,
    set: { recallP: 10, appendGapMs: 1200 } }));
  f.load('chat');
  const cfg = f.w.MoKa.chat._cfg();
  assert.equal(cfg.ver, 5);
  assert.equal(cfg.set.recallP, 0.1);
  assert.equal(cfg.set.appendGapMs, 60000);
  assert.equal(cfg.set.lotP, 90);
  assert.equal(cfg.set.cardP, 5);
  assert.equal(cfg.set.bothP, 5);
});
test('用户调过的撤回概率与内容权重不被迁移覆盖', f => {
  f.disk.setItem('moka.chat.cfg.v1', JSON.stringify({ ver: 4,
    set: { recallP: 0.3, lotP: 70, cardP: 20, bothP: 10 } }));
  f.load('chat');
  const cfg = f.w.MoKa.chat._cfg();
  assert.equal(cfg.ver, 5);
  assert.equal(cfg.set.recallP, 0.3);
  assert.equal(cfg.set.lotP, 70);
  assert.equal(cfg.set.cardP, 20);
  assert.equal(cfg.set.bothP, 10);
});

function writer({ w, q, load, disk }, initial = pack('原签')) {
  disk.setItem(MAIN, initial);
  const state = { files: [], backups: [], main: [], failFile: false, failLocal: false, failMain: false };
  const set = w.Storage.prototype.setItem;
  w.Storage.prototype.setItem = function (key, str) {
    if (key === MAIN) state.main.push(str);
    if (key === BAK) state.backups.push(str);
    if ((key === MAIN && state.failMain) || (key === BAK && state.failLocal)) throw new Error('配额已满');
    set.call(this, key, str);
  };
  w.MoKa.io = { saveTextFile(name, str, opt) {
    state.files.push({ name, str, share: opt.share });
    if (state.failFile === 'throw') throw new Error('桥异常');
    return state.failFile ? { err: '写失败' } : { name };
  } };
  load('lots'); w.MoKa.lots.init(); w.MoKa.lots.go('write');
  state.input = text => {
    const ta = q('.lot-text');
    ta.value = text;
    ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    if (!state.failMain) assert.equal(disk.getItem(MAIN), pack(text), '主键必须随写随存');
  };
  return state;
}

test('文件桥不在 input 内执行；两路失败后连续输入合并、独立退避，空闲不轮询', f => {
  const s = writer(f);
  s.failFile = s.failLocal = true;
  s.input('首字');
  assert.equal(s.files.length, 0);
  f.tick(500);
  assert.equal(s.files.length, 1);
  for (let i = 1; i <= 80; i++) { s.input('连续' + i); f.tick(50); }
  assert.equal(s.backups.length, 1); assert.equal(s.files.length, 1);
  assert.equal(f.tasks.size, 2);
  s.failFile = 'throw';
  f.tick(15500); // t=20s：第二份重试
  assert.deepEqual(s.backups, [pack('首字'), pack('连续80')]);
  assert.equal(s.files.length, 1);
  f.tick(10500); // t=30.5s：文件重试，第二次失败后退避翻倍
  assert.equal(s.files[1].str, pack('连续80'));
  assert.equal(f.tasks.size, 0);
  s.failFile = s.failLocal = false;
  s.input('修改'); s.input('定稿');
  f.tick(29499); assert.equal(s.backups.length, 2);
  f.tick(1); assert.equal(f.disk.getItem(BAK), pack('定稿'));
  f.tick(30499); assert.equal(s.files.length, 2);
  f.tick(1);
  assert.deepEqual(s.files[2], { name: '签文-自动备份.json', str: pack('定稿'), share: false });
  s.input('定稿'); assert.equal(f.tasks.size, 0);
});
test('主键失败不污染待备份快照；恢复或撤销后不会被迟来的旧写覆盖', f => {
  const s = writer(f);
  s.input('第一版'); f.tick(500);
  s.input('第二版'); s.failMain = true; s.input('没有存下');
  f.tick(30000);
  assert.equal(f.disk.getItem(BAK), pack('第二版'));
  assert.equal(s.files.at(-1).str, pack('第二版'));
  s.failMain = false;
  s.input('中间版本'); s.input('第二版'); assert.equal(f.tasks.size, 0);
  s.input('恢复前'); f.disk.setItem(MAIN, pack('外部恢复'));
  f.tick(60000);
  assert.equal(f.disk.getItem(MAIN), pack('外部恢复'));
  assert.equal(f.disk.getItem(BAK), pack('第二版'));
  assert.equal(s.files.length, 2);
});
test('新建首写仍立即备份；后续两路失败保留成功版本，不能假报新版本已备份', f => {
  const s = writer(f);
  f.q('#btn_lot_add').click();
  const first = f.disk.getItem(MAIN);
  assert.equal(f.disk.getItem(BAK), first);
  assert.equal(s.files[0].str, first);
  s.failFile = s.failLocal = true;
  f.q('#btn_lot_add').click(); f.tick(30000);
  assert.equal(f.disk.getItem(BAK), first);
  assert.equal(f.tasks.size, 0);
  s.failFile = s.failLocal = false;
  f.q('#btn_lot_save').click(); f.tick(30000);
  assert.equal(s.files.length, 3);
  assert.equal(s.files[2].str, f.disk.getItem(MAIN));
  assert.equal(f.disk.getItem(BAK), f.disk.getItem(MAIN));
});
test('损坏主键导入只写完整恢复数据，不先备份空包', f => {
  const s = writer(f, '{坏');
  f.q('#btn_lot_import').click();
  f.q('#lot_import_text').value = pack('恢复内容');
  f.q('#im-do').click();
  assert.equal(s.main.length, 1);
  assert.deepEqual(JSON.parse(s.main[0])[0].lots, ['恢复内容']);
  assert.equal(s.files[0].str, s.main[0]);
  assert.deepEqual(s.backups, s.main);
});
