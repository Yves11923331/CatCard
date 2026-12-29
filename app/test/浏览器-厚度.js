// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-厚度.js [www]
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.route(/^https?:/, r => r.abort());
    await page.addInitScript(() => {
      for (const key of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(key,'1');
    });
    const shot = async name => {
      if (process.env.SHOT_DIR) await page.screenshot({path:resolve(process.env.SHOT_DIR,name+'.png')});
    };
    await page.goto(pathToFileURL(resolve(process.argv[2] || resolve(__dirname,'../www'),'index.html')).href);
    await page.waitForSelector('#splash',{state:'hidden'});

    for (const scene of ['table','zhouyi']) {
      const sizes = await page.evaluate(scene => {
        const {app,table,zhouyiTable,data,ui} = MoKa;
        app.gotoScene(scene);
        const desk = scene === 'table' ? table : zhouyiTable;
        const id = desk.snapshot_().activePileId;
        data.setDeckBack(id,{edge:true,faceEdge:true,useRev:false,paper:{finish:'classic'}});
        const deck = data.findDeck(id);
        const card = desk.dealToDesk(deck.cards[0],false,id);
        const inner = card.el.firstElementChild;
        const z = side => new DOMMatrix(getComputedStyle(inner.querySelector(side)).transform).m43;
        const measure = (finish,depth,enabled=true) => {
          ui.setCardDepth(card.el,{backEdge:enabled,faceEdge:enabled,paper:{finish,depth}});
          const wall = getComputedStyle(inner,'::before');
          if (!enabled) return wall.content === 'none' && !inner.classList.contains('has-depth');
          const w = parseFloat(wall.width);
          if (Math.abs(w - z('.tcard-back') + z('.tcard-face')) > .02) throw Error('切面和两面间距不同');
          return w;
        };
        const off = measure('classic',100,false);
        const widths = ['classic','game','crystal'].map(f => [0,1,32,75,100].map(d => measure(f,d)));
        ui.setCardDepth(card.el,deck);
        desk.onCardTap(card);
        const animations = card.el.getAnimations({subtree:true}).filter(a => a instanceof CSSAnimation);
        animations.forEach(a => a.pause());
        window.seekFlip = progress => {
          for (const a of animations) a.currentTime = a.effect.getTiming().duration * progress;
          return new DOMMatrix(getComputedStyle(inner).transform).m33;
        };
        window.endFlip = () => animations.forEach(a => a.finish());
        return {off,widths};
      },scene);
      console.log(scene, sizes);
      assert(sizes.off && sizes.widths.every(w => !w[0] && w.slice(1).every((v,i) => v > w[i])));
      const [classic,game,crystal] = sizes.widths.map(w => w[2]);
      assert(classic > 1.4 && game > classic && crystal > game && sizes.widths[2][4] < 6);
      for (const pct of [42,50,58]) {
        const axis = await page.evaluate(v => seekFlip(v),pct/100);
        assert(pct === 50 ? Math.abs(axis) < .001 : axis * (50-pct) > 0, '正反面交接');
        await shot(scene+'-'+pct);
      }
      await page.evaluate(() => endFlip());
    }

    await page.evaluate(() => {
      const {app,library,data} = MoKa;
      const id = data.listDeckOverviews()[0].id;
      data.setDeckBack(id,{edge:true,faceEdge:true,paper:{finish:'classic'}});
      app.gotoScene('library'); library.goBack(id,'home');
    });
    const stage = page.locator('#back-pv-wrap');
    const xShift = () => stage.evaluate(root => Array.from(root.querySelectorAll('.paper-rim'), rim => {
      const style = getComputedStyle(rim,'::before');
      if (style.maskImage.split('linear-gradient').length !== 4 || style.backgroundColor === 'rgba(0, 0, 0, 0)') {
        throw Error('缺少预览切面遮罩或纸芯底色');
      }
      return new DOMMatrix(style.transform).m41;
    }));
    assert.deepEqual(await xShift(),[0,0]);
    const box = await page.locator('#bk-back').boundingBox();
    const start = box.x + box.width/2, y = box.y + box.height/2;
    await page.mouse.move(start,y); await page.mouse.down();
    for (const dx of [40,105,-90]) {
      await page.mouse.move(start+dx,y,{steps:3});
      await page.waitForFunction(dx => {
        const t = document.querySelector('#back-pv-wrap').style.getPropertyValue('--tilt');
        return Math.sign(dx) * Number(t) > (dx === 40 ? .32 : .65);
      },dx);
      const offsets = await xShift();
      assert(offsets.every(v => Math.sign(dx)*v > (dx === 40 ? .45 : 1)), '跟手换边 '+offsets);
      if (dx !== 40) await shot(dx > 0 ? 'tilt-right' : 'tilt-left');
    }
    await page.mouse.up();
    await stage.evaluate(root => Promise.all(root.getAnimations({subtree:true}).map(a => a.finished)));
    assert.deepEqual(await xShift(),[0,0]);
    await page.click('#bk-light summary');
    await page.fill('#bk-depth','0');
    await page.mouse.move(start,y); await page.mouse.down(); await page.mouse.move(start+90,y);
    await page.waitForFunction(() => +document.querySelector('#back-pv-wrap').style.getPropertyValue('--tilt') > .5);
    assert.deepEqual(await xShift(),[0,0]);
    await page.mouse.up();
    assert.deepEqual(errors,[]);
    console.log('双桌侧立、材质、档位、关闭、预览左右换边及回位通过');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
