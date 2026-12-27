// NODE_PATH=... CHROMIUM=... SHOT_DIR=... node test/浏览器-牌扇开合.js
'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{
      for(const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'])localStorage.setItem(k,'1');
    });
    await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    const snap=async name=>{
      if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,'fold-'+name+'.png')});
    };
    await p.evaluate(()=>{
      const {data,table}=MoKa;
      for(const key of ['lovearmour','zy64'])data.setDeckBack(data.findBuiltinDeck(key).id,
        {edge:true,paper:{finish:'crystal',depth:100,mode:'custom',color:'#d4b885'}});
      table.playDeck(data.findBuiltinDeck('lovearmour').id);
      // 用真实时间轴精确定位到若干帧，避免慢机截图时错过中间态。
      window.sample=(t,action)=>{
        const scene=document.querySelector('.scene.is-active');
        const api=scene.id==='scene-zhouyi'?MoKa.zhouyiTable:MoKa.table;
        if(action==='open')api.trayOpen_();
        if(action==='close')api.trayClose();
        const layer=scene.querySelector('.tray-layer:not(.is-hidden)'),strip=scene.querySelector('.pile-strip-wrap');
        const rect=el=>{const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.width,r.height]};
        const tracks=[...layer.getAnimations({subtree:true}),...strip.getAnimations()];
        if(t!=null)for(const a of tracks){a.pause();a.currentTime=t*a.effect.getTiming().duration;}
        const cards=[...layer.querySelectorAll('.tray-card:not([hidden])')];
      return {cards:cards.map(rect),pile:rect(strip.querySelector('.is-active .ps-face')),
          animations:tracks.map(a=>[a.effect.target.className,a.transitionProperty,a.effect.getTiming().duration]),
          strip:+getComputedStyle(strip).opacity,base:+getComputedStyle(layer.querySelector('.fan-base')).opacity,
          shadow:!!layer.querySelector('.fan-shadow'),exit:layer.classList.contains('fan-exit'),
          count:tracks.length,fan:scene.classList.contains('fan-open'),remaining:api.snapshot_().tableCards};
      };
    });
    const frame=(t,action)=>p.evaluate(([t,action])=>sample(t,action),[t,action]);
    const span=f=>f.cards.at(-1)[0]-f.cards[0][0];
    function same(a,b){
      assert.equal(a.length,b.length);
      a.forEach((r,i)=>r.forEach((v,j)=>assert(Math.abs(v-b[i][j])<.6,`${i}/${j}: ${v} vs ${b[i][j]}`)));
    }
    for(const scene of ['table','zhouyi']) {
      if(scene==='zhouyi')await p.evaluate(()=>MoKa.app.gotoScene('zhouyi'));
      await p.waitForFunction(()=>!document.querySelector('.scene.is-active').getAnimations().length);
      const origin=await frame(0,'open');
      assert.equal(origin.cards.length,9);assert(origin.shadow && origin.fan && !origin.exit);
      same(origin.cards.map(r=>r.slice(0,3)),origin.cards.map(()=>origin.pile.slice(0,3)));
      assert.equal(origin.strip,1);assert.equal(origin.base,0);
      const lift=await frame(.22);await snap(scene+'-lift');
      assert(lift.strip>0&&lift.strip<1&&lift.base>0&&lift.base<1);
      const spread=await frame(.45);await snap(scene+'-spread');
      const open=await frame(.98);
      assert(span(origin)<span(lift)&&span(lift)<span(spread)&&span(spread)<span(open));
      assert.equal(open.strip,0);assert.equal(open.base,1);
      const mid=await frame(.47);
      const reverse=await frame(null,'close');
      assert(reverse.exit&&!reverse.fan);same(reverse.cards,mid.cards);
      const back=await frame(.78);same(back.cards,lift.cards);await snap(scene+'-return');
      const resumed=await frame(null,'open');same(resumed.cards,back.cards);
      assert(!resumed.exit&&resumed.fan&&resumed.remaining===0);
      await p.waitForFunction(()=>!document.querySelector('.fan-shadow,.fan-exit'));
      assert.equal((await frame()).count,0);
      await frame(null,'close');
      await p.waitForFunction(()=>!document.querySelector('.fan-exit'));
      assert(await p.isVisible('.scene.is-active .pile-strip'));
      console.log(scene,'堆面、抬升、开扇、双向中断、退场清理 OK');
    }
    // 关闭声音模块后，仍能在开到一半时直接开始横滑，且同步按下不跳位。
    await p.evaluate(()=>{MoKa.sounds=undefined});
    const mid=await frame(.42,'open');
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:x==null?[]:[{x,y}]});
    const [x,y]=mid.cards[5];
    await touch('Start',x,y);same((await frame()).cards,mid.cards);
    await touch('Move',x-50,y);
    await p.waitForFunction(()=>parseFloat(document.querySelector('.scene.is-active .fan-range i').style.transform.slice(11))>0);
    assert.equal(await p.locator('.fan-shadow,.fan-exit').count(),0);
    await touch('Cancel');
    await p.waitForFunction(()=>!document.querySelector('.scene.is-active .tray-grid').getAnimations({subtree:true}).length);
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    await p.evaluate(()=>MoKa.zhouyiTable.trayClose());
    const reduced=await frame(null,'open');
    assert.equal(reduced.count,0,JSON.stringify(reduced.animations));assert.equal(reduced.cards.length,9);assert.equal(reduced.remaining,0);
    await p.evaluate(()=>MoKa.zhouyiTable.trayClose());
    assert.equal(await p.locator('.fan-shadow,.fan-exit,.fan-open').count(),0);
    assert.deepEqual(errors,[]);console.log('无音效、触摸接管和减少动态 OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
