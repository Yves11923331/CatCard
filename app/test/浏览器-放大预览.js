// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-放大预览.js [www 或解包 assets]
'use strict';
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');

// 缩图底边所在的整个窄带不许有任何差异。其它位置只容许极少的矢量重绘误差：
// 周易的干笔 SVG 移除同源缩图后会重新栅格化，实测 23 个像素相差 1–4 色阶。
async function comparePanel(p, scene) {
  const thumb = await p.locator('#mh-face').evaluate(el => el.getBoundingClientRect().toJSON());
  const before = await p.screenshot();
  await p.evaluate(() => document.querySelector('.meaning-panel').style.display='none');
  const after = await p.screenshot();
  await p.evaluate(() => document.querySelector('.meaning-panel').style.display='');
  if (before.equals(after)) return;
  const diff = await p.evaluate(async ({a,b,thumb}) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    async function pixels(src) {
      const img = new Image(); img.src = 'data:image/png;base64,'+src;
      await img.decode();
      canvas.width=img.naturalWidth; canvas.height=img.naturalHeight;
      ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,canvas.width,canvas.height).data;
    }
    const left = await pixels(a), right = await pixels(b);
    const ratio = canvas.width / innerWidth;
    let count=0, max=0, band=0;
    for (let i=0; i<left.length; i+=4) {
      let delta=0;
      for (let c=0; c<4; c++) delta=Math.max(delta,Math.abs(left[i+c]-right[i+c]));
      if (!delta) continue;
      count++; max=Math.max(max,delta);
      const x=(i/4 % canvas.width)/ratio, y=Math.floor(i/4/canvas.width)/ratio;
      if (x>=thumb.left-5 && x<=thumb.right+5 && Math.abs(y-thumb.bottom)<=6) band++;
    }
    return {count,max,band};
  },{a:before.toString('base64'),b:after.toString('base64'),thumb});
  console.log(scene,'移除牌义层前后像素差异',diff);
  if (diff.band || diff.max>4 || diff.count>64) {
    const dir = process.env.SHOT_DIR || process.cwd();
    fs.writeFileSync(path.join(dir,scene+'-panel-before.png'),before);
    fs.writeFileSync(path.join(dir,scene+'-panel-after.png'),after);
  }
  assert.equal(diff.band,0,'缩图底边附近必须完全一致');
  assert(diff.count<=64 && diff.max<=4,'移除牌义层不应改变全屏预览画面 '+JSON.stringify(diff));
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await browser.newPage({viewport:{width:360,height:756},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors = [];
    p.on('pageerror', e => { errors.push(e.message); console.error(e); });
    p.setDefaultTimeout(8000);
    await p.route(/^https?:/, r => r.abort());
    await p.addInitScript(() => {
      for (const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(k,'1');
    });
    const root = process.argv[2] || path.resolve(__dirname,'../www');
    await p.goto(pathToFileURL(path.resolve(root,'index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    const cdp = await p.context().newCDPSession(p);
    const touch = (kind, ...pts) => cdp.send('Input.dispatchTouchEvent', {
      type:'touch'+kind, touchPoints:pts.map(([x,y],id) => ({x,y,id}))
    });
    const shot = async name => {
      if (process.env.SHOT_DIR) await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')});
    };
    const state = () => p.evaluate(() => {
      const get = s => document.querySelector(s);
      const matrix = s => new DOMMatrix(getComputedStyle(get(s)).transform);
      const z = matrix('.mv-zoom'), t = matrix('.mv-tilt');
      const rim = get('.mv-face .paper-rim');
      return { scale:z.a, x:z.e, y:z.f, yaw:t.m31, pitch:t.m32, rim:!!rim,
        light:rim ? +getComputedStyle(rim,'::after').opacity : 0,
        edge:Math.abs(t.m31)*parseFloat(getComputedStyle(get('.mv-tilt'),'::before').width),axis:t.m33,
        flat:getComputedStyle(get('.mv-tilt')).transform==='none',
        turned:get('.mv-face').classList.contains('is-turned') };
    });
    for (const scene of ['table','zhouyi']) {
      const edge = scene === 'table';
      await p.evaluate(({scene,edge}) => {
        const {app,table,zhouyiTable,data,random} = MoKa;
        app.gotoScene(scene);
        if (edge) table.playDeck(data.findBuiltinDeck('lovearmour').id);
        const t = window.currentTable = edge ? table : zhouyiTable;
        const id = t.snapshot_().activePileId;
        data.setDeckBack(id,{edge,faceEdge:edge,useRev:true,paper:{finish:'crystal',depth:75,gloss:80}});
        const deck = data.findDeck(id);
        const card = {...(deck.cards.find(c=>c.image) || deck.cards[0]), meaning:'预览测试\n'.repeat(6)};
        // 真实牌面作为高清源，缩图用不同尺寸的小图。避免误把预览图放大当作原图。
        if (edge && card.image) {
          card.imageHi = card.image;
          card.image = document.createElement('canvas').toDataURL();
        }
        const bit = random.bit;
        random.bit = () => 1;
        window.testCard = t.dealToDesk(card,false,id);
        random.bit = bit;
      }, {scene,edge});
      // 在同一个浏览器任务内读第二下的结果，不能靠 waitForSelector 掩盖延迟弹层。
      const pair = () => p.evaluate(() => {
        const layer = document.querySelector('#meaning-layer');
        const sample = () => [testCard.flipped, testCard.el.classList.contains('flipped'), !layer.classList.contains('is-hidden')];
        currentTable.onCardTap(testCard);
        const first = sample();
        currentTable.onCardTap(testCard);
        return [first, sample()];
      });
      assert.deepEqual(await pair(), [[true,true,false],[true,true,true]], scene+' 背面起双击立即开牌义，保持正面');
      await p.evaluate(() => currentTable.hideMeaning());
      await p.waitForTimeout(640);
      assert.deepEqual(await pair(), [[false,false,false],[true,true,true]], scene+' 正面起双击立即开牌义，恢复正面');
      await p.waitForSelector('#mh-face');
      await p.waitForTimeout(260);
      await p.tap(edge ? '#mh-face' : '#mh-lens');
      await p.waitForSelector('.mv-face');
      await p.waitForTimeout(300);
      const {x,y} = await p.evaluate(async () => {
        const zoom = document.querySelector('.mv-zoom');
        const panel = document.querySelector('.meaning-panel');
        if (getComputedStyle(panel).visibility !== 'hidden' || getComputedStyle(zoom).willChange !== 'auto') throw Error('底层缩图未隐藏或强制缓存');
        await document.fonts.ready;
        await Promise.all([...zoom.querySelectorAll('img')].map(i=>i.decode()));
        await Promise.all(document.querySelector('.mv').getAnimations({subtree:true})
          .filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        if (testCard.card.imageHi) {
          const img = zoom.querySelector('img');
          if (img.getAttribute('src') !== testCard.card.imageHi) throw Error('高清图未换入');
        }
        const r = zoom.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      });
      await comparePanel(p, scene);
      await shot(scene+'-ready');
      await touch('Start',[x,y]);
      await touch('Move',[x+61,y-54]);
      await p.waitForTimeout(210);
      const drag = await state();
      console.log(scene,'微倾',drag);
      assert(drag.yaw>.12 && Math.abs(drag.pitch)>.02 && !drag.turned && drag.scale===1 && drag.x===0);
      assert.equal(drag.rim,edge);
      assert(edge ? drag.light>.1 && drag.edge>.2 : !drag.light && !drag.edge);
      await shot(scene+'-tilt');
      await touch('End');
      await p.waitForTimeout(320);
      const released = await state();
      assert(released.flat && !released.light && !released.edge && !released.turned,JSON.stringify(released));
      await touch('Start',[x,y]); await touch('Move',[x-80,y]);
      await p.waitForTimeout(130);
      assert((await state()).yaw<-.08);
      await touch('Cancel');
      await p.waitForTimeout(310);
      assert((await state()).flat);
      // 一次慢拖过侧立停在背面，再同向转回。取消不会更改上一次停靠面。
      const slide=async (from,to)=>{
        await touch('Start',[from,y]);
        for(let i=1;i<=9;i++)await touch('Move',[from+(to-from)*i/9,y]);
        await p.waitForTimeout(125);await touch('End');await p.waitForTimeout(440);
      };
      await slide(90,254);assert((await state()).axis<-.99);
      await shot(scene+'-back');
      await slide(90,254);assert((await state()).flat);
      await touch('Start',[60,y]);await touch('Move',[171,y]);await p.waitForTimeout(140);
      const resist=(await state()).axis;
      assert(resist>.32 && resist<.46,'旧版侧立距离下仍未翻面：'+resist);
      await touch('Move',[193,y]);await p.waitForTimeout(160);
      assert(Math.abs((await state()).axis)<.22);await shot(scene+'-edge');
      await touch('Move',[314,y]);await touch('End');await p.waitForTimeout(460);
      assert((await state()).flat,'整圈翻看回到正面');
      // 控制手指移动的时间戳，区分小幅误甩、持续用力和松手前停顿。
      const flick=async (dx,wait=5)=>{
        await p.evaluate(({dx,wait,y})=>{
          const stage=document.querySelector('#mv-stage');
          function send(type,x,time) {
            const e=new PointerEvent(type,{pointerId:22,pointerType:'touch',clientX:x,clientY:y,bubbles:true,cancelable:true});
            Object.defineProperty(e,'timeStamp',{value:time});stage.dispatchEvent(e);
          }
          send('pointerdown',180,100);send('pointermove',180+dx/2,120);
          send('pointermove',180+dx,140);send('pointerup',180+dx,140+wait);
        },{dx,wait,y});
        await p.waitForTimeout(420);
        return (await state()).axis;
      };
      assert(await flick(64)>.99,'短甩不误翻');
      assert(await flick(101,150)>.99,'未越过侧边且停住再松手应回正');
      assert(await flick(101)<-.99,'有意快甩可翻至背面');
      assert(await flick(-101)>.99,'反向快甩可回到正面');
      await touch('Start',[x-38,y],[x+38,y]);
      await touch('Move',[x-76,y],[x+76,y]);
      await p.waitForTimeout(540);
      await touch('End');
      const pinch = await state();
      assert(pinch.flat && !pinch.turned && Math.abs(pinch.scale-2)<.01, JSON.stringify(pinch));
      await touch('Start',[x,y]); await touch('Move',[x-57,y+75]); await touch('End');
      const pan = await state();
      assert(pan.flat && Math.abs(pan.x+57)<2 && Math.abs(pan.y-75)<2 && Math.abs(pan.scale-2)<.01, JSON.stringify(pan));
      await shot(scene+'-zoom');
      await touch('Start',[x,y]); await touch('Move',[x+168,y+348]); await touch('End');
      await p.setViewportSize({width:756,height:360});
      await p.waitForFunction(()=>{
        const zoom=document.querySelector('.mv-zoom'), m=new DOMMatrix(getComputedStyle(zoom).transform);
        return innerWidth===756 && Math.abs(m.a-2)<.01 && Math.abs(m.f)<=zoom.offsetHeight/2+1;
      });
      await p.setViewportSize({width:360,height:756});
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await p.touchscreen.tap(x,y); await p.touchscreen.tap(x,y);
      await p.waitForTimeout(280);
      assert.equal((await state()).scale,1);
      await touch('Start',[x,y]); await p.waitForTimeout(550); await touch('End');
      await p.waitForTimeout(580);
      assert(await p.evaluate(() => testCard.rev && testCard.el.classList.contains('is-turned') &&
        document.querySelectorAll('.mh-face .is-turned,.mv-face.is-turned').length===2 && !!document.querySelector('.mv-title em')));
      await shot(scene+'-turned');
      await p.touchscreen.tap(15,y);
      await p.waitForSelector('#mh-face');
      assert.equal(await p.locator('.mv').count(),0);
      await p.tap('#mh-lens');
      await p.waitForSelector('.mv-face.is-turned');
      await p.emulateMedia({reducedMotion:'reduce'});
      await touch('Start',[x,y]); await touch('Move',[x+90,y]); await p.waitForTimeout(120);
      const quiet = await state();
      assert(quiet.flat && quiet.turned && !quiet.light);
      await touch('End');
      await p.tap('#mv-close');
      await p.tap('#mh-face');
      assert(await p.evaluate(() => catcardBack()));
      await p.waitForSelector('#mh-face');
      await p.evaluate(() => currentTable.hideMeaning());
      assert(await p.evaluate(() => testCard.el.isConnected && testCard.flipped && testCard.el.matches('.flipped.is-turned') &&
        currentTable.snapshot_().tableCards === 1), scene+' 关闭牌义后桌面仍留一张正面牌，保留长按转向');
      await p.emulateMedia({reducedMotion:'no-preference'});
      console.log(scene,'底层像素对照、微倾复位、取消、缩放、平移、双击、长按、减少动态及三种关闭方式通过');
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
