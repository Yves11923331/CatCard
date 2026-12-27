// CHROMIUM=... NODE_PATH=... node test/浏览器-牌扇原图.js [可选 PNG]
'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
  try {
    const p=await b.newPage({viewport:{width:360,height:750},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{for(const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'])localStorage.setItem(k,'1')});
    await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);await p.waitForSelector('#splash',{state:'hidden'});
    const png=process.argv[2]?'data:image/png;base64,'+fs.readFileSync(process.argv[2]).toString('base64'):null;
    await p.evaluate(image=>{
      const cv=document.createElement('canvas');cv.width=1080;cv.height=1620;
      const ctx=cv.getContext('2d');ctx.fillStyle='#402b60';ctx.fillRect(0,0,1080,1620);ctx.fillStyle='#ffeeb0';ctx.font='240px serif';ctx.fillText('✦',434,890);
      window.original=image||cv.toDataURL();window.live=new Set();
      const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=b=>{const url=create(b);live.add(url);return url};
      URL.revokeObjectURL=url=>{live.delete(url);revoke(url)};
    },png);
    for(const scene of ['table','zhouyi']){
      const result=await p.evaluate(async scene=>{
        const {data,app}=MoKa;app.gotoScene(scene);
        const t=scene==='table'?MoKa.table:MoKa.zhouyiTable;
        const d=data.findDeck(t.snapshot_().activePileId);
        d.backImage=original;d.backEdge=true;
        if(scene==='zhouyi')Uint8Array.fromBase64=undefined; // 旧 WebView
        const layer=document.querySelector('.scene.is-active .tray-layer');
        const url=()=>layer.querySelector('.tray-grid').style.getPropertyValue('--tray-back').match(/blob:[^'")]+/)[0];
        t.trayOpen_();const first=url();t.refreshTray();const same=first===url();
        const bytes=await (await fetch(first)).arrayBuffer();
        const equivalent=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result===original);r.readAsDataURL(new Blob([bytes],{type:'image/png'}))});
        const im=new Image;im.src=first;await im.decode();
        t.trayClose();const retained=live.has(first);t.trayOpen_();const reused=first===url()&&live.has(first);
        const unchanged=d.backImage===original;t.trayClose();
        return {same,equivalent,retained,reused,unchanged,short:first.length<100};
      },scene);
      console.log(scene,result);assert(Object.values(result).every(Boolean));
      await p.waitForFunction(()=>!document.querySelector('.fan-exit') && !live.size);
    }
    await p.emulateMedia({reducedMotion:'reduce'});
    assert(await p.evaluate(()=>{MoKa.zhouyiTable.trayOpen_();MoKa.zhouyiTable.trayClose();return !live.size}));
    assert.deepEqual(errors,[]);console.log('双桌原始字节一致，收扇、重开与减少动态均无未回收引用');
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
