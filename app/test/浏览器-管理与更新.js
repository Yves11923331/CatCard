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
    await p.evaluate(()=>{
      MoKa.shop.latestApp=async()=>({version:'9.0.0',apk:'https://example.invalid/catcard.apk'});
      MoKa.app.gotoScene('library');
      const d=MoKa.data.listDeckOverviews().find(d=>d.name==='Motif');
      MoKa.library.goDeck(d.id);
    });
    for(const [width,theme] of [[360,'light'],[320,'dark']]) {
      await p.setViewportSize({width,height:800});
      await p.evaluate(t=>document.documentElement.dataset.uiTheme=t,theme);
      await p.locator('#btn-del-deck').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      for(const id of ['btn-add-card','btn-deck-import','btn-deck-export','btn-del-deck'])await check('#'+id);
      await shot('deck-'+theme);
      await click('btn-deck-settings');await check('#btn-back-save');await shot('save-'+theme);await click('btn-back-save');
    }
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
    console.log('牌组管理、保存、明暗主题、320px、更新进度、后台与取消/重试/完成通过');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
