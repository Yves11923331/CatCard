// NODE_PATH=... CHROMIUM=... [SHOT_DIR=...] node test/浏览器-星骰交互.js
'use strict';
const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
const {verifyEntries,currentTitle}=require('./星骰词典断言');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 try {
  const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e);});p.setDefaultTimeout(6000);
  await p.addInitScript(()=>{
    ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'].forEach(k=>localStorage.setItem(k,'1'));
    window.notes=[];window.said=[];window.samples=[];
    const play=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      const b=this.buffer;if(b.sampleRate===24000) notes.push([b.numberOfChannels,...[0,1].map(i=>Math.max(...b.getChannelData(i).map(Math.abs)))]);
      return play.apply(this,args);
    };
    document.addEventListener('playing',e=>said.push(e.target.id),true);
    const print=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(...args){
      if(this.canvas.width===1760){
        const m=this.measureText(args[0]);
        samples.push([args[0],args[1]+m.actualBoundingBoxRight,args[2],this.canvas.height,args[1]-m.actualBoundingBoxLeft]);
      }
      return print.apply(this,args);
    };
  });
  const click=s=>p.locator(s).first().click(),snap=async n=>{if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,n+'.png')});};
  const ready=async()=>{await p.waitForSelector('#splash',{state:'hidden'});await p.evaluate(()=>MoKa.app.gotoScene('dice'));};
  await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);await ready();
  await p.evaluate(()=>{
    window.draws=0;MoKa.random.int=n=>[10,8,11][draws++%3];window.casts=[];
    const plan=MoKa.diceMotion.plan;
    MoKa.diceMotion.plan=(...args)=>{const a=plan(...args);window.casts.push({gesture:args[3],poses:a.final,events:a.events.length,frames:a.frames.length});return a;};
  });
  const stopped=()=>p.waitForSelector('#crystal-dice[aria-busy="false"]');
  await click('.cr-sky');await p.waitForTimeout(310);await snap('gather');
  assert.equal(await p.evaluate(()=>draws),0);assert(await p.isDisabled('.cr-shot'));
  assert.equal(await p.textContent('.cr-roll'),'投掷');
  await click('.cr-roll');await stopped();await snap('rest');
  const pos=()=>p.locator('.cr-sky canvas').evaluateAll(nodes=>nodes.map(el=>[el.style.left,el.style.top,el.dataset.value]));
  const old=await pos();await click('.cr-roll');await p.waitForTimeout(300);
  assert.notDeepEqual(await pos(),old);await click('.cr-back');assert.deepEqual(await pos(),old);
  assert(!await p.isDisabled('.cr-shot'));assert.equal(await p.evaluate(()=>draws),3);
  const rect=await p.locator('.cr-sky').boundingBox();
  await p.mouse.move(rect.x+40,rect.y+150);await p.mouse.down();await p.mouse.move(rect.x+230,rect.y+95,{steps:4});await p.mouse.up();await stopped();
  const state=await p.evaluate(()=>({notes,said,casts,draws}));assert.equal(state.draws,6);assert.equal(state.casts.length,2);
  assert(state.casts[1].gesture.heading<0 && state.casts[1].gesture.power>0);assert.notDeepEqual(state.casts[0].poses,state.casts[1].poses);
  assert(state.notes.length>=4 && state.notes.every(([count,l,r])=>count===2&&l>0&&r>0));assert(!state.said.includes('star-dice-audio'));
  console.log('轻点 + 甩掷：',state.casts.map(c=>[c.frames,c.events]),'Web Audio 双声道触发',state.notes.length);
  assert.deepEqual(await p.locator('.cr-trio strong').allTextContents(),['北交点','射手座','第十二宫']);
  await click('.cr-explain');assert(await p.isVisible('dialog.cr-guide[open]'));await snap('guide');await click('[data-read="2"]');
  assert(!await p.isVisible('.cr-guide'));assert.equal(await currentTitle(p),'第十二宫');
  await click('.cr-definition details:has([data-pair]) summary');await snap('contrast');
  await click('.cr-definition .pair');assert.equal(await currentTitle(p),'第六宫');
  assert.equal(await p.innerText('.cr-definition h1 .cr-home'),'回本次');await click('.cr-home');
  assert.equal(await currentTitle(p),'第十二宫');
  const check=async name=>assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#crystal-dice,.cr-book,.cr-scroll,.cr-book-inner,.cr-definition,.cr-symbols,.cr-definition details,.cr-trio,.cr-book dialog,.cr-book .sheetbody,#cr-palette,#crystal-dice button')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.clientWidth,e.scrollWidth])),[],name);
  const touch=async name=>assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.cr-book button,.cr-book summary,.cr-guide-btn')]
    .filter(e=>e.getClientRects().length && (e.offsetWidth<44 || e.offsetHeight<44))
    .map(e=>[e.className,e.textContent.trim().slice(0,12),e.offsetWidth,e.offsetHeight])),[],name+'：触区至少 44px');
  const widths=[[320,568],[360,740],[390,844],[568,320],[768,1024],[1280,720]];
  for(const [width,height] of widths){await p.setViewportSize({width,height});await check('词典 '+width);await click('.cr-back');await check('主页 '+width);await click('.cr-colors');await check('调色 '+width);await click('.cr-back');await click('.cr-lookup');}
  await p.setViewportSize({width:320,height:568});
  await verifyEntries(p);
  await click('.cr-guide-btn');await check('联读 320');await touch('联读 320');
  assert(await p.locator('.cr-guide [data-read]').first().evaluate(e=>{
    const r=e.getBoundingClientRect();return r.height>0 && r.top<innerHeight && r.bottom>0;
  }),'联读首项进入视口');
  await click('.cr-guide [data-read="1"]');assert.equal(await currentTitle(p),'射手座');
  await click('[data-meaning="7"]');await click('.cr-definition .keywords summary');
  await click('.cr-definition details:has([data-pair]) summary');
  await check('词条展开 320');await touch('词条展开 320');
  await click('.cr-definition .facts');await check('占星基础 320');await touch('占星基础 320');
  await click('.cr-glossary .row button');await click('.cr-home');
  assert.equal(await currentTitle(p),'射手座');
  await p.setViewportSize({width:390,height:844});await click('.cr-back');await click('.cr-colors');
   await click('[data-pane="finishes"]');
   const hashes=[];for(const name of ['prism','pearl','agate','gilt','nebula','frost']){
    await click(`[data-finish="${name}"]`);hashes.push(await p.locator('.cr-sky canvas').first().evaluate(e=>e.toDataURL()));
  }assert.equal(new Set(hashes).size,6);assert.equal(await p.locator('[data-suite]').count(),12);
   await click('[data-pane="sets"]');await click('[data-suite="3"]');await click('[data-pane="fine"]');await click('.cr-undo');
   await click('[data-pane="sets"]');assert(await p.isVisible('[data-suite="0"][aria-pressed=true]'));
  await click('.cr-back');assert.equal(await p.evaluate(()=>localStorage.getItem('moka.crystal.v1')),null);
   await click('.cr-colors');await click('[data-pane="sets"]');await click('[data-suite="1"]');await click('[data-pane="finishes"]');await click('[data-finish="agate"]');await snap('materials');await click('.cr-colors');
  const [download]=await Promise.all([p.waitForEvent('download'),click('.cr-shot')]);
  if(process.env.SHOT_DIR)await download.saveAs(path.join(process.env.SHOT_DIR,'export.png'));
  const img=fs.readFileSync(await download.path());assert.equal(img.readUInt32BE(16),1760);assert.equal(img.readUInt32BE(20),1020);
  assert(await p.evaluate(()=>[10,8,11].every((v,k)=>MoKa.diceLexicon[k][v].words.every(w=>samples.some(s=>s[0]===w&&s[4]>1020)))&&samples.every(([,x,y,h,left])=>left>40&&x<1720&&y>10&&y<h-10)));
  await p.evaluate(()=>document.documentElement.dataset.uiTheme='dark');
  const [night]=await Promise.all([p.waitForEvent('download'),click('.cr-shot')]);
  if(process.env.SHOT_DIR)await night.saveAs(path.join(process.env.SHOT_DIR,'export-dark.png'));
  await p.reload();await ready();await p.evaluate(()=>document.documentElement.dataset.uiTheme='dark');await snap('dark');
   await click('.cr-colors');await click('[data-pane="finishes"]');assert(await p.isVisible('[data-finish="agate"][aria-pressed=true]'));
   await click('[data-pane="sets"]');assert(await p.isVisible('[data-suite="1"][aria-pressed=true]'));await click('.cr-back');
  await p.evaluate(()=>{window.fastDraws=0;MoKa.random.int=()=>fastDraws++%12;MoKa.dice.roll();MoKa.dice.roll();MoKa.dice.roll();});
  assert.equal(await p.evaluate(()=>fastDraws),0,'收骰动画结束前不能从终点瞬移起掷');
  await p.waitForFunction(()=>fastDraws===3);await stopped();
  assert.equal(await p.evaluate(()=>fastDraws),3,'收骰时连点只能触发一次投掷');
  await p.evaluate(()=>{MoKa.dice.roll();MoKa.dice.roll();MoKa.app.gotoScene('table');});
  assert(await p.evaluate(()=>{const n=notes.length;MoKa.sounds.diceHit('floor',1,0);return n===notes.length;}));
  await p.emulateMedia({reducedMotion:'reduce'});await p.evaluate(()=>{MoKa.app.gotoScene('dice');document.documentElement.dataset.uiTheme='light';window.n=0;MoKa.random.int=()=>[4,0,0][n++%3];});
  await p.tap('.cr-sky');assert.equal(await p.evaluate(()=>n),0);await p.tap('.cr-sky');assert.equal(await p.evaluate(()=>n),3);
  await click('.cr-explain');assert.match(await p.textContent('.cr-guide'),/入庙/);assert.match(await p.textContent('.cr-guide'),/三项呼应/);await snap('echo');
  await click('.cr-guide [data-read="0"]');assert.equal(await currentTitle(p),'火星');
  await click('.cr-definition .facts');assert.match(await p.innerText('.cr-glossary[open] .row'),/占星基础/);
  assert.equal(await p.locator('.cr-glossary details').count(),21);await snap('terms');
  assert(await p.evaluate(()=>[...document.querySelectorAll('.cr-glossary details')].every((d,i)=>{
    const t=MoKa.astroGuide.terms[i],summary=d.querySelector('summary');summary.click();
    return d.open && summary.innerText.trim()===t.title && d.querySelector('.more').offsetHeight && d.innerText.includes(t.body);
  })),'占星基础 21 条皆可展开阅读');
  await p.evaluate(()=>MoKa.app.back());assert(!await p.isVisible('.cr-glossary'));assert.equal(await currentTitle(p),'火星');
  assert.deepEqual(errors,[]);console.log('36 词条三主七辅与辨析、联读与占星基础、六视口、六材质、撤销/取消/保存/重启、30 词截图及停声通过');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
