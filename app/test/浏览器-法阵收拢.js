// NODE_PATH=... CHROMIUM=... node test/浏览器-法阵收拢.js [www 目录]
// 故意拦住最后的启动脚本，复现 WebView 先画出静态骨架的情况。
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const url = pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname, '../www'), 'index.html')).href;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM,
    args: ['--disable-gpu', '--disable-dev-shm-usage']});
  try {
    for (const [width, theme] of [[390, 'light'], [450, 'dark']]) {
      const page = await browser.newPage({viewport: {width, height: 844}, isMobile: true});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(t => {
        localStorage.setItem('moka.theme', t);
        window.removals = 0;
        window.addEventListener('moka:splash-removed', () => window.removals++);
      }, theme);
      await page.route(/^https?:/, r => r.abort());
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      await page.route('**/js/splash.js', async r => { await gate; await r.continue(); });
      await page.goto(url, {waitUntil: 'commit'});
      await page.waitForSelector('.sp-orrery', {state: 'attached'});
      const before = await page.evaluate(() => getComputedStyle(document.querySelector('.sp-orrery')).animationPlayState);
      release();
      await page.waitForLoadState('domcontentloaded');
      assert.equal(before, 'paused', '脚本晚到时，骨架不能先开始缩放');
      const result = await page.evaluate(async () => {
        const splash = document.querySelector('#splash');
        const animations = splash.getAnimations({subtree:true});
        await Promise.all(animations.map(a => a.ready));
        const rings = [...splash.querySelectorAll('.sp-orrery > svg.sp-rot')];
        const times = animations.map(a => a.startTime);
        return {
          theme: document.documentElement.dataset.uiTheme,
          skew: Math.max(...times) - Math.min(...times),
          rings: rings.map(r => [r.getAttribute('viewBox'), getComputedStyle(r).animationDuration,
            getComputedStyle(r).animationDirection, r.querySelectorAll('line').length]),
          counts: ['text', 'path', 'circle', 'polygon'].map(tag => splash.querySelectorAll('.sp-orrery ' + tag).length),
          timing: ['.sp-orrery', '.sp-card', '.sp-flip', '.sp-logo .en'].map(selector => {
            const style = getComputedStyle(splash.querySelector(selector));
            return [style.animationDelay, style.animationDuration];
          })
        };
      });
      assert.equal(result.theme, theme);
      assert.ok(result.skew < 1, `启动时钟偏差 ${result.skew}ms`);
      assert.deepEqual(result.rings, [['0 0 400 400', '26s', 'normal', 120],
        ['0 0 400 400', '34s', 'reverse', 12], ['0 0 400 400', '18s', 'normal', 28]]);
      assert.deepEqual(result.counts, [24, 12, 9, 3]);
      assert.deepEqual(result.timing, [['0.05s','1.38s'], ['1.3s','0.72s'], ['1.52s','0.7s'], ['2.12s','0.44s']]);
      await page.waitForSelector('#splash', {state:'detached', timeout:6000});
      assert.equal(await page.evaluate(() => window.removals === 1 && !document.querySelector('html.booting') &&
        !!document.querySelector('#scene-table.is-active')), true);
      assert.deepEqual(errors, []);
      console.log(theme, width, '法阵完整，同步起播、正常退场');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
