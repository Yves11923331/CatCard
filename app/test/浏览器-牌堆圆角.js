// NODE_PATH=... CHROMIUM=... node test/浏览器-牌堆圆角.js
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--disable-dev-shm-usage','--disable-gpu']});
  try {
    const page = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, r => r.abort());
    await page.addInitScript(() => {
      for (const key of ['pull','gestures','zhouyi','pull.zhouyi','gestures.zhouyi']) {
        localStorage.setItem(`moka.tut.${key}.v1`, '1');
      }
    });
    const scene = name => page.evaluate(name => MoKa.app.gotoScene(name), name);
    const ready = () => page.waitForSelector('#splash', {state:'hidden'});
    const reload = async () => {
      await page.evaluate(() => MoKa.data.flushPersist());
      await page.reload();
      await ready();
    };
    const controls = async (radius, width = 101) => {
      for (const id of ['pr-val','pr-range']) assert.equal(await page.inputValue('#'+id), String(radius), id);
      if (radius === 0) assert.match(await page.innerText('#pr-hint'), /直角/);
      assert.equal(await page.inputValue('#cw-val'), String(width));
      assert.deepEqual(await page.evaluate(() => ['moka.pileRadius','moka.cardW'].map(k => localStorage.getItem(k))),
        [String(radius),String(width)], '牌面大小与牌堆圆角独立保存');
    };

    // 首次用两种不同的大牌圆角；只有重载后才重发，切场景也要保留原牌。
    const desks = async (radius, {seed = false, deal = false} = {}) => {
      for (const [name,prefix,cardRadius] of [['table','#',11],['zhouyi','#zy-',17]]) {
        await scene(name);
        const strip = page.locator(prefix+'pile-strip');
        await strip.locator('.is-active .pile-stack').waitFor({state:'visible'});
        const saved = await page.evaluate(({name,seed,deal,cardRadius}) => {
          const desk = name === 'table' ? MoKa.table : MoKa.zhouyiTable;
          const id = desk.snapshot_().activePileId;
          if (seed) MoKa.data.setDeckBack(id, {cardRadius});
          const deck = MoKa.data.findDeck(id);
          if (deal) desk.dealToDesk(deck.cards[0], false, id);
          return MoKa.data.cardRadiusOf(deck);
        }, {name,seed,deal,cardRadius});
        assert.equal(saved, cardRadius, name+' 牌组圆角未被覆盖');
        const piles = await strip.locator('.pile-stack').evaluateAll(stacks => stacks.map(stack =>
          [stack,stack.querySelector('.ps-face'),...stack.querySelectorAll('.ps-layer')].map(el => getComputedStyle(el).borderRadius)));
        assert(piles.some(parts => parts.length === 4), name+' 至少一堆含两层真实厚度');
        for (const parts of piles) assert.deepEqual(parts, Array(parts.length).fill(radius+'px'), name+' 每堆外壳、顶面和厚度同步');
        const sides = await page.locator(prefix+'desk-canvas .tcard').evaluate(card =>
          ['.tcard-face','.tcard-back'].map(s => getComputedStyle(card.querySelector(s)).borderRadius));
        assert.deepEqual(sides, [cardRadius+'px',cardRadius+'px'], name+' 大牌正反面只跟随牌组');
      }
      await scene('settings');
    };

    await page.goto(pathToFileURL(resolve(__dirname,'../www/index.html')).href);
    await ready();
    await desks(6, {seed:true,deal:true});
    assert.equal(await page.innerText('#pr-label'), '牌堆圆角');
    assert(await page.locator('#pr-label').evaluate(label => {
      const section = label.closest('.sec');
      const scroll = section.closest('.lib-scroll');
      return section.previousElementSibling === document.querySelector('#cw-reset').closest('.sec') &&
        scroll.scrollWidth <= scroll.clientWidth + 1 && section.scrollWidth <= section.clientWidth + 1 &&
        [...section.querySelectorAll('button,input')].every(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= 320;
        });
    }), '牌堆圆角紧接牌面大小，320px 宽控件不横溢');
    for (const [id,type] of [['pr-val','number'],['pr-range','range']]) {
      assert.deepEqual(await page.locator('#'+id).evaluate(el => [el.type,el.min,el.max,el.step,el.value]),
        [type,'0','20','1','6'], id+' 范围与初值');
    }
    await page.tap('#cw-plus');
    await page.fill('#pr-val','1'); await controls(1);
    await page.tap('#pr-minus'); await controls(0); await desks(0);
    await reload(); await desks(0,{deal:true}); await controls(0);
    await page.fill('#pr-range','19'); await controls(19);
    await page.tap('#pr-plus'); await controls(20); await desks(20);
    await reload(); await desks(20,{deal:true}); await controls(20);
    await page.tap('#pr-reset'); await controls(6); await desks(6);
    await reload(); await desks(6,{deal:true}); await controls(6);
    assert.deepEqual(errors, []);
    console.log('320 宽牌堆圆角：设置顺序、0/20/默认 6 重启、双桌真实牌堆与厚度、大牌及牌宽隔离通过');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
