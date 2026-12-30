// NODE_PATH=… CHROMIUM=… SHOT_DIR=… node test/浏览器-星骰截图.js
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright-core');
(async()=>{
  const out=process.env.SHOT_DIR;
  if(out)fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const errors=[]; p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{
      for(const k of ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'])localStorage.setItem(k,'1');
    });
    await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);
    await p.waitForSelector('#splash',{state:'hidden'});
    await p.evaluate(()=>{MoKa.app.gotoScene('dice');let i=0;MoKa.random.int=()=>[4,0,0][i++%3];});
    await p.click('.cr-roll');await p.click('.cr-roll');
    const before=await p.locator('.cr-trio strong').allTextContents();
    assert.deepEqual(before,['火星','白羊座','第一宫']);
    const pixels={};
    for(const [name,suite,theme] of [['mixed',0,'light'],['rose',5,'light'],['blue',8,'light'],['green',10,'light'],['night',10,'dark']]){
      await p.evaluate(t=>document.documentElement.dataset.uiTheme=t,theme);
       await p.click('.cr-colors');await p.click('[data-pane="sets"]');await p.click(`[data-suite="${suite}"]`);await p.click('.cr-colors');
      const [download]=await Promise.all([p.waitForEvent('download'),p.click('.cr-shot')]);
      assert.match(download.suggestedFilename(),/^猫卡-星骰-\d{8}-\d{4}\.png$/);
      const file=await download.path();
      const png=fs.readFileSync(file);assert.equal(png.readUInt32BE(16),1760);assert.equal(png.readUInt32BE(20),1020);
      if(out)await download.saveAs(path.join(out,name+'.png'));
      // 只量星盘空白处：换骰色不能只改骰身、骰影和右侧菱形。
      pixels[name]=await p.evaluate(async url=>{
        const im=new Image();im.src=url;await im.decode();
        const cv=document.createElement('canvas');cv.width=cv.height=42;
        const c=cv.getContext('2d');c.drawImage(im,-300,-212);
        const d=c.getImageData(0,0,42,42).data;
        return [0,1,2].map(k=>{let s=0;for(let i=k;i<d.length;i+=4)s+=d[i];return Math.round(s/(42*42));});
      },'data:image/png;base64,'+png.toString('base64'));
      assert.deepEqual(await p.locator('.cr-trio strong').allTextContents(),before);
      console.log(name,pixels[name]);
    }
    assert(pixels.rose[0]-pixels.blue[0]>15,'暖色和冷色背景应有可见差异');
    assert(pixels.blue[2]>pixels.blue[0] && pixels.rose[0]>pixels.rose[2]);
    assert(pixels.green[2]>=pixels.green[1],'绿色骰子在纸上用干净的浅蓝底');
    assert(pixels.night[2]>pixels.night[1]&&pixels.night[0]<100);
    assert.deepEqual(errors,[]);console.log('星骰实图导出与底色回归通过');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
