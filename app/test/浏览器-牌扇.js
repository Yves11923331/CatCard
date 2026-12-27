// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-牌扇.js
'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
  try {
    const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    p.setDefaultTimeout(4500);
    const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{for(const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'])localStorage.setItem(k,'1')});
    // 同一脚本加 FAN_BASE=/path/to/previous/www 可量旧版，分别指定 SHOT_DIR 对照原尺寸截图。
    const base=process.env.FAN_BASE;
    await p.goto(pathToFileURL(path.resolve(base||path.join(__dirname,'../www'),'index.html')).href);await p.waitForSelector('#splash',{state:'hidden'});
    const snap=async name=>{if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')})};
    await p.evaluate(()=>{
      const {data,table}=MoKa;
      for(const key of ['lovearmour','zy64']) data.setDeckBack(data.findBuiltinDeck(key).id,
        {edge:true,paper:{finish:'crystal',depth:100,mode:'custom',color:'#d4b885'}});
      table.playDeck(data.findBuiltinDeck('lovearmour').id);
      window.cues=[];const play=MoKa.sounds.play;MoKa.sounds.play=(key,v)=>{cues.push(key);return play(key,v)};
    });
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:x==null?[]:[{x,y}]});
    const hold=async (x,y)=>{await touch('Start',x,y);await p.waitForTimeout(470);await touch('End');await p.waitForSelector('.fan-shadow,.fan-exit',{state:'detached'})};
    const pile=async sel=>{const r=await p.locator(sel).boundingBox();await hold(r.x+r.width/2,r.y+r.height/2)};
    await cdp.send('Performance.enable');
    const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
    async function sweep(grid,y,zy){
      let paints=0;
      const painted=()=>paints++;
      await cdp.send('LayerTree.enable');
      await touch('Start',324,y);
      await touch('Move',304,y);
      await p.evaluate(async grid=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const el=document.querySelector(grid);
        window.hiddenWrites=0;
        window.watcher=new MutationObserver(records=>{hiddenWrites+=records.length});
        watcher.observe(el,{subtree:true,attributes:true,attributeFilter:['hidden']});
      },grid);
      cdp.on('LayerTree.layerPainted',painted);
      const start=await metrics();
      // 排除开扇和松手归位；真实触摸，正反跨过多个牌位。耗时受设备负载影响，只记录不设阈值。
      for(let i=1;i<=48;i++)await touch('Move',304-10*(24-Math.abs(i-24)),y);
      const end=await metrics();
      cdp.off('LayerTree.layerPainted',painted);
      const writes=await p.evaluate(()=>{watcher.disconnect();return hiddenWrites});
      await cdp.send('LayerTree.disable');
      await touch('Cancel');await p.waitForTimeout(320);
      const delta=k=>end[k]-start[k];
      console.log(grid,'crystal sweep 48 moves',JSON.stringify({hiddenWrites:writes,layerPaintEvents:paints,
        layouts:delta('LayoutCount'),layoutMs:+(delta('LayoutDuration')*1000).toFixed(2),
        taskMs:+(delta('TaskDuration')*1000).toFixed(2),elapsedMs:Math.round(delta('Timestamp')*1000)}));
      if(!base)assert.equal(writes,0,'横滑跨牌不重建可见层');
      await snap(zy?'zy-swept':'swept');
      // 不在计时窗口内截图。两版固定到同一非整数偏移，覆盖真实滑动中的十张，包括两端半透明牌。
      await touch('Start',324,y);await touch('Move',147,y);
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await snap(zy?'zy-moving':'moving');
      await touch('Cancel');await p.waitForTimeout(320);
    }
    const buttons=await p.locator('.table-icon-btn').evaluateAll(all=>all.map(e=>[e.textContent.trim(),e.offsetWidth,e.offsetHeight]));
    assert.deepEqual(buttons,[['',44,44],['',44,44]]);
    await snap('table');
    for(const id of ['#btn-nav-lock','#btn-theme'])await p.tap(id);
    await p.waitForTimeout(360);await snap('dark');
    assert.equal(await p.getAttribute('#btn-nav-lock','aria-pressed'),'false');
    assert.equal(await p.getAttribute('#btn-theme','aria-checked'),'true');
    for(const id of ['#btn-nav-lock','#btn-theme'])await p.tap(id);
    assert.equal(await p.getAttribute('#btn-nav-lock','aria-pressed'),'true');
    await p.waitForSelector('#toast.is-hidden',{state:'attached'}); // 不把锁定提示的退场算进牌扇测量
    for(const zy of [false,true]){
      if(zy)await p.evaluate(()=>MoKa.app.gotoScene('zhouyi'));
      const pre=zy?'#zy-':'#',grid=pre+'tray-grid',strip=pre+'pile-strip',cards=pre+'desk-canvas .tcard';
      const list=()=>p.locator(grid+' .tray-card:visible').evaluateAll(els=>els.map(e=>e.dataset.id));
      const count=()=>p.locator(grid+' .tray-card').count();
      await pile(strip+' .pile-item.is-active');
      const n=await count(),initial=await list();assert.equal(n,zy?64:42);assert.equal(initial.length,9);
      const order=()=>p.locator(grid+' .tray-card').evaluateAll(els=>els.map(e=>e.dataset.id));
      const original=await order();
      assert(await p.locator(grid+' .is-edge:visible .paper-rim.rim-crystal').evaluateAll(els=>els.length===9&&els.every(el=>
        getComputedStyle(el,'::before').maskImage.includes('linear-gradient') && el.style.getPropertyValue('--stock')==='#d4b885')));
      assert.equal(await p.isVisible(strip),false);assert.equal(await p.locator(cards).count(),0);await snap(zy?'zy-fan':'fan');
      const r=await p.locator(grid).boundingBox(),y=Math.round(r.y+70);
      await sweep(grid,y,zy);
      assert.deepEqual(await order(),original);
      await touch('Start',300,y);
      for(let i=1;i<=12;i++)await touch('Move',300-i*17,y);
      await touch('End');await p.waitForTimeout(335);
      assert.notDeepEqual(await list(),initial);assert.equal((await list()).length,9);assert.equal(await count(),n);
      const at=original.indexOf((await list())[0]);assert(at>0);assert.deepEqual(await list(),original.slice(at,at+9));
      await touch('Start',175,y);await touch('Move',170,y-78);await touch('Cancel');assert.equal(await count(),n);
      const lifted=await p.evaluate(y=>document.elementFromPoint(120,y).closest('.tray-card').dataset.id,y);
      await touch('Start',120,y);await touch('Move',118,y-60);await touch('Move',121,470);
      await p.waitForSelector('.fan-lift');await snap(zy?'zy-lift':'lift');
      await touch('Move',122,300);await touch('End');await p.waitForTimeout(280);
      assert.equal(await count(),n-1);assert.equal(await p.locator(cards).count(),1);
      assert.deepEqual(await order(),original.filter(id=>id!==lifted),'移除触点对应的牌，其他顺序不变');
      const box=await p.locator(cards).boundingBox();assert(Math.abs(box.x+box.width/2-122)<2 && Math.abs(box.y+box.height/2-300)<2,JSON.stringify(box));
      // 松手后立即在惯性途中截停取牌。用位标算出这一帧的真实首牌，与 DOM 槽的序号独立比对。
      const remaining=await order();
      await touch('Start',300,y);await touch('Move',235,y);await touch('Move',141,y);
      await p.evaluate(grid=>{
        const g=document.querySelector(grid),marker=g.parentElement.querySelector('.fan-range i');
        g.addEventListener('pointerdown',e=>{
          const offset=parseFloat(marker.style.transform.slice('translateX('.length))*9/100;
          const first=g.querySelectorAll('.tray-card:not([hidden])').length===9?Math.round(offset):Math.floor(offset);
          const slot=[...g.querySelectorAll('.tray-card:not([hidden])')].indexOf(e.target.closest('.tray-card'));
          window.regrab={index:first+slot,slot,label:e.target.getAttribute('aria-label')};
        },{once:true,capture:true});
      },grid);
      await touch('End');await p.touchscreen.tap(195,y);await p.waitForTimeout(400);
      const hit=await p.evaluate(()=>regrab);
      assert(hit.slot>=0 && hit.label==='抽取第 '+(hit.index+1)+' 张',JSON.stringify(hit));
      assert.deepEqual(await order(),remaining.filter(id=>id!==remaining[hit.index]),'惯性截停取到当前显示的牌');
      assert.equal(await count(),n-2);await snap(zy?'zy-drop':'drop');
      await hold(195,y);assert(await p.isVisible(strip));assert.equal(await p.locator(cards).count(),2);
      assert.deepEqual(await p.evaluate(()=>cues.splice(0)),['fanOpen','fanLift','fanLift','drop','deal','fanClose']);
      await pile(strip+' .pile-item.is-active');assert.equal(await count(),n-2);
      assert(await p.evaluate(()=>catcardBack()));await p.waitForSelector(strip);
      if(!zy){
        await pile(strip+' .pile-item:nth-child(2)');assert.equal(await count(),8);assert.equal(await p.locator(cards).count(),2);
        await p.touchscreen.tap(35,158);await p.waitForSelector(strip);await p.evaluate(()=>cues.splice(0));
      }
      console.log(pre,n,'hold, slide, cancel, lift, place, tap, fold and back OK');
    }
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.evaluate(()=>{MoKa.app.gotoScene('table');MoKa.table.playDeck(MoKa.data.findBuiltinDeck('psycho').id);MoKa.table.trayOpen_()});
    for(const [width,height] of [[320,568],[568,300],[768,1024]]){
      await p.setViewportSize({width,height});await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await snap('fan-'+width);
      assert(await p.evaluate(()=>[...document.querySelectorAll('#tray-grid .tray-card:not([hidden])')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&r.top>45})),'fan bounds '+width);
    }
    await p.evaluate(()=>{for(let i=0;i<8;i++)document.querySelector('#tray-grid .tray-card').click()});
    await p.waitForSelector('#pile-strip');assert.equal(await p.isVisible('#tray-layer'),false);
    assert.deepEqual(errors,[]);console.log('icon toggles, compact, landscape, tablet, final card OK');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
