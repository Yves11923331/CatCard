// 使用隔离浏览器和模拟的 Android 更新桥，不下载或取消设备上的任何任务。
'use strict';
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(6000);
    await p.addInitScript(()=>{
      for (const key of ['pull.v1','gestures.v1','pull.zhouyi.v1','gestures.zhouyi.v1','reset']) localStorage.setItem('moka.tut.'+key,'1');
      window.transfer={state:'none'};window.cancels=0;
      window.CatCardDownloads={
        startUpdate(url,version) {window.transfer={state:'running',version,total:1000,got:634};return true;},
        updateStatus() {return JSON.stringify(window.transfer);},
        cancelUpdate(version) {
          if (version!==window.transfer.version || window.transfer.state==='done' || window.refuse) return false;
          window.transfer={state:'none'};window.cancels++;return true;
        }
      };
    });
    await p.goto(pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname,'../www'),'index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    const shot=async name=>{if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')});};
    const click=id=>p.click('#'+id);
    const check=async selector=>{
      const box=await p.locator(selector).boundingBox();
      assert(box && box.height>=44 && box.x>=0 && box.x+box.width<=p.viewportSize().width+1,selector+JSON.stringify(box));
    };
    const motif=await p.evaluate(()=>{
      MoKa.shop.latestApp=async()=>({version:'9.0.0',apk:'https://example.invalid/catcard.apk'});
      MoKa.app.gotoScene('library');
      const d=MoKa.data.listDeckOverviews().find(d=>d.name==='Motif');
      MoKa.library.goDeck(d.id);
      return {id:d.id,count:d.cardCount};
    });
    for(const [width,theme] of [[360,'light'],[320,'dark']]) {
      await p.setViewportSize({width,height:800});
      await p.evaluate(t=>document.documentElement.dataset.uiTheme=t,theme);
      await check('#btn-add-card');await check('#lib-deck .btn-deck-more');
      assert.equal(await p.locator('#lib-deck .deck-actions, #btn-del-deck').count(),0);
      await shot('deck-'+theme);
      await p.click('#lib-deck .btn-deck-more');
      for(const id of ['btn-deck-clone','btn-deck-import','btn-deck-export','btn-del-deck'])await check('#'+id);
      assert.equal(await p.textContent('#dm-name'),'Motif');
      assert.equal(await p.textContent('#deck-more .dm-head small'),motif.count+' 张猫卡');
      assert(await p.isVisible('#deck-more .dm-back .tcard-back'));
      await shot('more-'+theme);
      await p.keyboard.press('Escape');
      assert(!await p.isVisible('#deck-more'));
      assert(await p.isVisible('#lib-deck.is-active .btn-deck-more:focus'));
      await click('btn-deck-settings');await check('#btn-back-save');await shot('save-'+theme);await click('btn-back-save');
    }
    await click('btn-back-home');
    const target=await p.evaluate(()=>{
      const d=MoKa.data.createDeck('可删除测试 · 这是一个很长很长的测试牌组名字，用于检查换行');
      MoKa.data.addCard(d.id,{name:'原卡'});
      window.LotFile={pickImport:()=>true,getImportStatus:()=>'done',
        getImportResult:()=>JSON.stringify({app:'moka',kind:'moka-deck-v1',deck:{name:'文件牌组',cards:[{name:'追加卡'}]}})};
      return {id:d.id,name:d.name};
    });
    const home=p.locator('#lib-home');
    const more=id=>home.locator(`.btn-deck-more[data-id="${id}"]`);
    const count=id=>p.evaluate(id=>MoKa.data.findDeck(id)?.cards.length,id);
    assert.equal(await home.locator('.btn-clone').count(),0);
    const initial=await p.evaluate(()=>MoKa.data.tableDeckIds());
    // 鼠标在同一控件内拖过阈值，松手仍然会收到浏览器的 click；不能打开、勾选或进入管理。
    const box=home.locator('.deck-box').first();
    const menu=box.getByRole('button',{name:'更多',exact:true});
    assert(await menu.evaluate(b=>!b.textContent.trim() && !!b.querySelector('svg') && b.offsetWidth>=44 && b.offsetHeight>=44),'牌库更多只显示图标，保留读屏名称与触区');
    for(const selector of ['.btn-deck-more','.deck-check','.deck-box-name','.btn-edit','.btn-deck-back']) {
      const r=await box.locator(selector).boundingBox(),x=r.x+r.width-10,y=r.y+r.height/2;
      await p.mouse.move(x,y-6);await p.mouse.down();await p.mouse.move(x,y+6);await p.mouse.up();
      assert(await p.isVisible('#lib-home.is-active') && !await p.isVisible('#deck-more'),selector);
      assert.deepEqual(await p.evaluate(()=>MoKa.data.tableDeckIds()),initial);
    }
    await box.locator('.btn-deck-more').tap();
    assert(await p.isVisible('#deck-more .btn-cancel:focus'));
    await p.touchscreen.tap(5,15);
    assert(!await p.isVisible('#deck-more'));
    await more(target.id).click();
    await p.setViewportSize({width:320,height:320});
    assert.equal(await p.textContent('#dm-name'),target.name);
    assert(await p.locator('#deck-more .dm-scroll').evaluate(el=>el.scrollHeight>el.clientHeight && el.scrollWidth<=el.clientWidth));
    await p.locator('#btn-del-deck').scrollIntoViewIfNeeded();
    await shot('more-short');
    assert(await p.evaluate(()=>catcardBack()));
    assert(!await p.isVisible('#deck-more') && await p.isVisible('#lib-home.is-active'));
    await p.setViewportSize({width:320,height:800});
    await more(motif.id).click();await click('btn-deck-export');
    assert((await p.textContent('#overlay-root .dialog-sub')).includes('「Motif」'));
    await p.click('#overlay-root .btn-cancel');
    await more(target.id).click();await click('btn-deck-import');
    assert.equal(await p.textContent('#overlay-root .dialog-title'),'导入到「'+target.name+'」');
    await p.click('#overlay-root .btn-ok');
    assert.equal(await count(target.id),2);
    await more(target.id).click();await click('btn-deck-clone');
    const copy=await p.evaluate(id=>{
      const decks=MoKa.data.listDeckOverviews(),copy=decks[decks.length-1];
      return {id:copy.id,names:MoKa.data.findDeck(copy.id).cards.map(c=>c.name),
        original:MoKa.data.findDeck(id).cards[0].id===MoKa.data.findDeck(copy.id).cards[0].id};
    },target.id);
    assert.notEqual(copy.id,target.id);assert(!copy.original);assert.deepEqual(copy.names,['原卡','追加卡']);
    for(const action of ['cancel','back','ok']) {
      await more(target.id).click();await click('btn-del-deck');
      assert(!await p.isVisible('#deck-more'));
      assert((await p.textContent('#overlay-root .dialog-sub')).includes('「'+target.name+'」及其 2 张猫卡'));
      assert.equal(await count(target.id),2);
      if(action==='back')assert(await p.evaluate(()=>catcardBack()));
      else await p.click('#overlay-root .btn-'+action);
      assert.equal(await count(target.id),action==='ok'?undefined:2);
      assert.equal(await count(copy.id),2);assert.equal(await count(motif.id),motif.count);
    }
    assert(!await p.evaluate(id=>MoKa.data.tableDeckIds().includes(id),target.id));
    await click('btn-new-deck');await p.click('#overlay-root .btn-extra');
    await p.waitForFunction(()=>MoKa.data.listDeckOverviews().some(d=>d.name==='文件牌组' && d.cardCount===1));
    // CDP 的真实触摸序列由 Chromium 判为纵向滚动，而非只合成 pointer 事件。
    await p.setViewportSize({width:360,height:540});
    const before=await p.evaluate(()=>{
      const d=MoKa.data;
      while(d.listDeckOverviews().length<7)d.createDeck('滑动测试');
      document.querySelector('#lib-home').scrollTop=0;
      return d.tableDeckIds();
    });
    const cdp=await p.context().newCDPSession(p);
    const r=await home.locator('.btn-deck-more').nth(2).boundingBox();
    const swipe=(type,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:r.x+r.width-10,y:r.y+15-dy}]});
    await swipe('touchStart',0);
    for(const dy of [15,45,90,145,195])await swipe('touchMove',dy);
    await swipe('touchEnd');
    await p.waitForFunction(()=>document.querySelector('#lib-home').scrollTop>0);
    assert(!await p.isVisible('#deck-more') && await p.isVisible('#lib-home.is-active'));
    assert.deepEqual(await p.evaluate(()=>MoKa.data.tableDeckIds()),before);
    await cdp.detach();
    await p.evaluate(()=>MoKa.app.gotoScene('settings'));
    await p.waitForSelector('#ver-dot');await click('ver-btn');
    const visible=id=>p.isVisible('#upd-dialog-'+id);
    for(const theme of ['dark','light']) {
      await p.evaluate(t=>document.documentElement.dataset.uiTheme=t,theme);
      assert(!await visible('cancel'));await check('#upd-dialog-action');
      await shot('update-'+theme);
      await click('upd-dialog-action');await check('#upd-dialog-cancel');await check('#upd-dialog-close');
      assert(!await visible('action'));
      assert.equal(await p.textContent('#upd-dialog-pct'),'63%');
      await p.locator('#upd-dialog-close').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      await shot('progress-'+theme);
      assert(await p.evaluate(()=>{
        const css=id=>getComputedStyle(document.getElementById('upd-dialog-'+id));
        return css('close').backgroundColor===css('bar').accentColor && css('close').backgroundImage==='none';
      }));
      await click('upd-dialog-close');assert.equal(await p.evaluate(()=>transfer.state),'running');
      await p.evaluate(()=>{transfer.state='paused';transfer.total=0;});await click('ver-btn');
      assert(await visible('cancel'));assert.equal(await p.getAttribute('#upd-dialog-bar','value'),null);
      await click('upd-dialog-cancel');assert(!await p.isVisible('#upd-dialog'));
      assert.equal(await p.evaluate(()=>transfer.state),'none');await click('ver-btn');
    }
    assert.equal(await p.evaluate(()=>cancels),2);
    await click('upd-dialog-action');await p.evaluate(()=>window.refuse=true);await click('upd-dialog-cancel');
    assert(await visible('cancel'));await p.evaluate(()=>{window.refuse=false;transfer.state='done';});
    await p.waitForFunction(()=>document.querySelector('#upd-dialog-action')?.textContent==='安装');
    assert(!await visible('cancel'));assert.equal(await p.evaluate(()=>cancels),2);
    assert.deepEqual(errors,[]);
    console.log('牌组更多、右侧滑动、多组克隆/导入/导出/删除与取消、保存、明暗主题、320px、更新进度、后台与取消/重试/完成通过');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
