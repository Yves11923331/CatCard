// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-翻牌不透明.js [www 或解包 assets]
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

// 读 Chromium 最终合成的 PNG，不以 DOM 里图片已解码、opacity=1 代替画面断言。
async function pixels({png, face, rest}) {
  const img = new Image();
  img.src = 'data:image/png;base64,' + png;
  await img.decode();
  const canvas = document.createElement('canvas');
  const w = canvas.width = img.width, h = canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img,0,0);
  const data = ctx.getImageData(0,0,w,h).data;
  let bad=0, total=0, first;
  // 避开圆角、切面和透视投影后略有偏移的中缝。两半亮度不同，可识别同面的镜像。
  for (let y=Math.floor(h*.2); y<h*.8; y+=3) {
    for (let x=Math.floor(w*.17); x<w*.83; x+=3) {
      if (x>w*.36 && x<w*.64) continue;
      const i=(y*w+x)*4, r=data[i], g=data[i+1], b=data[i+2];
      // 水晶扫光只叠白色：非主通道应相等，逆混合后仍为源图色值。
      // 绿色背景透出、另一面串色分别使 g 偏高、偏低；丢图/变黑也不能通过。
      const main=face?r:b, other=face?b:r, expected=x<w/2?240:144;
      const source=(main-g)*255/Math.max(1,255-g);
      total++;
      if (Math.abs(other-g)>8 || Math.abs(source-expected)>14 || g>(rest?6:190)) {
        bad++;
        first ||= {x,y,r,g,b,expected};
      }
    }
  }
  return {bad,total,first};
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--no-sandbox','--disable-dev-shm-usage']});
  try {
    const page = await browser.newPage({viewport:{width:360,height:756},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.route(/^https?:/, r => r.abort());
    await page.addInitScript(() => {
      for (const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(k,'1');
    });
    await page.goto(pathToFileURL(resolve(process.argv[2] || resolve(__dirname,'../www'),'index.html')).href);
    await page.waitForSelector('#splash',{state:'hidden'});
    await page.addStyleTag({content:'#desk-canvas .world-ground, #mv-stage {background:#00ff00 !important}'});
    await page.evaluate(async () => {
      const {app,table,data}=MoKa;
      app.gotoScene('table');
      const id=table.snapshot_().activePileId;
      function art(width,face) {
        const c=document.createElement('canvas');
        c.width=width; c.height=width*1.5;
        const g=c.getContext('2d',{alpha:false});
        g.fillStyle=face?'#f00000':'#0000f0'; g.fillRect(0,0,width,c.height);
        g.fillStyle=face?'#900000':'#000090'; g.fillRect(width/2,0,width/2,c.height);
        return c.toDataURL();
      }
      const back=new Image(); back.src=art(1280,false);
      data.setDeckBack(id,{image:back.src,template:null,edge:true,faceEdge:true,useRev:false,
        paper:{finish:'crystal',depth:85,gloss:100}});
      const tc=window.tc=table.dealToDesk({id:'opaque',name:'翻面',nameOn:false,
        image:art(1024,true),imageHi:art(1536,true)},false,id);
      await Promise.all([back.decode(),tc.el.querySelector('.fc-img img').decode()]);
      window.axis = body => new DOMMatrix(getComputedStyle(body).transform).m33;
      // 交替点在相距超过双击阈值的位置，允许上一段动画尚未结束时再次反转。
      window.turn = () => {
        table.onCardTap(tc,tc.flipped?160:200,300);
        const tracks=tc.el.getAnimations({subtree:true}).filter(a=>a instanceof CSSAnimation);
        const body=tracks.find(a=>a.animationName==='cardTurn');
        if (!body) throw Error('没有进入桌面翻牌动画');
        tracks.forEach(a=>a.pause());
        window.seek = t => {
          // 基线可能切 CSS direction，新版可能反播同一时间轴；均按目标面定义进度。
          const increasing=(body.effect.getTiming().direction==='normal')===tc.flipped;
          for (const a of tracks) a.currentTime=a.effect.getTiming().duration*(increasing?t:1-t);
          return axis(tc.el.querySelector('.tcard-inner'));
        };
        window.finish = () => tracks.forEach(a=>a.finish());
      };
    });

    let viewer=false, frames=0, samples=0;
    async function check(name,face,rest=false) {
      const state=await page.evaluate(({viewer,face}) => {
        const body=viewer?document.querySelector('.mv-tilt'):tc.el.querySelector('.tcard-inner');
        const side=body.querySelector(face?'.tcard-face':'.tcard-back');
        const r=side.getBoundingClientRect();
        const rim=side.querySelector('.paper-rim');
        return {axis:axis(body),wall:parseFloat(getComputedStyle(body,'::before').width),
          light:+getComputedStyle(rim,'::after').opacity,
          clip:{x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.ceil(r.height)}};
      },{viewer,face});
      const detail=name+' '+JSON.stringify(state);
      assert(state.wall>1 && state.clip.width>12 && state.axis*(viewer===face?1:-1)>(rest ? .99 : .22),detail);
      assert(rest ? state.light<.01 : state.light>.05, '光泽状态 '+detail);
      const png=await page.screenshot({clip:state.clip,path:process.env.SHOT_DIR && resolve(process.env.SHOT_DIR,name+'.png')});
      const p=await page.evaluate(pixels,{png:png.toString('base64'),face,rest});
      assert(p.total>100 && p.bad/p.total<.001, '漏底、串面或镜像 '+detail+' '+JSON.stringify(p));
      frames++; samples+=p.total;
    }
    await check('desk-start',false,true);
    for (let i=0;i<3;i++) {
      const face=i%2===0;
      await page.evaluate(()=>turn());
      await page.evaluate(()=>seek(.24));
      await check(`desk-${i}-before`,!face);
      // 正常侧立只有几像素纸芯，不能对它套用整张图的颜色断言。
      assert(Math.abs(await page.evaluate(()=>seek(.5)))<.01);
      await page.evaluate(()=>seek(.76));
      await check(`desk-${i}-after`,face);
      // 每个显示帧都在过半后马上掉头，连续穿过交接点，检查最后一次掉头时的实拍帧。
      await page.evaluate(async ()=>{
        for(let j=0;j<5;j++) {
          await new Promise(requestAnimationFrame);
          turn();seek(.62);
        }
      });
      await check(`desk-${i}-reverse`,!face);
      await page.evaluate(()=>{turn();seek(.76);finish();});
      await page.waitForFunction(()=>!tc.el.classList.contains('is-flipping'));
      await check(`desk-${i}-rest`,face,true);
    }

    await page.evaluate(()=>{MoKa.table.onCardTap(tc,160,300);MoKa.table.onCardTap(tc,160,300);});
    await page.tap('#mh-face');
    await page.waitForSelector('.mv-tilt');
    const box=await page.locator('.mv-zoom').evaluate(async el=>{
      const img=el.querySelector('img'); await img.decode();
      if (img.naturalWidth!==1536) throw Error('查看器未使用高清原图');
      await Promise.all(el.closest('.mv').getAnimations().map(a=>a.finished));
      el.closest('.mv-stage').addEventListener('pointermove',e=>{window.lastMove=e.clientX;});
      return el.getBoundingClientRect().toJSON();
    });
    viewer=true;
    await check('viewer-start',true,true);
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{
      type:'touch'+type,touchPoints:x==null?[]:[{x,y:box.y+box.height/2}]
    });
    for (let i=0;i<4;i++) {
      const face=i%2===1, dir=i<2?1:-1;
      const start=box.x+box.width*(dir>0 ? .15 : .85);
      const move=async dx=>{
        const x=start+dir*dx;
        await touch('Move',x);
        // CDP 已应答不代表最后一个 pointermove 已到应用；先核实坐标，再独立断言角度。
        await page.waitForFunction(x=>Math.abs(window.lastMove-x)<1,x);
      };
      await touch('Start',start);
      await move(80);
      await check(`viewer-${i}-before`,!face);
      await move(133);
      const edge=await page.evaluate(()=>{
        const body=document.querySelector('.mv-tilt');
        return {x:lastMove,axis:axis(body),transform:body.style.transform};
      });
      assert(Math.abs(edge.axis)<.22,'经过侧立 '+JSON.stringify({i,start,width:box.width,...edge}));
      await move(155);
      await check(`viewer-${i}-after`,face);
      if (i%2===0) {
        // 不松手，在侧立两边急速折返；约 68°/110° 时牌身已足够宽，可直接验色。
        for (const dx of [113,148,113,148,113]) await move(dx);
        await check(`viewer-${i}-near`,!face);
        await move(148);
        await check(`viewer-${i}-cross`,face);
      }
      await move(164);
      await touch('End');
      await page.waitForFunction(()=>!document.querySelector('.mv-tilt').classList.contains('is-tilting'));
      await check(`viewer-${i}-rest`,face,true);
    }
    assert.deepEqual(errors,[]);
    console.log(`高 DPR 立体翻牌：桌面连续折返、高清查看器双向翻看与静置通过，共 ${frames} 帧，${samples} 个像素样本`);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
