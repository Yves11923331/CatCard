'use strict';
const { chromium } = require(process.env.CHROMIUM ? 'playwright-core' : 'playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const root = process.argv[2] || path.join(__dirname, '../www');
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM, args:['--disable-dev-shm-usage','--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport:{width:390,height:560}, hasTouch:true, reducedMotion:'no-preference' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      for (const key of ['pull','gestures']) localStorage.setItem(`moka.tut.${key}.v1`, '1');
    });
    await page.goto(pathToFileURL(path.resolve(root,'index.html')).href);
    await page.waitForSelector('#splash', {state:'hidden'});
    const decks = await page.evaluate(() => {
      const { data, app, library } = MoKa;
      for (let i=data.listDeckOverviews().length; i<8; i++) data.createDeck('滚动测试'+i);
      app.gotoScene('library'); library.goHome();
      const all = document.querySelector('#btn-check-all');
      if (all.textContent === '全选') all.click();
      all.click();
      window.boxes = [...document.querySelectorAll('#lib-home .deck-box')];
      return data.listDeckOverviews().map(({id,name}) => ({id,name}));
    });
    const ids = decks.map(d => d.id);
    const list = page.locator('#lib-home .lib-scroll');
    async function check(...picked) {
      const selected = picked.map(i => ids[i-1]);
      const state = await list.evaluate(el => {
        const buttons = [...el.querySelectorAll('[data-check]')];
        return { order:buttons.map(b => b.dataset.check), same:window.boxes.every(b => el.contains(b)),
          checked:buttons.filter(b => b.getAttribute('aria-checked')==='true').map(b => b.dataset.check),
          count:document.querySelector('#on-table-count').textContent };
      });
      assert.deepEqual(state, { order:[...selected,...ids.filter(id => !selected.includes(id))],
        same:true, checked:selected, count:`${picked.length}/${ids.length} 上桌` });
    }
    // 同一任务内连点和采样，避免慢机错过短动画，也不让 Playwright 自动滚动。
    const toggle = (...numbers) => page.evaluate(async numbers => {
      const list = document.querySelector('#lib-home');
      const top = list.scrollTop;
      for (const n of numbers) window.boxes[n-1].querySelector('[data-check]').click();
      const motions = window.boxes.flatMap(b => b.getAnimations()).filter(a =>
        a.effect.getKeyframes().some(k => k.transform?.includes('translateY')));
      await Promise.all(motions.map(a => a.finished));
      return { moving:motions.length>0, jump:list.scrollTop-top };
    }, numbers);
    await check();
    assert.deepEqual(await toggle(2), { moving:true, jump:0 });
    await check(2);
    assert(await page.locator('#lib-home').evaluate(el => { el.scrollTop=120; return el.scrollTop>0; }));
    assert.deepEqual(await toggle(4), { moving:true, jump:0 });
    await check(2,4);
    await toggle(2); await check(4);
    await toggle(4); await check();
    await list.evaluate(el=>el.closest('#lib-home').scrollTop=0);
    const first=list.locator('.deck-box').first();
    const hit=await first.locator('[data-check]').boundingBox(), box=await first.boundingBox();
    assert(hit.width>=48 && hit.height>=48 && hit.x+hit.width>=box.x+box.width-1);
    for(const [x,y] of [[box.x+box.width-5,box.y+6],[hit.x+5,hit.y+hit.height-5]]) {
      await page.touchscreen.tap(x,y);
      assert(await page.isVisible('#lib-home.is-active'));
      await check(...(x>hit.x+20?[1]:[]));
    }
    await toggle(4,2,4,4); await check(2,4);
    await page.emulateMedia({ reducedMotion:'reduce' });
    assert.deepEqual(await toggle(2), { moving:false, jump:0 });
    await check(4);
    await list.locator('.deck-box-name').first().click();
    assert.equal(await page.textContent('#lib-deck.is-active .lib-title'), decks[3].name);
    assert.deepEqual(errors, []);
    console.log('牌库勾选顺序、取消、连点、节点复用、动画、减少动态效果、滚动和盒体导航通过');
  } finally { await browser.close(); }
})();
