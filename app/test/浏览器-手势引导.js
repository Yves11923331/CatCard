// NODE_PATH=... CHROMIUM=... [SHOT_DIR=...] node test/浏览器-手势引导.js [旧版www目录]
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');
const url = pathToFileURL(path.resolve(process.argv[2] || path.resolve(__dirname, '../www'),'index.html')).href;
const guide = '#cc-gesture-guide';
const first = '#et-layer:not(.is-hidden)';
const shot = (p, name) => process.env.SHOT_DIR && p.screenshot({path: path.join(process.env.SHOT_DIR, name + '.png')});
const bootDone = p => p.waitForFunction(() => !document.querySelector('#splash, html.booting'));

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']});
  const errors = [];
  try {
    async function open(upgrade = false, cold = false, legacyDialog = false) {
      // browser.newPage 每次创建独立的无痕上下文；新装路径不预置任何应用数据。
      const p = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
      p.on('pageerror', e => errors.push(e.message));
      await p.route(/^https?:/, r => r.abort());
      await p.addInitScript(({old,cold,legacyDialog}) => {
        window.initialStorageSize = localStorage.length;
        if (old && !initialStorageSize) localStorage.setItem('moka.tut.pull.v1', '1');
        if (cold) {
          window.focused = false;
          document.hasFocus = () => focused;
        }
        // 只旁观 DOM：记录实际出场时刻和倒计时，不能以启动层退出后的快照代替。
        const booting = () => !!document.querySelector('#splash, html.booting');
        window.pullShows = [];
        document.addEventListener('DOMContentLoaded', () => {
          const layer = document.querySelector('#et-layer'), btn = document.querySelector('#et-ok');
          let active;
          const observer = new MutationObserver(() => {
            if (layer.classList.contains('is-hidden')) { active = null; return; }
            if (!active) {
              active = {booting: booting(), start: performance.now(), label: btn.textContent};
              pullShows.push(active);
            }
            if (!btn.classList.contains('is-wait') && active.ms == null) active.ms = performance.now() - active.start;
          });
          for (const node of [layer, btn]) observer.observe(node, {attributeFilter: ['class']});
        });
        window.shows = [];
        if (legacyDialog) {
          HTMLDialogElement.prototype.showModal = undefined;
          return;
        }
        const show = HTMLDialogElement.prototype.showModal;
        HTMLDialogElement.prototype.showModal = function () {
          if (this.id === 'cc-gesture-guide') shows.push(booting());
          return show.call(this);
        };
      }, {old:upgrade,cold,legacyDialog});
      await p.goto(url);
      if (cold === 'touch') await p.tap('#splash',{position:{x:30,y:30}});
      await bootDone(p);
      return p;
    }
    async function openEarly(upgrade = false) {
      const p = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
      p.on('pageerror', e => errors.push(e.message));
      await p.route(/^https?:/, r => r.abort());
      await p.addInitScript(old => {
        if (old) localStorage.setItem('moka.tut.pull.v1', '1');
      }, upgrade);
      await p.goto(url, {waitUntil: 'domcontentloaded'});
      await p.waitForFunction(() => document.querySelector('#splash')?.classList.contains('is-out'));
      return p;
    }
    const keys = p => p.evaluate(() => ['pull', 'gestures'].map(k => localStorage.getItem('moka.tut.' + k + '.v1')));
    const waitGuide = p => p.waitForSelector(guide + '[open]', {timeout: 5000});
    const reenter = p => p.evaluate(() => { MoKa.app.gotoScene('settings'); MoKa.app.gotoScene('table'); });
    async function absent(p) {
      await p.waitForTimeout(750);
      assert.equal(await p.locator(guide).count(), 0);
    }

    async function waitUnlocked(p) {
      await p.waitForSelector(first + ' #et-ok:not(.is-wait)', {timeout: 9000});
      const info = await p.evaluate(() => pullShows.at(-1));
      assert(info?.ms >= 4950, `必须真实等待 5 秒锁：${JSON.stringify(info)}`);
      return info;
    }
    async function secondOnly(p) {
      await waitGuide(p);
      // 覆盖触摸之后的延迟 click；不能顺带确认第二步，也不能弹两份。
      await p.waitForTimeout(500);
      assert(await p.isVisible('#scene-table.is-active'));
      assert.equal(await p.isVisible('#et-layer'), false);
      assert.deepEqual(await p.evaluate(() => shows), [false]);
      assert.deepEqual(await keys(p), ['1', null]);
      const dialog = p.locator(guide + '[open]');
      assert(await dialog.isVisible());
      const text = await dialog.innerText();
      assert.match(text, /第二步\s*·\s*2\s*\/\s*2/);
      assert.match(text, /牌桌手势/);
      assert(await dialog.getByRole('button', {name: '知道了', exact: true}).isVisible());
    }

    // 先用新装复现用户路径。即使是旧版「知道了」，也点完再判文案，避免掩盖断链。
    const fresh = await open();
    assert.equal(await fresh.evaluate(() => initialStorageSize), 0);
    await fresh.waitForSelector(first);
    assert.deepEqual(await keys(fresh), [null, null]);
    assert.equal(await fresh.locator(guide).count(), 0);
    const lock = await waitUnlocked(fresh);
    const intro = await fresh.locator('#et-card').innerText();
    const next = await fresh.locator('#et-ok').innerText();
    await shot(fresh, 'first-step-1');
    console.log(`新装 ${url}：锁 ${Math.round(lock.ms)}ms，点一次「${next}」，不切页`);
    await fresh.tap('#et-ok');
    try { await secondOnly(fresh); }
    catch (e) {
      await shot(fresh, 'first-after-next');
      console.error('首次点击后第二步缺失或状态不符：', {keys: await keys(fresh), shows: await fresh.evaluate(() => shows)});
      throw e;
    }
    await shot(fresh, 'first-step-2');
    assert.equal(lock.booting, false);
    assert.match(lock.label, /下一步.*5/);
    assert.match(intro, /第一步\s*·\s*1\s*\/\s*2/);
    assert.match(intro, /往右拉这条线/);
    assert.equal(next, '下一步：牌桌手势');
    await fresh.tap(guide + ' button');
    assert.deepEqual(await keys(fresh), ['1', '1']);
    assert.equal(await fresh.locator(guide).count(), 0);
    await fresh.reload();
    await bootDone(fresh);
    await fresh.waitForTimeout(1800); // 超过无焦兜底与旧版首次提示的延迟
    assert.deepEqual(await fresh.evaluate(() => [pullShows, shows]), [[], []]);
    assert.deepEqual(await keys(fresh), ['1', '1']);
    await fresh.close();
    console.log('新装：拉线 → 下一步 → 手势图 → 知道了，重启不重复 OK');

    // 旧用户：是否获焦、开屏上是否被轻点，都不影响动画结束后的补看。
    for(const mode of ['late','touch','never']) {
      const p=await open(true,mode);
      await waitGuide(p);
      assert.deepEqual(await p.evaluate(()=>shows),[false]);
      assert.deepEqual(await p.evaluate(()=>pullShows),[]);
      await p.tap(guide+' button');
      assert.deepEqual(await keys(p),['1','1']);
      await p.close();
    }
    console.log('启动晚获焦、开屏触碰后获焦、始终无焦均只显示一次');
    // 更新首启：历史还在，即刻可点，不等旧的 5 秒锁；确认后重启也不再见。
    const old = await open(true);
    await secondOnly(old);
    assert.deepEqual(await old.evaluate(() => pullShows), []);
    const dialog = old.getByRole('dialog', {name: '牌桌手势'});
    assert.deepEqual(await dialog.locator('section p').allTextContents(), ['双击桌上的牌→查看牌义', '长按底部牌堆→展开牌扇']);
    assert.equal(await dialog.locator('section > svg').count(), 2);
    assert.equal(await dialog.locator('use[href="#ccg-back"]').count(), 8);
    assert(await dialog.locator('use').evaluateAll(nodes => nodes.every(n => n.getBBox().width > 0)));
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await old.evaluate(() => MoKa.app.toggleTheme());
      await shot(old, `guide-${theme}`);
    }
    await old.setViewportSize({width: 320, height: 480});
    assert(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth && d.offsetHeight <= innerHeight));
    await dialog.getByRole('button', {name: '知道了', exact: true}).tap();
    assert.deepEqual(await keys(old), ['1', '1']);
    await old.reload();
    await bootDone(old);
    await absent(old);
    await old.tap('#tabbar [data-goto="settings"]');
    await old.waitForSelector('#set-page #cw-val');
    const settings = old.locator('#set-page');
    assert.doesNotMatch(await settings.textContent(), /牌桌手势/);
    assert(await settings.locator('.sec-h:text-is("占卜桌") + .set-lb:has-text("牌面默认大小")').isVisible());
    await shot(old, 'settings-table');
    await old.tap('#tabbar [data-goto="table"]');
    await absent(old);
    await old.close();
    console.log('旧用户更新、启动退场、图文、窄屏确认、重启与占卜桌设置布局 OK');

    // 旧内核：启动时没有 showModal，进桌自动补第二步，确认后移除整层遮罩。
    const legacy = await open(true, false, true);
    await waitGuide(legacy);
    const fallback = legacy.locator('.guide-mask ' + guide);
    assert(await fallback.isVisible());
    assert.match(await fallback.innerText(), /第二步\s*·\s*2\s*\/\s*2/);
    assert.deepEqual(await legacy.evaluate(() => pullShows), []);
    assert.deepEqual(await keys(legacy), ['1', null]);
    await fallback.getByRole('button', {name: '知道了', exact: true}).tap();
    assert.equal(await legacy.locator('.guide-mask, ' + guide).count(), 0);
    assert.deepEqual(await keys(legacy), ['1', '1']);
    await legacy.close();
    console.log('旧内核自动补第二步、确认及遮罩清理 OK');

    // 锁内点按钮、遮罩和返回不应跳步；切出后未读。重新进桌，真正把线拉开。
    const pull = await open(false, 'never');
    await pull.waitForSelector(first + ' #et-ok.is-wait');
    // 直接在屏幕坐标轻点；locator.tap 会自动等 aria-disabled 解除，失去锁内覆盖。
    const locked = await pull.locator('#et-ok').boundingBox();
    await pull.touchscreen.tap(locked.x + locked.width / 2, locked.y + locked.height / 2);
    await pull.tap('#et-scrim', {position: {x: 100, y: 30}});
    assert(await pull.evaluate(() => catcardBack()));
    assert(await pull.isVisible(first));
    await pull.tap('#tabbar [data-goto="settings"]');
    await absent(pull);
    assert.deepEqual(await keys(pull), [null, null]);
    await pull.tap('#tabbar [data-goto="table"]');
    await pull.waitForSelector(first + ' #et-ok.is-wait');
    const edge = await pull.locator('#edge-pull').boundingBox();
    const y = edge.y + edge.height / 2;
    await pull.mouse.move(edge.x + edge.width / 2, y);
    await pull.mouse.down();
    await pull.mouse.move(245, y, {steps: 12});
    await pull.mouse.up();
    await pull.waitForSelector('#pull-drawer.is-open');
    assert.equal(await pull.isVisible('#et-layer'), false);
    await absent(pull);
    assert.deepEqual(await keys(pull), ['1', null]);
    await pull.tap('#pd-mask', {position: {x: 345, y: 325}});
    await pull.waitForSelector('#pull-drawer', {state: 'hidden'});
    await secondOnly(pull);
    await pull.keyboard.press('Escape');
    assert.deepEqual(await keys(pull), ['1', '1']);
    await reenter(pull);
    await absent(pull);
    assert.deepEqual(await pull.evaluate(() => shows), [false]);
    await pull.close();
    console.log('无焦新装、锁内拦截与切页、实际拉线、收抽屉接第二步、Escape OK');

    for (const via of ['遮罩', '返回']) {
      const p = await open();
      if (via === '返回') await p.setViewportSize({width: 320, height: 480});
      await waitUnlocked(p);
      if (via === '遮罩') await p.tap('#et-scrim', {position: {x: 100, y: 30}});
      else {
        assert(await p.locator('#et-ok').evaluate(btn => {
          const r = btn.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === btn;
        }), '窄屏第一步按钮被遮挡');
        assert(await p.evaluate(() => catcardBack()));
      }
      await secondOnly(p);
      if (via === '遮罩') {
        // 第二步还没确认就重启，补看第二步，不得重放第一步。
        await p.reload();
        await bootDone(p);
        await secondOnly(p);
        assert.deepEqual(await p.evaluate(() => pullShows), []);
      }
      assert(await p.evaluate(() => catcardBack()));
      assert.deepEqual(await keys(p), ['1', '1']);
      await p.close();
      console.log(`解锁后${via}接第二步，返回确认 OK`);
    }

    // 离开、已有弹层、正在长按、已经摆牌都不能抢操作，也不能误记已读。
    const busy = await open(true);
    await waitGuide(busy);  // 新逻辑在启动层结束时直接补看；先离桌再清理观测计数。
    await busy.evaluate(() => MoKa.app.gotoScene('library'));
    await absent(busy);
    await busy.evaluate(() => { window.shows = []; });
    await reenter(busy);
    await busy.evaluate(() => { MoKa.ui.confirmDialog({title: '确认？'}); });
    await absent(busy);
    assert(await busy.isVisible('#overlay-root .modal-mask'));
    await reenter(busy);
    await busy.evaluate(() => MoKa.table.trayOpen_());
    await absent(busy);
    assert(await busy.isVisible('#tray-layer'));
    await reenter(busy);
    await busy.mouse.move(150, 260);
    await busy.mouse.down();
    await absent(busy);
    await busy.mouse.up();
    await busy.tap('#pile-strip .pile-item.is-active');
    await reenter(busy);
    await absent(busy);
    assert.equal(await busy.evaluate(() => MoKa.table.snapshot_().tableCards), 1);
    assert.deepEqual(await busy.evaluate(() => shows), []);
    assert.deepEqual(await keys(busy), ['1', null]);
    await busy.evaluate(() => MoKa.table.resetSession(false));
    await reenter(busy);
    await waitGuide(busy);
    await busy.evaluate(() => MoKa.app.gotoScene('settings'));
    assert.equal(await busy.locator(guide).count(), 0);
    assert.deepEqual(await keys(busy), ['1', null]);
    await busy.evaluate(() => MoKa.app.gotoScene('table'));
    await waitGuide(busy);
    assert.equal(await busy.evaluate(() => catcardBack()), true);
    assert.deepEqual(await keys(busy), ['1', '1']);
    assert.equal(await busy.locator(guide).count(), 0);
    // 启动时 WebView 若报告页面不可见、无焦点并先发 blur，启动层真正移除时
    // 仍必须直接出现首步；提示和警告也不能把教程永久挡住，下一步立刻接图。
    const hiddenStart = await openEarly();
    await hiddenStart.evaluate(() => {
      document.hasFocus = () => false;
      Object.defineProperty(document, 'hidden', {configurable: true, get: () => true});
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });
    await hiddenStart.evaluate(() => {
      MoKa.ui.toast('初始化中', 1800);
      document.getElementById('save-warn').classList.remove('is-hidden');
    });
    await hiddenStart.waitForSelector('#splash', {state: 'detached'});
    await hiddenStart.waitForSelector(first, {timeout: 1500});
    assert.deepEqual(await keys(hiddenStart), [null, null]);
    await hiddenStart.evaluate(() => MoKa.table._tutUnlockNow());
    await hiddenStart.tap('#et-ok');
    await waitGuide(hiddenStart);
    assert.deepEqual(await keys(hiddenStart), ['1', null]);
    await hiddenStart.close();
    console.log('启动立即显示：WebView 隐藏/无焦/失焦、临时提示和存盘警告都不吞教程 OK');

    // 第一步还没点“下一步”就去抽牌：只让路，不能自动写已读，下次空闲仍从第一步开始。
    const played = await open();
    await played.waitForSelector(first);
    await played.evaluate(() => MoKa.table._tutUnlockNow());
    await played.tap('#pile-strip .pile-item.is-active');
    assert.equal(await played.isVisible(first), false, '抽牌先让出桌面');
    assert.deepEqual(await keys(played), [null, null]);
    await played.evaluate(() => MoKa.table.resetSession(false));
    await reenter(played);
    await played.waitForSelector(first, {timeout: 1500});
    assert.equal(await played.locator(guide).count(), 0, '先补第一步，不能只剩第二步');
    await played.evaluate(() => MoKa.table._tutUnlockNow());
    await played.tap('#et-ok');
    await waitGuide(played);
    assert.deepEqual(await keys(played), ['1', null]);
    await played.close();
    console.log('未确认第一步时抽牌不写已读，空闲后会重新显示第一步 OK');
    assert.deepEqual(errors, []);
    console.log('切页、弹层、开扇、触摸、牌局避让及原生返回 OK');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
