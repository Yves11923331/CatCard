#!/usr/bin/env node
/* 猫卡 · 牌组商店走查（jsdom + 真实 ZIP）
 * 用法：node app/test/走查-牌组商店.js
 * 覆盖：SHA-256、清单/包校验、展开卡片、版权显示、下载安装、校验失败拒绝、路径穿越拒绝、HTML 转义。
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
    const files = ['js/shop.js'];
    w.MoKa = { data: { listDecks: () => [] }, ui: { esc: s => String(s) } };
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
    catch (e) { bad3 = /20 MB/.test(e.message); }
    ok(bad3, '超过 20 MB 的牌组包被拒绝');
  }

  console.log('== 2. 牌库页可展开卡片、下载安装与错误路径');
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
  const D = w.MoKa.data, S = w.MoKa.shop, L = w.MoKa.library;
  L.init();

  // 真实 ZIP：2 张牌 + 1 张图 + 牌背图
  const deck = {
    name: '商店测试牌组', backImage: PNG, backTemplate: null, backColor: '#8a7a3a',
    useRev: false, hiRes: false, backEdge: true, faceEdge: true,
    cards: [
      { name: '测试一', keyword: '关键词', meaning: '牌义一', color: 0, image: PNG },
      { name: '测试二', keyword: '', meaning: '', color: 1, image: null }
    ]
  };
  async function makePack(opts) {
    opts = opts || {};
    const z = new JSZip();
    const manifest = {
      app: 'moka', kind: 'moka-deck-v1', ver: 2, exportedAt: '2026-12-16T00:00:00.000Z',
      images: { 'images/0.png': 'image/png' },
      deck: {
        name: opts.name || deck.name,
        backImagePath: opts.badPath ? '../evil.png' : 'images/0.png',
        backTemplate: null, backColor: '#8a7a3a', useRev: false, hiRes: false,
        backEdge: true, faceEdge: true,
        cards: [
          { name: '测试一', keyword: '关键词', meaning: '牌义一', color: 0, imagePath: 'images/0.png' },
          { name: '测试二', keyword: '', meaning: '', color: 1, imagePath: null }
        ]
      }
    };
    z.file('manifest.json', JSON.stringify(manifest));
    z.file('images/0.png', PNG.split(',')[1], { base64: true });
    return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  const goodBytes = await makePack();
  const badPathBytes = await makePack({ badPath: true });
  const hashOf = function (u8) { return S._sha256Hex(u8); };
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
  responses[baseUrl + 'covers/test.png'] = new Uint8Array([0]);
  w.fetch = async function (url) {
    const b = responses[String(url)];
    if (!b) return { ok: false, status: 404 };
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  };

  ok(!!w.document.querySelector('#btn-shop'), '牌库页顶部出现「商店」入口按钮');
  ok(!w.document.querySelector('#shop-layer.is-on') && !w.document.querySelector('.shop-deck'), '未打开时不渲染商店列表（不追加在牌组后面）');
  w.document.querySelector('#btn-shop').click();
  await waitFor(() => w.document.querySelectorAll('.shop-deck').length === 1, '商店清单渲染');
  ok(S._state.open === true, '点击商店按钮打开弹窗');
  ok(w.document.querySelector('#shop-layer.is-on .shop-sheet[role="dialog"]'), '商店是独立 modal 弹窗');
  ok(w.document.body.classList.contains('shop-open'), '弹窗打开时锁定背景滚动');
  ok(w.document.querySelector('.shop-deck-name').textContent === '商店测试牌组', '显示牌组名');
  ok(!w.document.querySelector('.shop-deck-detail'), '牌组卡片初始不展开详情');
  ok(w.__pwned !== 1, '未执行商店内容里的脚本');

  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  const detail = w.document.querySelector('.shop-deck-detail');
  ok(!!detail, '牌组卡片可展开详情');
  ok(detail.textContent.indexOf('版权与来源') >= 0 && detail.textContent.indexOf('测试许可') >= 0 && detail.textContent.indexOf('测试归属') >= 0, '详情显示作者/许可/版权说明');
  ok(!detail.querySelector('b') && !detail.querySelector('script'), '商店文本经过转义');
  ok(detail.querySelector('.shop-install'), '展开后有安装按钮');

  const before = D.listDecks().length;
  detail.querySelector('.shop-install').click();
  await waitFor(() => S._state.busy === null && S._state.errors.testdeck === '' &&
    D.listDecks().some(d => d.name === '商店测试牌组'), '下载校验并安装');
  const made = D.listDecks().filter(d => d.name === '商店测试牌组')[0];
  ok(!!made, '安装后出现在我的牌组里');
  ok(made.cards.length === 2, '安装后的卡数正确');
  ok(made.cards[0].image.indexOf('data:image/png') === 0, '牌面图还原为 dataURL');
  ok(made.backImage && made.backImage.indexOf('data:image/png') === 0, '牌背图还原');
  ok(D.listDecks().length === before + 1, '只新增一副牌组，不改已有牌组');
  await waitFor(() => w.document.querySelector('.shop-deck'), '安装后列表重绘');
  ok(w.document.querySelector('.shop-badge') && /已安装/.test(w.document.querySelector('.shop-badge').textContent), '已安装的牌组在卡片上显示「已安装」标记');
  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  ok(/再次安装/.test(w.document.querySelector('.shop-install').textContent), '已安装的牌组显示另存副本');

  console.log('== 3. 损坏包、路径穿越和拒绝不改数据');
  const count0 = D.listDecks().length;
  const badEntry = Object.assign({}, catalog.decks[0], { id: 'badhash', sha256: '0'.repeat(64) });
  await S._install(badEntry);
  ok(/校验失败/.test(S._state.errors.badhash || ''), 'SHA-256 不匹配时拒绝');
  ok(D.listDecks().length === count0, '校验失败不新增牌组');

  const badManifestBytes = await makePack({ badPath: true });
  const badEntry2 = Object.assign({}, catalog.decks[0], {
    id: 'badpath', sha256: hashOf(badManifestBytes), size: badManifestBytes.length
  });
  responses[baseUrl + 'packs/testdeck/1.0.0.zip'] = badManifestBytes;
  await S._install(badEntry2);
  ok(/图片路径/.test(S._state.errors.badpath || ''), '路径穿越的牌组包被拒绝');
  ok(D.listDecks().length === count0, '路径穿越包不新增牌组');

  console.log('== 4. 返回键先收起商店卡片');
  ok(L.back() === true, '商店弹窗打开时返回键先被拦截');
  ok(S._state.open === true && S._state.expanded === null, '先收起展开的牌组详情，弹窗仍打开');
  ok(L.back() === true, '再按一次关闭整个商店弹窗');
  ok(S._state.open === false && !w.document.querySelector('#shop-layer.is-on'), '返回键关闭商店弹窗');
  ok(!w.document.body.classList.contains('shop-open'), '关闭后释放背景滚动锁');
  ok(L.back() === false, '关闭后再返回交给上层');

  console.log('== 5. Android 原生桥回传协议（Base64 通道）');
  S._reset();
  responses[baseUrl + 'packs/testdeck/1.0.0.zip'] = goodBytes;
  w.CatCard = {
    shopFetch: function (id, url) {
      const b = responses[String(url)];
      setImmediate(function () {
        if (b) w.__catcardShopRecv(id, '1', Buffer.from(b).toString('base64'), '');
        else w.__catcardShopRecv(id, '0', '', '网络错误 404');
      });
    }
  };
  L.renderHome();
  w.document.querySelector('#btn-shop').click();
  await waitFor(() => S._state.catalog && w.document.querySelectorAll('.shop-deck').length === 1, '原生桥加载清单');
  ok(S._state.catalog.decks[0].name === '商店测试牌组', '原生桥 Base64 编码/解码还原清单');
  const nativeBefore = D.listDecks().length;
  w.document.querySelector('[data-shop-toggle="testdeck"]').click();
  await tick();
  w.document.querySelector('.shop-install').click();
  await waitFor(() => S._state.busy === null && S._state.errors.testdeck === '' && D.listDecks().length === nativeBefore + 1, '原生桥下载安装');
  ok(D.listDecks().filter(d => d.name.indexOf('商店测试牌组') === 0).length === 2, '原生桥安装走同一导入流程（撞名自动加序号）');
  w.document.querySelector('[data-shop-close]').click();
  await tick();
  ok(!w.document.querySelector('#shop-layer.is-on'), '关闭按钮可关闭商店弹窗');

  console.log('\n----------------------------------------');
  if (fail) {
    console.log('失败 ' + fail + ' 条 / 通过 ' + pass + ' 条');
    fails.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('全部通过 ✔  ' + pass + ' 条');
})().catch(e => { console.error(e); process.exit(1); });
