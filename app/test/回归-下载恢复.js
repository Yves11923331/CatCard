// node test/回归-下载恢复.js；只执行传输模块，不访问网络、系统下载或真实存储。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../www/js/shop-media.js'), 'utf8');

function fixture(storage = new Map()) {
  let now = 1000000, serial = 0, hidden = false;
  const timers = new Map(), listeners = new Set();
  const polls = [], reads = [], releases = [], fallbacks = [];
  const document = {
    get hidden() { return hidden; },
    get visibilityState() { return hidden ? 'hidden' : 'visible'; },
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn); }
  };
  function hide(value) {
    hidden = value;
    for (const fn of [...listeners]) fn({type:'visibilitychange'});
  }
  function later(fn, ms = 0) {
    timers.set(++serial, {at: now + ms, fn});
    return serial;
  }
  // 每次推进前排空 Promise 链；未决 promise 不能让 Node 静默成功退出。
  async function tick(ms, until = () => false) {
    const end = now + ms;
    for (let i = 0; i < 3000; i++) {
      await new Promise(resolve => setImmediate(resolve));
      if (until()) return;
      const next = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) { now = end; return; }
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
    }
    assert.fail('定时器未收敛');
  }
  const bridge = {
    value: 1, enqueue: () => true,
    status(key) { polls.push({key, now}); return this.value; },
    read(key, offset) {
      reads.push({key, offset, now});
      return Buffer.from([offset + 1]).toString('base64');
    },
    release(key) { releases.push(key); }
  };
  const env = {
    document, MoKa: {originalsV1:{parts:[], decks:{}}}, CatCardDownloads: bridge,
    Date: class extends Date { static now() { return now; } }, performance:{now:() => now},
    setTimeout: later, clearTimeout: id => timers.delete(id),
    atob: str => Buffer.from(str, 'base64').toString('latin1'),
    localStorage: {getItem:k => storage.get(k) ?? null, setItem:(k,v) => storage.set(k,v), removeItem:k => storage.delete(k)},
    __catcardIdle(fn) {
      const id = later(fn, 16);
      return () => timers.delete(id);
    }
  };
  env.window = env;
  vm.runInNewContext(source, env, {filename:'shop-media.js'});
  const media = env.MoKa.shopMedia;
  function start(key, size = 3, consume) {
    const part = {path:key, size};
    const job = media.begin({id:key}, false, [part], {});
    const result = {job, progress:[]};
    media.retrieve(job, part, n => result.progress.push(n), () => {
      fallbacks.push(key);
      return 'fallback';
    }, consume).then(bytes => { result.bytes = bytes; }, error => { result.error = error; });
    return result;
  }
  return {media, bridge, tick, hide, start, polls, reads, releases, fallbacks};
}

async function resume() {
  const f = fixture(), a = f.start('resume');
  await f.tick(1000);
  const before = f.polls.length;
  assert.ok(before > 0);
  f.hide(true);
  await f.tick(91000);
  assert.equal(f.polls.length, before, '后台不轮询');
  f.hide(false);
  await f.tick(1000);
  assert.ok(f.polls.length > before, '恢复后同字节仍需复查');
  assert.deepEqual(f.releases, []);
  assert.equal(f.media.pendingAll()[0].key, 'resume');
  f.bridge.value = -1;
  await f.tick(2000);
  assert.deepEqual(f.fallbacks, []);
  assert.deepEqual(Array.from(a.bytes), [1,2,3]);
}

async function stall() {
  const f = fixture(), a = f.start('stall');
  await f.tick(89000);
  assert.deepEqual(f.releases, []);
  await f.tick(3000);
  assert.deepEqual(f.releases, ['stall']);
  assert.deepEqual(f.fallbacks, ['stall']);
  assert.equal(a.bytes, 'fallback');
}

async function transient() {
  const f = fixture();
  f.bridge.value = -4;
  const a = f.start('temporary');
  await f.tick(100000);
  assert.ok(f.polls.length > 3 && f.polls.length < 30, '临时不可查应退避而非忙轮询或放弃');
  assert.deepEqual(f.releases, []);
  f.bridge.value = 1;
  await f.tick(11000);
  assert.ok(a.progress.includes(1));
  f.bridge.value = -1;
  await f.tick(2000);
  assert.deepEqual(f.fallbacks, []);
  assert.deepEqual(Array.from(a.bytes), [1,2,3]);
}

async function slices() {
  const f = fixture();
  f.bridge.value = -1;
  const c = f.start('cancel', 8);
  let fail;
  const bad = f.start('bad', 2, () => new Promise((_, reject) => { fail = reject; }));
  const a = f.start('first', 4), queued = f.start('queued'), b = f.start('second');
  await f.tick(2000, () => f.reads.some(r => r.key === 'cancel'));
  assert.equal(f.reads.filter(r => r.key === 'cancel').length, 1, '首块后必须让出执行权');
  f.media.cancel(c.job);
  await f.tick(500);
  assert.deepEqual(f.reads.map(r => r.key), ['cancel','bad','bad'], '消费结束前不能并发分配下一个文件');
  f.media.cancel(queued.job);
  await f.tick(0);
  assert.match(queued.error?.message || '', /取消/);
  fail(new Error('校验失败'));
  await f.tick(2000);
  assert.match(bad.error?.message || '', /校验失败/);
  assert.match(c.error?.message || '', /取消/);
  assert.deepEqual(f.releases, ['cancel','queued']);
  assert.deepEqual(f.fallbacks, []);
  assert.equal(f.reads.filter(r => r.key === 'cancel').length, 1);
  assert.deepEqual(Array.from(a.bytes), [1,2,3,4]);
  assert.deepEqual(Array.from(b.bytes), [1,2,3]);
  const keys = f.reads.map(r => r.key);
  assert.deepEqual(keys.slice(3), ['first','first','first','first','second','second','second'], '取消和错误不能堵塞或打乱 FIFO');
  assert.equal(new Set(f.reads.map(r => r.now)).size, keys.length, '每个闲时片只读一块');
}

function sharedOriginals(restart) {
  const storage = new Map();
  let f = fixture(storage);
  const shared = {path:'originals/common.zip', size:3};
  const own = {path:'originals/only-a.zip', size:3};
  let b = f.media.begin({id:'deck-b'}, true, [shared], {});
  // 换 VM 仅保留持久化记录，B 还没 resume，不能依赖 active 保护它。
  if (restart) f = fixture(storage);
  const a = f.media.begin({id:'deck-a'}, true, [shared, own], {});
  f.media.cancel(a);
  f.media.finish(a); // 模拟取消后的 finally 清理。
  const remaining = f.media.pendingAll();
  assert.deepEqual(Array.from(remaining, j => j.key), ['deck-b']);
  assert.deepEqual(Array.from(remaining[0].paths), [shared.path]);
  assert.ok(f.releases.includes(own.path), '取消应释放独占分片');
  assert.ok(!f.releases.includes(shared.path), restart ? '未恢复任务仍持有共用包' : '另一活跃任务仍持有共用包');
  if (restart) b = f.media.resume(remaining[0]);
  // 分阶段检查实际路径，不依赖历史清理调用次数或先前的 release。
  const before = f.releases.length;
  f.media.finish(b);
  assert.ok(f.releases.slice(before).includes(shared.path), '最后使用者完成后必须释放共用包');
  assert.equal(f.media.pendingAll().length, 0);
}

(async () => {
  await resume(); await stall(); await transient(); await slices();
  sharedOriginals(false); sharedOriginals(true);
  console.log('下载恢复通过：隐藏 91s、前台超时、临时状态退避、分块取消与并行公平、活跃及待恢复任务共用原图');
})().catch(e => { console.error(e); process.exitCode = 1; });
