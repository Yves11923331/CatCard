// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-预览侧面.js [www 或解包 assets]
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

// 只从牌身的实测矩阵投影近侧长边。不能拿侧壁自己的包围框当预期高度，
// 否则上下各短一个圆角的旧侧壁也会通过；带俯仰时近边还会倾斜和上下偏移。
async function pose([yaw,pitch]) {
  window.paintPreview(yaw,pitch);
  await new Promise(requestAnimationFrame);
  const body=document.querySelector('.mv-tilt'), box=body.parentElement.getBoundingClientRect();
  const m=new DOMMatrix(getComputedStyle(body).transform), deg=Math.PI/180;
  if (Math.abs(m.m11-Math.cos(yaw*deg))>.001 || Math.abs(m.m31-Math.sin(yaw*deg))>.001 ||
      Math.abs(m.m23-Math.sin(pitch*deg))>.001) throw Error('未转到指定角度 '+[yaw,pitch]);
  const cx=box.x+box.width/2, cy=box.y+box.height/2;
  const clip={x:Math.floor(cx)-64,y:Math.floor(cy)-280,width:128,height:560};
  function end(sign) {
    const p=m.transformPoint({x:-Math.sign(m.m31)*body.offsetWidth/2,y:sign*body.offsetHeight/2});
    return {x:cx+p.x/p.w-clip.x,y:cy+p.y/p.w-clip.y};
  }
  return {clip,top:end(-1),bottom:end(1)};
}

// 在最终合成图上逐行识别红正面、蓝背面、品红纸芯和绿幕（包括被阴影压暗的绿幕）。
async function inspect({png,top,bottom,clip,yaw}) {
  const img=new Image(); img.src='data:image/png;base64,'+png;
  await img.decode();
  const canvas=document.createElement('canvas');
  const w=canvas.width=img.width, h=canvas.height=img.height, scale=w/clip.width;
  const ctx=canvas.getContext('2d'); ctx.drawImage(img,0,0);
  const data=ctx.getImageData(0,0,w,h).data;
  const sideOnly=Math.abs(yaw)===90, front=Math.abs(yaw)<90;
  const outside=Math.sign(yaw)*(front?-1:1);
  let first=h,last=-1,missing=0,gaps=0,maxGap=0,noFace=0,rows=0,green=0;
  const widths=[];
  for (let y=0;y<h;y++) {
    const t=((y+.5)/scale-top.y)/(bottom.y-top.y);
    const center=(top.x+(bottom.x-top.x)*t)*scale;
    let wall=0,outer=0,face=0,ink=false,gap=0,run=0;
    for (let x=0;x<w;x++) {
      const i=(y*w+x)*4, r=data[i],g=data[i+1],b=data[i+2];
      if (g>60 && g>Math.max(r,b)+10) {
        green++;
        if (ink) run++;
        continue;
      }
      if (Math.max(r,b)-g<55) continue;
      // 只计两端都被实体包住的绿色，不把外轮廓的抗锯齿算成裂缝。
      gap=Math.max(gap,run); run=0; ink=true;
      if (Math.min(r,b)-g>50 && Math.abs(x+.5-center)<8*scale) {
        wall++;
        // 只用外半边找端点，避免把牌面底部的同色纸边错认成侧壁。
        if (sideOnly || (x+.5-center)*outside>=0) outer++;
      } else if ((front?r-b:b-r)>120) face++;
    }
    if (outer>=3) {first=Math.min(first,y);last=y;}
    if (t<0 || t>1) continue;
    if (gap) {gaps++;maxGap=Math.max(maxGap,gap);}
    if (t>.15 && t<.85 && !sideOnly && face<10*scale) noFace++;
    if (t<.015 || t>.985) continue;
    rows++; widths.push(wall);
    if (wall<scale*2 || outer<3) missing++;
  }
  widths.sort((a,b)=>a-b);
  const round=v=>+v.toFixed(2);
  return {rows,green:round(green/(w*h)),noFace,gaps,maxGap,missing,
    width:round(widths[Math.floor(rows/2)]/scale),
    top:round(first/scale-top.y),bottom:round(bottom.y-(last+1)/scale)};
}

(async () => {
  const root=resolve(process.argv[2] || resolve(__dirname,'../www'));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--no-sandbox','--disable-dev-shm-usage']});
  try {
    const page=await browser.newPage({viewport:{width:360,height:756},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,r=>r.abort());
    await page.addInitScript(() => {
      for (const key of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(key,'1');
    });
    await page.goto(pathToFileURL(resolve(root,'index.html')).href);
    await page.waitForSelector('#splash',{state:'hidden'});
    // 仅在测试页暴露原闭包中的 paint；保留实际选面、透视、纸边和阴影。
    const viewer=readFileSync(resolve(root,'js/viewer.js'),'utf8');
    const hook=/function rotation\s*\(body\)\s*\{/;
    assert.match(viewer,hook);
    await page.addScriptTag({content:viewer.replace(hook,'$& window.paintPreview=paint;')});
    await page.addStyleTag({content:'#mv-stage {background:#00ff00 !important}'});
    await page.evaluate(async () => {
      function art(color) {
        const c=document.createElement('canvas'); c.width=800; c.height=1200;
        const ctx=c.getContext('2d',{alpha:false});
        ctx.fillStyle=color; ctx.fillRect(0,0,c.width,c.height);
        return c.toDataURL();
      }
      const back=new Image(); back.src=art('#0000ff');
      const card={name:'侧面',nameOn:false,imageHi:art('#ff0000')};
      const deck={backImage:back.src,backEdge:true,faceEdge:true,
        paper:{finish:'crystal',depth:85,gloss:0,mode:'custom',color:'#ff00ff'}};
      const layer=document.getElementById('meaning-layer');
      layer.classList.remove('is-hidden');
      MoKa.viewer.open(layer,{card,rev:false},deck);
      const v=layer.querySelector('.mv');
      await Promise.all([back.decode(),v.querySelector('.mv-face img').decode(),...v.getAnimations().map(a=>a.finished)]);
    });

    const failures=[];
    for (const sign of [1,-1]) for (const [angle,pitch] of [[78,0],[100,0],[90,0],[78,14],[100,-14]]) {
      const yaw=sign*angle, name=`preview-${yaw}-${pitch}`;
      const state=await page.evaluate(pose,[yaw,pitch]);
      const png=await page.screenshot({clip:state.clip,path:process.env.SHOT_DIR && resolve(process.env.SHOT_DIR,name+'.png')});
      const p=await page.evaluate(inspect,{...state,yaw,png:png.toString('base64')});
      console.log(name,JSON.stringify(p));
      // 行数、缝宽按设备像素；纸芯宽度、端点退缩按 CSS px。允许圆角和少量光栅舍入。
      if (p.rows<1000 || p.green<.3 || p.noFace>3 || p.gaps>5 || p.maxGap>2 ||
          p.missing>3 || p.width<3 || Math.abs(p.top)>5 || Math.abs(p.bottom)>5) failures.push(name);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[],'请检查漏底、侧壁缺失或两端悬空：'+failures.join(', '));
    console.log('放大查看器：左右侧立、正背斜看及混合俯仰共 10 帧通过');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
