'use strict';
// 使用临时浏览器数据和当场生成的色块，不读手机相册。
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p=await browser.newPage({viewport:{width:320,height:640},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'zh-CN'});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7000);
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{
      (localStorage.setItem('moka.tut.pull.v1','1'),localStorage.setItem('moka.tut.gestures.v1','1'));
      if(!localStorage.getItem('moka.chat.v1'))localStorage.setItem('moka.chat.v1',JSON.stringify([
        {who:'me',id:'test1',text:'你好',ts:Date.now()},{who:'them',id:'test2',text:'你好呀',ts:Date.now()}
      ]));
    });
    const ready=async()=>{await p.waitForSelector('#splash',{state:'hidden'});await p.evaluate(()=>MoKa.app.gotoScene('chat'));};
    const photo=side=>p.locator('.ch-face-'+side).first().evaluate(el=>getComputedStyle(el).backgroundImage);
    const snap=async name=>{if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),animations:'disabled'});};
    await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);await ready();
    const history=()=>p.evaluate(()=>localStorage.getItem('moka.chat.v1'));
    const original=await history();
    const defaults=[await photo('me'),await photo('them')];
    assert.match(defaults[0],/triquetra.svg/);assert.match(defaults[1],/hexagram.svg/);
    await snap('chat-defaults');await p.fill('#ch-in','未发送');await p.tap('.ch-cfg');
    async function choose(side,color){
      const buffer=Buffer.from(await p.evaluate(fill=>{
        const cv=document.createElement('canvas');cv.width=620;cv.height=400;
        const c=cv.getContext('2d');c.fillStyle=fill;c.fillRect(0,0,620,400);c.fillStyle='white';c.fillRect(260,180,100,40);
        return cv.toDataURL().split(',')[1];
      },color),'base64');
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),side==='card'?
        p.evaluate(()=>MoKa.imagecrop.open({onDone:url=>window.cardImage=url})):p.tap('.ch-pick[data-side='+side+']')]);
      await chooser.setFiles({name:'test.png',mimeType:'image/png',buffer});
      const box=await p.locator('.cropper-crop-box').boundingBox();
      assert(Math.abs(box.width/box.height-(side==='card'?2/3:1))<.01);
    }
    const finish=async()=>{await p.tap('.crop-done');await p.waitForSelector('.crop-mask',{state:'detached'});};
    await choose('me','#a94328');await finish();
    const mine=await photo('me');assert.match(mine,/data:image\/jpeg/);assert.equal(await photo('them'),defaults[1]);
    await choose('them','#426bae');await finish();const theirs=await photo('them');assert.notEqual(mine,theirs);
    const nick=`猫<b>&"'🐾`,row='.ch-set [data-act=rename]',field='.dialog input';
    const checkName=async value=>{
      assert.equal(await p.textContent('.ch-name'),value);
      assert.equal(await p.locator('.ch-face-them').first().getAttribute('aria-label'),value);
    };
    await p.tap(row);assert.equal(await p.inputValue(field),'签签');
    await p.fill(field,nick);await p.tap('.dialog .btn-ok');
    assert.equal(await p.textContent(row+' .ch-v'),nick);
    assert.equal(await photo('me'),mine);assert.equal(await photo('them'),theirs);
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('.ch-profile')].every(r=>r.scrollWidth<=r.clientWidth+1)),true);
    await choose('me','yellow');await p.evaluate(()=>window.catcardBack());await p.waitForSelector('.crop-mask',{state:'detached'});
    assert.equal(await photo('me'),mine);await p.tap('.ch-head [data-act=back2]');assert.equal(await p.inputValue('#ch-in'),'未发送');
    await checkName(nick);await p.tap('.ch-name');assert.equal(await p.inputValue(field),nick);
    await p.fill(field,'不保存');await p.tap('.dialog .btn-cancel');await checkName(nick);
    assert.equal(await p.inputValue('#ch-in'),'未发送');assert.equal(await history(),original);
    await p.reload();await ready();assert.equal(await photo('me'),mine);assert.equal(await photo('them'),theirs);
    await checkName(nick);
    const dimensions=()=>p.evaluate(async()=>Promise.all(['me','them'].map(async side=>{
      const im=new Image();im.src=localStorage.getItem('moka.chat.avatar.v1.'+side);await im.decode();return [im.naturalWidth,im.naturalHeight];
    })));
    assert.deepEqual(await dimensions(),[[256,256],[256,256]]);
    await p.tap('.ch-cfg');await p.tap('.ch-restore[data-side=me]');assert.equal(await photo('me'),defaults[0]);assert.equal(await photo('them'),theirs);
    await p.tap('.ch-restore[data-side=them]');assert.equal(await photo('them'),defaults[1]);assert.equal(await history(),original);
    assert.equal(await p.textContent(row+' .ch-v'),nick);await p.tap('.ch-head [data-act=back2]');
    await p.tap('.ch-name');await p.tap('.dialog .btn-extra');await checkName('签签');
    await p.reload();await ready();await checkName('签签');assert.equal(await history(),original);
    await choose('card','purple');await finish();
    assert.deepEqual(await p.evaluate(async()=>{const im=new Image();im.src=window.cardImage;await im.decode();return [im.naturalWidth,im.naturalHeight];}),[1080,1620]);
    assert.deepEqual(errors,[]);console.log('通过：双头像选图、方裁、取消、重启、独立恢复、保留草稿与历史，牌面仍输出 1080×1620');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
