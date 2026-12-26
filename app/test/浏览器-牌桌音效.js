// 本地 file:// 测试。保留真实媒体播放，记录播放请求和浏览器实际开始解码的事件。
'use strict';
const {chromium} = require('playwright-core');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(5000);
    await p.addInitScript(()=>{
      for(const k of ['moka.tut.pull.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset']) localStorage.setItem(k,'1');
      window.calls=[];window.started=[];window.rejected=[];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function() {
        calls.push({id:this.id,clip:this.getAttribute('src').split('/').pop().slice(0,-4),volume:this.volume});
        const result=play.call(this);
        result.catch(e=>{ if(e.name!=='AbortError') rejected.push(e.message); });
        return result;
      };
      document.addEventListener('playing',e=>started.push(e.target.id),true);
    });
    await p.goto(pathToFileURL(path.join(__dirname,'../www/index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    const wait = ms=>p.waitForTimeout(ms);
    const tap = sel=>p.locator(sel).first().tap();
    const go = s=>p.evaluate(s=>MoKa.app.gotoScene(s),s);
    let deal=0,drop=0;
    async function check(...names){
      if (names.length) await p.waitForFunction(n=>started.length >= n || rejected.length, names.length, {timeout:1800});
      else await wait(105);
      const got=await p.evaluate(()=>({calls:calls.splice(0),started:started.splice(0),rejected:rejected.splice(0)}));
      const ids=names.map(x=>{
        if(x==='deal') x=['deal','deal-2','deal-3'][deal++%3];
        if(x==='drop') x=['drop','drop-2'][drop++%2];
        return x+'-audio';
      });
      assert.deepEqual(got.calls.map(c=>c.id),ids);
      assert.deepEqual(got.started,ids);
      assert.deepEqual(got.rejected,[]);
      return got.calls[0];
    }
    await check();
    const card='#desk-canvas .tcard';
    const draw=()=>tap('#pile-strip .is-active');
    const pair=async sel=>{
      const box=await p.locator(sel).last().boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      await p.touchscreen.tap(x,y);await wait(86);await p.touchscreen.tap(x,y);
      await wait(350);
    };
    const cdp=await p.context().newCDPSession(p);
    async function drag(sel,cancel=false){
      const box=await p.locator(sel).last().boundingBox();
      const x=box.x+box.width/2, y=box.y+box.height/2;
      const send=(type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      await send('touchStart',[{x,y}]);
      await send('touchMove',[{x:x-46,y:y+17}]);
      await check();
      await send(cancel?'touchCancel':'touchEnd');
      const call=await check(...(cancel?[]:['drop']));
      if(!cancel) assert.match(call.clip,/^drop-soft(-[2-4])?$/);
      await wait(230);
    }
    // 两桌都在相同距离内做慢拖、快拖。给触摸事件显式时间，避免测试机帧率影响速度。
    async function speedDrag(sel,fast){
      const box=await p.locator(sel).last().boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      const duration=fast?44:420, start=Date.now()/1000-duration/1000;
      const send=(type,u)=>cdp.send('Input.dispatchTouchEvent',{
        type,timestamp:start+u*duration/1000,
        touchPoints:type==='touchEnd'?[]:[{x:x+(fast?-66:66)*u,y}]
      });
      await send('touchStart',0);
      for(const u of [.25,.5,.75,1])await send('touchMove',u);
      await send('touchEnd',1);
      assert.match((await check('drop')).clip,fast?/^drop-fast/:/^drop-soft/);
      await wait(235);
    }
    await draw();await check('deal');await wait(350);
    await drag(card,true);await drag(card);
    await speedDrag(card,false);await speedDrag(card,true);
    await pair(card);await check('undo');assert.equal(await p.locator(card).count(),0);
    await tap('#btn-tray');await check();
    await tap('#tray-grid .tray-card');assert.match((await check('deal')).clip,/^deal-pick(-[2-4])?$/);
    await tap('#btn-tray-close');await wait(335);await tap(card);
    await wait(330);await check('flip');
    const box=await p.locator(card).boundingBox();
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await p.mouse.down();await wait(525);await p.mouse.up();await check('turn');
    await wait(425);await pair(card);await check('undo');
    await draw();await wait(390);await check('deal');
    for (const ok of [false,true]){
      await p.evaluate(()=>MoKa.table.openPullDrawer());await tap('#pd-reset');
      await tap(ok?'.btn-ok':'.btn-cancel');await check(...(ok?['shuffle']:[]));
      assert.equal(await p.locator(card).count(),ok?0:1);
    }
    const src=()=>p.locator('#shuffle-audio').evaluate(el=>el.getAttribute('src'));
    assert.match(await src(),/^assets\/audio\/shuffle(-[bc])?\.mp3$/);
    await tap('#btn-tray');await check();await tap('#btn-tray-close');
    for(let i=0;i<4;i++){await draw();await check('deal');}
    await wait(400);await pair(card);await check('undo');
    await p.evaluate(()=>MoKa.table.resetSession(true));await tap('.btn-ok');await check('shuffle');
    assert.match(await src(),/^assets\/audio\/shuffle-3(-[bc])?\.mp3$/);
    await draw();await check('deal');
    assert(await p.locator('#shuffle-audio').evaluate(el=>el.paused));
    await wait(360);await tap(card);await drag(card); // 翻面未结束时拖走，只响放下声
    await p.evaluate(()=>MoKa.table.resetSession(false));await check();
    await draw();await wait(400);await tap(card);await go('dice');await wait(360);
    await check('deal');
    await tap('.cr-roll');await check('star-dice');await go('zhouyi');
    assert(await p.evaluate(()=>document.getElementById('star-dice-audio').paused));
    await wait(330);await tap('#zy-pile-strip .is-active');await check('deal');await wait(300);
    const zyCard='#zy-desk-canvas .tcard';
    await drag(zyCard,true);await drag(zyCard);
    await speedDrag(zyCard,false);await speedDrag(zyCard,true);
    await pair('#zy-desk-canvas .tcard');await check('undo');
    for(let i=0;i<2;i++){await tap('#zy-pile-strip .is-active');await check('deal');}
    await p.evaluate(()=>MoKa.zhouyiTable.resetSession(true));await tap('.btn-ok');await check('shuffle');
    assert.match(await src(),/^assets\/audio\/shuffle-2(-[bc])?\.mp3$/);
    // 使用真实媒体解码每一种变体。固定发牌操作间隔，避免机器负载干扰快慢档。
    await p.evaluate(()=>{
      MoKa.sounds.clear();
      window.soundClock=performance.now();
      Object.defineProperty(performance,'now',{configurable:true,value:()=>window.soundClock});
    });
    const sound=async(name,value,gap=500)=>{
      await p.evaluate(([n,v,t])=>{window.soundClock+=t; MoKa.sounds.play(n,v);},[name,value,gap]);
      return check(name);
    };
    async function variants(name,value,group,size,gap){
      const clips=[];
      for(let i=0;i<size*2+1;i++){
        const {clip,volume}=await sound(name,value,gap);
        assert(!clips.slice(-Math.floor(size/2)).includes(clip),clip);
        assert.match(clip,new RegExp('^'+group+'(-[2-'+size+'])?$'));
        if (gap===120) assert(volume<.85);
        clips.push(clip);
      }
      assert.equal(new Set(clips).size,size);
    }
    await variants('deal','pile','deal',8);
    await variants('deal','pile','deal-fast',5,120);
    await variants('deal','pick','deal-pick',4);
    for(const name of ['flip','turn','undo']) await variants(name,null,name,3);
    const speeds=await p.evaluate(()=>{
      const point=(timeStamp,clientX)=>({timeStamp,clientX,clientY:50});
      const sample=(points)=>{
        const drag=MoKa.sounds.trackDrag(point(0,0));
        for(const [t,x] of points.slice(0,-1)) drag.move(point(t,x));
        return drag.release(point(...points.at(-1)));
      };
      return [sample([[500,70],[510,71]]),sample([[70,31],[80,33]]),sample([[25,45],[30,45]]),
              sample([[25,110],[145,110]]),sample([[25,110],[105,120],[135,120]]),sample([[1000,5],[1040,140],[1044,140]])];
    });
    assert(speeds[3]===0 && speeds[4]<.22 && speeds[5]>.85,JSON.stringify(speeds));
    await variants('drop',speeds[0],'drop-soft',4);
    await variants('drop',speeds[1],'drop',4);
    await variants('drop',speeds[2],'drop-fast',4);
    let last=0;
    for (const size of [1,2,3,4,5,6,8,10,13,17,22,28,36,78]) {
      const clips=[];
      for(let j=0;j<6;j++){
        await p.evaluate(()=>MoKa.sounds.clear());
        const {clip}=await sound('shuffle',size);
        assert.match(clip,new RegExp('^shuffle'+(size===1?'':'-'+Math.min(size,36))+'(-[bc])?$'));
        assert.notEqual(clip,clips.at(-1));clips.push(clip);
        const duration=await p.locator('#shuffle-audio').evaluate(el=>el.duration);
        assert(j||size===78 ? duration===last : duration>last);
        last=duration;
      }
      assert.equal(new Set(clips).size,3);
    }
    await p.evaluate(()=>{
      delete performance.now;
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      MoKa.sounds.play('deal');
      delete document.hidden;
    });
    await check();assert(await p.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>a.paused)));
    await p.evaluate(()=>MoKa.zhouyiDice.roll());await check('zhouyi');
    await go('dice');await p.emulateMedia({reducedMotion:'reduce'});
    await tap('.cr-roll');await check();
    assert.deepEqual(errors,[]);
    console.log('77 段解码、变体避重、手选与连发、两桌拖放与取消、松手速度与急停、翻转、正背面双击撤回、13档重洗与取消、跨场景取消、星骰与周易播放通过');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
