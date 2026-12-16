// node test/浏览器-水晶与原图.js；需 playwright-core，设置 CHROMIUM、CATCARD_STORE、SHOT_DIR。
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const www = path.resolve(__dirname,'../www'), store = process.env.CATCARD_STORE;
const shots = process.env.SHOT_DIR;
(async () => {
  const b = await chromium.launch({executablePath:process.env.CHROMIUM, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'zh-CN'});
    const errors=[]; p.on('pageerror', e=>{ errors.push(e.message);console.error(e); });
    await p.route('**/*', async r=>{
      const u = new URL(r.request().url());
      const remote = u.hostname==='yves11923331.github.io' && u.pathname.startsWith('/CatCard-Store/');
      if ((!remote && u.hostname!=='localhost') || (remote && !store)) return r.abort();
      const base = remote ? path.resolve(store) : www;
      const f=path.resolve(base,decodeURIComponent(u.pathname.slice(remote?'/CatCard-Store/'.length:1)) || 'index.html');
      if (!f.startsWith(base+'/') || !fs.existsSync(f)) return r.fulfill({status:404,body:''});
      await r.fulfill({path:f,headers:{'access-control-allow-origin':'*'}});
    });
    await p.addInitScript(()=>{
      ['moka.tut.pull.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'].forEach(k=>localStorage.setItem(k,'1'));
      localStorage.setItem('moka.dice','old');
    });
    const wait=ms=>p.waitForTimeout(ms);
    const snap=async name=>{if(shots){ await wait(350);await p.screenshot({path:path.join(shots,name+'.png')}); }};
    const go=n=>p.evaluate(n=>MoKa.app.gotoScene(n),n);
    await p.goto('http://localhost/');await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(2800);
    await go('dice');await p.click('.cr-roll');await p.waitForSelector('#crystal-dice[aria-busy="false"]');
    assert.equal(await p.locator('.cr-sky canvas').count(),3);await snap('astro');
    await p.click('.cr-colors');await p.locator('[data-color="planet"]').evaluate(el=>{el.value='#34a789';el.dispatchEvent(new Event('input'));});
    await snap('colors');await p.click('.cr-roll');
    await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(3000);
    assert.equal(await p.inputValue('[data-color="planet"]'),'#34a789');assert.equal(await p.evaluate(()=>localStorage.getItem('moka.dice')),'old');
    await go('dice');await p.emulateMedia({reducedMotion:'reduce'});
    for(const [width,height] of [[320,568],[412,915],[1280,720]]) {
      await p.setViewportSize({width,height});
      const ok=await p.evaluate(()=>{
        const el=document.querySelector('#crystal-dice');return el.scrollWidth<=el.clientWidth+1 && !!el.clientWidth && el.querySelector('canvas').getBoundingClientRect().width>55;
      });assert(ok, '布局 '+width);
    }
    await p.setViewportSize({width:390,height:844});
    await go('zhouyi');await wait(800);
    const result=await p.evaluate(()=>{
      document.querySelector('#zy-guide-skip').click();
      let calls=0;const fn=MoKa.zhouyi.setYao;MoKa.zhouyi.setYao=n=>{calls++;fn(n);};
      document.querySelector('#zy-btn-dice').click();document.querySelector('#zy-crystal').click();
      return [calls,MoKa.zhouyi._state().yao,+document.querySelector('[data-die="yao"]').dataset.value];
    });assert.equal(result[0],2);assert.equal(result[1],result[2]);assert(result[1]>=1 && result[1]<=6);await snap('yao');
    await p.emulateMedia({reducedMotion:'no-preference'});
    await p.evaluate(()=>{MoKa.zhouyi.clearYao();MoKa.zhouyiDice.roll();MoKa.zhouyi.hideDice();});await wait(850);assert.equal(await p.evaluate(()=>MoKa.zhouyi._state().yao),0);
    console.log('三骰投掷、调色持久化、小屏及横屏、周易减动画单次取爻与取消通过');
    if(store){
      await go('shop');await p.click('[data-shop-toggle="lightcone3"]');await p.click('[data-shop-install="lightcone3"]');
      const done=async()=>{await p.waitForFunction(()=>!MoKa.shop._state.busy,null,{timeout:160000});assert(!await p.evaluate(()=>MoKa.shop._state.errors.lightcone3),await p.evaluate(()=>MoKa.shop._state.errors.lightcone3));};
      await done();await p.click('[data-shop-toggle="lightcone3"]');await snap('original');
      const hash=await p.evaluate(()=>MoKa.data.listDeckSummaries().find(d=>d.storeId==='lightcone3').id);
      await p.click('[data-shop-original="lightcone3"]');await done();assert.match(await p.innerText('.shop-original'),/已离线/);
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(2700);
      await p.evaluate(id=>{const d=MoKa.data.findDeck(id);document.querySelector('#meaning-layer').classList.remove('is-hidden');MoKa.table.openViewer(d.cards[0],false,id);},hash);
      await p.waitForFunction(()=>{const i=document.querySelector('.mv-face img');return i&&i.src.startsWith('blob:')&&i.naturalWidth>900;});
      const dims=await p.evaluate(()=>{const i=document.querySelector('.mv-face img');return [i.naturalWidth,i.naturalHeight,i.style.objectFit];});assert.equal(dims[2],'contain');await snap('full');
      console.log('实际安装三星牌组、下载4个分片、重启后离线原图',dims);
      // 用跨导航持久化的模拟系统队列验证 WebView 被销毁后不会重复下载。
      const entry=JSON.parse(fs.readFileSync(path.join(store,'catalog.json'),'utf8')).decks.find(d=>d.id==='ziwei28');
      const pack=fs.readFileSync(path.join(store,entry.pack));
      await p.addInitScript(({entry,base64})=>{
        const key='mockAndroidTask';
        window.CatCardDownloads={
          enqueue(path){if(path!==entry.pack) return false;if(!localStorage[key]){localStorage[key]='pending';localStorage.attempts=String(1+Number(localStorage.attempts||0));}return true;},
          status(){return localStorage[key]==='pending' ? -3 : -1;},
          read(path,offset){return btoa(atob(base64).slice(offset,offset+8192));},
          release(){localStorage.removeItem(key);}
        };
      },{entry,base64:pack.toString('base64')});
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await go('shop');
      await p.evaluate(()=>document.querySelector('[data-shop-toggle="ziwei28"]')?.click());
      await p.waitForFunction(()=>MoKa.shop._state.catalog);
      await p.evaluate(()=>{if(!document.querySelector('[data-shop-install="ziwei28"]'))document.querySelector('[data-shop-toggle="ziwei28"]').click();document.querySelector('[data-shop-install="ziwei28"]').click();});
      await p.waitForFunction(()=>localStorage.mockAndroidTask==='pending' && MoKa.shop._state.status.includes('等待'));
      await p.evaluate(()=>{localStorage.mockAndroidTask='complete';});
      await p.reload();await p.waitForFunction(()=>window.MoKa?.data?.listDeckSummaries && !localStorage.mockAndroidTask && MoKa.data.listDeckSummaries().some(d=>d.storeId==='ziwei28'));
      assert.equal(await p.evaluate(()=>localStorage.attempts),'1');
      assert.equal(await p.evaluate(()=>localStorage.getItem('moka.shop.job.v1')),null);
      console.log('模拟 Android 排队 → WebView 重建 → 分块读回并安装通过，任务只创建一次');
    }
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
