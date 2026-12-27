// NODE_PATH 指向 Playwright。可传入 APK 解包的 assets 目录。
'use strict';
const { chromium } = require(process.env.CHROMIUM ? 'playwright-core' : 'playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');

async function checkTable(page, cdp, scene, reduced, grab = false) {
  const prefix = scene === 'table' ? '' : 'zy-';
  const pile = '#' + prefix + 'pile-strip .is-active';
  const desk = '#' + prefix + 'desk-canvas .tcard';
  await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await page.evaluate(scene => {
    const { app, data, table, zhouyiTable, random } = MoKa;
    app.gotoScene(scene);
    const current = scene === 'table' ? table : zhouyiTable;
    const id = current.snapshot_().activePileId;
    data.setDeckBack(id, {edge:true, faceEdge:true, useRev:true, paper:{finish:'crystal', gloss:80}});
    window.savedBit = random.bit;
    random.bit = () => 1;
  }, scene);
  // 用屏幕坐标点牌堆。locator.tap 会尝试滚动周易桌，连带把新牌移出视口。
  const count = await page.locator(desk).count();
  const button = await page.locator(pile).boundingBox();
  await page.touchscreen.tap(button.x + button.width/2, button.y + button.height/2);
  await page.evaluate(() => { MoKa.random.bit = window.savedBit; });
  const card = page.locator(desk).last();
  await page.waitForFunction(({desk, count}) => {
    const cards = document.querySelectorAll(desk);
    return cards.length === count + 1 && !cards[count].classList.contains('is-spawn');
  }, {desk, count});
  const { x, y, w } = await card.evaluate(el => {
    const inner = el.querySelector('.tcard-inner');
    const face = el.querySelector('.tcard-face .paper-rim');
    const back = el.querySelector('.tcard-back .paper-rim');
    const matrix = e => new DOMMatrix(getComputedStyle(e).transform);
    // 依据翻转角判断此帧可见的是哪一面，避免把被挡住的光泽判为通过。
    window.readLight = () => {
      const axis = matrix(inner).m33;
      const rim = axis < 0 ? face : back;
      const light = getComputedStyle(rim,'::after');
      return {
        axis, opacity: +light.opacity, shift: new DOMMatrix(light.transform).m41,
        drag: el.classList.contains('is-drag'), flipped: el.classList.contains('flipped'),
        reversed: matrix(el.querySelector('.fc-content')).m11 < 0 && matrix(face).m11 > 0,
        intact: el.isConnected && back.isConnected && face.isConnected
      };
    };
    const box = el.getBoundingClientRect();
    return {x: box.x + box.width/2, y: box.y + box.height/2, w: box.width};
  });
  const touch = (type, dx = 0) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchStart' || type === 'touchMove' ? [{x:x+dx, y}] : []
  });
  // 等待各段手势的光泽稳定，避免依赖屏幕刷新率或写死过渡时长。
  async function settled() {
    return page.evaluate(async () => {
      let last = readLight(), same = 0;
      for (let i = 0; i < 90; i++) {
        await new Promise(requestAnimationFrame);
        const state = readLight();
        same = Math.abs(last.opacity-state.opacity)<.001 && Math.abs(last.shift-state.shift)<.05 ? same+1 : 0;
        if (same >= 4) return state;
        last = state;
      }
      throw new Error('光泽一直未稳定');
    });
  }
  const move = async dx => { await touch('touchMove', dx); return settled(); };
  await touch('touchStart');
  // 两桌的点按容差分别为 10px 和 6px，都只越过 1px。
  const start = await move(scene === 'table' ? 11 : 7);
  const mid = await move(.7*w);
  const far = await move(1.05*w);
  const end = await move(1.4*w);
  await touch('touchCancel');
  const cancelled = await settled();
  assert(start.drag && mid.drag && end.drag && end.intact, '拖动保留牌和双面图层');
  assert(!cancelled.drag && !cancelled.flipped && cancelled.opacity === 0, '取消后静止且不翻牌');
  const restored = await card.boundingBox();
  assert(Math.abs(restored.x + restored.width/2 - x) < 1, '取消后回原位');

  if (grab) {
    // 在翻牌中途接手拖动，比较最后 1% 和结束后的实际反光，避免依赖设备帧率。
    await card.evaluate(el => {
      el.addEventListener('pointerup', () => {
        window.turn = el.getAnimations({subtree:true}).filter(a => a instanceof CSSAnimation);
        for (const a of turn) { a.pause(); a.currentTime = a.effect.getTiming().duration * .8; }
      }, {once:true});
    });
    await page.touchscreen.tap(x, y);
    await touch('touchStart');
    await move(-.6*w);
    const near = await page.evaluate(() => {
      for (const a of turn) a.currentTime = a.effect.getTiming().duration * .99;
      return readLight();
    });
    await page.evaluate(() => turn.forEach(a => a.finish()));
    const after = await settled();
    await touch('touchCancel');
    await settled();
    assert(near.drag && near.flipped && after.opacity > .1 && after.intact, '手指在翻转中途接管');
    assert(Math.abs(after.opacity-near.opacity) < .1 && Math.abs(after.shift-near.shift) < w*.05,
      '翻牌结束时反光连续 ' + JSON.stringify({near,after}));
    console.log(scene, '翻牌中途接手通过');
    return;
  }

  // 真实点击翻面，逐帧观察，直至牌面停稳、反光消退。
  await card.evaluate(el => {
    const frames = [];
    function sample() {
      const s = readLight();
      frames.push(s);
      if (frames.length < 120 && !(s.flipped && s.axis <= -.999 && !s.opacity &&
          !el.getAnimations({subtree:true}).some(a => a.playState === 'running'))) requestAnimationFrame(sample);
      else window.flippedFrames = frames;
    }
    window.flippedFrames = null;
    el.addEventListener('pointerup', () => requestAnimationFrame(sample), {once:true});
  });
  await page.touchscreen.tap(x, y);
  await page.waitForFunction(() => window.flippedFrames);
  const flip = await page.evaluate(() => window.flippedFrames);
  const last = flip.at(-1);
  assert(last.intact && last.flipped && last.axis < -.99 && last.reversed && !last.opacity, '逆位只转图文，翻面后反光消退');

  await touch('touchStart');
  const front = await move(.7*w);
  await touch('touchEnd');
  const released = await settled();
  assert(front.drag && front.flipped && front.reversed && released.intact && !released.drag && !released.opacity, '牌面松手后光泽消退');
  if (reduced) {
    assert([start,mid,far,end,front,...flip].every(s => !s.opacity), '减弱动态时不扫光');
    assert(flip.every(s => Math.abs(s.axis)>.99), '减弱动态时直接翻面');
  } else {
    assert(flip.some(s => s.axis > 0 && s.opacity > 0) &&
           flip.some(s => s.axis < 0 && s.opacity > 0), '翻转中牌背和牌面先后受光');
    assert(flip.every(s => Math.abs(s.axis) > .15 || s.opacity < .05), '接近侧立时不闪光');
    assert(front.opacity > 0 && mid.opacity > 0, '拖动正反两面都有光泽');
    assert(start.opacity < mid.opacity * .15, '刚越过手势阈值时，反光从弱光起步');
    assert(Math.abs(end.shift-far.shift) > .1, '拖过一张牌宽，光带仍随手移动');
    assert(Math.sign(front.shift) === Math.sign(mid.shift), '正反面同向横拖，光带方向一致');
  }
  // 两桌都走同一翻牌入口；占卜桌还要保留刚才长按的整牌朝向。
  async function checkReturn() {
    const {before, after, frames, back, face} = await card.evaluate(async el => {
      const inner = el.querySelector('.tcard-inner');
      const sample = () => ({...readLight(), vertical:new DOMMatrix(getComputedStyle(inner).transform).m22});
      const tracks = () => el.getAnimations({subtree:true}).filter(a => a.animationName?.startsWith('card'));
      const seek = p => {
        for (const a of tracks()) { a.pause(); a.currentTime = a.effect.getTiming().duration*p; }
        return sample();
      };
      const finish = async () => {
        await Promise.all(tracks().map(a => { a.finish(); return a.finished; }));
        return sample();
      };
      MoKa.ui.flipCard(el, false);
      const before = seek(.25);
      MoKa.ui.flipCard(el, true);
      const after = sample();
      await finish();
      MoKa.ui.flipCard(el, false);
      const frames = [.25,.5,.81].map(seek);
      const back = await finish();
      MoKa.ui.flipCard(el);
      const face = await finish();
      return {before, after, frames, back, face};
    });
    assert(!back.flipped && back.axis > .99 && face.flipped && face.axis < -.99 && face.reversed, '翻回再揭牌保留逆位');
    const sign = scene === 'table' ? -1 : 1;
    assert([before,after,...frames,back,face].every(s => sign*s.vertical > .99 && s.intact), '翻牌和中途改向不跳转长按方向');
    if (reduced) {
      assert(frames.every(s => s.axis > .99 && !s.opacity) && after.axis < -.99, '减弱动态时双向直接切换');
    } else {
      assert(Math.abs(before.axis-after.axis) < .001 && Math.abs(before.opacity-after.opacity) < .001 &&
        Math.abs(before.shift-after.shift) < .1, '双击折返时牌身和光带连续');
      assert(frames[0].axis < 0 && frames[0].opacity > 0 && Math.abs(frames[1].axis) < .001 && !frames[1].opacity &&
        frames[2].axis > 0 && frames[2].opacity > 0 && !back.opacity && !face.opacity, '反向翻牌时光泽从正面经侧壁转到背面后消退');
    }
  }
  if (scene === 'table') {
    // 先前已把牌向右拖过，按实际落点长按。按屏幕角度核对高光抵消了整牌旋转。
    const hold = async () => {
      const r = await card.boundingBox();
      const dx = r.x + r.width/2 - x;
      await touch('touchStart', dx);
      const frames = await card.evaluate(async el => {
        const root = el.querySelector('.tcard-inner');
        const rim = root.querySelector('.tcard-face .paper-rim');
        const turned = el.classList.contains('is-turned');
        const frames = [];
        const until = performance.now() + 1800;
        while (performance.now() < until) {
          await new Promise(requestAnimationFrame);
          if (el.classList.contains('is-turned') === turned) continue;
          const m = new DOMMatrix(getComputedStyle(root).transform);
          const light = getComputedStyle(rim,'::after');
          const a = (parseFloat(light.rotate)||0)*Math.PI/180;
          frames.push({half:Math.abs(m.m11)<.8, power:+light.opacity,
            aligned:Math.abs(m.m11 + Math.cos(a)) < .015 && Math.abs(m.m12 - Math.sin(a)) < .015});
          if (!el.classList.contains('is-turning')) break;
        }
        return frames;
      });
      await touch('touchEnd');
      assert(frames.length && !frames.at(-1).power, '整牌转向完成后无残留光带');
      return frames;
    };
    const lit = await hold();
    if (reduced) assert(lit.every(s => !s.power && !s.half), '减弱动态时直接转向');
    else {
      assert(lit.some(s => s.half && s.power > .1), '整牌转动途中受光');
      assert(lit.every(s => s.aligned), '光源方向在转牌时保持稳定');
    }
    await checkReturn();
    await card.evaluate(el => el.querySelector('.tcard-face .paper-rim').style.setProperty('--gloss','0'));
    const off = await hold();
    assert(off.every(s => !s.power) && (reduced || off.some(s => s.half)), '零光泽依旧旋转，无扫光');
  } else await checkReturn();
  console.log(scene, reduced ? '减弱动态' : '正常动效', '翻牌、拖动、取消、松手通过');
}

(async () => {
  const root = process.argv[2] || resolve(__dirname,'../www');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--disable-dev-shm-usage','--disable-gpu']});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      for (const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(k,'1');
    });
    await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
    await page.waitForSelector('#splash',{state:'hidden'});
    const cdp = await page.context().newCDPSession(page);
    await checkTable(page, cdp, 'table', false, true);
    for (const reduced of [false,true]) {
      for (const scene of ['table','zhouyi']) await checkTable(page, cdp, scene, reduced);
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
