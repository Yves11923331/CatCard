#!/usr/bin/env node
'use strict';

// 用法：node app/test/回归-存储与导入.js（零 npm 依赖）
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { TextDecoder } = require('node:util');

const MAIN = 'moka.decks.v1';
const BAK = MAIN + '.bak';
const FALLBACK = 'moka.img.ls.';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xuoAAAAASUVORK5CYII=';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const tick = () => new Promise(resolve => setImmediate(resolve));

function makeStorage() {
  const disk = new Map([[MAIN, '[]']]);
  return {
    rejectWrite: () => false,
    get length() { return disk.size; },
    key(i) { return [...disk.keys()][i] ?? null; },
    getItem(key) { return disk.get(key) ?? null; },
    setItem(key, value) {
      if (this.rejectWrite(key)) {
        throw Object.assign(new Error('模拟配额失败: ' + key), { name: 'QuotaExceededError' });
      }
      disk.set(key, String(value));
    },
    removeItem(key) { disk.delete(key); }
  };
}

// 请求成功不改变持久数据。允许暂停在 request.onsuccess 之后，决定事务提交或回滚。
// 只模拟源文件使用的 IDB 子集；每次 open 都建新连接，但共享已提交的数据。
function makeIdb() {
  const disk = new Map();
  const pending = [];
  const fake = {
    disk,
    pending,
    scans: 0, keyScans: 0,
    verdict: 'complete', // null = 暂停写事务
    release(verdict) {
      fake.verdict = verdict;
      pending.splice(0).forEach(finish => setImmediate(() => finish(verdict)));
    },
    open() {
      const request = {};
      setImmediate(() => {
        request.result = { transaction, close() {} };
        request.onsuccess?.({ target: request });
      });
      return request;
    }
  };
  function transaction(_name, mode) {
    const changes = [];
    let outstanding = 0;
    function finish(verdict) {
      if (verdict === 'complete') changes.forEach(apply => apply());
      else tx.error = Object.assign(new Error('模拟事务回滚'), { name: 'AbortError' });
      tx['on' + verdict]?.({ target: tx });
    }
    function write(change) {
      assert.equal(mode, 'readwrite');
      const request = {};
      changes.push(change);
      outstanding++;
      setImmediate(() => {
        request.onsuccess?.({ target: request });
        if (--outstanding !== 0) return;
        if (fake.verdict === null) pending.push(finish);
        else setImmediate(() => finish(fake.verdict));
      });
      return request;
    }
    const tx = {
      objectStore() {
        return {
          put(value, key) { return write(() => disk.set(key, value)); },
          delete(key) { return write(() => disk.delete(key)); },
          get(key) {
            const request = {};
            setImmediate(() => {
              request.result = disk.get(key);
              request.onsuccess?.({ target: request });
            });
            return request;
          },
          getAllKeys() {
            fake.keyScans++;
            const request = {};
            setImmediate(() => {
              request.result = [...disk.keys()];
              request.onsuccess?.({ target: request });
            });
            return request;
          },
          openCursor() {
            fake.scans++;
            const request = {};
            const entries = [...disk];
            let i = 0;
            function next() {
              setImmediate(() => {
                const entry = entries[i++];
                request.result = entry ? { key: entry[0], value: entry[1], continue: next } : null;
                request.onsuccess?.({ target: request });
              });
            }
            next();
            return request;
          }
        };
      }
    };
    return tx;
  }
  return fake;
}

const sources = ['idb.js', 'random.js', 'data.js', 'io.js', 'shop.js'].map(name => {
  const filename = path.join(__dirname, '..', 'www', 'js', name);
  return new vm.Script(fs.readFileSync(filename, 'utf8'), { filename });
});

async function boot(storage, idb, payload, builtins) {
  const toasts = [];
  const confirms = [];
  const toastSnapshots = [];
  const w = vm.createContext({
    localStorage: storage,
    indexedDB: idb,
    MoKaBuiltinDecks: builtins,
    // 忽略故意触发的配额错误日志；测试自身的断言会输出完整栈。
    console: { ...console, error() {} },
    crypto: webcrypto,
    TextDecoder,
    atob: value => Buffer.from(value, 'base64').toString('latin1'),
    setTimeout, clearTimeout,
    // 原生选择器立刻 done，只需模拟一次轮询，不等待真实的 500 ms。
    setInterval: setImmediate,
    clearInterval: clearImmediate,
    LotFile: {
      pickImport: () => true,
      getImportStatus: () => 'done',
      getImportBinaryBase64: () => Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
    },
    MoKa: { ui: {
      toast(message) {
        toasts.push(String(message));
        toastSnapshots.push({ meta: storage.getItem(MAIN), images: new Map(idb?.disk) });
      },
      confirmDialog(options) { confirms.push(options); return Promise.resolve(true); }
    } }
  });
  w.window = w;
  sources.forEach(script => script.runInContext(w));
  const { data, images, io } = w.MoKa;
  await data.ready();
  await data.flushPersist();
  return { data, images, io, toasts, confirms, toastSnapshots, w };
}

const deck = (name, image = PNG) => ({ name, cards: [{ name: '测试卡', image }] });
const readMeta = storage => JSON.parse(storage.getItem(MAIN));
const successToast = /^(已导入|已追加|已加入)/;

function assertStoredImage(storage, idb, deckId, image, backend, cardIndex = 0) {
  const row = readMeta(storage).find(d => d.id === deckId);
  assert.ok(row, '主元数据应含已提交的牌组');
  const marker = row.cards[cardIndex].image;
  assert.match(marker, backend === 'idb' ? /^idb:.+/ : /^ls:.+/);
  const actual = backend === 'idb' ? idb.disk.get(marker.slice(4)) : storage.getItem(FALLBACK + marker.slice(3));
  assert.equal(actual, image, '主元数据引用应指向已提交的原图');
  return marker;
}

async function waitFor(predicate, reason) {
  // 每轮可执行所有队列中的微任务；上限防止回归造成无限等待。
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await tick();
  }
  assert.fail(reason);
}

async function testTransactions() {
  for (const operation of ['set', 'remove']) {
    for (const verdict of ['abort', 'complete']) {
      const idb = makeIdb();
      if (operation === 'remove') idb.disk.set('test', PNG);
      const { images } = await boot(makeStorage(), idb);
      idb.verdict = null;
      let settled = false;
      const result = Promise.resolve(images[operation]('test', PNG)).then(value => { settled = true; return value; });
      await waitFor(() => idb.pending.length === 1, '写事务未到达 request success');
      await tick();
      assert.equal(settled, false, `${operation}: request success 时不能提前返回`);
      assert.equal(idb.disk.has('test'), operation === 'remove', '事务结束前不能更改已提交数据');
      idb.release(verdict);
      assert.equal(await result, verdict === 'complete', `${operation}: ${verdict} 的返回值`);
      assert.equal(idb.disk.has('test'), (operation === 'set') === (verdict === 'complete'));
    }
  }
}

async function testReimport(backend) {
  const storage = makeStorage();
  const idb = backend === 'idb' ? makeIdb() : undefined;
  const { data } = await boot(storage, idb);
  const input = deck('重导回归');
  const first = data.importDeck(input);
  assert.equal((await data.flushPersist()).ok, true);
  const oldMarker = assertStoredImage(storage, idb, first.id, PNG, backend);

  assert.equal(data.deleteDeck(first.id), true);
  assert.equal((await data.flushPersist()).ok, true);
  assert.equal(readMeta(storage).length, 0);
  const remaining = backend === 'idb' ? idb.disk.get(oldMarker.slice(4)) : storage.getItem(FALLBACK + oldMarker.slice(3));
  assert.equal(remaining ?? null, null, '成功删除后应清除孤儿图片');

  const same = data.importDeck(input); // 同一会话重导完全相同的 data URL
  const saved = await data.flushPersist();
  assert.equal(saved.ok, true);
  assert.equal(saved.unresolvedImgs, 0);
  assertStoredImage(storage, idb, same.id, PNG, backend);
  storage.removeItem(BAK); // 不能靠备份补图掩盖悬空引用
  const reopened = await boot(storage, idb);
  assert.equal(reopened.data.findDeck(same.id).cards[0].image, PNG, '新会话应从图片库加载原图');
}

async function testManual(backend) {
  const storage = makeStorage();
  const idb = backend === 'idb' ? makeIdb() : undefined;
  const { data, io } = await boot(storage, idb);
  const manual = {
    title: '测试牌组 · 使用说明',
    sections: [
      { title: '怎么读', body: '# 小标题\n- 条目\n> 批注' },
      { title: '牌阵', kind: 'spread', layouts: [{ name: '三张', shape: 'row', slots: ['一', '二', '三'] }] }
    ]
  };
  const imported = data.importDeck({ name: '说明牌组', cards: [{ name: '测试卡', image: PNG }], manual });
  assert.equal(imported.manual.title, manual.title, '导入牌组保留自己的说明');
  assert.equal((await data.flushPersist()).ok, true);
  const reopened = await boot(storage, idb);
  const saved = reopened.data.findDeck(imported.id);
  assert.equal(saved.manual.sections.length, 2, '重开后说明仍在牌组里');
  const single = JSON.parse(io.buildSingleJson_(saved));
  assert.equal(single.deck.manual.title, manual.title, 'JSON 导出带牌组说明');
  const zm = io.buildZipManifest_(saved, () => {});
  assert.equal(zm.deck.manual.title, manual.title, 'ZIP 导出带牌组说明');
  const hydrated = await io.hydrateManifest_({ kind: 'moka-deck-v1', deck: { name: 'x', cards: [], manual } }, async () => null);
  assert.equal(hydrated.decks[0].manual.sections.length, 2, '解包导入保留牌组说明');
  const dirty = data.cleanManual({ title: 'x'.repeat(500), sections: [{ body: 123 }, { title: 'ok', body: '# 合法' }], extra: 'drop' });
  assert.equal(dirty.title.length, 120, '说明标题限长');
  assert.equal(dirty.sections.length, 1, '说明丢弃空段与未知字段');
  assert.equal(dirty.extra, undefined, '未知字段不进牌组');
}

async function testFailedMetaGc(backend) {
  const storage = makeStorage();
  const idb = backend === 'idb' ? makeIdb() : undefined;
  const { data } = await boot(storage, idb);
  const kept = data.importDeck(deck('写失败前的牌组'));
  assert.equal((await data.flushPersist()).ok, true);
  const before = storage.getItem(MAIN);
  const marker = assertStoredImage(storage, idb, kept.id, PNG, backend);

  let rejected = 0;
  storage.rejectWrite = key => key === MAIN && ++rejected > 0;
  assert.equal(data.deleteDeck(kept.id), true);
  const failed = await data.flushPersist();
  assert.ok(rejected > 0, '测试应命中主元数据写入');
  assert.equal(failed.ok, false);
  assert.equal(failed.metaOk, false);
  assert.equal(storage.getItem(MAIN), before, '落盘失败时主记录仍为旧快照');
  assert.equal(assertStoredImage(storage, idb, kept.id, PNG, backend), marker, 'GC 不得删除旧主记录仍引用的图片');

  storage.removeItem(BAK);
  const reopened = await boot(storage, idb);
  assert.equal(reopened.data.findDeck(kept.id).cards[0].image, PNG);
}

async function testBackupSizeSkip() {
  const storage = makeStorage();
  const idb = makeIdb();
  const { data, w } = await boot(storage, idb);
  // 监控的是 VM 内部的 JSON 调用；断言不只看“最后没写盘”，还要确保没构造超限大串。
  vm.runInContext(`{
    const stringify = JSON.stringify;
    window.largeSerializations = 0;
    JSON.stringify = function (value, ...args) {
      const text = stringify(value, ...args);
      if (text && text.length > 4 * 1024 * 1024) window.largeSerializations++;
      return text;
    };
  }`, w);
  const BIG = 'data:image/png;base64,' + 'A'.repeat(4 * 1024 * 1024 + 64);
  data.importDeck({ name: '大牌组', cards: [{ name: '大牌面', image: BIG }] });
  const saved = await data.flushPersist();
  assert.equal(saved.ok, true, '主数据应保存成功');
  assert.equal(saved.metaOk, true, '主元数据写盘成功');
  assert.equal(saved.bakOk, true, '超过 4MB 主动跳过兜底备份不算备份失败');
  assert.equal(saved.bakSkipped, true, '如实记录兜底备份因体积跳过');
  assert.equal(saved.v, 2, '落盘状态带 v=2 标记');
  assert.equal(storage.getItem(BAK), null, '大牌组不会硬写一份超过上限的内嵌备份');
  const last = JSON.parse(storage.getItem('moka.lastSave'));
  assert.equal(last.v, 2);
  assert.equal(last.bakOk, true);
  assert.equal(last.bakSkipped, true);
  assert.equal(last.ok, true);
  assert.equal(last.unresolvedImgs, 0);
  assert.equal(w.largeSerializations, 0, '大图不经整库 JSON 克隆或超限备份序列化');
  assert.ok(idb.keyScans > 0, 'GC 应枚举图片键');
  assert.equal(idb.scans, 0, 'GC 不应扫描图片值');
}

async function testSnapshot() {
  const storage = makeStorage(), idb = makeIdb();
  const { data } = await boot(storage, idb);
  idb.verdict = null;
  const made = data.importDeck({
    ...deck('旧快照'), backImage: GIF, paper: { mode: 'auto', sample: { color: '#112233' } },
    manual: { sections: [{ body: '原说明' }] }
  });
  await waitFor(() => idb.pending.length > 0, '等待快照提交');
  const live = data.findDeck(made.id);
  live.name = '新名称';
  live.cards[0].image = GIF;
  live.paper.sample.color = '#445566';
  live.manual.sections[0].body = '新说明';
  idb.release('complete');
  assert.equal((await data.flushPersist()).ok, true);
  for (const key of [MAIN, BAK]) {
    const saved = JSON.parse(storage.getItem(key))[0];
    assert.equal(saved.name, '旧快照');
    assert.equal(saved.paper.sample.color, '#112233');
    assert.equal(saved.manual.sections[0].body, '原说明');
  }
  const backup = JSON.parse(storage.getItem(BAK))[0];
  assert.equal(backup.backImage, GIF);
  assert.equal(backup.cards[0].image, PNG);
  const marker = assertStoredImage(storage, idb, made.id, PNG, 'idb');
  idb.disk.delete(marker.slice(4));
  const reopened = await boot(storage, idb);
  assert.equal(reopened.data.findDeck(made.id).cards[0].image, PNG, '缺图可按原 id 从备份恢复');
}

async function testPaper() {
  const storage = makeStorage(), idb = makeIdb();
  const retired = ['frame', 'double', 'lozenge', 'corner', 'dotted', 'stripe', 'diag'];
  storage.setItem(MAIN, JSON.stringify([
    ...retired.map(id => ({ id, name: id, backTemplate: id, backImage: GIF, cards: [] })),
    { id: 'hidden', name: '隐藏组', hidden: true, builtinKey: 'zy64', backTemplate: 'guax', cards: [] }
  ]));
  const { data, io } = await boot(storage, idb);
  for (const id of retired) {
    assert.equal(data.findDeck(id).backTemplate, null);
    assert.equal(data.findDeck(id).backImage, GIF);
  }
  assert.equal(data.findBuiltinDeck('zy64'), data.findDeck('hidden'));
  assert.equal(data.findBuiltinDeck('zy64').backTemplate, 'guax');
  const plain = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(data.normalizePaper({ finish: PNG, mode: 'bad', color: GIF, depth: {}, gloss: NaN, sample: { color: '#112233' } })),
    { finish: 'classic', mode: 'natural', color: '#ebdfca', depth: 32, gloss: 60 });
  for (const cut of ['straight','cloth','torn']) {
    const old = data.normalizePaper({cut, mode:'auto', texture:'satin', grain:62, sample:{color:'#FFDDCC'}});
    assert.equal(old.finish, 'classic');
    assert.equal(old.sample.color, '#ffddcc');
  }
  const paper = { finish: 'game', mode: 'auto', color: '#123ABC', depth: 120, gloss: -1, src: GIF,
    sample: { color: '#ffeedd', texture: 'satin', grain: -1, image: PNG } };
  const expected = { finish: 'game', mode: 'auto', color: '#123abc', depth: 100, gloss: 0, sample: { color: '#ffeedd' } };
  let changes = 0;
  data.subscribe(() => changes++);
  data.setDeckBack('frame', { template: 'lovearmour', useRev: true, edge: false, paper });
  assert.equal(changes, 1, '正逆位与纸边一次合并保存');
  const live = data.findDeck('frame');
  assert.equal(live.useRev, true);
  const rows = data.listDeckOverviews();
  assert.equal(rows.length, retired.length);
  assert.equal(rows[0].cardCount, 0);
  assert.ok(!('cards' in rows[0]));
  assert.equal(rows[0].backEdge, false);
  assert.equal(rows[0].backImage, GIF);
  rows[0].paper.sample.color = '#000000';
  assert.deepEqual(plain(live.paper), expected);
  const copy = data.cloneDeck(live.id);
  assert.notEqual(data.findDeck(copy.id).paper.sample, live.paper.sample);
  assert.deepEqual(JSON.parse(io.buildSingleJson_(copy)).deck.paper, expected);
  const manifest = io.buildZipManifest_(copy, () => {});
  for (const m of [manifest, { kind: 'moka-decks-v1', decks: [manifest.deck] }]) {
    const hydrated = await io.hydrateManifest_(m, async () => GIF);
    assert.deepEqual(plain(hydrated.decks[0].paper), expected);
  }
  await data.flushPersist();
  const reopened = await boot(storage, idb);
  assert.deepEqual(plain(reopened.data.findDeck(copy.id).paper), expected);
  assert.equal(reopened.data.findDeck(copy.id).backTemplate, 'lovearmour');
  assert.equal(reopened.data.findDeck(copy.id).backImage, GIF);
}

async function testCardRadius() {
  const storage = makeStorage(), idb = makeIdb();
  storage.setItem('moka.cardRadius', '0');
  storage.setItem(MAIN, JSON.stringify([
    {id:'old', name:'旧副', cards:[]}, {id:'saved', name:'已设', cardRadius:16, cards:[]}
  ]));
  const {data} = await boot(storage, idb, null, [{key:'test', name:'内置', cardRadius:0, cards:[]}]);
  assert.equal(data.findBuiltinDeck('test').cardRadius, 0);
  assert.equal(data.cardRadiusOf(data.findDeck('old')), 0);
  assert.equal(data.findDeck('saved').cardRadius, 16);
  for (const [v, r] of [[undefined,8],[null,8],['',8],[false,8],[NaN,8],['5.5',6],[-4,0],[0,0],[33,20]]) {
    assert.equal(data.normalizeCardRadius(v), r);
  }
  const made = data.createDeck('新副');
  assert.equal(made.cardRadius, 8);
  assert.equal(data.importDeck({name:'旧包', cards:[]}).cardRadius, 8);
  data.setDeckBack(made.id, {cardRadius:'0'});
  data.setDeckBack(made.id, {edge:false});
  assert.equal(data.listDeckOverviews().find(d => d.id === made.id).cardRadius, 0);
  const copy = data.cloneDeck(made.id);
  data.setDeckBack(made.id, {cardRadius:12.7});
  assert.equal(data.findDeck(copy.id).cardRadius, 0);
  assert.equal((await data.flushPersist()).ok, true);
  storage.setItem('moka.cardRadius', '17');
  const reopened = (await boot(storage, idb)).data;
  assert.equal(reopened.findDeck('old').cardRadius, 0, '旧副迁移落盘后不再跟随旧键');
  assert.equal(reopened.findDeck(made.id).cardRadius, 13);
  assert.equal(reopened.findDeck(copy.id).cardRadius, 0);
}

async function testStoreRadius() {
  const storage = makeStorage(), idb = makeIdb();
  const {data, w, io} = await boot(storage, idb);
  const hash = w.MoKa.shop._deckFingerprint;
  const entry = {id:'test', version:'1.0'};
  const pack = {name:'商店', cards:[{name:'甲'}], cardRadius:0, backEdge:false, faceEdge:true,
    paper:{finish:'game',mode:'custom',color:'#112233',depth:0,gloss:75}};
  const manifest = io.buildZipManifest_(pack, () => {});
  w.MoKa.shop._validManifest(manifest);
  const {decks} = await io.hydrateManifest_(manifest, () => {});
  data.saveStoreDeck(decks[0], entry, {}, hash);
  const installed = data.listDecks()[0];
  assert.equal(installed.cardRadius, 0);
  assert.equal(installed.backEdge, false);
  assert.equal(installed.faceEdge, true);
  assert.deepEqual(JSON.parse(JSON.stringify(installed.paper)), pack.paper);
  assert.equal(data.storeDeckChanged(installed, hash), false);
  assert.equal(data.storeDeckChanged({...installed, cardRadius:8}, hash), true);
  await data.flushPersist();

  // 模拟升级前：没有圆角字段的旧八位内容指纹，另有一副被用户改过名称。
  const old = readMeta(storage)[0];
  delete old.cardRadius;
  old.storeHash = hash(old);
  assert.match(old.storeHash, /^[a-f0-9]{8}$/);
  storage.setItem(MAIN, JSON.stringify([old, {...old, id:'other', storeId:'other', name:'本机改名', cards:[]}]));
  storage.setItem('moka.cardRadius', '15');
  const reopened = await boot(storage, idb), D = reopened.data, fingerprint = reopened.w.MoKa.shop._deckFingerprint;
  const live = D.findDeck(old.id);
  assert.equal(live.cardRadius, 15);
  assert.equal(D.storeDeckChanged(live, fingerprint), false, '迁移非默认圆角不等于改过');
  assert.equal(D.storeDeckChanged(D.findDeck('other'), fingerprint), true, '迁移不抹除原有修改');
  D.setUseRev(old.id, true);
  const update = (src, version, modified = false) => D.saveStoreDeck(src, {...entry, version}, {
    managed:true, newer:true, modified, deckId:old.id, version:live.storeVersion
  }, fingerprint);
  update(old, '1.1');
  assert.equal(live.cardRadius, 15, '原地更新旧包未指定圆角，保留迁移值');
  update({...pack, faceEdge:false, paper:{...pack.paper, gloss:0}}, '1.2');
  assert.equal(live.cardRadius, 0);
  assert.equal(live.faceEdge, false);
  assert.equal(live.paper.gloss, 0);
  assert.equal(live.useRev, true);
  D.setDeckBack(old.id, {cardRadius:8});
  assert.equal(D.storeDeckChanged(live, fingerprint), true);
  assert.throws(() => update(pack, '1.3'), /下载期间牌组已修改/);
  update(pack, '1.3', true);
  assert.equal(live.cardRadius, 8, '另存新版不覆盖本机圆角');
  assert.equal(live.storeId, undefined);
  assert.equal(D.listDecks().find(d => d.storeId === entry.id).cardRadius, 0);
  assert.equal((await D.flushPersist()).ok, true);
}

async function testImport(route, outcome) {
  const storage = makeStorage();
  const idb = makeIdb();
  const incoming = [deck('导入一'), deck('导入二', GIF)];
  incoming[0].paper = { cut: 'cloth', mode: 'custom', color: '#123456', unknown: PNG };
  if (route === 'append') incoming[0].backImage = GIF;
  const payload = route === 'multi'
    ? { app: 'moka', kind: 'moka-decks-v1', decks: incoming }
    : { app: 'moka', kind: 'moka-deck-v1', deck: incoming[0] };
  const { data, io, toasts, confirms, toastSnapshots } = await boot(storage, idb, payload);
  let target;
  if (route === 'append') {
    target = data.createDeck('待追加');
    data.addCard(target.id, { name: '原牌' });
    await data.flushPersist();
  }
  const before = storage.getItem(MAIN);
  storage.rejectWrite = key => outcome === 'meta' ? key === MAIN : outcome === 'image' && key.startsWith(FALLBACK);
  idb.verdict = null;

  io.importTo(target?.id);
  await waitFor(() => idb.pending.length > 0, '导入没有走到图片事务');
  await tick();
  assert.equal(storage.getItem(MAIN), before, '图片事务未结束时不应提交新主记录');
  assert.deepEqual(toasts, [], '事务未结束时不得提前提示导入结果');
  assert.equal(confirms.length, route === 'new' ? 0 : 1);
  idb.release(outcome === 'image' ? 'abort' : 'complete');
  await waitFor(() => toasts.length > 0, '落盘结束后未提示导入结果');
  const saved = await data.flushPersist();

  if (outcome !== 'success') {
    assert.ok(!toasts.some(message => successToast.test(message)), `失败不可提示成功：${toasts.join(' / ')}`);
    assert.ok(toasts.some(message => /失败|未.*保存|没.*存|可能回退/.test(message)), '应提示未完全保存');
    if (outcome === 'meta') {
      assert.equal(saved.metaOk, false);
      assert.equal(storage.getItem(MAIN), before);
    } else {
      assert.ok(!saved.ok || saved.unresolvedImgs > 0, '图存不下必须反映在落盘结果中');
    }
    return;
  }

  assert.equal(saved.ok, true);
  assert.equal(saved.unresolvedImgs, 0);
  assert.equal(toasts.filter(message => successToast.test(message)).length, 1);
  const toastIndex = toasts.findIndex(message => successToast.test(message));
  const atSuccess = toastSnapshots[toastIndex];
  assert.equal(atSuccess.meta, storage.getItem(MAIN), '提示成功时所有导入变更必须已经落盘');
  assert.deepEqual(atSuccess.images, idb.disk, '提示成功时图库也必须已提交');
  const rows = readMeta(storage);
  assert.equal(rows.length, route === 'multi' ? 2 : 1);
  assert.equal(rows[0].paper.finish, 'classic');
  assert.equal(rows[0].paper.color, '#123456');
  assert.equal(rows[0].paper.unknown, undefined);
  assertStoredImage(storage, idb, rows[0].id, PNG, 'idb', route === 'append' ? 1 : 0);
  if (route === 'append') {
    assert.equal(rows[0].id, target.id);
    assert.equal(rows[0].cards[0].name, '原牌');
    assert.match(rows[0].backImage, /^idb:.+/);
    assert.equal(idb.disk.get(rows[0].backImage.slice(4)), GIF);
  } else if (route === 'multi') {
    assertStoredImage(storage, idb, rows[1].id, GIF, 'idb');
  }
}

// 用随包 JSZip 生成真实文件，再走文件桥导入和重启，覆盖清单层测不到的追加路径。
async function testMaterialImport(format) {
  const storage = makeStorage(), idb = makeIdb();
  const { data, io, toasts, confirms, w } = await boot(storage, idb);
  w.JSZip = require('../www/js/jszip.min.js');
  w.Uint8Array = Uint8Array;
  const target = data.createDeck('本地');
  const own = { finish: 'game', mode: 'auto', color: '#aabbcc', sample: { color: '#112233' }, depth: 0, gloss: 99 };
  data.setDeckBack(target.id, { template: 'lovearmour', edge: false, faceEdge: false, paper: own, cardRadius:17, useRev: true });
  await data.flushPersist();
  const source = { ...deck('玻璃'), backEdge: true, faceEdge: false, useRev: false, cardRadius:0,
    paper: { finish: 'crystal', mode: 'auto', color: '#abcdef', depth: 78, gloss: 0, sample: { color: '#445566' } } };
  const importFile = async (item, id, raw = false) => {
    let bytes;
    if (format === 'ZIP') {
      if (raw) {
        const zip = new w.JSZip();
        zip.file('manifest.json', JSON.stringify(item));
        bytes = await zip.generateAsync({type:'nodebuffer'});
      } else bytes = Buffer.from(await (await io.exportZip_(item)).arrayBuffer());
    } else bytes = Buffer.from(raw ? JSON.stringify(item) : io.buildSingleJson_(item));
    w.LotFile.getImportBinaryBase64 = () => bytes.toString('base64');
    toasts.length = 0;
    io.importTo(id);
    await waitFor(() => toasts.length, '导入未完成');
    assert.match(toasts[0], successToast);
  };
  await importFile({app:'moka', kind:'moka-deck-v1', deck: {name:'旧包', cards:[{ name: '旧卡' }]}}, target.id, true);
  const local = () => readMeta(storage).find(d => d.id === target.id);
  assert.deepEqual(local().paper, own);
  assert.equal(local().backEdge, false, '追加旧包不能打开原先关闭的立体牌背');
  assert.equal(local().faceEdge, false);
  assert.equal(local().cardRadius, 17);
  await importFile({app:'moka', kind:'moka-deck-v1', deck:{name:'部分工艺', cards:[], paper:{gloss:0}}}, target.id, true);
  assert.deepEqual(local().paper, {...own, gloss:0}, '部分工艺只覆盖文件明确指定的字段');
  assert.equal(local().cardRadius, 17);
  let changes = 0;
  data.subscribe(() => changes++);
  await importFile(source, target.id);
  assert.deepEqual(local().paper, { ...source.paper, sample: own.sample }, '保留本地牌背时随牌背也取本地颜色');
  assert.equal(local().backEdge, true);
  assert.equal(local().faceEdge, false);
  assert.equal(local().useRev, true);
  assert.equal(local().cardRadius, 0);
  assert.equal(changes, 1, '追加卡牌和套用材质一起提交');
  assert.match(confirms.at(-1).sub, /玻璃/);
  assert.match(confirms.at(-1).sub, /圆角 0px/);
  source.backImage = GIF;
  await importFile(source, target.id);
  assert.deepEqual(local().paper, source.paper, '替换牌背时保留文件的取色值');
  if (format === 'JSON') {
    const broken = {name:'旧机占位',backImage:'idb:old',cards:[{name:'旧卡',image:'ls:lost',imageHi:'idb:hd'}]};
    const exported = JSON.parse(io.buildSingleJson_(broken)).deck;
    assert.equal(exported.backImage,null);assert.equal(exported.cards[0].image,null);assert.equal(exported.cards[0].imageHi,null);
    assert.equal(broken.backImage,'idb:old');assert.equal(broken.cards[0].image,'ls:lost');
    const before = local();
    const raw = {app:'moka',kind:'moka-deck-v1',deck:broken};
    w.LotFile.getImportBinaryBase64=()=>Buffer.from(JSON.stringify(raw)).toString('base64');
    toasts.length=0;io.importTo(target.id);await waitFor(()=>toasts.length,'旧包未反馈');
    assert.match(toasts[0],/未导入/);assert.deepEqual(local(),before);assert.equal(data.findDeck(target.id).backImage,GIF);
  }
  await importFile({ ...source, useRev: true });
  await importFile({app:'moka',kind:'moka-decks-v1', decks:[{name:'整库',cards:[],paper:own}]}, target.id, true);
  const reopened = (await boot(storage, idb)).data.listDecks();
  assert.equal(reopened.length, 3, '仅含一副牌的整库备份也要单独恢复');
  assert.deepEqual(JSON.parse(JSON.stringify(reopened[1].paper)), source.paper);
  assert.equal(reopened[1].backEdge, true);
  assert.equal(reopened[1].faceEdge, false);
  assert.equal(reopened[1].useRev, true);
  assert.equal(reopened[1].cardRadius, 0);
  assert.equal(reopened[1].backImage, GIF);
  assert.equal(reopened[1].cards[0].image, PNG);
  assert.equal(reopened[2].backEdge, true);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened[2].paper)), own);
}

// 同一份已保存牌组分别走两条文件通路，换一份空存储后再冷启动。
// 排除本机身份和导出时间，其余字段与原牌逐项比较，不能只比较两种格式彼此相等。
async function testPortableDeck() {
  const original = await boot(makeStorage(), makeIdb());
  const { data, io, w } = original;
  w.JSZip = require('../www/js/jszip.min.js');
  const manual = {title:'读牌', sections:[{title:'第一节',body:'说明'}]};
  const cases = [
    { finish:'classic', mode:'natural', depth:0, gloss:0, color:'#334455' },
    { finish:'game', mode:'custom', depth:100, gloss:100, color:'#40645d' },
    { finish:'crystal', mode:'auto', depth:32, gloss:60, color:'#ccddaa', sample:{color:'#778899'} }
  ];
  const snapshot = d => JSON.parse(JSON.stringify({
    name:d.name, paper:d.paper, cardRadius:d.cardRadius, backImage:d.backImage, backTemplate:d.backTemplate, backColor:d.backColor,
    hiRes:d.hiRes, backEdge:d.backEdge, faceEdge:d.faceEdge, useRev:d.useRev, manual:d.manual,
    cards:d.cards.map(({id,...card}) => ({ ...card, image:card.image || null, imageHi:card.imageHi || null }))
  }));
  for (const [i,paper] of cases.entries()) {
    const src = data.importDeck({
      name:'往返 '+i, paper, manual, cardRadius:[0,8,20][i], backImage:i === 0 ? null : GIF, backTemplate:i === 0 ? 'lovearmour' : null,
      backColor:'#19352f', hiRes:true, useRev:i !== 1, backEdge:i !== 0, faceEdge:i !== 2,
      cards:[
        {name:'第一张', image:PNG, imageHi:GIF, nameFont:'kai', nameVy:82, kwVy:17, keyword:'逆位', meaning:'第一行\n第二行'},
        {name:'第二张', image:'assets/deckimg/lovearmour/01.jpg', faceTex:'paper', faceTexA:0, kwOn:false},
        {name:'第三张', faceText:'无图', symbol:'✧', nameOn:false, color:'#221100'}
      ]
    });
    await data.flushPersist();
    const files = {
      JSON: Buffer.from(io.buildSingleJson_(src)),
      ZIP: Buffer.from(await (await io.exportZip_(src)).arrayBuffer())
    };
    for (const [format,file] of Object.entries(files)) {
      const store=makeStorage(), idb=makeIdb(), target=await boot(store,idb);
      target.w.JSZip=w.JSZip;
      target.w.Uint8Array=Uint8Array;
      target.w.LotFile.getImportBinaryBase64=()=>file.toString('base64');
      target.io.importTo();
      await waitFor(()=>target.toasts.length, format+' 导入超时');
      assert.match(target.toasts[0],successToast);
      const got=(await boot(store,idb)).data.listDecks()[0];
      assert.deepEqual(snapshot(got),snapshot(src),format+' '+paper.finish+' 重新打开后字段与原牌一致');
      assert.notEqual(got.id,src.id);
      assert.notEqual(got.cards[0].id,src.cards[0].id);
    }
  }
  assert.ok(io.exportBlockReason_({cards:[{imageHi:'ls:missing'}]}),'兜底库图片未读出时也必须提示');
}

async function testIncompleteZip() {
  const {data,io,w,toasts}=await boot(makeStorage(),makeIdb());
  w.JSZip=require('../www/js/jszip.min.js');
  w.Uint8Array=Uint8Array;
  const broken=new w.JSZip();
  broken.file('manifest.json',JSON.stringify({app:'moka',kind:'moka-deck-v1',deck:{
    name:'缺图',backImagePath:'images/back.png',cards:[{name:'甲'}]
  }}));
  const bytes=await broken.generateAsync({type:'nodebuffer'});
  w.LotFile.getImportBinaryBase64=()=>bytes.toString('base64');
  io.importTo();
  await waitFor(()=>toasts.length,'缺图导入超时');
  assert.equal(data.listDecks().length,0,'ZIP 清单引用了缺失的图片时不写入残缺牌组');
  assert.match(toasts[0],/图片/);
}

async function testGcReferences(backend) {
  const storage=makeStorage(), idb=backend==='idb'?makeIdb():undefined;
  const {data}=await boot(storage,idb);
  if (idb) idb.disk.set('orphan',GIF); else storage.setItem(FALLBACK+'orphan',GIF);
  const made=data.importDeck({name:'清理引用',backImage:PNG,cards:[{name:'双图',image:PNG,imageHi:GIF}]});
  assert((await data.flushPersist()).ok);
  assert.equal(idb?idb.disk.has('orphan'):storage.getItem(FALLBACK+'orphan')!==null,false);
  storage.removeItem(BAK);
  const live=(await boot(storage,idb)).data.findDeck(made.id);
  assert.equal(live.backImage,PNG);assert.equal(live.cards[0].image,PNG);assert.equal(live.cards[0].imageHi,GIF);
}

async function testRescueGc() {
  const storage=makeStorage(), idb=makeIdb();
  const original=JSON.stringify([{id:'original',name:'原牌组',cards:[],backImage:'idb:rescue'}]);
  storage.setItem(MAIN,original);idb.disk.set('rescue',PNG);
  const get=storage.getItem;
  storage.getItem=k=>{if(k===MAIN)throw new Error('暂不可读');return get(k);};
  const first=await boot(storage,idb);
  storage.getItem=get;
  first.data.importDeck(deck('只读时写入'));
  assert.equal((await first.data.flushPersist()).ok,false);
  assert.equal(storage.getItem(MAIN),original);
  assert.equal(idb.disk.get('rescue'),PNG);
  const backup=JSON.stringify([{id:'bak',name:'旧备份',cards:[]}]);
  storage.setItem(BAK,backup);storage.setItem(MAIN,original.slice(0,-1));
  const second=await boot(storage,idb);
  assert(second.data.findDeck('bak'));
  second.data.importDeck(deck('恢复后继续使用'));
  assert((await second.data.flushPersist()).ok);
  assert.equal(storage.getItem(BAK),backup);
  assert.equal(idb.disk.get('rescue'),PNG);
  const next=await boot(storage,idb);
  next.data.importDeck(deck('重启后'));
  await next.data.flushPersist();assert.equal(idb.disk.get('rescue'),PNG);
}

async function testFallbackRescue() {
  const storage=makeStorage();
  const {data}=await boot(storage);
  const d=data.importDeck(deck('兜底恢复'));
  await data.flushPersist();
  const marker=assertStoredImage(storage,null,d.id,PNG,'ls');
  storage.removeItem(FALLBACK+marker.slice(3));
  assert.equal((await boot(storage)).data.findDeck(d.id).cards[0].image,PNG);
  storage.removeItem(MAIN);
  assert.equal((await boot(storage)).data.findDeck(d.id).cards[0].image,PNG);
}

const cases = [
  ['牌组圆角：旧全局键、内置、新建、概览、克隆与冷启动', testCardRadius],
  ['商店圆角：安装、旧指纹迁移、原地更新和本机修改保护', testStoreRadius],
  ['主记录读失败只读、损坏后保护残档引用',testRescueGc],
  ['兜底图缺失或主记录丢失时恢复备份',testFallbackRescue],
  ['三种材质跨存储 JSON 和 ZIP 逐字段往返', testPortableDeck],
  ['缺图 ZIP 不写入', testIncompleteZip],
  ...['JSON','ZIP'].map(format => [format + ' 材质导入、旧包追加与整库恢复', () => testMaterialImport(format)]),
  ['IDB 请求成功不等于事务提交（写入及删除）', testTransactions],
  ['写图期间隔离主记录与备份快照，缺图逐字段恢复', testSnapshot],
  ['纸边清理、旧装饰迁移、浅概览及复制/JSON/ZIP 往返', testPaper],
  ['大牌组的兜底备份超过 4MB 只跳过，不算写盘失败', testBackupSizeSkip],
  ...['idb', 'ls'].flatMap(backend => [
    [`${backend}：仅清理无主图片，保留牌背、牌面和高清图`, () => testGcReferences(backend)],
    [`${backend}：删除后同会话重导相同图片并重开`, () => testReimport(backend)],
    [`${backend}：主元数据写失败，GC 保留旧引用`, () => testFailedMetaGc(backend)]
  ]),
  ...['idb', 'ls'].map(backend => [`${backend}：牌组说明随导入导出与重开保留`, () => testManual(backend)]),
  ...[['new', '单组新建'], ['append', '单组追加'], ['multi', '多组导入']].flatMap(([route, title]) =>
    [['success', '成功'], ['meta', '主元数据写失败'], ['image', '图片写失败']].map(([outcome, label]) =>
      [`${title}：等待落盘，${label}`, () => testImport(route, outcome)]))
];

(async function main() {
  let failed = 0;
  for (const [name, run] of cases) {
    let timer;
    try {
      await Promise.race([run(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('用例等待超时')), 5000);
      })]);
      console.log('通过：' + name);
    } catch (error) {
      failed++;
      console.error('失败：' + name + '\n' + (error.stack || error));
    } finally {
      clearTimeout(timer);
    }
  }
  console.log(`通过 ${cases.length - failed}/${cases.length}`);
  if (failed) process.exitCode = 1;
})();
