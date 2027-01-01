// 按 README 设置 NODE_PATH / CHROMIUM；可选 BASE_WWW=/旧版/app/www node app/test/浏览器-启动分段.js
// DRAWER_MS=350：先开抽屉，等待 350 ms 再点击星骰；不设则直接切换场景。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright-core');
const origin = 'https://catcard.test';
const drawerMs = process.env.DRAWER_MS == null ? null : Number(process.env.DRAWER_MS);
assert.ok(drawerMs === null || (Number.isInteger(drawerMs) && drawerMs >= 0 && drawerMs <= 2147483647),
  'DRAWER_MS 应为非负整数毫秒，且不超过 setTimeout 上限');

// 代码先读入内存，避免基线在 /tmp、工作树在手机存储造成的读盘偏差。
// 旧版缺代码时报错，不混入新版 JS。只读常规文件，跳过符号链接。
async function loadCode(root) {
  const files = new Map();
  async function visit(dir) {
    for (const entry of await fs.readdir(path.join(root, dir), {withFileTypes:true})) {
      const name = dir + entry.name;
      if (entry.isDirectory() && (dir || name === 'js' || name === 'css')) {
        await visit(name + '/');
      } else if (entry.isFile() && /\.(html|js|css)$/i.test(name)) {
        files.set(name, await fs.readFile(path.join(root, name)));
      }
    }
  }
  await visit('');
  assert.ok(files.has('index.html'), `缺少入口：${root}`);
  return files;
}

async function serve(route, www, code, errors) {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.protocol !== 'https:') return route.abort();
  try {
    const name = decodeURIComponent(url.pathname.slice(1));
    assert.ok(!/[\\\0]/.test(name) && name.split('/').every(s => s && s !== '.' && s !== '..'));
    if (/\.(html|js|css)$/i.test(name)) {
      assert.ok(code.has(name), `缺少代码：${name}`);
      const mime = {'.js':'text/javascript', '.css':'text/css', '.html':'text/html'};
      return route.fulfill({body:code.get(name), contentType:mime[path.extname(name).toLowerCase()] + '; charset=utf-8'});
    }
    const file = await fs.realpath(path.join(www, name));
    assert.ok(file.startsWith(www + path.sep));
    return route.fulfill({path:file});
  } catch (e) {
    errors.push(`${url.pathname}: ${e.message}`);
    return route.abort();
  }
}

function instrument() {
  const trace = window.startupTrace = {tasks:[]};
  // 两版 draw 都以 clearRect 开始。在首开前只记录绘制过的画布，不读像素或触发布局。
  const proto = CanvasRenderingContext2D.prototype, clear = proto.clearRect;
  const touched = new WeakSet();
  proto.clearRect = function (...args) {
    touched.add(this.canvas);
    return clear.apply(this, args);
  };
  trace.countWarmDice = () => {
    proto.clearRect = clear;
    return [...document.querySelectorAll('#crystal-dice .cr-sky canvas[data-die]')].filter(c => touched.has(c)).length;
  };
  const now = () => performance.now();
  const collect = entries => entries.forEach(e => trace.tasks.push([e.startTime, e.duration]));
  const observer = new PerformanceObserver(list => collect(list.getEntries()));
  observer.observe({type:'longtask'});
  trace.flush = () => collect(observer.takeRecords());
  window.addEventListener('moka:splash-init', () => {
    trace.start = now();
    const classes = new MutationObserver(() => {
      if (document.documentElement.classList.contains('booting')) return;
      trace.reveal = now();
      classes.disconnect();
    });
    classes.observe(document.documentElement, {attributes:true, attributeFilter:['class']});
  }, {once:true});
  window.addEventListener('moka:splash-removed', () => { trace.removed = now(); }, {once:true});
  // 捕获脚本 load，早于加载器 onload 继续执行下一段。只量首次公开 init 的同步调用。
  document.addEventListener('load', function loaded(event) {
    if (event.target.src !== location.origin + '/js/scenes/dice.js') return;
    document.removeEventListener('load', loaded, true);
    const dice = window.MoKa.dice, init = dice.init;
    dice.init = function (...args) {
      dice.init = init;
      const begin = now();
      try { return init.apply(this, args); }
      finally { trace.diceInit = now() - begin; }
    };
  }, true);
}

async function measure(browser, www, code) {
  const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, serviceWorkers:'block'});
  const errors = [];
  try {
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.context().route('**/*', route => serve(route, www, code, errors));
    await page.addInitScript(instrument);
    await page.goto(origin + '/index.html', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.startupTrace.removed && !document.getElementById('splash'));
    const result = await page.evaluate(async delay => {
      const t = window.startupTrace;
      const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
      const pile = document.querySelector('#scene-table.is-active #pile-strip .pile-item.is-active');
      const begin = performance.now();
      pile.click();
      const draw = await nextFrame() - begin;
      const cards = document.querySelectorAll('#scene-table .tcard').length;
      // 另起一帧进入星骰，不把首次开骰的同步工作算在抽牌帧内。
      await nextFrame();
      let item;
      if (delay !== null) {
        document.querySelector('#btn-drawer').click();
        await new Promise(resolve => setTimeout(resolve, delay));
        item = document.querySelector('.drawer-item[data-goto="dice"]');
      }
      const diceBeforeOpen = t.countWarmDice();
      const open = performance.now();
      if (delay === null) window.MoKa.app.gotoScene('dice');
      else item.click();
      const diceOpenSync = performance.now() - open;
      const firstDice = await nextFrame() - open;
      const root = document.querySelector('#scene-dice.is-active #crystal-dice');
      const dice = [...root.querySelectorAll('.cr-sky canvas[data-die]')];
      const painted = dice.filter(c => c.clientWidth && Number(c.dataset.value) > 0 &&
        c.getContext('2d').getImageData(c.width/2, c.height/2, 1, 1).data[3] > 0).length;
      t.flush();
      // 按开始时间划窗，排除启动动画、抽牌及开骰。rAF 是回调时间，不等于屏幕呈现时间。
      const durations = t.tasks.filter(([at]) => at >= t.start && at < t.removed).map(([,ms]) => ms);
      return {cards, painted, ready:!!root.querySelector('.cr-roll:enabled'), metrics:{
        initToReveal:t.reveal-t.start, initToRemoved:t.removed-t.start,
        longCount:durations.length, longTotal:durations.reduce((a,b)=>a+b,0), longMax:Math.max(0,...durations),
        diceInit:t.diceInit, drawToRAF:draw, diceBeforeOpen, diceOpenSync, diceOpenToRAF:firstDice
      }};
    }, drawerMs);
    assert.deepEqual(errors, []);
    assert.equal(result.cards, 1, '首次点击应抽出一张牌');
    assert.equal(result.painted, 3, '首次进入应有三颗已绘制且带点数的星骰');
    assert.ok(result.ready, '收骰按钮应可用');
    assert.ok(Object.values(result.metrics).every(Number.isFinite), '缺失启动计时点');
    return result.metrics;
  } catch (e) {
    if (errors.length) console.error(errors);
    throw e;
  } finally { await page.close(); }
}

(async () => {
  const www = await fs.realpath(path.resolve(__dirname, '../www'));
  const versions = process.env.BASE_WWW ? [['旧', process.env.BASE_WWW], ['新', www]] : [['新', www]];
  const samples = [];
  for (const [label, root] of versions) samples.push({label, code:await loadCode(root), rows:[]});
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--disable-gpu', '--disable-dev-shm-usage', '--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    console.log('Chromium', browser.version(), drawerMs === null ? '直达' : `抽屉等待 ${drawerMs} ms`,
      '单位 ms（longCount 为次数，diceBeforeOpen 为颗数）；启动长任务窗口：splash-init 至启动层移除');
    const print = (label, row) => console.log(label, JSON.stringify(row, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v));
    for (let i = 1; i <= 3; i++) {
      for (const sample of samples) {
        const row = await measure(browser, www, sample.code);
        sample.rows.push(row);
        print(`${sample.label} #${i}`, row);
      }
    }
    for (const {label, rows} of samples) {
      const median = {};
      for (const key of Object.keys(rows[0])) median[key] = rows.map(r => r[key]).sort((a,b)=>a-b)[1];
      print(`${label} 中位数`, median);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
