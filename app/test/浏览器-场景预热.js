// 隔离文件页：接管空闲队列，不靠机器速度碰运气抢在预热中途切页。
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 },
      isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.route(/^https?:/, r => r.abort());
    await p.addInitScript(() => {
      for (const k of ['pull','gestures','pull.zhouyi','gestures.zhouyi'])
        localStorage.setItem('moka.tut.' + k + '.v1', '1');
      const jobs = new Set(), paints = [];
      window.probe = { jobs, paints };
      window.addEventListener('moka:splash-init', () => {
        window.__catcardIdle = fn => {
          const job = () => fn();
          jobs.add(job);
          return () => jobs.delete(job);
        };
      }, { capture: true, once: true });
      // draw 每次先清底；忽略调色缩图、桌布等无 data-die 的画布。
      const proto = CanvasRenderingContext2D.prototype, clear = proto.clearRect;
      proto.clearRect = function (...args) {
        const die = this.canvas.dataset?.die;
        if (die) paints.push(die);
        return clear.apply(this, args);
      };
    });
    await p.goto(pathToFileURL(path.resolve(__dirname, '../www/index.html')).href);
    await p.waitForSelector('#splash', { state: 'hidden' });
    const scene = key => p.evaluate(k => MoKa.app.gotoScene(k), key);
    const stars = ['house','planet','sign'];
    const starPaints = () => p.evaluate(() => probe.paints.filter(id => id !== 'yao').sort());
    const initial = await p.locator('canvas[data-die]').evaluateAll(nodes => nodes.map(c => ({
      id: c.dataset.die, ready: !!c.getAttribute('aria-label') && Number(c.dataset.value) > 0,
      blank: !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)
    })));
    assert.deepEqual(initial.map(c => c.id).sort(), [...stars, 'yao']);
    assert(initial.every(c => c.ready && c.blank), '两场景骰面节点和读屏信息齐全，画布尚空');
    assert.deepEqual(await p.evaluate(() => probe.paints), [], '开机不绘制正式骰面');

    const partial = await p.evaluate(() => {
      const { jobs, paints } = probe;
      // 允许其它场景先预热，不假定队列顺序或首颗类型。
      for (let i = 0; i < 100 && jobs.size && !paints.some(id => id !== 'yao'); i++) {
        const job = jobs.values().next().value;
        jobs.delete(job);
        job();
      }
      probe.pending = [...jobs]; // 模拟调度器已取到回调，取消时来不及撤回
      const first = paints.filter(id => id !== 'yao');
      MoKa.app.gotoScene('dice');
      return { first, pending: probe.pending.length };
    });
    assert.equal(partial.first.length, 1, '一次空闲只画一颗星骰');
    assert(partial.pending > 0, '还有后续预热任务');
    assert.deepEqual(await starPaints(), stars, '抢先进入仅补齐未画的两颗');
    await scene('table');
    await scene('dice');
    assert.deepEqual(await starPaints(), stars, '再进星骰不重复绘制');
    const late = await p.evaluate(() => {
      const roll = document.querySelector('#crystal-dice .cr-roll');
      roll.click(); // 收骰，减少动态效果模式下立即完成
      roll.click(); // 投掷
      const snapshot = () => [...document.querySelectorAll('#crystal-dice [data-die]')]
        .map(c => [c.dataset.value, c.toDataURL()]);
      const before = JSON.stringify(snapshot()), start = probe.paints.length;
      for (const job of probe.pending) job();
      return { rolled: !document.querySelector('#crystal-dice .cr-shot').disabled,
        same: before === JSON.stringify(snapshot()),
        extra: probe.paints.slice(start).filter(id => id !== 'yao') };
    });
    assert.deepEqual(late, { rolled: true, same: true, extra: [] }, '迟到的预热不能重画或改写新投掷结果');

    await scene('library');
    await scene('table');
    const names = ['预热测试甲', '预热测试乙', '预热测试丙'];
    await p.evaluate(() => {
      const home = document.getElementById('lib-home');
      probe.refreshes = 0;
      // 数插入的新列表，而不是 observer 通知次数（同一任务内多次刷新会合并通知）。
      new MutationObserver(records => {
        for (const r of records) for (const node of r.addedNodes)
          if (node.matches?.('.lib-scroll')) probe.refreshes++;
      }).observe(home, { childList: true });
    });
    for (const name of names) await p.evaluate(n => { MoKa.data.createDeck(n); }, name);
    const state = () => p.evaluate(names => ({
      refreshes: probe.refreshes,
      added: [...document.querySelectorAll('#lib-home .deck-box-name')]
        .map(n => n.textContent).filter(n => names.includes(n)).sort()
    }), names);
    assert.deepEqual(await state(), { refreshes: 0, added: [] }, '隐藏时不刷新牌库');
    await scene('library');
    const expected = { refreshes: 1, added: names.slice().sort() };
    assert.deepEqual(await state(), expected, '回来仅重建一次，三次变更全部可见');
    await scene('table');
    await scene('library');
    assert.deepEqual(await state(), expected, '无新变更不再重建');
    assert.deepEqual(errors, []);
    console.log('通过：隐藏骰面延绘、逐颗预热与抢先进入、过期回调、牌库合并刷新');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
