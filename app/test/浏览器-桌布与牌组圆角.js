// 隔离文件页；SHOT_DIR 可同时保存正式界面，无网络访问或原生文件写入。
'use strict';
const { chromium }=require('playwright-core'), assert=require('node:assert/strict');
const path=require('node:path'), {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:process.env.SHOT_DIR?2:1,reducedMotion:'reduce'});
    p.setDefaultTimeout(6000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    p.on('requestfailed',r=>{if(r.url().startsWith('file:'))errors.push([r.url().slice(-80),r.failure()?.errorText])});
    await p.route(/^https?:/,r=>r.abort());
    await p.addInitScript(()=>{for(const k of ['pull','gestures','pull.zhouyi','gestures.zhouyi'])localStorage.setItem('moka.tut.'+k+'.v1','1')});
    const load=async()=>{await p.goto(pathToFileURL(path.resolve(__dirname,'../www/index.html')).href);await p.waitForSelector('#splash',{state:'hidden'})};
    const scene=key=>p.evaluate(k=>MoKa.app.gotoScene(k),key);
    const tap=s=>p.locator(s).first().tap();
    const settle=()=>p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    const shot=async name=>{if(!process.env.SHOT_DIR)return;await p.waitForSelector('#toast.is-hidden',{state:'attached'});await settle();await p.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),animations:'disabled'})};
    const square=async()=>{await settle();assert(await p.locator('#table-cloth').evaluate(el=>{
      const b=el.getBoundingClientRect(),f=el.parentElement.getBoundingClientRect();
      return getComputedStyle(el).pointerEvents==='none' && b.width===b.height && Math.abs(b.width-Math.min(f.width,f.height)+24)<1 &&
        Math.abs(b.x+b.width/2-f.x-f.width/2)<1 && Math.abs(b.y+b.height/2-f.y-f.height/2)<1;
    }),'方形桌布与发牌区同心')};
    const theme=()=>p.evaluate(()=>MoKa.app.toggleTheme());
    const proof=async (key,name)=>{
      await settle();
      assert(await p.locator('#cloth-proof').evaluate((el,k)=>el.dataset.cloth===k && el.offsetWidth>=140 && el.offsetWidth===el.offsetHeight && getComputedStyle(el).filter==='grayscale(1)',key));
      if(!process.env.SHOT_DIR)return;
      await p.locator('#cloth-section').evaluate(e=>e.scrollIntoView({block:'center'}));await settle();
      await p.locator('#cloth-section').screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),animations:'disabled'});
    };
    const swatches=async(selected,hasImage=false)=>{
      await settle();
      const row=await p.locator('#set-cloth').evaluate(el=>{
        const buttons=[...el.querySelectorAll('button[data-cloth-choice]')];
        const clear=s=>s.backgroundImage==='none' && s.backgroundColor==='rgba(0, 0, 0, 0)';
        return {fits:el.scrollWidth<=el.clientWidth+1 && el.querySelectorAll('button').length===6,
          choices:buttons.map(b=>{
            const after=getComputedStyle(b,'::after'),w=parseFloat(after.width),h=parseFloat(after.height);
            const line=after.content!=='none' && after.display!=='none' && after.visibility==='visible' &&
              Number(after.opacity)>0 && w>h && h>0 && w<b.offsetWidth && after.backgroundColor===getComputedStyle(b).color;
            return {key:b.dataset.clothChoice,label:b.innerText.trim(),pressed:b.ariaPressed,line,
              hit:b.offsetTop===buttons[0].offsetTop && b.offsetWidth>=44 && b.offsetHeight>=44,
              plain:!b.querySelector('img,svg,canvas') && !b.style.getPropertyValue('--swatch') &&
                clear(getComputedStyle(b)) && clear(getComputedStyle(b,'::before')) && after.backgroundImage==='none' && (line || clear(after))};
          })};
      });
      assert(row.fits,'桌布六项不横向溢出');
      const labels={default:'默认',night:'星夜',wine:'酒红',pine:'松绿',plum:'暮紫',custom:hasImage?'自选':'＋'};
      assert.deepEqual(row.choices,Object.entries(labels).map(([key,label])=>({key,label,pressed:String(key===selected),
        line:key===selected,hit:true,plain:true})),'桌布单排文字、44px 热区、无色块或缩略图，仅选中项显示短线');
    };
    const state=()=>p.evaluate(()=>{const el=document.querySelector('#btn-nav-lock');return [el.ariaPressed,String(el.disabled||el.ariaDisabled==='true'),document.querySelector('#table-cloth')?.dataset.cloth||'default']});
    const wide=async()=>{await settle();assert(await p.locator('#desk-canvas > #table-cloth').evaluate(el=>{
      const b=el.getBoundingClientRect(),f=document.querySelector('#playfield').getBoundingClientRect();
      return Math.abs(b.width-b.height)<1 && b.width>=3*(Math.min(f.width,f.height)-24)-1 && Math.abs(b.x+b.width/2-f.x-f.width/2)<1 && Math.abs(b.y+b.height/2-f.y-f.height/2)<1;
    }),'开放桌布随牌桌放大，初始与视野中心对齐')};
    const choose=async key=>{await scene('settings');await tap(`[data-cloth-choice="${key}"]`);assert.equal(await p.getAttribute('#set-cloth [aria-pressed=true]','data-cloth-choice'),key);await scene('table');await settle()};
    const radius=async(s,n)=>{await settle();assert.equal(await p.locator(s).first().evaluate(e=>getComputedStyle(e).borderTopLeftRadius),n+'px',s)};
    const pileControls=async n=>{
      for(const s of ['#pr-val','#pr-range'])assert.equal(await p.inputValue(s),String(n),s);
    };
    const pileRadius=async n=>{
      await settle();
      const stacks=await p.locator('#zy-pile-strip').evaluate(strip=>{
        const radii=stack=>[stack,stack.querySelector('.ps-face'),...stack.querySelectorAll('.ps-layer')].map(el=>getComputedStyle(el).borderRadius);
        // 用周易的真实牌堆栏和共用模板取样，不启动第二张牌桌。
        strip.insertAdjacentHTML('beforeend',MoKa.ui.pileItemHTML({backEdge:false},{left:64}));
        const probe=strip.lastElementChild;
        try{return {table:radii(document.querySelector('#pile-strip .is-active .pile-stack')),zhouyi:radii(probe.querySelector('.pile-stack'))}}
        finally{probe.remove()}
      });
      for(const [desk,values] of Object.entries(stacks))assert.deepEqual(values,Array(4).fill(n+'px'),desk+' 牌堆外壳、顶面与两层厚度圆角同步');
    };
    await load();
    await pileRadius(6);
    assert.deepEqual(await state(),['true','false','default']);
    await tap('#btn-nav-lock');assert.deepEqual(await state(),['false','false','default']);
    await choose('night');assert.deepEqual(await state(),['false','false','night']);await wide();
    await tap('#btn-nav-lock');await square();
    const motifs=['night','wine','pine','plum'];
    for(const key of motifs){
      await choose(key);assert.deepEqual(await state(),['true','false',key]);
      assert.equal(await p.locator('#table-cloth').count(),1);
      assert.equal(await p.locator('#zy-playfield .velvet-surface').count(),0);
      await square();
      await p.evaluate(async key=>{await Promise.all(['nap.webp','suits.svg',key+'.svg',key+'-wheel.svg'].map(async f=>{const i=new Image();i.src='assets/velvet/'+f;await i.decode()}))},key);
      await p.waitForSelector('#toast.is-hidden',{state:'attached'});await shot(key);
    }
    await tap('#btn-nav-lock');assert.deepEqual(await state(),['false','false','plum']);await wide();
    await p.reload();await p.waitForSelector('#splash',{state:'hidden'});assert.deepEqual(await state(),['true','false','plum']);
    await scene('settings');await swatches('plum');await shot('settings');await proof('plum','proof-plum');
    const step=async dir=>{await tap(`.cloth-step[data-step="${dir}"]`);await settle()};
    await step(1);await proof('default','proof-default');await step(1);await proof('night','proof-night');await shot('settings-night');
    await step(1);await proof('wine','proof-wine');await step(1);await proof('pine','proof-pine');
    await step(-1);await proof('wine','proof-reverse');await step(1);await step(1);
    await theme();await swatches('plum');await proof('plum','proof-dark');await shot('settings-dark');await theme();
    assert.equal(await p.innerText('#cloth-label'),'方形桌布');
    assert.equal(await p.locator('#set-page details').count(),0);
    assert(await p.isVisible('#cw-card'));await tap('#cw-plus');
    await p.waitForFunction(()=>document.querySelector('#cw-card').offsetWidth===101);
    await tap('#cw-reset');await p.waitForFunction(()=>document.querySelector('#cw-card').offsetWidth===100);
    assert(await p.locator('#pr-range').evaluate(el=>{
      const section=el.closest('.sec');
      return section.previousElementSibling===document.querySelector('#cw-reset').closest('.sec') &&
        section.querySelector('.sec-h').textContent.trim()==='牌堆圆角' && el.type==='range' && el.min==='0' && el.max==='20' && el.step==='1';
    }),'牌堆圆角紧跟牌面大小，滑杆范围 0–20 px');
    await pileControls(6);await p.fill('#pr-val','1');await pileControls(1);await tap('#pr-minus');
    await pileControls(0);assert.match(await p.innerText('#pr-hint'),/直角/);await pileRadius(0);
    await p.setViewportSize({width:320,height:568});await swatches('plum');await proof('plum','proof-small');await shot('settings-small');
    await choose('night');await square();await shot('short');await p.setViewportSize({width:844,height:390});await square();await shot('land');
    await p.setViewportSize({width:390,height:844});await square();
    await p.evaluate(()=>{const d=MoKa.data.listDeckOverviews()[0];MoKa.table.playDeck(d.id);MoKa.table.dealToDesk(MoKa.data.findDeck(d.id).cards[0],false,d.id).el.id='first-qa'});
    await settle();
    assert(await p.evaluate(()=>{const a=document.querySelector('#first-qa').getBoundingClientRect(),b=document.querySelector('#table-cloth').getBoundingClientRect();return Math.abs(a.x+a.width/2-b.x-b.width/2)<1 && Math.abs(a.y+a.height/2-b.y-b.height/2)<1}));await shot('single');
    assert(await p.evaluate(()=>{
      const deck=MoKa.data.findBuiltinDeck('lovearmour'), table=MoKa.table;
      const cloth=document.querySelector('#table-cloth').getBoundingClientRect();
      const first=document.querySelector('#first-qa'), origin=first.getBoundingClientRect();
      const cards=deck.cards.slice(1,30).map(c=>table.dealToDesk(c,false,deck.id).el);
      const boxes=cards.map(el=>el.getBoundingClientRect());
      return boxes.length===29 && Math.abs(boxes[0].x-origin.x-10)<1 && Math.abs(boxes[0].y-origin.y-14)<1 &&
        boxes.some(b=>b.x===origin.x && b.y===origin.y) && first.getBoundingClientRect().x===origin.x &&
        boxes.every(b=>b.left>=cloth.left-1 && b.top>=cloth.top-1 && b.right<=cloth.right+1 && b.bottom<=cloth.bottom+1);
    }),'锁定桌布连发30张，越界前回中心，不移动旧牌');
    // 等三十张本地图完成再跳转，否则页面卸载会中止尚在队列中的请求。
    await p.waitForFunction(()=>[...document.querySelectorAll('#desk-canvas .tcard img[src]')].every(i=>i.complete));
    assert.deepEqual(await p.locator('#desk-canvas .tcard img[src]').evaluateAll(images=>images.filter(i=>!i.naturalWidth).map(i=>i.src.slice(-80))),[]);
    await load();await pileRadius(0);await scene('settings');await pileControls(0);
    await p.fill('#pr-range','12');await pileControls(12);await tap('#pr-plus');await pileControls(13);await pileRadius(13);
    const selectImage=async selector=>{
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tap(selector)]);
      await chooser.setFiles(path.resolve(__dirname,'../www/assets/deckimg/lovearmour/01.jpg'));
      await p.waitForSelector('.cropper-crop-box');await settle();
      const box=await p.locator('.cropper-crop-box').boundingBox();assert(Math.abs(box.width-box.height)<1);
    };
    assert.equal(await p.evaluate(()=>MoKa.velvet.load()),null);
    await selectImage('[data-cloth-choice=custom]');await shot('crop');await tap('.crop-done');
    await p.waitForSelector('[data-cloth-choice=custom][aria-pressed=true]:enabled');await swatches('custom',true);await proof('custom','proof-custom');await shot('settings-custom');
    const saved=await p.evaluate(async()=>{
      const url=await MoKa.velvet.load(), i=new Image(); i.src=url;await i.decode();
      return [i.width,i.height,url===MoKa.settings.clothImage(),localStorage.getItem('moka.tableCloth.v1'),url.length];
    });assert.deepEqual(saved.slice(0,4),[1024,1024,true,'custom']);
    await scene('table');await square();assert.deepEqual(await state(),['true','false','custom']);await shot('custom');
    await tap('#btn-nav-lock');await wide();await tap('#btn-nav-lock');await square();
    await p.reload();await p.waitForSelector('#splash',{state:'hidden'});await p.waitForSelector('#table-cloth[data-cloth=custom]:not([hidden])');await square();
    await pileRadius(13);
    assert(await p.evaluate(async n=>MoKa.settings.clothImage().length===n && await MoKa.velvet.load()===MoKa.settings.clothImage(),saved[4]));
    await choose('plum');await choose('custom');await scene('settings');await selectImage('#cloth-replace');await tap('.crop-cancel');
    assert(await p.evaluate(async()=>await MoKa.velvet.load()===MoKa.settings.clothImage()));
    await p.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='cloth'){IDBObjectStore.prototype.put=put;const r=put.apply(this,args);this.transaction.abort();return r}return put.apply(this,args)}});
    await selectImage('#cloth-replace');await tap('.crop-done');await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('桌布保存失败'));
    assert(await p.evaluate(async()=>await MoKa.velvet.load()===MoKa.settings.clothImage() && MoKa.settings.getCloth()==='custom'));
    await tap('#cloth-remove');await tap('#overlay-root .btn-cancel');await tap('#cloth-remove');await tap('#overlay-root .btn-ok');await p.waitForSelector('[data-cloth-choice=default][aria-pressed=true]');
    assert.equal(await p.evaluate(()=>MoKa.velvet.load()),null);await swatches('default');await scene('table');assert.deepEqual(await state(),['true','false','default']);
    console.log('正方形同心、选图、裁剪、保存、重启、切回、取消、写入回滚与移除通过');
    await p.setViewportSize({width:390,height:844});await choose('default');await tap('#btn-nav-lock');assert.deepEqual(await state(),['false','false','default']);
    await scene('library');await p.evaluate(()=>MoKa.library.goHome());await shot('home');await tap('#lib-home .btn-deck-more');await shot('more');await tap('#deck-more .btn-cancel');
    const ids=await p.evaluate(()=>MoKa.data.listDeckOverviews().slice(0,2).map(d=>d.id));
    await tap('#lib-home .btn-deck-back');
    assert.equal(await p.locator('.bk-corners [type=range], .bk-corners [data-radius]').count(),0);
    await p.fill('#cr-val','1');await tap('#cr-minus');assert(await p.isDisabled('#cr-minus'));
    await radius('#bk-back .tcard-side',0);await radius('#bk-face .tcard-side',0);
    await tap('#btn-back-home2');await tap('#overlay-root .btn-ok');await tap('#lib-home .btn-deck-back');assert.equal(await p.inputValue('#cr-val'),'8');
    await p.fill('#cr-val','19');await radius('#bk-face .tcard-side',19);await tap('#cr-plus');
    assert.equal(await p.inputValue('#cr-val'),'20');assert(await p.isDisabled('#cr-plus'));await radius('#bk-back .tcard-side',20);
    await tap('#btn-back-default');await radius('#bk-back .tcard-side',8);await p.fill('#cr-val','16');await shot('back');
    await tap('#bk-reverse');assert.equal(await p.getAttribute('#bk-reverse','aria-pressed'),'true');await tap('#bk-reverse');
    await tap('[data-switch=edge]');assert(await p.isHidden('#bk-depth'));
    await p.locator('#lib-back .lib-scroll').evaluate(e=>e.scrollTop=0);
    await shot('back-minimal');await theme();await shot('back-dark');await theme();
    await tap('#bk-light summary');await tap('[data-finish=game]');await shot('back-depth');
    await tap('#bk-light summary');assert(await p.isHidden('#bk-depth'));await tap('#bk-light summary');
    for(const [width,height] of [[390,844],[320,568],[568,320]]){
      await p.setViewportSize({width,height});await settle();await shot('back-'+width);
      assert(await p.locator('#lib-back .lib-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      if(width<height){
        assert(await p.locator('#lib-back .lib-scroll').evaluate(e=>{
          const preview=e.querySelector('.bk-stage'),prefs=e.querySelector('.bk-prefs');
          e.scrollTop=0;
          const top=preview.getBoundingClientRect().top;
          e.scrollTop=80;
          const rect=preview.getBoundingClientRect();
          return e.scrollTop===Math.min(80,e.scrollHeight-e.clientHeight) && Math.abs(top-rect.top-e.scrollTop)<1 && rect.bottom<=prefs.getBoundingClientRect().top+1;
        }),'预览与设置同步滚动，不遮住下方控件');
        if(width===320)assert(await p.locator('#lib-back .lib-scroll').evaluate(e=>e.scrollTop>0));
        await shot('back-scroll-'+width);
      }
      await tap('#lib-back [data-switch=useRev]');await tap('#lib-back [data-switch=useRev]');
      await p.locator('#lib-back .lib-scroll').evaluate(e=>e.scrollTop=0);
    }
    await p.setViewportSize({width:390,height:844});await tap('[data-switch=edge]');
    await p.fill('#cr-val','0');await tap('#btn-back-save');await radius('#lib-home .deck-box-back',0);
    assert.equal(await p.evaluate(id=>MoKa.data.cardRadiusOf(MoKa.data.findDeck(id)),ids[1]),8);
    await p.evaluate(id=>MoKa.library.goDeck(id),ids[0]);await radius('#lib-deck .mg-face .tcard-face',0);
    await tap('.deck-card .mg-open');await radius('#ed-card',0);await tap('[data-scene="review"]');await radius('#ec-proof',0);
    await p.evaluate(()=>{MoKa.library.goHome();MoKa.app.gotoScene('table')});await settle();
    await p.evaluate(([a,b])=>{const {data:D,table:T}=MoKa;D.setDeckBack(b,{cardRadius:20});T.playDeck(a);const r=document.getElementById('playfield').getBoundingClientRect();window.hand=[a,b,a].map((id,i)=>{const deck=D.findDeck(id);const tc=T.dealToDesk(deck.cards[i],false,id,{x:r.x+r.width*(.2+.3*i),y:r.y+r.height*.5});tc.el.dataset.qa=i;return tc});},ids);
    const handRadii=async()=>{
      for(const [i,n] of [0,20,0].entries())for(const s of ['.tcard-face','.tcard-back'])await radius(`#desk-canvas [data-qa="${i}"] ${s}`,n);
    };
    await pileRadius(13);await handRadii();
    await scene('settings');await pileControls(13);await tap('#pr-reset');await pileControls(6);
    await scene('table');await pileRadius(6);await handRadii();
    console.log('牌堆圆角位置、默认、直角与调节重启、双桌厚度、重置和真实卡牌隔离通过');
    await choose('night');assert.deepEqual(await state(),['false','false','night']);await wide();await shot('wide');
    const original=await p.evaluate(()=>hand.map(c=>[c.x,c.y]));
    const boxes=()=>p.evaluate(()=>['#table-cloth','#desk-canvas [data-qa="1"]'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.x,b.width]}));
    const beforePan=await boxes();
    await p.mouse.move(105,172);await p.mouse.down();await p.mouse.move(195,172,{steps:5});await p.mouse.up();await settle();
    const afterPan=await boxes();assert(afterPan.every(([x],i)=>Math.abs(x-beforePan[i][0]-90)<1),'牌和桌布平移量相同');
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,xs)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xs.map((x,id)=>({x,y:195,id}))});
    await touch('touchStart',[65,325]);await touch('touchMove',[125,265]);await touch('touchEnd',[]);await settle();
    const zoomed=await boxes();assert(zoomed.every(([,w],i)=>Math.abs(w/afterPan[i][1]-140/260)<.02),'双指缩放牌和桌布比例相同');
    await choose('pine');assert.deepEqual(await boxes(),zoomed);await choose('night');await tap('#btn-nav-lock');await square();
    assert.deepEqual(await p.evaluate(()=>hand.map(c=>[c.x,c.y])),original,'切换桌布和锁都不重排旧牌');
    assert.equal(await p.evaluate(()=>MoKa.table.snapshot_().tableCards),3);
    await p.waitForSelector('#toast.is-hidden',{state:'attached'});await shot('spread');
    await p.evaluate(id=>MoKa.data.setDeckBack(id,{cardRadius:11}),ids[0]);await radius('[data-qa="0"] .tcard-face',11);await radius('[data-qa="1"] .tcard-back',20);
    await p.evaluate(()=>MoKa.table.trayOpen_());await radius('#tray-grid .tray-card',11);await p.evaluate(()=>MoKa.table.trayClose());
    await p.locator('#desk-canvas [data-qa="1"]').dblclick();await p.waitForSelector('#meaning-layer .cv-card');await radius('#meaning-layer .cv-card',20);await tap('#mh-lens');await radius('#meaning-layer .mv-face',20);
    assert.deepEqual(errors,[]);console.log('连抽30张、开放大桌布、平移和双指缩放、重新固界、重启、牌背草稿、0/20px 混排、牌扇与查看器通过');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
