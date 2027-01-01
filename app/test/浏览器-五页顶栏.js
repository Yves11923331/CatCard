// NODE_PATH=… CHROMIUM=… node test/浏览器-五页顶栏.js
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const roots = {
  lots: { back: '#lots-back', title: '神签', actions: [] },
  dice: { back: '.cr-back', title: '星骰', actions: ['.cr-colors'] },
  chat: { back: '.ch-head [data-act="back"]', title: '签签', actions: ['.ch-cfg'] },
  zhouyi: { back: '#zy-btn-drawer', title: '周易', actions: ['#zy-btn-dice', '#zy-btn-book'] },
  shop: { back: '[data-shop-back]', title: '牌组商店', actions: ['[data-shop-refresh]'] }
};

async function inspect(back, { scene, title, actions, theme, width, scale }) {
  const bar = back.closest('.lib-head, .table-bar');
  const find = selector => bar.querySelector(selector);
  const box = el => el.getBoundingClientRect();
  const visible = el => el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  function check(ok, msg, detail) {
    if (!ok) throw Error(`${scene} ${theme} ${width}px ×${scale} ${msg} ${JSON.stringify(detail) || ''}`);
  }
  document.documentElement.style.fontSize = scale === 2 ? '200%' : '';
  await document.fonts.ready;
  // 减动模式的全局 .01ms 过渡会让根字号和 rem 子元素各晚一帧生效。
  for (let frame = 0; frame < 5; frame++) await new Promise(done => requestAnimationFrame(done));
  check(innerWidth === width && document.documentElement.dataset.uiTheme === theme, '视口或主题不符');
  const head = box(bar);
  check(head.height >= 58 && head.left >= -1 && head.right <= width + 1 &&
    bar.scrollWidth <= bar.clientWidth + 1, '顶栏高度不足或横向溢出', head);
  const icon = back.querySelector('svg[data-back-icon="a"]');
  check(back.matches('.star-back[aria-label="返回占卜桌"]') && visible(icon) &&
    box(icon).width === 24 && box(icon).height === 24 && !back.getAnimations({ subtree: true }).length,
    '应显示静态归星', back.outerHTML);

  const chat = scene === 'chat', yi = scene === 'zhouyi';
  const main = find(chat ? '.ch-name' : yi ? '.zy-title' : '.lib-title');
  const sub = find(chat ? '.ch-st' : '#zy-table-deck-name');
  const right = actions.map(find);
  const buttons = [back, ...(chat ? [main] : []), ...right];
  check([...bar.querySelectorAll('button')].filter(visible).length === buttons.length, '顶栏动作数量异常');
  if (yi) check(sub?.matches('[aria-live="polite"]') && sub.title === sub.textContent, '牌堆名播报或完整名称丢失');
  if (chat) check(sub?.matches('[role="status"]'), '心情播报丢失');

  // 只取标题文字节点，不能把周易牌堆名或占满一整列的容器计入中心。
  function textRect(el, expected) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode()) && !node.data.trim()) {}
    check(visible(el) && node?.data.trim() && (!expected || node.data.trim() === expected), '标题文字错误', el.outerHTML);
    const range = document.createRange();
    const start = node.data.indexOf(node.data.trim());
    range.setStart(node, start);
    range.setEnd(node, start + node.data.trim().length);
    const rect = box(range);
    check(rect.width > 0 && rect.height > 0, '文字不可见', rect);
    return rect;
  }
  function layout(long) {
    const areas = buttons.map(el => {
      check(visible(el) && el.matches('button') && (el.getAttribute('aria-label') || el.innerText.trim()), '动作隐藏或无名称');
      const r = box(el);
      check(r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= width &&
        r.top >= head.top - 1 && r.bottom <= head.bottom + 1, '热区尺寸或位置错误', [el.className, r]);
      check(el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), '热区中心被遮挡', el.outerHTML);
      return r;
    });
    for (let i = 1; i < areas.length; i++)
      check(areas[i - 1].right <= areas[i].left, '热区重叠或顺序错误', areas);
    const left = areas[0].right, end = right.length ? box(right[0]).left : width;
    check(left < width / 2 && end > width / 2, '返回或动作不在两侧', areas);
    function line(el, expected, truncate) {
      const r = textRect(el, expected), style = getComputedStyle(el);
      const clipped = el.scrollWidth > el.clientWidth + 1;
      if (truncate && clipped) {
        check(style.textOverflow === 'ellipsis' && style.overflowX === 'hidden' && style.whiteSpace === 'nowrap',
          '长文未单行省略', el.outerHTML);
      } else if (scale === 1) {
        check(Math.abs(r.left + r.width / 2 - width / 2) <= 1, '文字中心偏移超过 1px', [expected, r]);
      }
      if (long && truncate && width === 320) check(clipped, '长文样本未触发截断');
      const ink = truncate && clipped ? box(el) : r;
      check(ink.left >= left - 1 && ink.right <= end + 1, '文字挤入操作区', [ink, left, end]);
      return r;
    }
    const first = line(main, chat && long ? main.textContent : title, chat);
    check(parseFloat(getComputedStyle(main).fontSize) >= (chat ? 17 : 18) * scale, '主标题字号过小');
    if (chat || yi) {
      const second = line(sub, sub.textContent, true);
      check(second.top >= first.bottom - 1, '主副标题未分行或重叠', [first, second]);
    }
    return first.left + first.width / 2 - width / 2;
  }
  const delta = layout(false);
  if (chat || yi) {
    // 不改持久数据；同一帧只替换动态文字，保留真实布局、字号、按钮和状态节点。
    const targets = chat ? [main, sub] : [sub];
    const originals = targets.map(el => el.textContent);
    try {
      targets.forEach(el => { el.textContent = '长名字与长心情'.repeat(4); });
      layout(true);
    } finally { targets.forEach((el, i) => { el.textContent = originals[i]; }); }
  }
  return delta;
}

async function secondary(p, scene) {
  async function local(open, back, title, label) {
    await p.tap(open);
    const button = p.locator(back);
    await button.waitFor();
    assert.match(await button.innerText(), label);
    assert.equal(await button.evaluate(b => b.closest('.lib-head').querySelector('.lib-title').innerText), title);
    assert(await button.evaluate(b => !b.closest('.drawer-root-head, .star-back') &&
      !b.querySelector('[data-back-icon]')), '二级页不应沿用根页布局或归星');
    if (scene === 'dice') {
      assert.equal(await p.isVisible('.cr-guide-btn'), title === '星骰词典');
      if (title === '星骰调色') assert.equal(await p.innerText('.cr-colors'), '完成');
    }
    await button.tap();
    await p.locator(roots[scene].back).locator('svg[data-back-icon]').waitFor();
  }
  if (scene === 'lots') await local('#btn_god_write', '#lots-back', '写签', /返回/);
  if (scene === 'chat') {
    await p.fill('#ch-in', '未发草稿');
    await local('.ch-cfg', '.ch-head [data-act="back2"]', '对话设置', /返回/);
    assert.equal(await p.inputValue('#ch-in'), '未发草稿');
  }
  if (scene === 'dice') {
    await local('.cr-colors', '.cr-back', '星骰调色', /^取消$/);
    await local('.cr-lookup', '.cr-back', '星骰词典', /返回/);
  }
}

async function run(browser, theme) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true,
    hasTouch: true, locale: 'zh-CN', reducedMotion: 'reduce', colorScheme: theme });
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.route(/^https?:/, r => r.abort());
  await p.addInitScript(mode => {
    localStorage.setItem('moka.theme', mode);
    for (const k of ['pull.v1', 'gestures.v1', 'pull.zhouyi.v1', 'zhouyi.v1', 'reset'])
      localStorage.setItem('moka.tut.' + k, '1');
  }, theme);
  await p.goto(pathToFileURL(path.resolve(__dirname, '../www/index.html')).href);
  await p.waitForSelector('#splash', { state: 'hidden' });
  for (const [scene, spec] of Object.entries(roots)) {
    await p.evaluate(n => MoKa.app.gotoScene(n), scene);
    const back = p.locator(spec.back);
    await back.waitFor();
    const offsets = [];
    for (const width of [768, 390, 360, 320]) {
      await p.setViewportSize({ width, height: 844 });
      offsets.push(await back.evaluate(inspect, { ...spec, scene, theme, width, scale: 1 }));
    }
    await back.evaluate(inspect, { ...spec, scene, theme, width: 320, scale: 2 });
    await p.evaluate(() => document.documentElement.style.removeProperty('font-size'));
    await secondary(p, scene);
    await back.tap();
    await p.waitForSelector('#scene-table.is-active');
    console.log(theme, scene, '768/390/360/320 标题偏移 px', offsets, '320 大字通过');
  }
  assert.deepEqual(errors, []);
  await p.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  try {
    for (const theme of ['light', 'dark']) await run(browser, theme);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
