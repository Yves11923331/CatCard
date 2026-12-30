// NODE_PATH=... CHROMIUM=... node test/浏览器-牌堆圆角.js（可设 SHOT_DIR 留两桌 13px 截图）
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
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pile-radius').trim()),
        radius+'px', '调节立即更新全局牌堆圆角');
    };

    const checkPiles = async (strip, name, radius) => {
      const piles = await strip.locator('.pile-stack').evaluateAll(stacks => stacks.map(stack => {
        const face = stack.querySelector('.ps-face');
        const layers = [...stack.querySelectorAll('.ps-layer')];
        const rim = face.querySelector('.paper-rim.rim-mini');
        const frame = getComputedStyle(face, '::after');
        const box = stack.getBoundingClientRect(), top = face.getBoundingClientRect();
        return {
          id: stack.closest('.pile-item').dataset.id, edge: !!rim, depth: layers.length,
          radii: [stack, face, ...layers, ...face.querySelectorAll('.ps-img,.ps-tpl,.rim-mini')]
            .map(el => getComputedStyle(el).borderRadius),
          aligned: top.width > 0 && top.height > 0 && ['left','top','right','bottom'].every(k => Math.abs(top[k]-box[k]) < .5),
          clip: [getComputedStyle(stack).overflow, getComputedStyle(stack).clipPath, getComputedStyle(face).overflow],
          visible: !['none','normal'].includes(frame.content) && frame.display !== 'none' && frame.visibility === 'visible' &&
            +frame.opacity > 0 && +frame.zIndex > 4 && !/transparent|rgba\(.*?,\s*0\)/.test(frame.borderColor),
          border: [getComputedStyle(face).borderWidth, frame.borderWidth, frame.borderStyle, frame.borderRadius],
          placement: [frame.position, frame.top, frame.right, frame.bottom, frame.left, frame.pointerEvents],
          variable: frame.getPropertyValue('--pile-radius').trim()
        };
      }));
      assert(piles.some(p => p.depth === 2), name+' 至少一堆含两层真实厚度');
      assert(piles.some(p => p.edge), name+' 覆盖启用纸边的牌堆');
      if (name === 'table') assert(piles.some(p => !p.edge), '主桌也覆盖关闭纸边的牌堆');
      for (const p of piles) {
        const label = `${name} ${p.id} ${radius}px `;
        assert(p.visible, label+'顶面细框可见且在牌背及纸边上方');
        assert(p.aligned, label+'顶面与牌堆外壳四边对齐');
        assert.deepEqual(p.clip, ['visible','none','hidden'], label+'仅顶面裁切，不裁角标与厚度层');
        assert.deepEqual(p.placement, ['absolute','0px','0px','0px','0px','none'], label+'描边贴合四边且不截获手势');
        assert.equal(p.variable, radius+'px', label+'描边继承牌堆圆角变量');
        assert.deepEqual(p.border, ['0px','1px','solid',radius+'px'], label+'只有一圈与顶面同圆角的细框');
        assert.deepEqual(p.radii, Array(p.radii.length).fill(radius+'px'), label+'外壳、顶面、贴图及厚度同步');
      }
    };

    // 首次用两种不同的大牌圆角；只有重载后才重发，切场景也要保留原牌。
    const desks = async (radius, {seed = false, deal = false} = {}) => {
      for (const [name,prefix,cardRadius] of [['table','#',11],['zhouyi','#zy-',17]]) {
        await scene(name);
        const strip = page.locator(prefix+'pile-strip');
        await strip.locator('.is-active .pile-stack').waitFor({state:'visible'});
        const saved = await page.evaluate(({name,seed,deal,cardRadius}) => {
          const desk = name === 'table' ? MoKa.table : MoKa.zhouyiTable;
          const {activePileId:id, piles} = desk.snapshot_();
          if (seed) {
            MoKa.data.setDeckBack(id, {cardRadius, edge:true});
            if (name === 'table') MoKa.data.setDeckBack(piles.find(p => p.deckId !== id).deckId, {edge:false});
          }
          const deck = MoKa.data.findDeck(id);
          if (deal) desk.dealToDesk(deck.cards[0], false, id);
          return MoKa.data.cardRadiusOf(deck);
        }, {name,seed,deal,cardRadius});
        assert.equal(saved, cardRadius, name+' 牌组圆角未被覆盖');
        await checkPiles(strip, name, radius);
        const sides = await page.locator(prefix+'desk-canvas .tcard').evaluate(card =>
          ['.tcard-face','.tcard-back'].map(s => getComputedStyle(card.querySelector(s)).borderRadius));
        assert.deepEqual(sides, [cardRadius+'px',cardRadius+'px'], name+' 大牌正反面只跟随牌组');
        if (process.env.SHOT_DIR && radius === 13) {
          await page.waitForSelector('#toast.is-hidden', {state:'attached'});
          await page.screenshot({path:resolve(process.env.SHOT_DIR, `pile-${name}-${radius}.png`), animations:'disabled'});
        }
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
    await page.fill('#pr-range','13'); await controls(13); await desks(13);
    await page.fill('#pr-range','19'); await controls(19);
    await page.tap('#pr-plus'); await controls(20); await desks(20);
    await reload(); await desks(20,{deal:true}); await controls(20);
    await page.tap('#pr-reset'); await controls(6); await desks(6);
    await reload(); await desks(6,{deal:true}); await controls(6);
    assert.deepEqual(errors, []);
    console.log('320 宽牌堆圆角：设置顺序、双桌 0/6/13/20 顶面细框与厚度、重启与重置、大牌及牌宽隔离通过');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
