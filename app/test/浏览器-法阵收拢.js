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
      if (theme === 'dark') {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: 3});
      }
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(t => {
        localStorage.setItem('moka.theme', t);
        window.removals = 0;
        window.handoff = [];
        document.addEventListener('animationend', e => {
          if (e.animationName === 'sp-fade-in') window.handoff.push(['logo', performance.now()]);
        });
        window.addEventListener('moka:splash-init', () => window.handoff.push(['init', performance.now()]));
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
        const wheel = splash.querySelector('.sp-orrery'), card = splash.querySelector('.sp-card');
        const strokes = animations.filter(a => ['sp-draw','sp-text-in'].includes(a.animationName));
        const end = Math.max(...strokes.map(a => a.effect.getComputedTiming().endTime));
        const start = wheel.getAnimations()[0].startTime;
        const full = [];
        // 不暂停、不跳帧：检查实际全尺寸帧，避免节点齐全但收拢时仍在描线。
        while (document.timeline.currentTime - start < 1550) {
          const t = document.timeline.currentTime - start;
          if (t >= end) {
            const style = getComputedStyle(wheel), m = new DOMMatrix(style.transform);
            if (Math.abs(Math.hypot(m.a,m.b) - 1) < .0001 && +style.opacity === 1 &&
                +getComputedStyle(card).opacity === 0 && strokes.every(a => a.playState === 'finished')) {
              full.push([Math.round(t), rings.map(r => getComputedStyle(r).transform)]);
            }
          }
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
        const knot = wheel.querySelector('.sp-rot.inner > #spKnot');
        function drawTiming(node) {
          const style = getComputedStyle(node);
          return [style.animationName, style.animationDelay, style.animationDuration];
        }
        return {
          end, full, strokes: strokes.length,
          theme: document.documentElement.dataset.uiTheme,
          skew: Math.max(...times) - Math.min(...times),
          rings: rings.map(r => [r.getAttribute('viewBox'), getComputedStyle(r).animationDuration,
            getComputedStyle(r).animationDirection, r.querySelectorAll('line').length]),
          counts: ['text', 'path', 'circle', 'polygon'].map(tag => splash.querySelectorAll('.sp-orrery ' + tag).length),
          arcs: wheel.querySelectorAll('#spArcs > path.sp-arc').length,
          knotTransform: knot.getAttribute('transform'),
          dot: drawTiming(knot.querySelector(':scope > circle.sp-dot')),
          knot: ['sp-strand', 'sp-ring', 'sp-spark'].map(name =>
            [...knot.querySelectorAll(':scope > path.sp-dr.' + name)].map(p => [
              p.getAttribute('d'), p.getAttribute('transform'), p.getAttribute('pathLength'), ...drawTiming(p)
            ])),
          timing: ['.sp-orrery', '.sp-card', '.sp-flip', '.sp-logo .en'].map(selector => {
            const style = getComputedStyle(splash.querySelector(selector));
            return [style.animationDelay, style.animationDuration];
          })
        };
      });
      assert.equal(result.theme, theme);
      assert.ok(result.skew < 1, `启动时钟偏差 ${result.skew}ms`);
      assert.deepEqual(result.rings, [['0 0 400 400', '26s', 'normal', 120],
        ['0 0 400 400', '34s', 'reverse', 12], ['0 0 400 400', '18s', 'normal', 24]]);
      assert.deepEqual(result.counts, [24, 22, 6, 0]);
      assert.equal(result.arcs, 12);
      assert.equal(result.knotTransform, 'translate(200 200) rotate(-30)');
      assert.deepEqual(result.dot, ['sp-text-in', '0.83s', '0.35s']);
      function paths(angles, d, delay, duration) {
        return angles.map(angle => [d, `rotate(${angle})`, '100', 'sp-draw', delay, duration]);
      }
      assert.deepEqual(result.knot, [
        paths([0,60,120,180,240,300], 'M-24.06 -50.33 L0 -92 L50.62 -4.33', '0.495s', '0.56s'),
        paths([0,180], 'M4 -35.78 A36 36 0 0 1 4 35.78', '0.62s', '0.45s'),
        paths([0,180], 'M0 -29 C1.4 -8 3.8 -3 18 0 C3.8 3 1.4 8 0 29', '0.7s', '0.45s')
      ]);
      assert.deepEqual(result.timing, [['0.05s','1.8s'], ['1.72s','0.72s'], ['1.94s','0.7s'], ['2.54s','0.44s']]);
      // 156 条线、24 个文字、22 条路径、5 个主圆和星结圆点；末个地支在 750 + 450ms 落定。
      assert.equal(result.strokes, 208);
      assert.ok(Math.abs(result.end - 1200) < .01, `最后一笔 ${result.end}ms`);
      const stamps = result.full.map(row => row[0]);
      assert.ok(stamps.at(-1) - stamps[0] >= 180, `完整法阵可见时间不足：${stamps}`);
      assert.ok(result.full[0][1].every((v,i) => v !== result.full.at(-1)[1][i]), '完整展示时三层应继续旋转');
      await page.waitForSelector('#splash', {state:'detached', timeout:12000});
      const handoff = await page.evaluate(() => window.handoff);
      assert.deepEqual(handoff.map(row => row[0]), ['logo','init']);
      assert.ok(handoff[1][1] - handoff[0][1] >= 85, '字标应先落定再启动业务');
      assert.equal(await page.evaluate(() => window.removals === 1 && !document.querySelector('html.booting') &&
        !!document.querySelector('#scene-table.is-active')), true);
      assert.deepEqual(errors, []);
      console.log(theme, width, '全尺寸旋转采样(ms)', stamps.join(','), '字标至初始化(ms)', Math.round(handoff[1][1]-handoff[0][1]));
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
