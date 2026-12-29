#!/usr/bin/env node
/* 猫卡 · 牌组商店走查（jsdom + 真实 ZIP）
 * 用法：node app/test/走查-牌组商店.js
 * 覆盖：抽屉入口（商店在周易下面）、独立场景（非弹窗）、SHA-256、清单/包校验、
 * 展开卡片、版权显示、下载安装、牌组更新（原地/另存副本/旧版）、校验失败拒绝、路径穿越拒绝、HTML 转义。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
let JSDOM;
try { ({ JSDOM } = require('jsdom')); }
catch (e) { ({ JSDOM } = require('/root/dsh-dom/node_modules/jsdom')); }
const JSZip = require(path.join(__dirname, '..', 'www', 'js', 'jszip.min.js'));

const ROOT = path.join(__dirname, '..', 'www');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xuoAAAAASUVORK5CYII=';
let pass = 0, fail = 0; const fails = [];
function ok(cond, msg) { if (cond) pass++; else { fail++; fails.push(msg); } }
const tick = () => new Promise(r => setImmediate(r));
async function waitFor(fn, msg) {
  for (let i = 0; i < 300; i++) { if (fn()) return; await tick(); }
  throw new Error('等待超时：' + msg);
}
function stripScripts(html) { return html.replace(/<script[\s\S]*?<\/script>/g, ''); }

(async function () {
  console.log('== 1. SHA-256 与校验纯函数');
  {
    const dom = new JSDOM(stripScripts(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), { url: 'http://localhost/', runScripts: 'dangerously' });
    const w = dom.window;
    w.MoKa = { data: {}, ui: { esc: s => String(s) } };
    w.eval(fs.readFileSync(path.join(ROOT, 'js/shop.js'), 'utf8'));
    const S = w.MoKa.shop;
    const enc = new TextEncoder();
    for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), '猫卡'.repeat(100)]) {
      const want = crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
      ok(S._sha256Hex(enc.encode(s)) === want, 'SHA-256("' + s.slice(0, 8) + '…") 正确');
    }
    let bad = false;
    try { S._validManifest({ app: 'moka', kind: 'moka-deck-v1', ver: 2, deck: { name: 'x', cards: [{ imagePath: '../evil.png' }] } }); }
    catch (e) { bad = /图片路径/.test(e.message); }
    ok(bad, '拒绝路径穿越的图片引用');
    let bad2 = false;
    try { S._validCatalog({ format: 1, decks: [{ id: 'x', name: 'x', pack: 'p.zip', sha256: 'abc', size: 1, tags: [] }] }); }
    catch (e) { bad2 = /SHA-256/.test(e.message); }
    ok(bad2, '清单里的 SHA-256 格式错误被拒绝');
    let bad3 = false;
    try { S._validCatalog({ format: 1, decks: [{ id: 'x', name: 'x', pack: 'p.zip', sha256: 'a'.repeat(64), size: 999999999, tags: [] }] }); }
    catch (e) { bad3 = /40 MB/.test(e.message); }
    ok(bad3, '超过 40 MB 的牌组包被拒绝');
    const entry = { id: 'x', name: 'x', pack: 'p.zip', sha256: 'a'.repeat(64), size: 10, cardCount: 1 };
    let duplicate = false;
    try { S._validCatalog({ format: 1, decks: [entry, entry] }); }
    catch (e) { duplicate = /重复/.test(e.message); }
    ok(duplicate, '清单不允许同一来源出现两次');
    dom.window.close();
  }

  console.log('== 1b. 原图入口按牌面自检（不再依赖新整包白名单）');
  {
    const dom = new JSDOM(stripScripts(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), { url: 'http://localhost/', runScripts: 'dangerously' });
    const w = dom.window;
    w.MoKa = {
      data: { imgHash: s => s === 'preview-a' ? 'h1' : 'zz' },
      originalsV1: { decks: { lc: { sha256: 'base', parts: [0] } }, parts: [{ sha256: 'p0', size: 1, images: [{ preview: 'h1' }] }] }
    };
    w.eval(fs.readFileSync(path.join(ROOT, 'js/shop-media.js'), 'utf8'));
    const SM = w.MoKa.shopMedia;
    const entry = { id: 'lc', sha256: 'new-not-whitelisted' };
    ok(SM.parts({ id: 'lc', sha256: 'base' })?.length === 1, '基准包不装牌组也显示原图入口');
    ok(SM.parts(entry) === null, '未知整包且未装牌组时不显示原图入口');
    ok(SM.parts(entry, { cards: [{ image: 'preview-a' }] })?.length === 1, '已装牌组的牌面命中内置索引，就显示原图入口（无需新白名单）');
    ok(SM.parts(entry, { cards: [{ image: 'preview-b' }] }) === null, '牌面不命中内置索引时仍不显示原图入口');
    dom.window.close();
  }

  console.log('== 1c. 原图卸载：删自己用到的分片，共用图片保留');
  {
    const dom = new JSDOM(stripScripts(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), { url: 'http://localhost/', runScripts: 'dangerously' });
    const w = dom.window;
    const partsMap = new Map([['p0', 1], ['p1', 1]]);
    const imagesMap = new Map([['h1', 1], ['h2', 1], ['h3', 1]]);
    const store = map => ({
      getAllKeys() { const r = {}; setImmediate(() => { r.result = [...map.keys()]; r.onsuccess && r.onsuccess({ target: r }); }); return r; },
      delete(k) { map.delete(k); }
    });
    w.indexedDB = { open() {
      const r = {};
      setImmediate(() => {
        r.result = {
          transaction() {
            const tx = { error: null, objectStore(name) { return store(name === 'parts' ? partsMap : imagesMap); } };
            setImmediate(() => tx.oncomplete && tx.oncomplete());
            return tx;
          },
          close() {}
        };
        r.onsuccess && r.onsuccess({ target: r });
      });
      return r;
    } };
    w.MoKa = {
      data: { imgHash: s => s },
      originalsV1: {
        decks: { lc: { sha256: 'base', parts: [0, 1] }, lc3: { sha256: 'b3', parts: [0] } },
        parts: [
          { sha256: 'p0', size: 100, images: [{ preview: 'h1' }, { preview: 'h2' }] },
          { sha256: 'p1', size: 200, images: [{ preview: 'h2' }, { preview: 'h3' }] }
        ]
      }
    };
    w.eval(fs.readFileSync(path.join(ROOT, 'js/shop-media.js'), 'utf8'));
    const SM = w.MoKa.shopMedia;
    await SM.loaded;
    ok(SM.usage({ id: 'lc' }).done === 2 && SM.usage({ id: 'lc' }).bytes === 300, '已缓存原图按分片统计用量');
    ok(SM.parts({ id: 'lc', sha256: 'base' }).length === 0, '全部缓存时没有待下载分片');
    const r = await SM.uninstall({ id: 'lc3' });
    ok(r.removed === 1 && r.freed === 100, '卸载只删除这副牌用到的分片并统计释放量');
    ok(!partsMap.has('p0') && partsMap.has('p1'), '共用分片表中只删除被卸载的分片');
    ok(!imagesMap.has('h1') && imagesMap.has('h2') && imagesMap.has('h3'), '独占原图删除，仍被其他分片共用的图片保留');
    ok(SM.usage({ id: 'lc3' }).done === 0 && SM.parts({ id: 'lc3', sha256: 'b3' }).length === 1, '卸载后回到可重新下载状态');
    ok(SM.usage({ id: 'lc' }).done === 1, '合集只少了被卸载的共用分片');
    dom.window.close();
  }

  console.log('== 2. 抽屉入口、独立商店场景、下载安装与错误路径');
  const html = stripScripts(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
  const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'dangerously' });
  const w = dom.window;
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  const FILES = ['js/idb.js', 'js/builtin-decks.js', 'js/random.js', 'js/data.js', 'js/ui.js',
    'js/jszip.min.js', 'js/io.js', 'js/shop.js', 'js/scenes/library.js'];
  for (const f of FILES) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  /* jsdom 里 JSZip 的异步任务调度不会自己醒来：测试改用 Node 的同一份 JSZip 实现
     （真实 WebView/浏览器走页面里的 JSZip）。 */
  w.JSZip = { loadAsync: (u8) => JSZip.loadAsync(Buffer.from(u8)) };
  /* 这一套只测商店；app.js 启动时会初始化所有场景模块，这里用最小桩顶住宿主，
     好让「抽屉 → gotoScene('shop') → 独立场景」这条真路径能跑起来。 */
  w.MoKa.table = { init() {}, openTable() {}, hideMeaning() {}, hideCover() {}, syncPiles() {} };
  w.MoKa.editor = { init() {}, leave() {}, open() {}, back() {}, resume() {} };
  w.eval(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'));
  const D = w.MoKa.data, S = w.MoKa.shop;
  await waitFor(() => w.MoKa.app && w.document.querySelector('#lib-home #btn-new-deck'), 'app 初始化');

  // 真实 ZIP：2 张牌 + 1 张图 + 牌背图
  async function makePack(opts) {
    opts = opts || {};
    const z = new JSZip();
    const manifest = {
      app: 'moka', kind: 'moka-deck-v1', ver: 2, exportedAt: '2026-12-16T00:00:00.000Z',
      images: { 'images/0.png': 'image/png' },
      deck: {
        name: opts.name || '商店测试牌组',
        backImagePath: opts.badPath ? '../evil.png' : 'images/0.png',
        backTemplate: null, backColor: '#8a7a3a', useRev: false, hiRes: false,
        backEdge: true, faceEdge: true,
        cards: [
          { name: '测试一', keyword: '关键词', meaning: opts.meaning || '牌义一', color: 0, imagePath: 'images/0.png' },
          { name: '测试二', keyword: '', meaning: '', color: 1, imagePath: null }
        ]
      }
    };
    z.file('manifest.json', JSON.stringify(manifest));
    if (!opts.missing) z.file('images/0.png', PNG.split(',')[1], { base64: true });
    return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  const goodBytes = await makePack();
  const hashOf = u8 => crypto.createHash('sha256').update(u8).digest('hex');
  const baseUrl = 'https://yves11923331.github.io/CatCard-Store/';
  const catalog = {
    format: 1, updatedAt: '2026-12-16', store: '猫卡牌组商店',
    decks: [{
      id: 'testdeck', name: '商店测试牌组', version: '1.0.0', author: '猫卡',
      summary: '测试牌组 <b>不能注入</b>', tags: ['测试', '<i>x</i>'],
      cardCount: 2, size: goodBytes.length, sha256: hashOf(goodBytes),
      cover: 'covers/test.png', pack: 'packs/testdeck/1.0.0.zip', minAppVersion: '3.0.5',
      license: '测试许可', attribution: '测试归属 <script>window.__pwned=1</script>'
    }]
  };
  const catalogBytes = new TextEncoder().encode(JSON.stringify(catalog));
  const responses = {};
  responses[baseUrl + 'catalog.json'] = catalogBytes;
  responses[baseUrl + 'packs/testdeck/1.0.0.zip'] = goodBytes;
  function activateCatalog(version, bytes, extraDecks) {
    const c = JSON.parse(JSON.stringify(catalog));
    c.decks[0].version = version;
    c.decks[0].pack = 'packs/testdeck/' + version + '.zip';
    c.decks[0].size = bytes.length;
    c.decks[0].sha256 = hashOf(bytes);
    c.decks = c.decks.concat(extraDecks || []);
    responses[baseUrl + 'catalog.json'] = new TextEncoder().encode(JSON.stringify(c));
    responses[baseUrl + c.decks[0].pack] = bytes;
    return c;
  }
  w.fetch = async function (url) {
    const b = responses[String(url)];
    if (!b) return { ok: false, status: 404 };
    if (url.endsWith('.zip')) {
      const half = Math.floor(b.length / 2);
      let read = 0;
      return { ok: true, body: { getReader: () => ({
        async read() {
          if (read++ === 0) return { value: b.subarray(0, half) };
          if (read === 2) {
            const bar = w.document.querySelector('.shop-status progress');
            ok(bar && bar.value === Math.floor(100 * half / b.length), '网页流式下载按实际字节数更新进度');
            return { value: b.subarray(half) };
          }
          return { done: true };
        }, releaseLock() {}
      }) } };
    }
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  };
  function openShop() {
    w.document.querySelector('.drawer-item[data-goto="shop"]').click();
  }

  const drawerItems = Array.from(w.document.querySelectorAll('#drawer .drawer-item[data-goto]'));
  const shopIndex = drawerItems.findIndex(b => b.dataset.goto === 'shop');
  const zhouyiIndex = drawerItems.findIndex(b => b.dataset.goto === 'zhouyi');
  ok(shopIndex >= 0 && shopIndex === zhouyiIndex + 1, '抽屉里「商店」入口紧跟在「周易」下面');
  ok(shopIndex >= 0 && /商店/.test(drawerItems[shopIndex].textContent), '抽屉里的入口是「商店」');
  ok(!w.document.querySelector('#btn-shop') && !w.document.querySelector('.lib-shop-btn'), '牌库页顶部旧的「商店」按钮已撤掉');
  ok(!!w.document.querySelector('#scene-shop.scene[data-scene="shop"] #shop-page'), '商店有独立场景（scene-shop）和页面容器');
  ok(!w.document.querySelector('#shop-layer') && !w.document.querySelector('.shop-sheet[role="dialog"]'), '商店不再是弹窗（没有 shop-layer / dialog）');
  ok(!w.document.querySelector('.shop-deck') && !w.document.querySelector('#scene-shop.is-active'), '未进入时不渲染商店清单、场景未激活');
  openShop();
  await waitFor(() => w.document.querySelectorAll('.shop-deck').length === 1, '商店清单渲染');
  ok(S._state.open === true, '点抽屉的「商店」入口打开商店');
  ok(w.document.querySelector('#scene-shop.is-active'), '商店场景 scene-shop 被激活');
  ok(!w.document.querySelector('#scene-table.is-active') && !w.document.querySelector('.shop-sheet'), '占卜桌隐藏，商店是独立页面而不是弹窗');
  ok(!w.document.body.classList.contains('shop-open'), '不再给 body 加弹窗滚动锁');
  ok(w.document.getElementById('tabbar').style.display === 'none', '商店场景不显示通用底栏');
  ok(w.document.querySelector('#scene-shop .lib-head .lib-title').textContent.indexOf('牌组商店') >= 0, '独立界面有页面标题');
  ok(!!w.document.querySelector('#scene-shop [data-shop-back]'), '独立界面左上角有返回键');
  ok(w.document.querySelector('.shop-deck-name').textContent === '商店测试牌组', '显示牌组名');
  ok(!w.document.querySelector('.shop-deck-detail'), '牌组卡片初始不展开详情');
  ok(w.__pwned !== 1, '未执行商店内容里的脚本');

  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  const detail = w.document.querySelector('.shop-deck-detail');
  ok(!!detail, '牌组卡片可展开详情');
  ok(detail.textContent.indexOf('版权与来源') >= 0 && detail.textContent.indexOf('测试许可') >= 0 && detail.textContent.indexOf('测试归属') >= 0, '详情显示作者/许可/版权说明');
  ok(!detail.querySelector('b') && !detail.querySelector('script'), '商店文本经过转义');
  ok(detail.querySelector('.shop-desc-h') && detail.querySelectorAll('.shop-rights dd').length === 3, '简介、作者、许可、署名分区显示');
  ok(/免费/.test(detail.querySelector('.shop-install').textContent), '初次安装按钮明确免费');
  ok(detail.querySelector('.shop-install'), '展开后有安装按钮');

  const before = D.listDecks().length;
  let changes = 0;
  D.subscribe(() => changes++);
  detail.querySelector('.shop-install').click();
  ok(w.document.querySelector('.shop-refresh').disabled, '安装期间不允许刷新清单');
  await waitFor(() => S._state.busy === null && S._state.errors.testdeck === '' &&
    D.listDecks().some(d => d.name === '商店测试牌组'), '下载校验并安装');
  const made = D.listDecks().filter(d => d.name === '商店测试牌组')[0];
  ok(!!made, '安装后出现在我的牌组里');
  ok(made.cards.length === 2, '安装后的卡数正确');
  ok(made.cards[0].image.indexOf('data:image/png') === 0, '牌面图还原为 dataURL');
  ok(made.backImage && made.backImage.indexOf('data:image/png') === 0, '牌背图还原');
  ok(D.listDecks().length === before + 1, '只新增一副牌组，不改已有牌组');
  ok(changes === 1, '首次安装与记录来源合并为一次通知');
  ok(D.listDeckSummaries().every(d => !('cards' in d) && !('backImage' in d)), '商店索引不携带牌面或牌背');
  await waitFor(() => w.document.querySelector('.shop-deck'), '安装后列表重绘');
  ok(w.document.querySelector('.shop-badge') && /已安装/.test(w.document.querySelector('.shop-badge').textContent), '已安装的牌组在卡片上显示「已安装」标记');
  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  ok(/再次安装/.test(w.document.querySelector('.shop-install').textContent), '已安装的牌组显示另存副本');

  console.log('== 3. 损坏包、路径穿越和拒绝不改数据');
  const count0 = D.listDecks().length;
  async function tryPack(bytes, hash) {
    const c = activateCatalog('1.0.1', bytes);
    if (hash) {
      c.decks[0].sha256 = hash;
      responses[baseUrl + 'catalog.json'] = new TextEncoder().encode(JSON.stringify(c));
    }
    w.document.querySelector('.shop-refresh').click();
    ok(w.document.querySelector('.shop-install').disabled, '刷新期间禁止使用过期条目');
    await waitFor(() => !S._state.loading, '刷新损坏包清单');
    w.document.querySelector('.shop-install').click();
    await waitFor(() => !S._state.busy, '损坏包结束');
    return S._state.errors.testdeck || '';
  }
  ok(/校验失败/.test(await tryPack(goodBytes, '0'.repeat(64))), 'SHA-256 不匹配时拒绝');
  ok(D.listDecks().length === count0, '校验失败不新增牌组');

  ok(/图片路径/.test(await tryPack(await makePack({ badPath: true }))), '路径穿越的牌组包被拒绝');
  ok(D.listDecks().length === count0, '路径穿越包不新增牌组');
  ok(/图片缺失/.test(await tryPack(await makePack({ missing: true }))), '校验正确但缺图的包也应拒绝');
  ok(D.findDeck(made.id).storeVersion === '1.0.0' && D.findDeck(made.id).backImage === PNG, '缺图包不覆盖本地图片和版本');

  console.log('== 4. 系统返回键：先收起商店卡片，再离开商店场景');
  ok(w.MoKa.app.back() === true, '商店场景里返回键先被场景自己消化');
  ok(S._state.open === true && S._state.expanded === null, '先收起展开的牌组详情，仍在商店');
  ok(w.document.querySelector('#scene-shop.is-active'), '收起详情后商店场景仍激活');
  ok(w.MoKa.app.back() === true, '再按一次离开商店');
  ok(S._state.open === false && !w.document.querySelector('#scene-shop.is-active'), '返回键离开商店场景');
  ok(w.document.querySelector('#scene-table.is-active'), '离开商店后回到占卜桌');
  ok(w.document.getElementById('tabbar').style.display === '', '离开商店后通用底栏恢复');
  ok(!w.document.querySelector('#scene-shop .shop-deck'), '离开时清掉商店页面内容');

  console.log('== 5. Android 原生桥回传协议（Base64 通道）');
  S._reset();
  activateCatalog('1.0.0', goodBytes);
  w.CatCard = {
    shopFetch: function (id, url) {
      const b = responses[String(url)];
      setImmediate(function () {
        if (b && url.endsWith('.zip')) {
          const n = Math.floor(b.length / 3);
          const bar = w.document.querySelector('.shop-status progress');
          w.__catcardShopProgress(id, n);
          ok(bar && bar.value === Math.floor(100 * n / b.length), '原生桥局部更新进度条，不重绘列表');
          w.__catcardShopProgress('stale', b.length);
          ok(bar && bar.value !== 100, '忽略其他请求的进度');
        }
        if (b) w.__catcardShopRecv(id, '1', Buffer.from(b).toString('base64'), '');
        else w.__catcardShopRecv(id, '0', '', '网络错误 404');
      });
    }
  };
  openShop();
  await waitFor(() => S._state.catalog && w.document.querySelectorAll('.shop-deck').length === 1, '原生桥加载清单');
  ok(S._state.catalog.decks[0].name === '商店测试牌组', '原生桥 Base64 编码/解码还原清单');
  const nativeBefore = D.listDecks().length;
  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  w.document.querySelector('.shop-install').click();
  await waitFor(() => S._state.busy === null && S._state.errors.testdeck === '' && D.listDecks().length === nativeBefore + 1, '原生桥下载安装');
  ok(D.listDecks().filter(d => d.name.indexOf('商店测试牌组') === 0).length === 2, '原生桥安装走同一导入流程（撞名自动加序号）');
  w.document.querySelector('#scene-shop [data-shop-back]').click();
  await tick();
  ok(!w.document.querySelector('#scene-shop.is-active') && w.document.querySelector('#scene-table.is-active'),
    '页面返回键可回到占卜桌');

  console.log('== 6. 牌组更新：未改动原地更新');
  const installed1 = D.listDecks().filter(d => d.storeId === 'testdeck')[0];
  ok(!!installed1, '安装后的牌组记录了商店来源 storeId');
  ok(installed1.storeVersion === '1.0.0', '安装后记录了商店版本 v1.0.0');
  ok(!!installed1.storeHash && installed1.storeHash === S._deckFingerprint(installed1), '安装后记录了整副内容指纹');
  {
    const id = installed1.id;
    const count0 = D.listDecks().length;
    const pack11 = await makePack({ meaning: '新版牌义 1.1' });
    activateCatalog('1.1.0', pack11);
    S._reset();
    openShop();
    await waitFor(() => S._state.catalog && S._state.catalog.decks[0].version === '1.1.0' &&
      w.document.querySelector('[data-store-id="testdeck"]'), '载入 v1.1.0 清单');
    w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    await tick();
    const option = key => w.document.querySelector('[data-shop-option="'+key+'"]');
    ok(option('table').getAttribute('aria-checked') === 'true' && option('rev').getAttribute('aria-checked') === 'false', '上桌与正逆位初始取自牌库');
    option('table').click(); option('rev').click();
    ok(!D.isOnTable(id) && D.findDeck(id).useRev, '快捷切换写回本机牌组');
    w.document.querySelector('[data-shop-filter="updates"]').click();
    ok(w.document.querySelectorAll('.shop-deck').length===1, '可更新只列出托管的旧版本');
    const head = w.document.querySelector('[data-shop-toggle="testdeck"]');
    ok(head.querySelector('.shop-deck-title .is-update')?.textContent === '可更新' &&
      !head.querySelector('.shop-deck-meta').textContent.includes('v1.0.0'), '可更新贴在标题旁，元信息不重复已装版本');
    ok(head.querySelector('.shop-versions span')?.textContent === 'v1.0.0' &&
      head.querySelector('.shop-version-new')?.textContent === 'v1.1.0', '版本行从本机版本指向新版');
    w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    ok(!S._state.installed.get('testdeck').modified, '只切换正逆位不触发另存副本');
    w.document.querySelector('[data-shop-filter="all"]').click();
    w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    ok(/更新至 v1\.1\.0/.test(w.document.querySelector('.shop-install').textContent), '未改动 + 有新版本：按钮是原地更新');
    ok(/原地更新/.test(w.document.querySelector('.shop-hint').textContent), '提示会原地更新且保留本机设置');
    w.document.querySelector('.shop-install').click();
    await waitFor(() => S._state.busy === null && D.findDeck(id).storeVersion === '1.1.0' &&
      w.document.querySelector('.shop-badge') && /已安装 v1\.1\.0/.test(w.document.querySelector('.shop-badge').textContent),
      '原地更新完成并刷新标记');
    ok(D.listDecks().length === count0, '原地更新不新增牌组');
    ok(!w.document.querySelector('.shop-versions, .shop-badge.is-update'), '更新后移除版本对比与标题提醒');
    const d1 = D.findDeck(id);
    ok(d1.useRev && !D.isOnTable(id), '原地更新保留正逆位与上桌开关');
    ok(!!d1 && d1.cards[0].meaning === '新版牌义 1.1', '牌组 id 不变，内容已换成新版');
    ok(D.listDecks().filter(x => x.storeId === 'testdeck').length === 1, '只保留一个商店管理来源');
    ok(d1.storeHash === S._deckFingerprint(d1), '更新后重新记录指纹');

    console.log('== 7. 本机改过的牌组：不覆盖，另存新版副本');
    D.updateCard(id, d1.cards[0].id, { meaning: '本机改过的牌义' });
    await D.flushPersist();
    const pack12 = await makePack({ meaning: '新版牌义 1.2' });
    activateCatalog('1.2.0', pack12);
    S._reset();
    openShop();
    await waitFor(() => S._state.catalog && S._state.catalog.decks[0].version === '1.2.0' &&
      w.document.querySelector('[data-store-id="testdeck"]'), '载入 v1.2.0 清单');
    w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    await tick();
    ok(/安装新版（另存副本）/.test(w.document.querySelector('.shop-install').textContent), '本机改过 + 有新版本：另存副本');
    ok(w.document.querySelector('.shop-deck-title .is-update')?.textContent === '已修改 · 可更新', '标题提醒保留本机修改状态');
    ok(/不会覆盖/.test(w.document.querySelector('.shop-hint').textContent), '提示不会覆盖本机修改');
    const countBefore = D.listDecks().length;
    w.document.querySelector('.shop-install').click();
    await waitFor(() => S._state.busy === null && !D.findDeck(id).storeId &&
      D.listDecks().some(x => x.storeId === 'testdeck' && x.storeVersion === '1.2.0'), '修改后安装新版副本');
    ok(D.listDecks().length === countBefore + 1, '另存副本新增一副牌组');
    const old = D.findDeck(id);
    ok(old.cards[0].meaning === '本机改过的牌义', '旧牌组保留本机修改的内容');
    ok(!old.storeId && !old.storeVersion && !old.storeHash, '旧牌组不再被商店远程托管');
    const managed = D.listDecks().filter(x => x.storeId === 'testdeck')[0];
    ok(managed.id !== id, '商店管理权转到新副本');
    ok(managed.cards[0].meaning === '新版牌义 1.2' && managed.storeVersion === '1.2.0', '新副本内容与版本正确');
    ok(D.listDecks().filter(x => x.storeId === 'testdeck').length === 1, '管理来源仍只有一个');

    console.log('== 8. 同版本再次安装：只另存，不抢管理权');
    const managedId = managed.id;
    S._reset();
    openShop();
    await waitFor(() => S._state.catalog && S._state.catalog.decks[0].version === '1.2.0' &&
      w.document.querySelector('[data-store-id="testdeck"]'), '再次载入 v1.2.0 清单');
    w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    await tick();
    ok(/再次安装（另存副本）/.test(w.document.querySelector('.shop-install').textContent), '已是最新版本时显示再次安装');
    const beforeIds = new Set(D.listDecks().map(x => x.id));
    const before2 = D.listDecks().length;
    w.document.querySelector('.shop-install').click();
    await waitFor(() => S._state.busy === null && D.listDecks().length === before2 + 1, '同版本安装完成');
    const copy = D.listDecks().filter(x => !beforeIds.has(x.id))[0];
    ok(!!copy && !copy.storeId && !copy.storeVersion, '同版本副本不带商店管理标记');
    ok(D.findDeck(managedId).storeId === 'testdeck', '原托管牌组继续由商店管理');

    console.log('== 9. 旧版（无来源记录）同名牌组：提示旧版，不自动接管');
    const legacy = D.createDeck('旧版牌组');
    await D.flushPersist();
    activateCatalog('1.2.0', pack12, [{
      id: 'legacydeck', name: '旧版牌组', version: '1.0.0', author: '猫卡',
      summary: '旧版安装', tags: ['测试'], cardCount: 2, size: pack12.length,
      sha256: hashOf(pack12), cover: 'covers/test.png', pack: 'packs/legacydeck/1.0.0.zip',
      license: '测试许可', attribution: ''
    }]);
    S._reset();
    openShop();
    await waitFor(() => S._state.catalog && w.document.querySelector('[data-store-id="legacydeck"]'), '载入旧版测试清单');
    const legacyCard = w.document.querySelector('[data-store-id="legacydeck"]');
    ok(/同名/.test(legacyCard.querySelector('.shop-badge').textContent), '同名牌组不误判为旧版安装');
    w.document.querySelector('[data-shop-toggle="legacydeck"]').click();
    await tick();
    ok(/不会自动替换/.test(w.document.querySelector('.shop-hint').textContent), '旧版牌组不会被商店自动覆盖');
    ok(/另存副本/.test(w.document.querySelector('.shop-install').textContent), '旧版牌组安装也走另存副本');
    ok(!legacyCard.querySelector('.shop-local') && !w.document.querySelector('.shop-local'), '同名自建牌组不显示商店管理入口');
    ok(!D.findDeck(legacy.id).storeId, '仅查看详情不会把旧版牌组自动纳入商店管理');

    console.log('== 10. 下载期间编辑、进度恢复与桥异常');
    const pack13 = await makePack({ meaning: '新版牌义 1.3' });
    activateCatalog('1.3.0', pack13);
    w.document.querySelector('.shop-refresh').click();
    await waitFor(() => !S._state.loading, '清单刷新至 1.3');
    const toggle = () => w.document.querySelector('[data-shop-toggle="testdeck"]').click();
    toggle();
    let rid;
    w.CatCard.shopFetch = id => { rid = id; };
    w.document.querySelector('.shop-install').click();
    w.__catcardShopProgress(rid, Math.ceil(pack13.length / 2));
    toggle();
    ok(w.document.querySelector('.shop-deck > .shop-status progress').value === 50, '收起详情仍可查看进度');
    toggle();
    ok(w.document.querySelector('.shop-deck-detail progress').value === 50, '重新展开保留真实进度');
    w.MoKa.app.gotoScene('library');
    D.updateCard(managedId, managed.cards[0].id, { meaning: '下载时修改' });
    w.__catcardShopRecv(rid, '1', Buffer.from(pack13).toString('base64'), '');
    await waitFor(() => !S._state.busy, '下载完成后重新核对牌组');
    ok(D.findDeck(managedId).cards[0].meaning === '下载时修改' && D.findDeck(managedId).storeVersion === '1.2.0', '下载期间的修改不被覆盖');
    const previousRequest = rid;
    openShop();
    ok(rid !== previousRequest && S._state.syncing && !S._state.loading, '重返商店时保留现有清单并静默刷新');
    w.__catcardShopRecv(rid, '1', Buffer.from(responses[baseUrl+'catalog.json']).toString('base64'), '');
    await waitFor(() => !S._state.syncing, '重返商店静默刷新完成');
    ok(/另存副本/.test(w.document.querySelector('.shop-install').textContent), '冲突后可重新选择另存副本');
    w.document.querySelector('.shop-install').click();
    w.__catcardShopRecv(rid, '1', '!!!', '');
    await waitFor(() => !S._state.busy, '损坏的桥数据也会解除忙状态');
    ok(/解码失败/.test(S._state.errors.testdeck) && !w.document.querySelector('.shop-status'), '解码异常显示重试提示并清理进度');
    w.document.querySelector('.shop-refresh').click();
    w.__catcardShopRecv(rid, '0', '', '网络错误');
    await waitFor(() => !S._state.loading, '刷新失败');
    ok(w.document.querySelector('.shop-warn') && w.document.querySelector('.shop-install:not(:disabled)'), '刷新失败保留可用清单');
  }

  console.log('== 11. 并发下载：两副牌同时进行');
  {
    const packA = await makePack({ name: '并发一号' });
    const packB = await makePack({ name: '并发二号' });
    const entryA = { id:'conca', name:'并发一号', version:'1.0.0', author:'猫卡', summary:'a', tags:[], cardCount:2, size:packA.length, sha256:hashOf(packA), cover:'covers/a.png', pack:'packs/conca/1.0.0.zip', minAppVersion:'3.0.5' };
    const entryB = { id:'concb', name:'并发二号', version:'1.0.0', author:'猫卡', summary:'b', tags:[], cardCount:2, size:packB.length, sha256:hashOf(packB), cover:'covers/b.png', pack:'packs/concb/1.0.0.zip', minAppVersion:'3.0.5' };
    responses[baseUrl + entryA.pack] = packA;
    responses[baseUrl + entryB.pack] = packB;
    activateCatalog('1.3.0', goodBytes, [entryA, entryB]);
    w.CatCard.shopFetch = (id, url) => { const b = responses[url]; if (b) w.__catcardShopRecv(id, '1', Buffer.from(b).toString('base64'), ''); else w.__catcardShopRecv(id, '0', '', '404'); };
    w.document.querySelector('.shop-refresh').click();
    await waitFor(() => !S._state.loading && w.document.querySelector('[data-store-id="conca"]'), '清单含三副');
    const held = {};
    w.CatCard.shopFetch = (id, url) => { held[url] = id; };
    const openAndInstall = (id) => {
      const head = w.document.querySelector('[data-shop-toggle="' + id + '"]');
      head.click();
      const btn = w.document.querySelector('[data-store-id="' + id + '"] .shop-install');
      btn.click();
    };
    openAndInstall('conca');
    openAndInstall('concb');
    await waitFor(() => Object.keys(S._state.jobs).length === 2 && Object.keys(held).length === 2, '两副同时进入下载');
    ok(w.document.querySelectorAll('.shop-status').length === 2, '两副各有独立进度条');
    ok(!!S._state.jobs.conca && !!S._state.jobs.concb, 'state.jobs 里两个任务并存');
    const idA = held[baseUrl + entryA.pack], idB = held[baseUrl + entryB.pack];
    w.__catcardShopRecv(idA, '1', Buffer.from(packA).toString('base64'), '');
    await waitFor(() => !S._state.jobs.conca, 'A 完成');
    ok(!!S._state.jobs.concb, 'A 完成后 B 仍在下载');
    w.__catcardShopRecv(idB, '1', Buffer.from(packB).toString('base64'), '');
    await waitFor(() => S._state.busy === null, 'B 也完成');
    const names = D.listDecks().map(d => d.name);
    ok(names.indexOf('并发一号') >= 0 && names.indexOf('并发二号') >= 0, '两副都安装进牌库');
    ok(!S._state.errors.conca && !S._state.errors.concb, '两副都无错误');
  }

  console.log('== 12. 旧安装包 404：只恢复同一来源，重试一次，支持取消');
  {
    const bytes = await makePack({name:'恢复测试'});
    const entry = { ...catalog.decks[0], id:'recover', name:'恢复测试', version:'1.0.0',
      pack:'packs/recover/1.0.0.zip', size:bytes.length, sha256:hashOf(bytes) };
    let current = entry, calls = [], mode = 'ok', held;
    w.CatCard.shopFetch = (id,url) => {
      const path = url.slice(baseUrl.length).split('?')[0]; calls.push(path);
      const send = data => w.__catcardShopRecv(id,'1',Buffer.from(data).toString('base64'),'');
      if (path === 'catalog.json') {
        if (mode === 'hold') { held=id; return; }
        return send(JSON.stringify({format:1,decks:[current]}));
      }
      if (mode === 'ok' && path === 'packs/recover/2.0.0.zip') return send(bytes);
      w.__catcardShopRecv(id,'0','','网络错误 404');
    };
    w.document.querySelector('.shop-refresh').click();
    await waitFor(()=>!S._state.syncing, '载入旧地址');
    w.document.querySelector('[data-shop-toggle="recover"]').click();
    const install = () => w.document.querySelector('[data-shop-install="recover"]').click();
    const installed = () => D.listDeckSummaries().filter(d=>d.storeId==='recover');
    calls=[]; mode='hold'; install();
    await waitFor(()=>held, '等待 404 后清单');
    w.document.querySelector('[data-shop-cancel]').click();
    await waitFor(()=>!S._state.busy,'中断恢复');
    ok(!installed().length && !S._state.errors.recover && calls.length===2,'取消后不再重试或写入');
    calls=[]; mode='missing'; install();
    await waitFor(()=>!S._state.busy,'重复 404 结束');
    ok(calls.join(',')===[entry.pack,'catalog.json',entry.pack].join(',') && /仍不可用/.test(S._state.errors.recover),'连续 404 只重新取一次清单并重试一次');
    current={...entry,version:'2.0.0',pack:'packs/recover/2.0.0.zip'};
    calls=[]; mode='ok'; install();
    await waitFor(()=>!S._state.busy,'新地址安装完成');
    ok(calls.join(',')===[entry.pack,'catalog.json',current.pack].join(',') && installed().length===1 && installed()[0].storeVersion==='2.0.0','原生 404 仅按原 ID 取新版包并安装一次');
    w.document.querySelector('[data-shop-toggle="recover"]').click();
    calls=[]; mode='missing'; current={...current,id:'different'}; install();
    await waitFor(()=>!S._state.busy,'原 ID 下架');
    ok(calls.length===2 && /下架/.test(S._state.errors.recover) && installed().length===1,'同名异 ID 不替换，旧牌组保留');
  }

  console.log('\n----------------------------------------');
  if (fail) {
    console.log('失败 ' + fail + ' 条 / 通过 ' + pass + ' 条');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('全部通过 ✔  ' + pass + ' 条');
})().catch(e => { console.error(e); process.exit(1); });
