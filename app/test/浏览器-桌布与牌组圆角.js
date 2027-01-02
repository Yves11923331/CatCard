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
    const settleCloth=async()=>{
      await settle();
      // 减少动效仍有极短的背景过渡；刷新样式后等桌布、样件和滑标实际静止。
      await p.waitForFunction(()=>[...document.querySelectorAll('#table-cloth,#clothStudio .cs-sample,#clothStudio .cs-choices')].every(el=>{
        el.getBoundingClientRect();
        return el.getAnimations({subtree:true}).every(a=>!a.pending && a.playState==='finished');
      }));
    };
    const theme=async()=>{await p.evaluate(()=>MoKa.app.toggleTheme());await settleCloth()};
    const pick=k=>`#clothStudio .cs-pick[data-key="${k}"]`;
    const selected=()=>p.getAttribute('#clothStudio .cs-pick[aria-pressed=true]','data-key');
    const tableImage=async(key,mode)=>{
      await settleCloth();
      const {actual,diagnostic}=await p.locator('#table-cloth.velvet-surface').evaluate(async(el,{key,mode})=>{
        const src=key==='custom'?MoKa.settings.clothImage():new URL(`assets/velvet/${mode}-${key}.webp`,document.baseURI).href;
        const img=new Image();img.src=src;await img.decode();
        const css=getComputedStyle(el);
        const nap=new Image();
        if(key==='custom'){nap.src='assets/velvet/nap.webp';await nap.decode()}
        const overlay=getComputedStyle(el,'::before').backgroundImage;
        const actual=[el.dataset.cloth,css.backgroundImage===`url("${src}")`,css.filter,
          !el.querySelector('.cloth-print') && overlay===(key==='custom'?`url("${nap.src}")`:'none'),img.naturalWidth,img.naturalHeight];
        const redact=s=>s.replace(/data:[^"')\s]+/g,'[自选图]').slice(0,500);
        const diagnostic={theme:document.documentElement.dataset.uiTheme,storedTheme:localStorage.getItem('moka.theme'),
          expected:redact(src),background:redact(css.backgroundImage),overlay:redact(overlay),transition:css.transition,
          animations:el.getAnimations({subtree:true}).map(a=>[a.transitionProperty||a.animationName,a.playState,a.pending,a.currentTime])};
        return {actual,diagnostic};
      },{key,mode});
      const size=key==='custom'?1024:1098;
      assert.deepEqual(actual,[key,true,'none',true,size,size],`${mode||'自选'} ${key} 主桌只显示相应的完整原色桌布 ${JSON.stringify(diagnostic)}`);
    };
    const proof=async (key,name)=>{
      await settleCloth();
      assert.equal(await selected(),key);
      assert(await p.locator('#cloth-section #clothStudio .cs-sample').evaluate(async(el,k)=>{
        const plate=el.querySelector('.cs-plate'),img=plate?.querySelector('img');
        if(!plate || el.childElementCount!==1 || el.offsetWidth<140 || el.offsetWidth!==el.offsetHeight ||
            [el,plate,img].some(n=>n && getComputedStyle(n).filter!=='none') || MoKa.settings.getCloth()!==k)return false;
        if(k==='default')return !img && !!plate.querySelector('svg');
        const dark=document.documentElement.dataset.uiTheme==='dark';
        const src=k==='custom'?MoKa.settings.clothImage():new URL(`assets/velvet/${dark?'night':'day'}-${k}.webp`,document.baseURI).href;
        if(!img || img.src!==src || img.src!==document.querySelector('#clothStudio [aria-pressed=true] .cs-chip img')?.src)return false;
        await img.decode();
        return img.naturalWidth===(k==='custom'?1024:1098) && img.naturalHeight===img.naturalWidth &&
          (!dark || getComputedStyle(plate,'::after').backgroundImage==='none');
      },key),`${key} 原色方形样件与所选裁片、设置一致，深色不额外叠斜光`);
      if(!process.env.SHOT_DIR)return;
      await p.locator('#cloth-section').evaluate(e=>e.scrollIntoView({block:'center'}));await settle();
      await p.locator('#cloth-section').screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),animations:'disabled'});
    };
    const swatches=async(selected,hasImage=false)=>{
      await settleCloth();
      const row=await p.locator('#clothStudio .cs-choices').evaluate(async el=>{
        const buttons=[...el.querySelectorAll('.cs-pick[data-key]')];
        await Promise.all([...el.querySelectorAll('img')].map(i=>i.decode()));
        const mode=document.documentElement.dataset.uiTheme==='dark'?'night':'day';
        const marker=el.querySelector('.cs-marker svg').getBoundingClientRect();
        return {fits:el.scrollWidth<=el.clientWidth+1 && el.querySelectorAll('button').length===6 && marker.width>marker.height && marker.height>0,
          choices:buttons.map(b=>{
            const key=b.dataset.key,rect=b.getBoundingClientRect(),chip=b.querySelector('.cs-chip'),img=chip.querySelector('img');
            const src=key==='default'?null:key==='custom'?MoKa.settings.clothImage():new URL(`assets/velvet/${mode}-${key}.webp`,document.baseURI).href;
            return {key,label:b.innerText.trim(),pressed:b.ariaPressed,
              marked:Math.abs(marker.x+marker.width/2-rect.x-rect.width/2)<1,
              hit:b.offsetTop===buttons[0].offsetTop && b.offsetWidth>=44 && b.offsetHeight>=44 && b.scrollWidth<=b.clientWidth+1,
              sample:src?img?.src===src && img.offsetWidth>0 && !getComputedStyle(img).filter.includes('grayscale'):
                !img && chip.classList.contains(key==='default'?'cs-blank':'cs-plus')};
          })};
      });
      assert(row.fits,'桌布六项不横向溢出');
      assert.equal(await p.isVisible('#clothStudio .cs-plus'),!hasImage);
      const labels={default:'默认',night:'星夜',wine:'酒红',pine:'松绿',plum:'暮紫',custom:'自选'};
      assert.deepEqual(row.choices,Object.entries(labels).map(([key,label])=>({key,label,pressed:String(key===selected),
        marked:key===selected,hit:true,sample:true})),'六款裁片与文字单排、44px 热区、菱形滑标对准唯一选中项');
    };
    const state=()=>p.evaluate(()=>{const el=document.querySelector('#btn-nav-lock');return [el.ariaPressed,String(el.disabled||el.ariaDisabled==='true'),document.querySelector('#table-cloth')?.dataset.cloth||'default']});
    const wide=async()=>{await settle();assert(await p.locator('#desk-canvas > #table-cloth').evaluate(el=>{
      const b=el.getBoundingClientRect(),f=document.querySelector('#playfield').getBoundingClientRect();
      const expected=Math.max(2.56*(Math.min(f.width,f.height)-24),1.02*Math.max(f.width,f.height));
      return Math.abs(b.width-b.height)<1 && Math.abs(b.width-expected)<1 && Math.abs(b.x+b.width/2-f.x-f.width/2)<1 && Math.abs(b.y+b.height/2-f.y-f.height/2)<1;
    }),'开放桌布随牌桌放大，初始与视野中心对齐')};
    const choose=async key=>{await scene('settings');await tap(pick(key));assert.equal(await selected(),key);await scene('table');await settle()};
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
      await tableImage(key,'day');
      await theme();await tableImage(key,'night');await square();
      await theme();await tableImage(key,'day');
      await p.waitForSelector('#toast.is-hidden',{state:'attached'});await shot(key);
    }
    await tap('#btn-nav-lock');assert.deepEqual(await state(),['false','false','plum']);await wide();
    await p.reload();await p.waitForSelector('#splash',{state:'hidden'});assert.deepEqual(await state(),['true','false','plum']);
    await scene('settings');await swatches('plum');await shot('settings');await proof('plum','proof-plum');
    const step=async dir=>{await p.locator('#clothStudio .cs-arrow').nth(dir>0?1:0).tap();await settle()};
    await step(1);await proof('default','proof-default');await step(1);await proof('night','proof-night');await shot('settings-night');
    await step(1);await proof('wine','proof-wine');await step(1);await proof('pine','proof-pine');
    await step(-1);await proof('wine','proof-reverse');await step(1);await step(1);
    await theme();await swatches('plum');await proof('plum','proof-dark');await shot('settings-dark');await theme();
    assert.equal(await p.innerText('#clothStudio #csHeading'),'方形桌布');
    const cdp=await p.context().newCDPSession(p);
    const swipe=async(selector,dx,dy)=>{
      await p.locator(selector).evaluate(el=>el.scrollIntoView({block:'center'}));await settle();
      const b=await p.locator(selector).boundingBox();
      const send=(type,f)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:f==null?[]:[{x:b.x+b.width/2+dx*f,y:b.y+b.height/2+dy*f}]});
      await send('touchStart',0);
      for(let i=1;i<=6;i++)await send('touchMove',i/6);
      await send('touchEnd');await settle();
    };
    await swipe('.cs-sample',-82,0);await proof('default','swipe-default');
    await swipe(pick('pine'),78,0);await proof('plum','swipe-plum');
    const settingsScroll=p.locator('#set-page').first();
    await p.locator('.cs-sample').evaluate(el=>el.scrollIntoView({block:'center'}));await settle();
    const beforeScroll=await settingsScroll.evaluate(el=>el.scrollTop);
    await swipe('.cs-sample',3,-92);
    await p.waitForFunction(top=>document.querySelector('#set-page').scrollTop>top+10,beforeScroll);
    assert.equal(await selected(),'plum','纵向滑动滚动设置页，不改变选款');
    await p.emulateMedia({reducedMotion:'no-preference'});
    const rapid=await p.locator('#clothStudio').evaluate(async root=>{
      for(const key of ['night','wine','pine','plum'])root.querySelector(`.cs-pick[data-key="${key}"]`).click();
      const gallery=root.querySelector('.cs-sample');
      const anim=gallery.getAnimations({subtree:true});
      await Promise.all(anim.map(a=>a.finished));
      await new Promise(r=>requestAnimationFrame(r));
      return [anim.length>0,gallery.childElementCount,MoKa.settings.getCloth(),localStorage.getItem('moka.tableCloth.v1')];
    });
    assert.deepEqual(rapid,[true,1,'plum','plum'],'快速切换仅保留最后一个样件、选择和持久化状态');
    await p.emulateMedia({reducedMotion:'reduce'});await swatches('plum');await proof('plum','rapid-plum');
    console.log('日夜八款原色 WebP、六项裁片与滑标、样件和裁片滑动、纵向滚动、快速连点通过');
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
    await tap('#btn-nav-lock');await wide();await shot('wide-land');await tap('#btn-nav-lock');await square();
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
    const selectImage=async (selector,file='01.jpg')=>{
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tap(selector)]);
      await chooser.setFiles(path.resolve(__dirname,'../www/assets/deckimg/lovearmour',file));
      await p.waitForSelector('.cropper-crop-box');await settle();
      const box=await p.locator('.cropper-crop-box').boundingBox();assert(Math.abs(box.width-box.height)<1);
    };
    assert.equal(await p.evaluate(()=>MoKa.velvet.load()),null);
    await selectImage(pick('custom'));await shot('crop');await tap('.crop-done');
    await p.waitForSelector(pick('custom')+'[aria-pressed=true]:enabled');await swatches('custom',true);await proof('custom','proof-custom');await shot('settings-custom');
    const saved=await p.evaluate(async()=>{
      const url=await MoKa.velvet.load(), i=new Image(); i.src=url;await i.decode();
      return [i.width,i.height,url===MoKa.settings.clothImage(),localStorage.getItem('moka.tableCloth.v1'),url.length];
    });assert.deepEqual(saved.slice(0,4),[1024,1024,true,'custom']);
    await scene('table');await square();assert.deepEqual(await state(),['true','false','custom']);await tableImage('custom');await shot('custom');
    await tap('#btn-nav-lock');await wide();await tap('#btn-nav-lock');await square();
    await p.reload();await p.waitForSelector('#splash',{state:'hidden'});await p.waitForSelector('#table-cloth[data-cloth=custom]:not([hidden])');await square();
    await pileRadius(13);
    assert(await p.evaluate(async n=>MoKa.settings.clothImage().length===n && await MoKa.velvet.load()===MoKa.settings.clothImage(),saved[4]));
    await choose('plum');await choose('custom');await scene('settings');
    await step(1);await swatches('default',true);await step(-1);await swatches('custom',true);
    await selectImage('#cloth-replace');await tap('.crop-cancel');
    assert(await p.evaluate(async()=>await MoKa.velvet.load()===MoKa.settings.clothImage()));
    await p.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='cloth'){IDBObjectStore.prototype.put=put;const r=put.apply(this,args);this.transaction.abort();return r}return put.apply(this,args)}});
    await selectImage('#cloth-replace');await tap('.crop-done');await p.waitForFunction(()=>document.getElementById('toast').textContent.includes('桌布保存失败'));
    assert(await p.evaluate(async()=>await MoKa.velvet.load()===MoKa.settings.clothImage() && MoKa.settings.getCloth()==='custom'));
    const oldCloth=await p.evaluateHandle(()=>({image:MoKa.settings.clothImage()}));
    await selectImage('#cloth-replace','02.jpg');await tap('.crop-done');
    await p.waitForFunction(old=>MoKa.settings.clothImage()!==old.image && !document.querySelector('#cloth-tools').hidden,oldCloth);
    await oldCloth.dispose();
    assert(await p.evaluate(async()=>await MoKa.velvet.load()===MoKa.settings.clothImage()));
    await swatches('custom',true);await proof('custom','proof-replaced');
    await tap('#cloth-remove');await tap('#overlay-root .btn-cancel');await tap('#cloth-remove');await tap('#overlay-root .btn-ok');await p.waitForSelector(pick('default')+'[aria-pressed=true]');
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
