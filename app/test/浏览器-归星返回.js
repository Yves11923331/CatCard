// NODE_PATH=… CHROMIUM=… node test/浏览器-归星返回.js
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const roots = {
  lots: '#lots-back', dice: '.cr-back', chat: '.ch-head [data-act="back"]',
  zhouyi: '#zy-btn-drawer', shop: '[data-shop-back]'
};

async function run(browser, theme, reducedMotion) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true,
    hasTouch: true, locale: 'zh-CN', reducedMotion });
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.route(/^https?:/, r => r.abort());
  await p.addInitScript(mode => {
    localStorage.setItem('moka.theme', mode);
    for (const k of ['pull.v1', 'gestures.v1', 'pull.zhouyi.v1', 'zhouyi.v1', 'reset'])
      localStorage.setItem('moka.tut.' + k, '1');
    // 直接记录真实事件和 WAAPI 轨道，避免慢设备取样时按钮已经离场。
    window.traceBack = [];
    window.backAnimations = [];
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      document.addEventListener(type, e => {
        const b = e.target.closest('button.star-back');
        if (!b) return;
        traceBack.push([type, e.pointerType, e.target.localName]);
        if (b.getAnimations({ subtree: true }).length) backAnimations.push(type);
      }, true);
    }
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      if (this.closest('button.star-back, [data-back-icon], #btn-drawer'))
        backAnimations.push(this.localName);
      return a;
    };
    window.checkMenu = () => {
      const menu = document.querySelector('#btn-drawer');
      const icon = menu.querySelector(':scope > svg:not([data-back-icon])');
      if (!icon || getComputedStyle(icon).visibility === 'hidden' ||
          document.querySelector('#scene-table .star-arriving, #scene-table [data-back-icon]') ||
          menu.getAnimations({ subtree: true }).length) throw Error('主页菜单续播或残留归星');
      if (backAnimations.length) throw Error('归星不应播放动画：' + backAnimations.join(', '));
    };
  }, theme);
  await p.goto(pathToFileURL(path.resolve(__dirname, '../www/index.html')).href);
  await p.waitForSelector('#splash', { state: 'hidden' });
  assert.equal(await p.evaluate(() => document.documentElement.dataset.uiTheme), theme);
  const go = scene => p.evaluate(n => MoKa.app.gotoScene(n), scene);
  const table = () => p.evaluate(() => {
    if (!document.querySelector('#scene-table.is-active')) throw Error('未立即返回占卜桌');
    checkMenu();
  });
  async function root(scene) {
    const b = p.locator(roots[scene]);
    await b.waitFor();
    await b.evaluate(el => Promise.all(el.closest('.scene').getAnimations()
      .filter(a => Number.isFinite(a.effect.getComputedTiming().endTime)).map(a => a.finished)));
    assert.equal(await p.getByRole('button', { name: '返回占卜桌', exact: true }).count(), 1, scene);
    const point = await b.evaluate(el => {
      const svg = el.querySelector(':scope > svg[data-back-icon="a"]');
      if (!el.matches('button.star-back[aria-label="返回占卜桌"]') || el.textContent.trim() ||
          !svg?.matches('[aria-hidden="true"][focusable="false"]') || svg.querySelectorAll('path').length !== 2)
        throw Error('归星结构或无障碍名称错误：' + el.outerHTML);
      const rect = el.getBoundingClientRect(), box = svg.getBoundingClientRect();
      if (rect.width < 44 || rect.height < 44 || box.width !== 24 || box.height !== 24)
        throw Error('归星触区或图标尺寸错误：' + JSON.stringify([rect, box]));
      const [arrow, star] = svg.querySelectorAll('path');
      const ink = getComputedStyle(el).color;
      if (getComputedStyle(arrow).stroke !== ink || getComputedStyle(star).fill !== ink ||
          !svg.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) throw Error('归星未随按钮显色');
      // 点在实心星上而不是 SVG 空白处，商店委托也必须命中原按钮。
      const x = box.x + 19, y = box.y + 12;
      if (document.elementFromPoint(x, y) !== el) throw Error('星形截获触点：' + el.outerHTML);
      window.traceBack = [];
      return [x, y];
    });
    return point;
  }
  async function localBack(selector, text) {
    const b = p.locator(selector);
    await b.waitFor();
    assert.match((await b.innerText()).trim(), text, selector);
    assert.equal(await b.evaluate(el => el.matches('.star-back') || !!el.querySelector('[data-back-icon]')), false);
    assert.notEqual(await b.getAttribute('aria-label'), '返回占卜桌', '子页不回桌');
    await b.tap();
  }

  for (const scene of Object.keys(roots)) {
    await go(scene);
    await p.touchscreen.tap(...await root(scene));
    await table();
    const events = await p.evaluate(() => traceBack);
    assert.deepEqual(events.slice(0, -1), [['pointerdown', 'touch', 'button'],
      ['pointerup', 'touch', 'button']], `${scene} ${theme} ${reducedMotion}：静态归星触摸事件`);
    assert.equal(events.at(-1)[0], 'click', scene);
    assert.equal(events.at(-1)[2], 'button', scene);
  }

  await go('chat');
  await p.fill('#ch-in', '保留草稿');
  await p.tap('.ch-cfg');
  await localBack('.ch-head [data-act="back2"]', /返回/);
  assert.equal(await p.inputValue('#ch-in'), '保留草稿');
  await root('chat');
  await p.press(roots.chat, 'Enter');
  await table();

  await go('lots');
  await p.tap('#btn_god_write');
  await localBack(roots.lots, /返回/);
  await p.fill('#god_question', '归星回归');
  await p.tap('#btn_god_draw');
  await p.waitForSelector('#draw_box');
  await localBack(roots.lots, /返回/);
  await root('lots');
  await p.press(roots.lots, 'Space');
  await table();

  await go('dice');
  const sets = async () => { await p.tap('.cr-colors'); await p.tap('[data-pane="sets"]'); };
  await sets();
  await p.tap('[data-suite="3"]');
  await localBack(roots.dice, /^取消$/);
  assert.equal(await p.evaluate(() => localStorage.getItem('moka.crystal.v1')), null);
  await root('dice');
  await sets();
  assert(await p.isVisible('[data-suite="0"][aria-pressed=true]'));
  await p.tap('.cr-colors');
  await root('dice');
  const beforeGather = await p.locator('.cr-sky canvas').evaluateAll(nodes => nodes.map(c => c.dataset.value));
  assert(await p.isDisabled('.cr-shot'), '尚未投掷不能截图');
  await p.tap('.cr-roll');
  await localBack(roots.dice, /^取消$/);
  assert(await p.isDisabled('.cr-shot'), '取消收骰不产生新结果');
  assert.equal(await p.innerText('.cr-roll'), '收骰');
  assert.deepEqual(await p.locator('.cr-sky canvas').evaluateAll(nodes => nodes.map(c => c.dataset.value)), beforeGather);
  await root('dice');
  await p.tap('.cr-lookup');
  await p.waitForSelector('.cr-book');
  await localBack(roots.dice, /返回/);
  assert(!await p.isVisible('.cr-book'));
  await root('dice');

  // 同帧重入：每次点击同步返回，前一轮收尾不得吞掉下一次操作或延迟跳回桌面。
  await p.evaluate(() => {
    for (let i = 0; i < 3; i++) {
      const b = document.querySelector('.cr-back');
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }));
      b.click();
      if (!document.querySelector('#scene-table.is-active')) throw Error('快速返回被延迟');
      checkMenu();
      MoKa.app.gotoScene('dice');
      if (document.querySelector('#btn-drawer.star-arriving')) throw Error('再次进场时上轮未清理');
    }
  });
  await p.waitForTimeout(450); // 跨过旧动画时长，检查延迟回调和残留。
  await root('dice');
  await p.evaluate(() => {
    if (document.querySelector('#scene-table .star-arriving, #scene-table [data-back-icon]') ||
        backAnimations.length) throw Error('再次进场后出现归星动画或残留');
  });
  assert.deepEqual(errors, []);
  await p.close();
  console.log('归星五根页、键盘、快速重入及子页返回通过：', theme, reducedMotion);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  try {
    await run(browser, 'light', 'no-preference');
    await run(browser, 'dark', 'reduce');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
