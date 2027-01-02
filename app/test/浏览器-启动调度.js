// NODE_PATH=... CHROMIUM=... node test/浏览器-启动调度.js [www 目录]
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const url = pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname, '../www'), 'index.html')).href;

async function isolated(browser) {
  const p = await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    serviceWorkers:'block'});
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.route(/^https?:/, r => r.abort());
  await p.addInitScript(() => {
    for (const k of ['pull.v1','gestures.v1','pull.zhouyi.v1','zhouyi.v1','reset']) {
      localStorage.setItem('moka.tut.' + k, '1');
    }
    let hidden = false;
    Object.defineProperties(document, {
      hidden:{get:() => hidden}, visibilityState:{get:() => hidden ? 'hidden' : 'visible'}
    });
    window.hideForTest = value => {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    window.probe = {removed:0, frames:0, ran:[], gaps:0};
    window.addEventListener('moka:splash-init', () => {
      probe.init = performance.now();
      probe.early = !!(window.MoKa || window.__bootArmed || document.getElementById('deal-audio'));
    });
    window.addEventListener('moka:splash-removed', () => probe.removed++);
    requestAnimationFrame(function observe() {
      probe.frames++;
      const cover = document.querySelector('#splash');
      if (probe.init && !probe.released && (!document.documentElement.classList.contains('booting') ||
          !cover || cover.classList.contains('is-out') || !cover.offsetWidth || +getComputedStyle(cover).opacity < .99)) {
        probe.gaps++;
      }
      requestAnimationFrame(observe);
    });
  });
  return {p, errors};
}

async function slow(browser) {
  const {p, errors} = await isolated(browser);
  let release, intercept;
  const intercepted = new Promise(resolve => { intercept = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await p.route('**/js/app.js', async r => {
    intercept();
    await gate;
    await r.continue();
  });
  try {
    await p.goto(url, {waitUntil:'domcontentloaded'});
    await p.waitForSelector('#splash.is-ready', {state:'attached'});
    const early = await p.evaluate(() => ({
      arcs:document.querySelectorAll('#splash .sp-arc').length,
      started:!!(window.MoKa || window.__bootArmed || document.getElementById('deal-audio')),
      requests:performance.getEntriesByType('resource').filter(e => /\/js\/(data|app|scenes\/table)\.js/.test(e.name)).length
    }));
    assert.deepEqual(early, {arcs:12, started:false, requests:0});
    let timer;
    try {
      await Promise.race([intercepted, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('未拦到 app.js')), 15000);
      })]);
    } finally { clearTimeout(timer); }
    await p.waitForFunction(() => typeof window.__catcardIdle === 'function');
    await p.evaluate(() => {
      window.__catcardIdle(() => probe.ran.push(document.querySelector('#splash') ? 'early' : 'ready'));
    });
    // 从拦截开始算足 9 秒，并跨过旧版 12 秒硬揭幕看门狗。
    await p.waitForTimeout(9300);
    await p.waitForFunction(() => performance.now() > 12300);
    await p.waitForSelector('#splash #boot-status:visible');
    const pending = await p.evaluate(() => ({...probe, armed:!!window.__bootArmed,
      message:document.querySelector('#boot-status').innerText.trim()}));
    assert.ok(pending.init >= 2980 && !pending.early, '完整成阵、翻牌、字标落定后才启动业务');
    assert.ok(pending.message);
    assert.equal(pending.armed, false);
    assert.equal(pending.removed, 0);
    assert.equal(pending.gaps, 0, '未就绪期间不能揭开启动层');
    assert.deepEqual(pending.ran, []);
    await p.evaluate(() => { probe.released = true; });
    release();
    await p.waitForSelector('#splash', {state:'detached', timeout:12000});
    // 不使用 locator.tap 的自动等待/重试；以启动层移除后的首个触点抽牌。
    const center = await p.evaluate(() => {
      const pile = document.querySelector('#scene-table.is-active #pile-strip .is-active');
      if (!pile || document.querySelector('html.booting') || !window.MoKa?.table) return null;
      const r = pile.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
      return pile.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    });
    assert.ok(center, '退场时牌堆即应就绪且未被遮住');
    await p.touchscreen.tap(center.x, center.y);
    await p.waitForSelector('#desk-canvas .tcard', {state:'attached', timeout:2000});
    assert.equal(await p.locator('#desk-canvas .tcard').count(), 1);
    await p.waitForFunction(() => probe.ran.length);
    assert.deepEqual(await p.evaluate(() => [probe.removed, probe.ran]), [1,['ready']]);
    await idleChecks(p);
    assert.deepEqual(errors, []);
  } finally { release(); await p.close(); }
}

async function idleChecks(p) {
  await p.evaluate(() => {
    probe.ran = [];
    hideForTest(true);
    const cancel = __catcardIdle(() => probe.ran.push(['cancelled']));
    cancel();
    __catcardIdle(() => probe.ran.push(['visible', probe.frames]));
  });
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => probe.ran), []);
  await p.evaluate(() => hideForTest(false));
  await p.waitForFunction(() => probe.ran.length > 0, null, {timeout:5000});
  await p.evaluate(() => {
    document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, pointerId:7, buttons:1}));
    for (const name of ['first','second']) __catcardIdle(() => probe.ran.push([name, probe.frames]));
  });
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => probe.ran.map(r => r[0])), ['visible']);
  await p.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerId:7})));
  await p.waitForFunction(() => probe.ran.length >= 3, null, {timeout:5000});
  const runs = await p.evaluate(() => probe.ran);
  assert.deepEqual(runs.map(r => r[0]), ['visible','first','second']);
  assert.ok(runs[2][1] > runs[1][1], '同帧不能连续执行两项');

  // 不发送 pointerup：仅凭另一个通道的松手证据恢复。
  for (const type of ['touch','mouse']) {
    await p.evaluate(pointerType => {
      probe.ran = [];
      const options = {bubbles:true, pointerType, pointerId:9, buttons:1, isPrimary:true};
      document.body.dispatchEvent(new PointerEvent('pointerdown', options));
      if (pointerType === 'touch') {
        const finger = new Touch({identifier:1, target:document.body});
        document.body.dispatchEvent(new TouchEvent('touchstart', {bubbles:true, touches:[finger], changedTouches:[finger]}));
      }
      __catcardIdle(() => probe.ran.push(pointerType));
    }, type);
    await p.waitForTimeout(500);
    assert.deepEqual(await p.evaluate(() => probe.ran), [], type + ' 按压中不能调度');
    await p.evaluate(pointerType => {
      document.body.dispatchEvent(pointerType === 'touch'
        ? new TouchEvent('touchend', {bubbles:true, touches:[]})
        : new PointerEvent('pointermove', {bubbles:true, pointerType, pointerId:9, buttons:0, isPrimary:true}));
    }, type);
    await p.waitForFunction(() => probe.ran.length, null, {timeout:5000});
    assert.deepEqual(await p.evaluate(() => probe.ran), [type]);
  }
  // 独立验证失去捕获，不用 touchstart 的 touches 计数掩盖错误清理。
  await p.evaluate(() => {
    probe.ran = [];
    const options = {bubbles:true, pointerType:'touch', pointerId:11, buttons:1};
    document.body.dispatchEvent(new PointerEvent('pointerdown', options));
    document.body.dispatchEvent(new PointerEvent('lostpointercapture', options));
    __catcardIdle(() => probe.ran.push('released'));
  });
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => probe.ran), [], '长按中失去捕获不等于松手');
  await p.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerup',
    {bubbles:true, pointerType:'touch', pointerId:11})));
  await p.waitForFunction(() => probe.ran[0] === 'released', null, {timeout:5000});
}

async function failure(browser) {
  const {p, errors} = await isolated(browser);
  await p.route('**/js/app.js', r => r.fulfill({contentType:'application/javascript', body:'throw Error("test-boot-error");'}));
  await p.goto(url, {waitUntil:'domcontentloaded'});
  await p.waitForSelector('html.booting #splash #boot-retry:visible', {timeout:15000});
  assert.deepEqual(errors, ['test-boot-error']);
  assert.equal(await p.evaluate(() => probe.removed), 0);
  await p.unroute('**/js/app.js');
  await Promise.all([
    p.waitForEvent('domcontentloaded', {timeout:12000}),
    p.locator('#boot-retry').tap({timeout:4000})
  ]);
  await p.waitForFunction(() => probe.removed === 1 && !document.querySelector('html.booting, #splash') &&
    window.MoKa?.table && !!document.querySelector('#scene-table.is-active #pile-strip .is-active'), null, {timeout:15000});
  assert.deepEqual(errors, ['test-boot-error'], '点击重试后应正常启动，无新增错误');
  await p.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--disable-gpu','--disable-dev-shm-usage']});
  try {
    await slow(browser);
    await failure(browser);
    console.log('启动调度通过：法阵隔离、慢启动与首触、闲时分帧/隐藏/交互/取消、丢失松手事件、异常点击重试恢复');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
