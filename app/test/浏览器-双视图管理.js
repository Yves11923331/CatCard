// 只用独立浏览器的临时牌组；拖动由 Chromium 发送真实触摸，不派发模拟 DOM 事件。
'use strict';
const { chromium } = require(process.env.CHROMIUM ? 'playwright-core' : 'playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM, args:['--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await browser.newPage({viewport:{width:360,height:800}, isMobile:true, hasTouch:true, reducedMotion:'reduce'});
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(8000);
    await p.addInitScript(() => {
      for (const key of ['pull','gestures']) localStorage.setItem(`moka.tut.${key}.v1`, '1');
    });
    await p.goto(pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname,'../www'), 'index.html')).href);
    await p.waitForSelector('#splash', {state:'hidden'});
    const id = await p.evaluate(() => {
      MoKa.app.gotoScene('library');
      const deck = MoKa.data.createDeck('双视图临时组');
      MoKa.library.goDeck(deck.id);
      return deck.id;
    });
    await p.tap('#lib-deck .deck-add');
    await p.waitForSelector('#lib-editor.is-active #ed-name');
    await p.tap('#ed-back');
    await p.waitForSelector('#lib-deck.is-active .deck-add');
    const originals = await p.evaluate(id => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      function image(width) {
        canvas.width = width; canvas.height = width*1.5;
        ctx.fillStyle = '#40817d'; ctx.fillRect(0,0,width,canvas.height);
        return canvas.toDataURL();
      }
      MoKa.data.appendCardsToDeck(id, [
        {name:'月光', image:image(24), imageHi:image(480)}, {name:'山', keyword:'远方'},
        {name:'海', meaning:'潮汐与风'}, {name:'林'}, {name:'桥'}
      ]);
      return MoKa.data.findDeck(id).cards;
    }, id);
    const tiles = p.locator('#lib-deck .deck-card:visible');
    const visible = () => tiles.evaluateAll(nodes => nodes.map(n => n.querySelector('.mg-open').getAttribute('aria-label')));
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints:point ? [point] : []});
    const center = el => el.evaluate(n => {
      const r = n.getBoundingClientRect();
      return {x:r.x+r.width/2, y:r.y+r.height/2};
    });
    async function drag(from, to, handle) {
      const target = handle ? '.mg-handle' : '.mg-open';
      const start = await center(tiles.nth(from).locator(target));
      const end = await center(tiles.nth(to).locator(target));
      await touch('touchStart', start);
      if (handle) await touch('touchMove', {...start, y:start.y+20});
      await p.waitForSelector('.deck-card.is-lift');
      await touch('touchMove', end);
      await touch('touchEnd');
      assert.equal(await p.locator('.deck-slot, .deck-card.is-lift').count(), 0);
      assert(await p.isVisible('#lib-deck.is-active'));
    }
    const switchView = () => p.tap('#btn-deck-view');
    await drag(0, 2, true);
    assert.deepEqual(await visible(), ['山','海','月光','林','桥']);
    await switchView();
    const rows = await tiles.evaluateAll(nodes => nodes.map(n => n.offsetTop));
    assert(rows[0] === rows[1] && rows[1] === rows[2] && rows[3] > rows[2], '宫格每行三张');
    await drag(0, 3, false);
    assert.deepEqual(await visible(), ['海','月光','林','山','桥']);

    const search = p.locator('#deck-search');
    await search.fill('月光');
    await switchView();
    assert.equal(await search.inputValue(), '月光');
    assert.deepEqual(await visible(), ['月光']);
    assert(!await p.isVisible('.mg-handle'));
    await p.tap('#btn-deck-select');
    assert(await p.isDisabled('#btn-deck-copy'));
    await tiles.locator('.mg-open').tap();
    await search.fill('远方');
    assert.deepEqual(await visible(), ['山']);
    await search.fill('潮汐');
    await switchView();
    assert.deepEqual(await visible(), ['海']);
    await tiles.locator('.mg-open').tap();
    assert.equal(await p.textContent('#btn-deck-copy'), '复制 (2)');
    await p.tap('#btn-deck-copy');
    assert.deepEqual(await visible(), ['海','海']);
    assert((await p.evaluate(() => MoKa.data.flushPersist())).ok);
    await p.reload();
    await p.waitForSelector('#splash', {state:'hidden'});
    const cards = await p.evaluate(async id => {
      await MoKa.data.ready();
      MoKa.app.gotoScene('library'); MoKa.library.goDeck(id);
      return MoKa.data.findDeck(id).cards;
    }, id);
    assert(await p.isVisible('.deck-grid:not(.mg-list)'));
    assert.deepEqual(await visible(), ['海','月光','林','山','桥','海','月光']);
    assert.deepEqual(cards.slice(0,5), [2,0,3,1,4].map(i => originals[i]));
    assert.equal(new Set(cards.map(c => c.id)).size, 7);
    for (const [i, source] of [[5,2],[6,0]]) {
      assert(cards[i].id);
      assert.deepEqual(cards[i], {...originals[source], id:cards[i].id}, '按牌序复制，保留图文和高清原图');
    }
    await tiles.last().locator('.fc-img img').evaluate(img => img.decode());
    assert.deepEqual(errors, []);
    console.log('管理双视图：空组添加、两种触摸排序、搜索切换、跨筛选复制与重启保图/偏好通过');
  } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode = 1;});
