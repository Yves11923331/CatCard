// NODE_PATH=... CHROMIUM=... node test/浏览器-启动隔离.js
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const url = pathToFileURL(path.resolve(__dirname, '../www/index.html')).href;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM,
    args: ['--disable-gpu', '--disable-dev-shm-usage']});
  try {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({viewport: {width:390,height:844},isMobile:true});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(t => localStorage.setItem('moka.theme',t), theme);
      await page.route(/^https?:/, r => r.abort());
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.waitForTimeout(450);
      const during = await page.evaluate(() => ({
        theme: document.documentElement.dataset.uiTheme,
        splash: !!document.querySelector('#splash'),
        sceneScripts: !!window.MoKa,
        appArmed: !!window.__bootArmed,
        audio: !!document.getElementById('deal-audio'),
        appRequests: performance.getEntriesByType('resource').filter(r=>/\/js\/(?:data|scenes\/table|app)\.js/.test(r.name)).length
      }));
      assert.deepEqual(during,{theme,splash:true,sceneScripts:false,appArmed:false,audio:false,appRequests:0});
      await page.waitForFunction(()=>window.MoKa?.table&&document.documentElement.classList.contains('booting'),null,{timeout:12000});
      assert.equal(await page.locator('#splash').count(),1,'启动动画应覆盖初始化完成前的主界面');
      await page.waitForSelector('#splash',{state:'detached',timeout:12000});
      await page.waitForFunction(()=>document.getElementById('deal-audio'),null,{timeout:2000});
      const after=await page.evaluate(()=>({boot:document.documentElement.classList.contains('booting'),
        scene:document.querySelector('.scene.is-active')?.id, deck:MoKa.data.getActiveDeckId(),
        sound:!!MoKa.sounds, threeDice:document.querySelectorAll('#crystal-dice .cr-sky [data-die]').length}));
      assert.equal(after.boot,false);assert.equal(after.scene,'scene-table');assert.ok(after.deck);
      assert.equal(after.sound,true);assert.equal(after.threeDice,3);assert.deepEqual(errors,[]);
      console.log(theme,'启动期业务脚本为零；动画后牌桌/本地数据/骰子正常',JSON.stringify(after));
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
