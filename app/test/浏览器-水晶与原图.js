// node test/浏览器-水晶与原图.js；需 playwright-core，设置 CHROMIUM、CATCARD_STORE、SHOT_DIR。
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const www = path.resolve(__dirname,'../www'), store = process.env.CATCARD_STORE;
const shots = process.env.SHOT_DIR;
(async () => {
  const b = await chromium.launch({executablePath:process.env.CHROMIUM, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p = await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'zh-CN'});
    const errors=[]; p.on('pageerror', e=>{ errors.push(e.message);console.error(e); });
    await p.route('**/*', async r=>{
      const u = new URL(r.request().url());
      const remote = u.hostname==='yves11923331.github.io' && u.pathname.startsWith('/CatCard-Store/');
      if ((!remote && u.hostname!=='localhost') || (remote && !store)) return r.abort();
      const base = remote ? path.resolve(store) : www;
      const f=path.resolve(base,decodeURIComponent(u.pathname.slice(remote?'/CatCard-Store/'.length:1)) || 'index.html');
      if (!f.startsWith(base+'/') || !fs.existsSync(f)) return r.fulfill({status:404,body:''});
      // 仅测试页暴露内部几何，正式包不增加调试接口。
      if(f===path.join(www,'js/scenes/dice.js')) return r.fulfill({contentType:'application/javascript',
        body:fs.readFileSync(f,'utf8')
          .replace('mesh.vertices.map(turn);','(window.projectedVertices=mesh.vertices.map(turn));')
          .replace('M.dice = scene(false);','window.checkMesh={mesh,twelve,draw,transparency}; M.dice = scene(false);')});
      await r.fulfill({path:f,headers:{'access-control-allow-origin':'*'}});
    });
    await p.addInitScript(()=>{
      ['moka.tut.pull.v1','moka.tut.gestures.v1','moka.tut.pull.zhouyi.v1','moka.tut.zhouyi.v1','moka.tut.reset'].forEach(k=>localStorage.setItem(k,'1'));
      localStorage.setItem('moka.dice','old');
    });
    const wait=ms=>p.waitForTimeout(ms);
    const snap=async name=>{if(shots){ await wait(350);await p.screenshot({path:path.join(shots,name+'.png')}); }};
    const go=n=>p.evaluate(n=>MoKa.app.gotoScene(n),n);
     await p.goto('http://localhost/');await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(2800);
     await go('dice');
      // 老版本只有单色主色，没有 ends/transparency；主色改动须仍生成有效渐变，周易自定义墨色不能被改写。
      await p.evaluate(()=>localStorage.setItem('moka.crystal.v1',JSON.stringify({
        planet:'#123456',sign:'#654321',house:'#336699',yao:'#13579b',finish:'agate'
      })));
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(1000);await go('dice');
      await p.click('.cr-colors');
      await p.click('[data-pane="fine"]');
      assert.deepEqual(await p.locator('[data-color]').evaluateAll(es=>es.map(e=>e.value)),['#123456','#654321','#336699','#13579b'],'旧单色设置含自定义墨色仍能读回');
      await p.click('[data-target="planet"]');await p.click('.cr-end');
      const legacyEnd=await p.inputValue('.cr-hex');assert.match(legacyEnd,/^#[0-9A-F]{6}$/,'旧单色设置自动补有效渐变色');
      await p.click('.cr-start');await p.fill('.cr-hex','#123abc');await p.click('.cr-end');
      assert.notEqual(await p.inputValue('.cr-hex'),legacyEnd,'旧单色自动渐变随主色改动重算');
      await p.click('.cr-back');
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('moka.crystal.v1')).yao),'#13579b','旧设置中的自定义周易墨色保持不变');
     await p.evaluate(()=>localStorage.removeItem('moka.crystal.v1'));await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(1000);await go('dice');
     const coverage=await p.evaluate(()=>{
      const {mesh,twelve,draw,transparency}=window.checkMesh;
      const canvas=document.createElement('canvas');canvas.width=canvas.height=320;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      let gaps=0, frames=0;
      // 用三维棱线投影求理论轮廓，不能用亮像素猜边界（星芒可能在轮廓外）。
      const saved=transparency.slice();transparency.fill(0);
      for(let k=0;k<3;k++) for(let to=0;to<12;to++) for(const t of [.13,.35,.61,.87,1]) {
        draw(canvas,k,(to+5)%12,to,t);frames++;
        const data=ctx.getImageData(0,0,320,320).data;
        const points=window.projectedVertices.map(([x,y])=>[160+151*x,160+151*y]);
        for(let y=0;y<320;y++) {
          let left=320,right=-1;
          for(const {a,b} of mesh.edges) {
            const [x1,y1]=points[a],[x2,y2]=points[b];
            if((y1>y+.5)===(y2>y+.5)) continue;
            const x=x1+(x2-x1)*(y+.5-y1)/(y2-y1);
            left=Math.min(left,x);right=Math.max(right,x);
          }
          for(let x=Math.ceil(left);x+.5<right-.5;x++) if(data[4*(y*320+x)+3]<100) gaps++;
        }
      }
      transparency.splice(0,3,...saved);
      return [mesh.vertices.length,mesh.edges.length,twelve.faces.length,
        mesh.edges.every(e=>new Set(e.neighbors).size===2),frames,gaps];
    });
    assert.deepEqual(coverage,[20,30,12,true,180,0]);
    console.log('星骰闭合：20 顶点、30 共边、12 面，180 帧不透明投影无内部断口');
    await p.evaluate(()=>{
      const rng=MoKa.random, take=rng.int;
      window.diceCalls=[]; rng.int=n=>{window.diceCalls.push(n);return take(n);};
    });
    await p.click('.cr-roll');assert.deepEqual(await p.evaluate(()=>window.diceCalls),[]);
    await p.click('.cr-roll');await snap('flight');await p.waitForSelector('#crystal-dice[aria-busy="false"]');
    assert.deepEqual(await p.evaluate(()=>window.diceCalls),[12,12,12]);
    assert.equal(await p.locator('.cr-sky canvas').count(),3);await snap('astro');
    const palette=()=>p.locator('#cr-palette [data-color]').evaluateAll(nodes=>nodes.map(n=>n.value));
    const values=()=>p.locator('.cr-sky canvas').evaluateAll(nodes=>nodes.map(n=>n.dataset.value));
    const before=await palette(), rolled=await values();
     await p.click('.cr-colors');await p.click('[data-pane="fine"]');
    // 单像素可能恰落在不透明的随机符号上，改为比较正面区域的平均覆盖率。
    const opacity=()=>p.evaluate(()=>{
      const pixels=document.querySelector('.cr-sky canvas').getContext('2d').getImageData(110,110,100,100).data;
      let sum=0;for(let i=3;i<pixels.length;i+=4) sum+=pixels[i];return sum/10000;
    });
    const originalAlpha=await opacity();assert(originalAlpha<255);
    await p.locator('.cr-alpha').press('End');assert(await opacity()<originalAlpha);
    await p.click('.cr-undo');assert.equal(await opacity(),originalAlpha);
    await p.click('.cr-end');await p.fill('.cr-hex','#fe5412');
    await p.click('.cr-start');assert.deepEqual(await palette(),before);
    await p.click('[data-pane="sets"]');await p.click('[data-suite="2"]');
    const selected=await palette();assert.equal(selected[3],before[3]);assert.notDeepEqual(selected,before);
    await p.click('[data-pane="fine"]');await p.click('[data-target="yao"]');await p.click('[data-ink="#ae392d"]');
    assert(await p.isVisible('.cr-preview'));assert.deepEqual(await palette(),[...selected.slice(0,3),'#ae392d']);
    await snap('ink');await p.click('.cr-undo');assert.deepEqual(await palette(),selected);
    await p.click('.cr-back');assert.deepEqual(await palette(),before);
    assert.equal(await p.evaluate(()=>localStorage.getItem('moka.crystal.v1')),null);
     await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('[data-target="sign"]');
    await p.fill('.cr-hex','ZZZZZZ');assert.deepEqual(await palette(),before);
    await p.fill('.cr-hex','#123abc');assert.equal((await palette())[1],'#123abc');
    const rect=await p.locator('.cr-sv').boundingBox();
    await p.mouse.move(rect.x+5,rect.y+5);await p.mouse.down();
    await p.mouse.move(rect.x+rect.width*.7,rect.y+rect.height*.6,{steps:4});await p.mouse.up();
    assert.notEqual((await palette())[1],'#123abc');await p.click('.cr-undo');assert.equal((await palette())[1],'#123abc');
     await p.click('.cr-reset');assert.deepEqual(await palette(),before);
     await p.click('[data-target="planet"]');await snap('colors');
      await p.locator('[data-color="planet"]').evaluate(el=>{el.value='#34a789';el.dispatchEvent(new Event('input'));});
      await p.click('.cr-end');await p.fill('.cr-hex','#be78dc');await p.locator('.cr-alpha').press('ArrowRight');
      await p.click('.cr-colors');assert.deepEqual(await values(),rolled);
      assert.deepEqual(await p.evaluate(()=>window.diceCalls),[12,12,12]);
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(1000);await go('dice');
      assert.equal(await p.inputValue('[data-color="planet"]'),'#34a789','自定义主色重启回读');
      assert.equal(await p.evaluate(()=>localStorage.getItem('moka.dice')),'old','旧版骰型标记兼容且不被覆盖');
      await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('.cr-end');
      assert.equal(await p.inputValue('.cr-hex'),'#BE78DC','自定义十六进制渐变重启回读');
      assert.equal(await p.inputValue('.cr-alpha'),'39','透明度重启回读');await p.click('.cr-colors');

      // 六个梦幻风格预设 + 三个经典一键预设：取消不得落盘；完成保存真实参数且不碰 yao。
      const looks=[
        {name:'月潮花庭',finish:'bloom',alpha:[19,23,22]},
        {name:'极光棱镜',finish:'aurora',alpha:[32,28,29]},
        {name:'日蚀星仪',finish:'eclipse',alpha:[9,12,10]},
        {name:'金缮云岫',finish:'kintsugi',alpha:[4,6,5]},
        {name:'霓虹机芯',finish:'circuit',alpha:[7,8,8]},
        {name:'蝶翼彩窗',finish:'wing',alpha:[16,15,18]},
        {name:'星云焰',finish:'prism',alpha:[38,38,38]},
        {name:'月光石',finish:'pearl',alpha:[28,28,28]},
        {name:'熔金蚀',finish:'gilt',alpha:[15,15,15]}
      ];
      await p.click('.cr-colors');
      assert.deepEqual(await p.locator('[data-pane]').evaluateAll(es=>es.map(e=>e.dataset.pane)),['looks','sets','finishes','fine'],'调色四页入口顺序固定');
      await p.click('[data-pane="sets"]');assert.equal(await p.locator('[data-suite]').count(),12,'套色页保持十二套旧选项');
      await p.click('[data-pane="finishes"]');assert.equal(await p.locator('[data-finish]').count(),6,'材质页保留六款旧材质');
      await p.click('[data-pane="looks"]');
      assert.equal(await p.locator('[data-look]').count(),9,'六项梦幻与三项经典风格预设齐全');
      await p.click('.cr-colors');
      const customInk='#13579b';
      await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('[data-target="yao"]');
      await p.fill('.cr-hex',customInk);await p.click('.cr-colors');
      let finalLook;
      for(const [i,look] of looks.entries()) {
        finalLook=look;
        await p.click('.cr-colors');
        const beforeCancel=await p.evaluate(()=>localStorage.getItem('moka.crystal.v1'));
       await p.click(`[data-look="${i}"]`);
       assert.equal(await p.locator(`[data-look="${i}"]`).getAttribute('aria-pressed'),'true');
       await p.click('.cr-back');
       assert.equal(await p.evaluate(()=>localStorage.getItem('moka.crystal.v1')),beforeCancel,'取消风格不保存');
        await p.click('.cr-colors');await p.click(`[data-look="${i}"]`);await p.click('.cr-colors');
       const savedLook=await p.evaluate(()=>JSON.parse(localStorage.getItem('moka.crystal.v1')));
       assert.equal(savedLook.finish,look.finish,look.name+' 材质已保存');
       assert.deepEqual(savedLook.transparency,look.alpha,look.name+' 三骰透明度已保存');
       assert(Array.isArray(savedLook.ends)&&savedLook.ends.length===3&&savedLook.ends.every(c=>/^#[0-9a-f]{6}$/i.test(c)),look.name+' 保存三条渐变 ends');
        assert.equal(savedLook.yao,customInk,'风格不改周易墨色');
       await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(1000);await go('dice');await p.click('.cr-colors');
        assert.equal(await p.locator('[data-pane="looks"]').getAttribute('aria-pressed'),'true','重开默认回到风格页');
       assert.equal(await p.locator(`[data-look="${i}"]`).getAttribute('aria-pressed'),'true',look.name+' 重开选中');
        await p.click('[data-pane="fine"]');await p.click('[data-target="planet"]');assert.equal(await p.inputValue('.cr-alpha'),String(look.alpha[0]),look.name+' 主骰透明度回显');
       await p.click('.cr-colors');
      }
      // 自定义墨色提交后，再套一键风格并重启：风格只改占星三骰，不应覆盖墨色。
      await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('[data-target="yao"]');
      await p.fill('.cr-hex',customInk);await p.click('.cr-colors');
      assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('moka.crystal.v1')).yao),customInk,'自定义墨色提交落盘');
      await p.click('.cr-colors');await p.click('[data-pane="looks"]');await p.click('[data-look="0"]');await p.click('.cr-colors');
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(1000);await go('dice');
      let persisted=await p.evaluate(()=>JSON.parse(localStorage.getItem('moka.crystal.v1')));
      assert.equal(persisted.yao,customInk,'切一键风格并重启后自定义墨色不变');
      assert.equal(persisted.finish,looks[0].finish,'切换的一键风格重启后保留材质');
      assert.deepEqual(persisted.transparency,looks[0].alpha,'切换的一键风格重启后保留透明度');
      await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('[data-target="yao"]');
      assert.equal(await p.inputValue('[data-color="yao"]'),customInk,'重启后微调页回读自定义墨色');await p.click('.cr-colors');
      await p.click('.cr-colors');await p.click('[data-pane="looks"]');await p.click(`[data-look="${looks.length-1}"]`);await p.click('.cr-colors');
      // 查词只读：展开辅词、查占星基础后，三骰值和已保存风格都必须不变。
     const stable=await p.evaluate(()=>({v:[...document.querySelectorAll('.cr-sky canvas')].map(e=>e.dataset.value),s:localStorage.getItem('moka.crystal.v1')}));
     await p.click('.cr-lookup');await p.click('[data-group="1"]');await p.click('[data-meaning="4"]');
     await p.click('.cr-definition .keywords summary');assert(await p.isVisible('.cr-definition .keywords .more'));
     await p.click('.cr-definition .facts');await p.click('.cr-glossary[open] .row button');
     assert(await p.isVisible('.cr-definition .keywords .more'),'退出占星基础保留展开状态');
     await p.click('.cr-definition .keywords summary');assert(!await p.isVisible('.cr-definition .keywords .more'));
     assert.deepEqual(await p.evaluate(()=>({v:[...document.querySelectorAll('.cr-sky canvas')].map(e=>e.dataset.value),s:localStorage.getItem('moka.crystal.v1')})),stable,'查词不改变骰值和风格设置');
     await p.click('.cr-back');
     await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(3000);
     assert.equal(await p.evaluate(()=>localStorage.getItem('moka.dice')),'old');
     const finalSaved=await p.evaluate(()=>JSON.parse(localStorage.getItem('moka.crystal.v1')));
     assert.equal(finalSaved.finish,finalLook.finish,'最后选择的风格重启后保留材质');
     assert.deepEqual(finalSaved.transparency,finalLook.alpha,'最后选择的风格重启后保留透明度');
     await go('dice');await p.emulateMedia({reducedMotion:'reduce'});
     await p.click('.cr-colors');await p.click('[data-pane="fine"]');await p.click('.cr-end');
     assert.equal(await p.inputValue('.cr-alpha'),String(finalLook.alpha[0]));
    await p.click('.cr-back');
    for(const [width,height] of [[320,568],[568,320],[412,915],[1280,720]]) {
      await p.setViewportSize({width,height});
      const ok=await p.evaluate(()=>{
        const el=document.querySelector('#crystal-dice');return el.scrollWidth<=el.clientWidth+1 && !!el.clientWidth && el.querySelector('canvas').getBoundingClientRect().width>55;
      });assert(ok, '布局 '+width);
      await p.click('.cr-colors');
      assert(await p.evaluate(()=>{
        return ['.cr-scroll','#cr-palette','.cr-glass'].every(sel=>{
          const el=document.querySelector(sel);return el.scrollWidth<=el.clientWidth+1;
        });
      }), '调色无水平溢出 '+width);
      await p.click('.cr-back');
    }
    await p.setViewportSize({width:390,height:844});
    await go('zhouyi');await wait(800);
    const result=await p.evaluate(()=>{
      document.querySelector('#zy-guide-skip').click();
      let calls=0;const fn=MoKa.zhouyi.setYao;MoKa.zhouyi.setYao=n=>{calls++;fn(n);};
      document.querySelector('#zy-btn-dice').click();document.querySelector('#zy-crystal').click();
      return [calls,MoKa.zhouyi._state().yao,+document.querySelector('[data-die="yao"]').dataset.value];
    });assert.equal(result[0],2);assert.equal(result[1],result[2]);assert(result[1]>=1 && result[1]<=6);await snap('yao');
    await p.emulateMedia({reducedMotion:'no-preference'});
    await p.evaluate(()=>{MoKa.zhouyi.clearYao();MoKa.zhouyiDice.roll();MoKa.zhouyi.hideDice();});await wait(850);assert.equal(await p.evaluate(()=>MoKa.zhouyi._state().yao),0);
    console.log('三骰投掷、调色持久化、小屏及横屏、周易减动画单次取爻与取消通过');
    if(store){
      await go('shop');await p.click('[data-shop-toggle="lightcone3"]');await p.click('[data-shop-install="lightcone3"]');
      const done=async()=>{await p.waitForFunction(()=>!MoKa.shop._state.busy,null,{timeout:160000});assert(!await p.evaluate(()=>MoKa.shop._state.errors.lightcone3),await p.evaluate(()=>MoKa.shop._state.errors.lightcone3));};
      await done();await p.click('[data-shop-toggle="lightcone3"]');await snap('original');
      const hash=await p.evaluate(()=>MoKa.data.listDeckSummaries().find(d=>d.storeId==='lightcone3').id);
      await p.click('[data-shop-original="lightcone3"]');await done();assert.match(await p.innerText('.shop-original'),/已离线/);
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await wait(2700);
      await p.evaluate(id=>{const d=MoKa.data.findDeck(id);document.querySelector('#meaning-layer').classList.remove('is-hidden');MoKa.table.openViewer(d.cards[0],false,id);},hash);
      await p.waitForFunction(()=>{const i=document.querySelector('.mv-face img');return i&&i.src.startsWith('blob:')&&i.naturalWidth>900;});
      const dims=await p.evaluate(()=>{const i=document.querySelector('.mv-face img');return [i.naturalWidth,i.naturalHeight,i.style.objectFit];});assert.equal(dims[2],'contain');await snap('full');
      console.log('实际安装三星牌组、下载4个分片、重启后离线原图',dims);
      // 用跨导航持久化的模拟系统队列验证 WebView 被销毁后不会重复下载。
      const entry=JSON.parse(fs.readFileSync(path.join(store,'catalog.json'),'utf8')).decks.find(d=>d.id==='ziwei28');
      const pack=fs.readFileSync(path.join(store,entry.pack));
      await p.addInitScript(({entry,base64})=>{
        const key='mockAndroidTask';
        window.CatCardDownloads={
          enqueue(path){if(path!==entry.pack) return false;if(!localStorage[key]){localStorage[key]='pending';localStorage.attempts=String(1+Number(localStorage.attempts||0));}return true;},
          status(){return localStorage[key]==='pending' ? -3 : -1;},
          read(path,offset){return btoa(atob(base64).slice(offset,offset+8192));},
          release(){localStorage.removeItem(key);}
        };
      },{entry,base64:pack.toString('base64')});
      await p.reload();await p.waitForSelector('#crystal-dice .cr-roll',{state:'attached'});await go('shop');
      await p.evaluate(()=>document.querySelector('[data-shop-toggle="ziwei28"]')?.click());
      await p.waitForFunction(()=>MoKa.shop._state.catalog);
      await p.evaluate(()=>{if(!document.querySelector('[data-shop-install="ziwei28"]'))document.querySelector('[data-shop-toggle="ziwei28"]').click();document.querySelector('[data-shop-install="ziwei28"]').click();});
      await p.waitForFunction(()=>localStorage.mockAndroidTask==='pending' && MoKa.shop._state.status.includes('等待'));
      await p.evaluate(()=>{localStorage.mockAndroidTask='complete';});
      await p.reload();await p.waitForFunction(()=>window.MoKa?.data?.listDeckSummaries && !localStorage.mockAndroidTask && MoKa.data.listDeckSummaries().some(d=>d.storeId==='ziwei28'));
      assert.equal(await p.evaluate(()=>localStorage.attempts),'1');
      assert.equal(await p.evaluate(()=>localStorage.getItem('moka.shop.job.v1')),null);
      console.log('模拟 Android 排队 → WebView 重建 → 分块读回并安装通过，任务只创建一次');
    }
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
