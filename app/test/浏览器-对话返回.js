'use strict';
// NODE_PATH=… CHROMIUM=… [SHOT_DIR=…] node test/浏览器-对话返回.js
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{for(const key of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'])localStorage.setItem(key,'1');});
    await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    const go=name=>p.evaluate(n=>MoKa.app.gotoScene(n),name);
    const button=sel=>p.locator(sel).evaluate(el=>{
      const s=getComputedStyle(el),r=el.getBoundingClientRect();
      return [el.textContent,r.x,r.y,r.width,r.height,s.color,s.fontSize,s.fontWeight,s.fontFamily,s.padding,
        el.querySelector('svg[data-back-icon="a"]')?.outerHTML,el.getAttribute('aria-label')];
    });
    const snap=async name=>{if(process.env.SHOT_DIR){fs.mkdirSync(process.env.SHOT_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),animations:'disabled'});}};
    for(const [width,height,theme] of [[390,844,'light'],[320,568,'dark'],[568,270,'light'],[768,1024,'dark']]){
      await p.setViewportSize({width,height});await p.evaluate(t=>document.documentElement.dataset.uiTheme=t,theme);
      // 视口切到矮横屏时，等根布局及其子元素完成减动模式的短过渡再量坐标。
      await p.evaluate(async () => {
        for (let i=0;i<5;i++) await new Promise(resolve => requestAnimationFrame(resolve));
      });
      await go('lots');await p.waitForSelector('#lots-back');const base=await button('#lots-back');
      assert.equal(base[0],'');assert(base[3]>=44&&base[4]>=44);assert(base[10]);assert.equal(base[11],'返回占卜桌');await go('chat');
      await p.waitForSelector('#ch-in');await p.evaluate(()=>document.fonts.ready);
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const back='.ch-head [data-act="back"]',back2='.ch-head [data-act="back2"]';
      assert.deepEqual(await button(back),base,'对话左上返回应与神签一致');
      assert(await p.evaluate(()=>{const title=document.querySelector('.ch-head .lib-title').getBoundingClientRect();return Math.abs(title.left+title.width/2-innerWidth/2)<1&&document.querySelector('.ch-bar').getBoundingClientRect().bottom<=innerHeight+1;}));
      if(width===390||width===320)await snap('chat-'+theme);
      await p.fill('#ch-in','未发送草稿');await p.tap('.ch-cfg');
      const settings=await button(back2);
      assert.equal(settings[0],'‹ 返回');assert.equal(settings[10],undefined);assert.equal(settings[11],'返回对话');
      assert.deepEqual(settings.slice(1,3),base.slice(1,3),'对话设置保留左上返回位置');
      assert(settings[3]>=44&&settings[4]>=44);
      if(width===390)await snap('chat-settings');
      await p.tap(back2);assert.equal(await p.inputValue('#ch-in'),'未发送草稿');
      await p.tap(back);assert(await p.isVisible('#scene-table'));assert(await p.isVisible('#tabbar'));
      console.log(width,height,theme,base.slice(0,5),'对话设置 → 对话 → 占卜桌通过');
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
