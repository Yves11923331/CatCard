// CHROMIUM=… CATCARD_STORE=… [SHOT_DIR=…] node test/浏览器-商店与词典.js
// 请求只读本地仓库，故障注入仅存在于测试浏览器。
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const www = path.resolve(__dirname,'../www'), store = process.env.CATCARD_STORE || path.resolve(www,'../../../CatCard-Store');
const catalog = JSON.parse(fs.readFileSync(path.join(store,'catalog.json')));
const demo = catalog.decks.find(d=>d.id==='ziwei28');
const shotDir = process.env.SHOT_DIR;
(async()=>{
  const b = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const page=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    let resumed=false;
    let network='ok', attempts=0, catalogs=0, release, version=demo.version;
    const prism=catalog.decks.find(d=>d.id==='prism78');
    const stalePack='packs/prism78/1.1.0.zip';
    const prismRequests=[];
    page.setDefaultTimeout(10000);
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());
      const shop=u.hostname==='yves11923331.github.io' && u.pathname.startsWith('/CatCard-Store/');
      if(!shop && u.hostname!=='localhost') return route.abort();
      const root=shop ? store : www;
      const f=path.resolve(root,decodeURIComponent(u.pathname.slice(shop?'/CatCard-Store/'.length:1)) || 'index.html');
      if(shop && f.includes('/packs/prism78/') && f.endsWith('.zip')) {
        prismRequests.push(path.relative(store,f));
        if(network==='stale' && f===path.join(store,stalePack)) return route.fulfill({status:404,headers:{'access-control-allow-origin':'*'},body:''});
      }
      if(!f.startsWith(root+'/') || !fs.existsSync(f)) return route.fulfill({status:404,body:''});
      const headers={'access-control-allow-origin':'*'};
      if(shop&&f.endsWith('catalog.json')) {
        catalogs++;
        if(network==='malformed') return route.fulfill({headers,json:{format:1,decks:[{id:'broken'}]}});
        const copy=JSON.parse(JSON.stringify(catalog));
        if(network==='stale' && !u.searchParams.has('refresh')) {
          Object.assign(copy.decks.find(d=>d.id==='prism78'),{version:'1.1.0',pack:stalePack,sha256:'0'.repeat(64),size:123});
        }
        copy.decks.find(d=>d.id===demo.id).version=version;
        if(network==='withdrawn') copy.decks=copy.decks.filter(d=>d.id!==demo.id);
        return route.fulfill({headers,json:copy});
      }
      if(shop && f.endsWith('.zip')) {
        attempts++;
        if(network==='range') {
          const pack=fs.readFileSync(f);
          if(attempts===1) return route.fulfill({headers,body:pack.subarray(0,12345)});
          resumed=route.request().headers().range==='bytes=12345-';
          return route.fulfill({headers,status:206,body:pack.subarray(12345)});
        }
        if(network==='hold') await new Promise(r=>{release=r;});
        if(network==='retry' && attempts===1) return route.fulfill({status:503,headers,body:''});
      }
      await route.fulfill({path:f,headers});
    });
    await page.addInitScript(()=>{
      ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'].forEach(k=>localStorage.setItem(k,'1'));
      Object.defineProperty(navigator,'onLine',{get:()=>!localStorage.simOffline});
    });
    const snap=async name=>{
      if(shotDir) {await page.waitForTimeout(250);await page.screenshot({path:path.join(shotDir,name+'.png')});}
    };
    const boot=async()=>{
      await page.goto('http://localhost/');
      await page.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});
      await page.waitForSelector('#splash',{state:'hidden'});
    };
    const go=n=>page.evaluate(n=>MoKa.app.gotoScene(n),n);
    const idle=()=>page.waitForFunction(()=>!MoKa.shop._state.syncing&&!MoKa.shop._state.busy);
    const click=selector=>page.click(selector);
    const mode=async offline=>page.evaluate(off=>{
      if(off) localStorage.simOffline='1'; else delete localStorage.simOffline;
      dispatchEvent(new Event(off?'offline':'online'));
    },offline);
    const theme=t=>page.evaluate(t=>document.documentElement.dataset.uiTheme=t,t);
    const verify=async label=>{
      const bad=await page.evaluate(()=>{
        const active=document.querySelector('.scene.is-active');
        return [active,...active.querySelectorAll('button, .cr-book, .cr-scroll, .cr-term, .shop-scroll, .shop-deck, .shop-deck-detail, .cr-definition, .cr-words, .cr-symbols')]
          .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
          .map(el=>[el.className,el.clientWidth,el.scrollWidth]);
      });
      assert.deepEqual(bad,[],label);
    };
    const widths=[[320,568],[360,740],[390,844],[568,320],[768,1024],[1280,720]];
    await boot();await go('dice');
    assert.equal(await page.evaluate(()=>document.getElementById('tabbar').style.display),'none','星骰场景不显示通用底栏');
    assert(await page.evaluate(()=>{
      const bar=document.querySelector('.cr-bar');
      return !!bar && bar.querySelectorAll('button').length===3 &&
        bar.querySelector('.cr-shot').disabled===true &&
        bar.querySelector('.cr-roll').textContent.trim()==='收骰';
    }),'星骰底部有截图 / 投掷 / 词典；未投掷时截图不可用');
    await click('.cr-lookup');
    assert.equal(await page.isVisible('.cr-bar'),false,'词典页不显示底部操作条');
    const terms=await page.evaluate(()=>{
      const found=[];
      for(let k=0;k<3;k++) {
        document.querySelector('[data-group="'+k+'"]').click();
        for(let i=0;i<12;i++) {
          document.querySelector('[data-meaning="'+i+'"]').click();
          const article=document.querySelector('.cr-definition');
           const title=article.querySelector('h2').textContent;
           const words=article.querySelectorAll('.cr-words span').length;
           const primary=article.querySelectorAll('.cr-words .cr-primary span').length;
           const secondary=article.querySelectorAll('.cr-words .cr-secondary span').length;
           const context=article.querySelector('.cr-context')?.textContent.trim() || '';
           const basic=article.querySelectorAll('div:not([hidden]) > p').length;
          article.querySelector('[data-level="1"]').click();
          const advanced=article.querySelector('.cr-tech').offsetHeight>0 && article.querySelector('.cr-pair').offsetHeight>0;
          article.querySelector('[data-level="0"]').click();
           found.push([title,words,primary,secondary,context,basic,advanced]);
        }
      }
      return found;
    });
    assert.equal(new Set(terms.map(t=>t[0])).size,36);
    assert(terms.every(t=>t[1]===10 && t[2]===3 && t[3]===7 && t[4] && t[5]===3 && t[6]),'每个词条保留十词并标出三主七辅及问法提示');
    // 联读仍按宫位→行星→星座给出主词与问法，不因查词切换而丢失三骰结果。
    await click('.cr-back');
    await page.evaluate(()=>{ window.draws=[3,7,6]; MoKa.random.int=()=>window.draws.shift(); });
    await click('.cr-roll');
    assert.equal(await page.textContent('.cr-roll'),'投掷');
    await click('.cr-roll'); await page.waitForSelector('#crystal-dice[aria-busy="false"]');
    await click('.cr-explain');
    const reading=await page.locator('.cr-reading [data-read]').evaluateAll(es=>es.map(e=>({k:e.dataset.read,text:e.innerText})));
    assert.deepEqual(reading.map(x=>Number(x.k)),[2,0,1],'三骰联读顺序保持宫位、行星、星座');
    const expectedReading=await page.evaluate(()=>[2,0,1].map(k=>{
      const item=MoKa.diceLexicon[k][[3,7,6][k]];
      return {k,primary:item.primary,context:item.context};
    }));
    assert(reading.every(x=>{
      const item=expectedReading.find(e=>e.k===Number(x.k));
      return item.primary.every(word=>x.text.includes(word))&&x.text.includes(item.context);
    }),'联读每项包含对应三主词与具体问法');
    await click('.cr-back');
    const skyBeforeRoll=await page.evaluate(()=>document.querySelector('.cr-sky').getBoundingClientRect().top);
    await page.evaluate(()=>{window.draws=[10,8,11];MoKa.random.int=()=>window.draws.shift();});
    await click('.cr-roll');assert.equal(await page.textContent('.cr-roll'),'投掷');await click('.cr-roll');await snap('星骰');
    const skyAfterRoll=await page.evaluate(()=>document.querySelector('.cr-sky').getBoundingClientRect().top);
    assert(Math.abs(skyAfterRoll-skyBeforeRoll)<=0.5,'投掷前后星骰舞台不跳动');
    assert.equal(await page.evaluate(()=>document.querySelector('.cr-shot').disabled),false,'投掷后截图可用');
    for(const [i,n] of ['北交点','射手座','第十二宫'].entries()) {
      await click('[data-lookup="'+i+'"]');
      assert.equal(await page.textContent('.cr-term h2'),n);
      await click('[data-meaning="0"]');await click('.cr-home');
      assert.equal(await page.textContent('.cr-term h2'),n);
      await page.evaluate(()=>MoKa.app.back());
      assert(await page.isVisible('.cr-roll'));
    }
    await click('.cr-lookup');await snap('星骰词典');await click('[data-group="2"]');
    for(const [width,height] of widths) {
      await page.setViewportSize({width,height});await verify('词典 '+width);await snap('词典'+width);
      await click('.cr-back');await verify('星骰 '+width);await click('.cr-lookup');await click('[data-group="2"]');
    }
    await theme('dark');await page.setViewportSize({width:390,height:844});await snap('星骰词典深色');
    await page.keyboard.press('Escape');assert(await page.isVisible('.cr-sky'));
    assert.deepEqual(await page.locator('.cr-trio strong').allTextContents(),['北交点','射手座','第十二宫']);
    const [shotDownload]=await Promise.all([page.waitForEvent('download'),click('.cr-shot')]);
    assert.match(shotDownload.suggestedFilename(),/^猫卡-星骰-\d{8}-\d{4}\.png$/);
    const shotBuffer=fs.readFileSync(await shotDownload.path());
    const shotW=await page.evaluate(()=>MoKa.diceShot._stageGeom_.W);
    assert.equal(shotBuffer.readUInt32BE(16),shotW,'星骰截图宽与模块一致');
    assert(shotBuffer.readUInt32BE(16)>shotBuffer.readUInt32BE(20),'词义池在星骰侧边（横向构图）');
    if(shotDir) await shotDownload.saveAs(path.join(shotDir,'星骰截图.png'));
    await page.waitForFunction(()=>document.getElementById('toast').textContent==='已保存');
    const sharePath=await page.evaluate(async()=>{
      const calls=[];
      window.LotFile={
        saveBinary:(name,mime,b64)=>{calls.push(['save',name,mime,b64.length]);return 'OK:'+name;},
        shareFile:(fn,mime)=>{calls.push(['share',fn,mime]);}
      };
      let toast='';
      try { await MoKa.dice.shot(); toast=document.getElementById('toast').textContent; }
      finally { delete window.LotFile; }
      return {calls,toast};
    });
    assert.equal(sharePath.toast,'已保存','截图成功只提示「已保存」');
    assert.deepEqual(sharePath.calls.map(c=>c[0]),['save','share'],'截图存盘后接神签同一条原生分享通道');
    assert.match(sharePath.calls[0][1],/^猫卡-星骰-\d{8}-\d{4}\.png$/);
    assert.equal(sharePath.calls[0][2],'image/png');
    assert.equal(sharePath.calls[1][1],sharePath.calls[0][1]);
    assert.equal(sharePath.calls[1][2],'image/png');
    await go('table');
    assert.equal(await page.evaluate(()=>document.getElementById('tabbar').style.display),'','离开星骰后通用底栏恢复');
    console.log('全部 36 个词条、216 个词义位置、掷后直达与返回、六种视口、底栏三键、侧边词义池截图与分享通过');
    await theme('light');await mode(true);await go('shop');
    await page.waitForFunction(()=>[...document.querySelectorAll('.shop-deck-cover img')].filter(i=>i.naturalWidth>0).length===MoKa.shopSnapshot.decks.length);
    assert.deepEqual(await page.evaluate(()=>MoKa.shopSnapshot.decks.map(d=>d.id)),catalog.decks.map(d=>d.id));
    assert(await page.evaluate(()=>Object.entries(MoKa.originalsV1.decks).every(([id,base])=>{
      const current=MoKa.shopSnapshot.decks.find(d=>d.id===id);
      const parts=entry=>MoKa.shopMedia.parts(entry);
      return parts({id,sha256:base.sha256})?.length===base.parts.length &&
        parts(current)?.length===base.parts.length && parts({...current,sha256:'0'.repeat(64)})===null;
    })), '光锥原始包与已核对牌面的新版可选装原图，未知整包不显示下载入口');
    assert.equal(catalogs,0);await snap('商店离线');
    const expand='[data-shop-toggle="ziwei28"]', install='[data-shop-install="ziwei28"]';
    await click(expand);assert(await page.isDisabled(install));
    await mode(false);await click('.shop-refresh');await idle();assert.equal(catalogs,1);
    network='hold';await click(install);await page.waitForSelector('[data-shop-cancel]');
    await click('[data-shop-filter="installed"]');await click('[data-shop-cancel]');await idle();
    release();await page.waitForTimeout(150);
    assert(!await page.evaluate(()=>MoKa.data.listDeckSummaries().some(d=>d.storeId)));
    await click('.shop-retry');await click(expand);network='retry';attempts=0;
    await click(install);await idle();assert.equal(attempts,2);
    const owner=()=>page.evaluate(()=>{
      const s=MoKa.data.listDeckSummaries().find(d=>d.storeId==='ziwei28');
      if(!s) return null;
      return [s.id,s.storeVersion,MoKa.data.isOnTable(s.id),MoKa.data.findDeck(s.id).useRev];
    });
    const [id,v,on,rev]=await owner();assert.equal(v,demo.version);assert(on);
    await click('[data-shop-filter="installed"]');await click(expand);
    await click('[data-shop-option="table"]');await click('[data-shop-option="rev"]');
    await page.evaluate(()=>MoKa.data.flushPersist());assert.deepEqual(await owner(),[id,v,false,!rev]);
    await click('[data-shop-view]');assert(await page.isVisible('#lib-deck'));
    await click('#btn-back-home');assert(await page.isVisible('[data-shop-view]'));
    assert(!await page.locator('#shop-page [data-shop-delete]').count());
    network='ok';version='2.0.0';await click('.shop-refresh');await idle();await click('[data-shop-filter="updates"]');
    await click(expand);assert.match(await page.textContent(install),/更新至/);await snap('商店可更新');
    network='range';attempts=0;
    await click(install);await idle();assert(resumed);assert.deepEqual(await owner(),[id,version,false,!rev]);
    network='malformed';await click('.shop-refresh');await idle();assert(await page.isVisible('.shop-warn'));
    await mode(true);const requests=catalogs;await boot();await go('shop');assert.equal(catalogs,requests);
    assert.deepEqual(await owner(),[id,version,false,!rev]);
    await click('[data-shop-filter="installed"]');await click(expand);
    assert.equal(await page.getAttribute('[data-shop-option="table"]','aria-checked'),'false');
    assert.equal(await page.getAttribute('[data-shop-option="rev"]','aria-checked'),String(!rev));
    assert.match(await page.innerText('.shop-badge'),/2\.0\.0/);
    await snap('商店已安装');await click('.shop-rights-h');
    for(const [width,height] of widths) {
      await page.setViewportSize({width,height});await verify('商店 '+width);await snap('商店'+width);
    }
    await page.setViewportSize({width:390,height:844});await theme('dark');await snap('商店深色');
    await mode(false);network='withdrawn';await click('.shop-refresh');await idle();
    assert(await page.isVisible('[data-shop-view]'));assert.equal(await page.locator(install).count(),0);
    // 不发外网请求。模拟旧快照指向已删除的棱光塔罗包，恢复后须按新包长度和摘要验证。
    network='stale';await click('.shop-refresh');await idle();
    const oldCount=catalogs;
    await click('[data-shop-filter="all"]');await click('[data-shop-toggle="prism78"]');
    await click('[data-shop-install="prism78"]');
    await page.waitForFunction(()=>!MoKa.shop._state.busy,null,{timeout:60000});
    assert.deepEqual(prismRequests,[stalePack,prism.pack]);
    assert.equal(catalogs,oldCount+1);
    assert.deepEqual(await page.evaluate(()=>MoKa.data.listDeckSummaries().filter(d=>d.storeId==='prism78').map(d=>d.storeVersion)),[prism.version]);
    console.log('棱光塔罗 1.1.0 失效地址自动恢复至 '+prism.version+'，仅安装一次');
    network='withdrawn';
    // 分别模拟下载管理器停用、已经收到取消的回调迟到，以及回退到前台桥的成功安装。
    await page.addInitScript(()=>{
      window.CatCardDownloads={
        enqueue(){return !!window.missingOnce;},release(){},
        status(){
          if(!window.missingOnce)throw new Error('不应再次查询未入队的任务');
          window.missingOnce=false;return -404;
        }
      };
      window.CatCard={
        shopCancel(id){window.abortedId=id;},
        shopFetch(id,url){
          if(url.endsWith('.zip')&&!window.allowTransfer){window.heldId=id;return;}
          fetch(url).then(r=>r.arrayBuffer()).then(data=>{
            const bytes=new Uint8Array(data);
            let raw='';
            for(let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
            window.__catcardShopRecv(id,'1',btoa(raw),'');
          });
        }
      };
    });
    await boot();await go('shop');await idle();
    const installNew='[data-shop-install="mingtu"]';
    await click('[data-shop-toggle="mingtu"]');await click(installNew);
    await page.waitForFunction(()=>window.heldId);
    await click('[data-shop-cancel]');await idle();
    assert(await page.evaluate(()=>{
      window.__catcardShopRecv(window.heldId,'1','AA==','');
      window.allowTransfer=true;window.missingOnce=true;
      return window.heldId===window.abortedId&&!MoKa.shop._state.errors.mingtu && !localStorage.getItem('moka.shop.job.v1');
    }));
    const beforeRecovery=catalogs;
    await click(installNew);await idle();
    assert.equal(catalogs,beforeRecovery+1,'系统下载器 404 后刷新一次再由 HTTPS 桥下载');
    assert.equal(await page.evaluate(()=>MoKa.data.listDeckSummaries().filter(d=>d.storeId==='mingtu').length),1);
    console.log('模拟 Android 系统下载器停用、取消、旧回调与 HTTPS 桥重试通过');
    assert.deepEqual(errors,[]);
    console.log('首开离线、网页取消、重试与断点续传、牌库往返、原地更新、损坏清单与冷启动、下架后本机管理通过');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
