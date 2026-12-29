// NODE_PATH=... CHROMIUM=... node test/浏览器-顶栏微动效.js
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function run(browser, reducedMotion) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.route(/^https?:/, r => r.abort());
  await p.addInitScript(() => {
    for (const k of ['pull.v1', 'gestures.v1', 'pull.zhouyi.v1', 'zhouyi.v1', 'reset']) localStorage.setItem('moka.tut.' + k, '1');
    localStorage.setItem('moka.theme', 'dark'); // 恢复非默认主题，启动页遮住的误播也要记录。
    const buttons = () => [...document.querySelectorAll('#btn-nav-lock,#btn-theme')];
    const targets = new Set(), moved = new Set();
    const boxes = new Map();
    let quiet = 0;
    document.addEventListener('click', () => { quiet = 0; }, true);
    function sample() {
      quiet++;
      for (const b of buttons()) {
        const { x, y, width, height } = b.getBoundingClientRect();
        if (boxes.has(b) && boxes.get(b) !== `${x},${y},${width},${height}`) moved.add(b.id);
        for (const a of b.getAnimations({ subtree: true })) {
          // 全局 reduce 样式把普通 transition 缩至 .01ms，不算图标动效。
          if (a.effect.getComputedTiming().activeDuration <= 1 || a.playState === 'finished') continue;
          quiet = 0;
          targets.add(a.effect.target);
        }
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    window.readBar = () => {
      if (quiet < 2) return false; // 留一帧给 finish 回调清场。
      const [lock, theme] = buttons();
      const counts = buttons().map(b => {
        const { x, y, width, height } = b.getBoundingClientRect();
        if (width !== 44 || height !== 44) moved.add(b.id);
        if (!boxes.has(b)) boxes.set(b, `${x},${y},44,44`);
        return [...targets].filter(t => t instanceof SVGElement && b.contains(t)).length;
      });
      targets.clear();
      quiet = 0;
      // Chromium 对 display:none 的 SVG g 也会报告 checkVisibility() 为 true。
      const visible = sel => {
        const el = document.querySelector(sel), style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility === 'visible' && +style.opacity > 0 && box.width > 0 && box.height > 0;
      };
      return { counts, moved: [...moved], lock: lock.ariaPressed, theme: theme.ariaChecked,
        mode: document.documentElement.dataset.uiTheme, saved: localStorage.getItem('moka.theme'),
        icons: ['.lock-closed', '.lock-open', '.theme-moon', '.theme-sun'].map(visible) };
    };
  });
  await p.goto(pathToFileURL(path.join(__dirname, '../www/index.html')).href);
  await p.waitForSelector('#splash', { state: 'hidden' });
  async function check(locked, dark, active) {
    const { counts, ...state } = await (await p.waitForFunction(() => window.readBar())).jsonValue();
    const mode = dark ? 'dark' : 'light';
    assert.deepEqual(state, { moved: [], lock: String(locked), theme: String(dark), mode, saved: mode, icons: [locked, !locked, dark, !dark] });
    counts.forEach((n, i) => assert.ok(reducedMotion !== 'reduce' && active[i] ? n >= 2 : n === 0,
      `${reducedMotion} 锁、日月应动：${active}，实际 SVG 动画目标数：${counts}`));
  }
  await check(true, true, [false, false]);
  await p.tap('#btn-nav-lock');
  await check(false, true, [true, false]);
  await p.tap('#btn-theme');
  await check(false, false, [false, true]);
  await p.evaluate(async () => {
    const [lock, theme] = document.querySelectorAll('#btn-nav-lock,#btn-theme');
    for (let i = 0; i < 3; i++) {
      lock.click(); theme.click();
      if (lock.ariaPressed !== String(i !== 1) || theme.ariaChecked !== String(i !== 1)) throw Error('连点丢失切换');
      await new Promise(requestAnimationFrame); // 未播完就反向，再切回。
    }
  });
  await check(true, true, [true, true]);
  assert.deepEqual(errors, []);
  await p.close();
  console.log('顶栏微动效通过：', reducedMotion);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  try { for (const pref of ['no-preference', 'reduce']) await run(browser, pref); }
  finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
