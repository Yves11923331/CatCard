// NODE_PATH 指向 Playwright。默认从真源打开；也可传入解包后的 assets 路径。
'use strict';
const { chromium } = require(process.env.CHROMIUM ? 'playwright-core' : 'playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const root = process.argv[2] || path.join(__dirname, '../www');
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM, args: ['--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport:{ width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('requestfailed', r => errors.push(r.url().slice(-90)));
    page.setDefaultTimeout(8000);
    // 首次进入牌桌 900ms 后会弹出教程，遮住长按位置。
    await page.addInitScript(() => (localStorage.setItem('moka.tut.pull.v1','1'),localStorage.setItem('moka.tut.gestures.v1','1')));
    await page.goto(pathToFileURL(path.resolve(root, 'index.html')).href);
    await page.waitForSelector('#splash', {state:'hidden'});
    const observed = await page.evaluate(() => {
      const { app, data, library, table, zhouyiTable: zy } = MoKa;
      const [a,b] = data.listDeckOverviews();
      const grid = document.querySelector('#zy-tray-grid');
      table.playDeck(b.id);
      app.gotoScene('zhouyi');
      const watcher = new MutationObserver(() => {});
      watcher.observe(grid, {childList:true});
      for (let i=0; i<5; i++) document.querySelector('#zy-pile-strip .pile-item.is-active').click();
      const hiddenDraw = watcher.takeRecords().length;
      zy.trayOpen_();
      const remaining = grid.querySelectorAll('.tray-card').length;
      const neighbor = grid.querySelectorAll('.tray-card')[1];
      grid.querySelector('.tray-card').click();
      const local = neighbor.isConnected && grid.querySelectorAll('.tray-card').length === remaining-1;
      zy.trayClose();
      app.gotoScene('library');
      library.goHome();
      watcher.takeRecords();
      let copies = 0;
      const real = data.listDecks;
      data.listDecks = (...args) => { copies++; return real(...args); };
      const btn = document.querySelectorAll('#lib-home [data-check]')[1];
      btn.click(); btn.click();
      data.listDecks = real;
      const hiddenUpdate = watcher.takeRecords().length;
      watcher.disconnect();
      app.gotoScene('table');
      const active = table.snapshot_().activePileId === a.id;
      const el = table.dealToDesk(data.findDeck(a.id).cards[0],false,a.id).el;
      window.firstFace = el.querySelector('.fc-img img');
      app.gotoScene('library'); library.goBack(a.id,'home');
      return { hiddenDraw, remaining, local, copies, hiddenUpdate, active };
    });
    assert.deepEqual(observed, { hiddenDraw:0, remaining:59, local:true, copies:0, hiddenUpdate:0, active:true });
    // 在同一视口下对比实际渲染，避免牌背滑杆和编辑器的质感滑杆各自改版。
    const sliderStyle = selector => page.locator(selector).evaluate(input => {
      function metrics(el) {
        const { x, width, height } = el.getBoundingClientRect();
        const { fontSize, fontWeight, color, backgroundImage, textAlign } = getComputedStyle(el);
        return { x, width, height, fontSize, fontWeight, color, backgroundImage, textAlign };
      }
      return {
        label: metrics(input.parentElement.firstElementChild),
        range: metrics(input),
        value: metrics(input.nextElementSibling)
      };
    });
    const edge = page.locator('#lib-back [data-switch=edge]');
    assert.equal(await page.locator('#lib-back [role=switch]:not([data-switch=useRev])').count(),1);
    assert.equal(await edge.getAttribute('aria-checked'),'false');
    await edge.click();await page.click('#bk-light summary');
    await page.click('[data-finish=classic]');
    const depthStyle = await sliderStyle('#bk-depth');
    assert.equal(depthStyle.range.backgroundImage, 'none', '滑杆不叠加彩色进度条');
    assert.deepEqual(await sliderStyle('#bk-gloss'), depthStyle);
    assert.equal(await edge.getAttribute('aria-checked'),'true');
    assert.equal(await page.locator('.bk-stage .rim-classic').count(),2);
    await page.evaluate(() => { window.previewImage = document.querySelector('#bk-face .fc-img img'); });
    const widths = [];
    const rim = page.locator('#bk-back .paper-rim');
    for (const finish of ['classic','game','crystal']) {
      await page.click('[data-finish='+finish+']');
      assert.equal(await page.locator('.bk-stage .rim-'+finish).count(), 2);
      const w = await rim.evaluate(el => {
        // 遮罩两端的平均值对应实际切面厚度，换算为宽 140px 的卡牌。
        const stops = getComputedStyle(el,'::before').maskImage.match(/[.0-9]+px/g).map(parseFloat);
        return (stops[0]+stops[1])/2*140/el.getBoundingClientRect().width;
      });
      assert(Math.abs(w - {classic:.4,game:.6,crystal:.8}[finish]) < .02, '默认微厚度 '+finish);
      assert.equal(await rim.evaluate(el => getComputedStyle(el,'::after').opacity), '0', '静置没有常驻光带');
      widths.push(w);
    }
    assert(widths[0]<widths[1] && widths[1]<widths[2]);
    const top = await rim.evaluate(el => el.getBoundingClientRect().top);
    await page.mouse.move(100,top+65); await page.mouse.down();
    await page.mouse.move(165,top+65,{steps:4});
    assert(await page.locator('.bk-stage').evaluate(el => el.classList.contains('is-tilting')));
    await page.waitForTimeout(150);
    assert(await rim.evaluate(el => +getComputedStyle(el,'::after').opacity > .3), '横拖出现反光');
    await page.mouse.up();
    await page.waitForTimeout(350);
    assert.equal(await rim.evaluate(el => getComputedStyle(el,'::after').opacity), '0');
    await page.click('#bk-reverse');
    assert(await page.evaluate(() => {
      const transform = sel => new DOMMatrix(getComputedStyle(document.querySelector(sel)).transform).a;
      return transform('#bk-back .cb-tpl') === -1 && transform('#bk-face .fc-content') === -1 &&
        transform('#bk-face .paper-rim') === 1 && transform('#bk-back .paper-rim') === 1;
    }), '逆位预览只倒转图文');
    await page.click('[data-mode=auto]');
    assert.equal(await rim.evaluate(el => el.style.getPropertyValue('--stock')), '#2e5449');
    await page.click('[data-mode=custom]');
    await page.click('[data-color="#d4b885"]');
    assert.equal(await page.inputValue('#bk-color'),'#d4b885');
    assert.equal(await page.getAttribute('#bk-custom .is-sel','data-color'),'#d4b885');
    await page.fill('#bk-depth','0');
    assert(await page.isHidden('#bk-colors') && await page.isVisible('#bk-flat'));
    assert(await rim.evaluate(el => getComputedStyle(el,'::before').maskImage.match(/[.0-9]+px/g).every(stop => !parseFloat(stop))));
    await page.fill('#bk-depth','71');
    assert.equal(await page.inputValue('#bk-color'),'#d4b885','恢复厚度保留自选色');
    await page.fill('#bk-color','#893949');
    await page.fill('#bk-gloss','43');
    assert.equal(await page.locator('#bk-custom .is-sel').count(),0);
    assert.equal(await page.locator('#bk-custom .ed-custom-sw').evaluate(el => el.style.getPropertyValue('--sw')),'#893949');
    assert.equal(await page.textContent('output[for=bk-depth]'),'71%');
    assert.equal(await page.textContent('output[for=bk-gloss]'),'43%');
    await edge.click();
    assert(await page.isHidden('#bk-light'));
    assert.equal(await page.locator('.bk-stage .is-edge,.bk-stage .paper-rim').count(),0);
    await edge.click();
    assert.equal(await page.locator('.bk-stage .rim-crystal').count(),2);
    assert.equal(await page.inputValue('#bk-depth'),'71');
    assert.equal(await page.inputValue('#bk-gloss'),'43');
    assert(await page.evaluate(() => window.previewImage.isConnected));
    assert.equal(await rim.evaluate(el => el.style.getPropertyValue('--stock')), '#893949');
    await page.click('#btn-back-save');
    await page.evaluate(async () => { await MoKa.data.flushPersist(); MoKa.app.gotoScene('table'); });
    assert(await page.evaluate(() => {
      const card = window.firstFace.closest('.tcard');
      const inner = card.querySelector('.tcard-inner');
      const z = el => new DOMMatrix(getComputedStyle(el).transform).m43;
      return window.firstFace.isConnected && card.querySelectorAll('.rim-crystal').length===2 &&
        z(card.querySelector('.tcard-back'))>0 && z(card.querySelector('.tcard-face'))<0 &&
        parseFloat(getComputedStyle(inner,'::before').width)>0;
    }), '桌上的原图仍在，两面分开并有真实侧壁');
    await page.reload();
    await page.waitForSelector('#splash', {state:'hidden'});
    await page.evaluate(() => {
      const { app, data, library } = MoKa;
      app.gotoScene('library');
      const deck = data.findDeck(data.listDeckOverviews()[0].id);
      library.goCard(deck.id, deck.cards[0].id);
    });
    await page.click('.ed-scene[data-scene=look]');
    await page.click('#ec-detail');
    await page.click('.ed-group[data-pane=face]');
    await page.click('#ed-texes [data-tex=paper]');
    assert.deepEqual(await sliderStyle('#ed-texa'), depthStyle, '牌背与编辑猫卡共用标签、滑杆及读数规格');
    await page.evaluate(() => { MoKa.app.gotoScene('library'); MoKa.library.goBack(MoKa.data.listDeckOverviews()[0].id,'home'); });
    assert.equal(await page.inputValue('#bk-color'),'#893949');
    assert.equal(await page.inputValue('#bk-depth'),'71');
    assert.equal(await page.inputValue('#bk-gloss'),'43');
    assert.equal(await page.locator('.bk-stage .rim-crystal').count(),2);
    assert.equal(await page.getAttribute('#bk-reverse','aria-pressed'),'false');
    assert.equal(await page.getAttribute('[data-switch=useRev]','aria-checked'),'false','预览不会改变抽牌规则');
    await page.evaluate(() => {
      const {data,app,table,random}=MoKa;
      app.gotoScene('table');
      const dk=data.findDeck(data.listDeckOverviews()[0].id);
      data.setDeckBack(dk.id, {useRev:true, paper:{finish:'game'}});
      const bit=random.bit;
      random.bit=()=>1;
      const tc=table.dealToDesk(dk.cards[0],false,dk.id);
      random.bit=bit;
      window.testCard=tc;
      table.onCardTap(tc);
    });
    await page.waitForTimeout(600);
    assert(await page.evaluate(() => {
      const el=window.testCard.el;
      return window.testCard.rev && new DOMMatrix(getComputedStyle(el.querySelector('.fc-content')).transform).a===-1 &&
        getComputedStyle(el.querySelector('.tcard-face .paper-rim')).transform==='none';
    }), '逆位牌的图文倒置，侧面在下');
    const mid = await page.evaluate(() => {
      const r=window.testCard.el.getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2];
    });
    await page.mouse.move(...mid);
    await page.mouse.down();
    await page.mouse.move(mid[0]+32,mid[1]-40,{steps:4});
    await page.waitForTimeout(160);
    assert(await page.evaluate(() => {
      const card=window.testCard.el;
      return getComputedStyle(card.querySelector('.tcard-inner')).rotate !== 'none' &&
        +getComputedStyle(card.querySelector('.tcard-face .paper-rim'),'::after').opacity > .2;
    }), '实际逆位拖动时倾斜和反光');
    await page.mouse.up();
    await page.waitForTimeout(350);
    assert(await page.evaluate(() => {
      const card=window.testCard.el;
      return !card.style.getPropertyValue('--incline') &&
        +getComputedStyle(card.querySelector('.tcard-face .paper-rim'),'::after').opacity === 0;
    }), '放下回到静止状态');
    // 检查实际合成方向。逆位只改变图文的初始朝向，长按则连牌框、材质一起转。
    const desk = '.tcard.flipped > .tcard-inner', thumb = '.mh-face .cv-card', viewer = '.mv-face';
    async function checkTurn(selectors, turned, rev) {
      for (const selector of selectors) {
        const state = await page.locator(selector).evaluate(root => {
          const mat = el => new DOMMatrix(getComputedStyle(el).transform);
          const face = root.querySelector('.tcard-face');
          const frame = mat(root).multiply(mat(face));
          const rim = frame.multiply(mat(face.querySelector('.paper-rim')));
          const art = frame.multiply(mat(face.querySelector('.fc-content')));
          return [frame, rim, art].map(m => Math.round(m.a * 100) / 100);
        });
        const sign = turned ? -1 : 1;
        assert.deepEqual(state, [sign,sign,rev ? -sign : sign], selector + ' 牌框、材质、图文的朝向');
      }
      assert.equal(await page.evaluate(() => window.testCard.rev), rev, '查看方向不改抽牌结果');
    }
    async function hold(selector) {
      const root = page.locator(selector);
      const {x,y,width,height} = await root.boundingBox();
      await page.mouse.move(x+width/2,y+height/2);
      await page.mouse.down();
      // 在浏览器自己的动画时间线上取样，避免慢机、非线性缓动导致错过横放瞬间。
      const horizontal = await root.evaluate(async root => {
        const until = performance.now()+1300;
        while (performance.now()<until) {
          await new Promise(requestAnimationFrame);
          const motion = root.getAnimations().find(a => a.transitionProperty==='transform' ||
            a.effect.getKeyframes().some(f => f.transform));
          if (!motion) continue;
          const duration = motion.effect.getTiming().duration;
          const nodes = [root, ...root.querySelectorAll('.tcard-face,.tcard-face .paper-rim,.fc-content')];
          for (let i=1; i<20; i++) {
            motion.currentTime = duration*i/20;
            if (nodes.length===4 && nodes.every(el => {
              const r = el.getBoundingClientRect();
              return r.width > r.height*1.25;
            })) return true;
          }
          return false;
        }
        return false;
      });
      await page.mouse.up();
      assert(horizontal, selector + ' 长按途中整牌、材质和图文一起横放');
      await page.evaluate(() => Promise.all([...document.querySelectorAll('.tcard-inner,.mh-face .cv-card,.mv-face')]
        .flatMap(el => el.getAnimations().map(a => a.finished))));
    }
    await hold(desk);
    await checkTurn([desk], true, true);
    await page.locator('#desk-canvas .tcard').dblclick();
    assert(await page.evaluate(() => window.testCard.flipped && window.testCard.el.matches('.flipped.is-turned') &&
      !document.querySelector('#meaning-layer').classList.contains('is-hidden')), '双击转过的正面牌直接打开牌义，仍为正面且保留转向');
    await page.waitForSelector(thumb);
    // 牌义已打开；等底下桌面牌的翻面动画结束，再量实际合成角度。
    await page.locator(desk).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))));
    await checkTurn([desk,thumb], true, true);
    await hold(thumb);
    await checkTurn([desk,thumb], false, true);
    await page.click('#mh-lens');
    await page.waitForSelector('.mv-face.is-rev');
    await checkTurn([desk,thumb,viewer], false, true);
    await page.waitForTimeout(350); // 查看器打开后 300ms 内忽略手势
    await hold(viewer);
    await checkTurn([desk,thumb,viewer], true, true);
    await page.click('#mv-close');
    await page.click('#mh-lens');
    await page.waitForSelector(viewer);
    await checkTurn([viewer], true, true);
    await page.waitForTimeout(350);
    await hold(viewer);
    await checkTurn([desk,thumb,viewer], false, true);
    await page.evaluate(() => {
      const {data,table} = MoKa;
      table.hideMeaning();
      const dk = data.findDeck(data.listDeckOverviews()[0].id);
      data.setDeckBack(dk.id, {useRev:false});
      const tc = table.dealToDesk(dk.cards[1],false,dk.id);
      tc.el.dataset.test = 'upright';
      table.onCardTap(tc);
      window.testCard = tc;
    });
    await page.waitForTimeout(600);
    const upright = '[data-test=upright] > .tcard-inner';
    await hold(upright);
    await checkTurn([upright], true, false);
    await hold(upright);
    await checkTurn([upright], false, false);
    assert.deepEqual(errors,[]);
    console.log('隐藏刷新、选牌、三种立体风格、翻牌厚度、正逆位长按整牌旋转与重启回显通过');
  } finally { await browser.close(); }
})();
