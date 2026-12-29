// NODE_PATH=... CHROMIUM=... [SHOT_DIR=...] node test/浏览器-手势切换.js
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']});
  try {
    const p = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.route(/^https?:/, r => r.abort());
    const shot = name => process.env.SHOT_DIR && p.screenshot({path: path.join(process.env.SHOT_DIR, `gestures-${name}.png`)});
    const boot = () => p.waitForFunction(() => !document.querySelector('#splash, html.booting'));
    const go = async scene => {
      await p.evaluate(s => MoKa.app.gotoScene(s), scene);
      await p.waitForSelector(`#scene-${scene}.is-active`);
    };
    const mode = () => p.evaluate(() => [MoKa.settings.classicGestures(), localStorage.getItem('moka.gestures.v1')]);
    const choice = name => p.locator(`#set-gestures [data-gesture="${name}"]`);
    async function checkSettings(name) {
      const headings = await p.locator('#set-page .sec-h').allTextContents();
      assert(!headings.includes('牌面圆角'));
      assert(headings.includes('方形桌布'));
      assert.equal(headings[headings.indexOf('方形桌布') + 1], '操作手势');
      for (const key of ['modern', 'classic']) {
        const btn = choice(key);
        assert.match(await btn.innerText(), key === 'classic' ? /经典/ : /新版/);
        assert.equal(await btn.getAttribute('aria-pressed'), String(key === name));
        assert.equal(await btn.evaluate(el => el.classList.contains('is-sel')), key === name);
      }
      const hint = await p.innerText('#gesture-hint');
      assert.match(hint, name === 'classic' ? /双击.*撤回/ : /双击.*牌义/);
      assert.match(hint, /长按.*牌扇/);
    }
    async function choose(name) {
      await choice(name).tap();
      assert.deepEqual(await mode(), [name === 'classic', name]);
      await checkSettings(name);
      await choice(name).evaluate(el => el.scrollIntoView({block: 'center'}));
      await shot(name);
    }

    // 用同一份牌库模拟升级：首启完全空白，再仅补旧引导记录，不预写手势偏好。
    await p.goto(pathToFileURL(path.join(__dirname, '../www/index.html')).href);
    await boot();
    assert.deepEqual(await mode(), [false, null], '新装默认新版');
    await p.evaluate(() => {
      for (const key of ['pull.v1', 'gestures.v1', 'pull.zhouyi.v1', 'zhouyi.v1', 'reset']) {
        localStorage.setItem('moka.tut.' + key, '1');
      }
    });
    await p.reload(); await boot();
    assert.deepEqual(await mode(), [false, null], '已有牌库和引导记录仍默认新版');
    await p.tap('#tabbar [data-goto="settings"]');
    await checkSettings('modern');
    await p.tap('#tabbar [data-goto="table"]');
    await p.evaluate(() => MoKa.table.playDeck(MoKa.data.findBuiltinDeck('lovearmour').id));

    const cdp = await p.context().newCDPSession(p);
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {
      type: 'touch' + type, touchPoints: point ? [point] : []
    });
    const center = async loc => {
      const r = await loc.boundingBox();
      assert(r, '手势目标不可见：' + loc);
      return {x: r.x + r.width / 2, y: r.y + r.height / 2};
    };
    const tap = ({x, y}) => p.touchscreen.tap(x, y);
    async function twice(loc) {
      const pt = await center(loc);
      assert(await loc.evaluate((el, {x,y}) => el.contains(document.elementFromPoint(x,y)), pt),
        `双击必须命中可见桌牌，实际坐标 ${pt.x},${pt.y}`);
      await tap(pt); await p.waitForTimeout(65); await tap(pt);
    }
    async function hold(loc, afterTap) {
      await loc.tap({trial: true});
      const pt = await center(loc);
      if (afterTap) await tap(await center(afterTap));
      await touch('Start', pt);
      await p.waitForTimeout(560);
      await touch('End');
    }
    const layer = p.locator('#meaning-layer');
    const cards = p.locator('.scene.is-active .desk-canvas .tcard');
    const pile = p.locator('.scene.is-active .pile-item.is-active');
    const fan = p.locator('.scene.is-active.fan-open .tray-grid > .tray-card');
    const order = () => fan.evaluateAll(els => els.map(el => el.dataset.id));
    const snap = () => p.evaluate(() => (document.querySelector('#scene-table.is-active') ? MoKa.table : MoKa.zhouyiTable).snapshot_());
    const catalog = id => p.evaluate(id => MoKa.data.findDeck(id).cards.map(c => c.id), id);
    const faceUp = loc => loc.evaluate(el => el.classList.contains('flipped'));
    async function quiet(reason) {
      await p.waitForTimeout(400); // 超过双击判定窗，检查迟到的单击回调。
      assert.equal(await layer.isVisible(), false, reason);
    }
    async function draw(loc = pile, options = {}) {
      const n = await cards.count();
      await loc.tap(options);
      await cards.nth(n).waitFor();
      await p.waitForSelector('.scene.is-active .tcard.is-spawn', {state: 'hidden'});
      assert.equal(await cards.count(), n + 1);
      assert.equal(await faceUp(cards.last()), false);
      return (await snap()).tableCardIds.at(-1);
    }
    async function meaning(loc, id) {
      await layer.locator('.meaning-panel').waitFor();
      const title = await p.evaluate(([deckId, id]) => {
        const c = MoKa.data.findDeck(deckId).cards.find(c => c.id === id);
        return c.name || c.keyword || '猫卡';
      }, [(await snap()).activePileId, id]);
      assert.equal(await layer.locator('.mh-name').textContent(), title);
      assert(await faceUp(loc), '看牌义不应盖回牌面');
      await layer.locator('.btn-close').tap();
      await layer.waitFor({state: 'hidden'});
    }
    async function openFan(afterTap) {
      await hold(pile, afterTap);
      assert.equal(await layer.isVisible(), false, '长按牌堆应取消前一次待弹牌义');
      await fan.first().waitFor();
      await p.waitForSelector('.fan-shadow', {state: 'hidden'});
      return order();
    }

    const scenes = ['table', 'zhouyi'];
    const dealt = {};
    for (const scene of scenes) {
      await go(scene);
      const id = dealt[scene] = await draw();
      await cards.tap(); await quiet('新版点背面只翻开');
      assert(await faceUp(cards));
      if (scene === 'table') {
        await hold(cards); await quiet('新版主桌长按正面仅转向');
        assert(await cards.evaluate(el => el.matches('.flipped.is-turned')));
      }
      await cards.tap(); await quiet('新版点正面翻回');
      assert.equal(await faceUp(cards), false);
      await twice(cards); await meaning(cards, id);
      await twice(cards); await meaning(cards, id);
      await cards.tap(); await quiet('关闭牌义后仍能单击翻回');
      assert.equal(await faceUp(cards), false);
      assert.deepEqual((await snap()).tableCardIds, [id]);
      console.log(scene, '新版双向翻面、正背面双击牌义 OK');
    }

    await go('settings'); await choose('classic');
    for (const scene of scenes) {
      await go(scene);
      const first = cards.first(), id = dealt[scene];
      const initial = await snap(), src = initial.activePileId, library = await catalog(src);
      assert.deepEqual(initial.tableCardIds, [id], '切换偏好不重置牌局');
      await first.tap(); await quiet('经典点背面不直接弹牌义');
      assert(await faceUp(first));
      await first.tap(); await meaning(first, id);
      if (scene === 'table') {
        assert(await first.evaluate(el => el.classList.contains('is-turned')));
        await hold(first); await quiet('经典主桌长按仍转向，不删除');
        assert(await first.evaluate(el => el.matches('.flipped:not(.is-turned)')));
      }

      // 正面轻点后马上拖走：拖动要提交，但不能在手指下弹出上一击的牌义。
      const start = await center(first);
      await tap(start);
      await touch('Start', start);
      await touch('Move', {x: start.x - 110, y: start.y - 35});
      await touch('End'); await quiet('拖动取消待弹牌义');
      assert((await center(first)).x < start.x - 95);
      assert(await faceUp(first));
      await first.tap(); await go('settings'); await quiet('切场不能迟到弹牌义');
      await go(scene);
      assert(await faceUp(first));

      const original = await openFan(first);
      assert.equal(original.length, library.length - 1);
      // 取扇心牌露出的左侧，避免被右邻牌遮住。
      const pick = () => draw(p.locator('.scene.is-active .tray-grid > .tray-card:not([hidden])').nth(4),
        {position: {x: 16, y: 43}});
      const second = await pick();
      assert(original.includes(second));
      assert.deepEqual(await order(), original.filter(x => x !== second));
      await twice(cards.last()); await quiet('经典双击背面只撤回该牌');
      assert.deepEqual((await snap()).tableCardIds, [id]);
      assert.deepEqual(await order(), original, '保持开扇，撤回牌回到原序');
      assert.equal(await pick(), second, '原位置可再次抽中同一张');
      const a = await center(first), b = await center(cards.last());
      await tap(a); await tap(b); await quiet('改点另一张只翻开新牌，取消前一张待弹牌义');
      assert(await faceUp(cards.last()));
      await twice(cards.last()); await quiet('经典双击正面不误弹牌义');
      assert.deepEqual(await order(), original);
      assert.deepEqual((await snap()).tableCardIds, [id]);
      assert.equal(await cards.count(), 1);
      assert(await faceUp(first));
      await shot(scene + '-fan');
      await p.touchscreen.tap(275, 170);
      await p.waitForSelector('.scene.is-active.fan-open', {state: 'detached'});
      await p.waitForSelector('.fan-exit', {state: 'hidden'});

      // 主桌改选另一堆并抽牌，再撤第一堆的牌；周易桌始终只有一个来源。
      if (scene === 'table') await p.locator('#pile-strip .pile-item:not(.is-active)').first().tap();
      const active = (await snap()).activePileId;
      if (scene === 'table') assert.notEqual(active, src);
      const keep = await draw();
      await twice(first); await quiet('双击旧牌不误撤新牌');
      const end = await snap();
      assert.equal(end.activePileId, active);
      assert.deepEqual(end.tableCardIds, [keep]);
      assert.equal(await cards.count(), 1);
      assert.equal(await faceUp(cards), false);
      for (const deckId of new Set([src, active])) {
        const group = end.piles.find(g => g.deckId === deckId);
        assert.deepEqual(group.drawnIds, deckId === active ? [keep] : []);
        const item = p.locator(`.scene.is-active .pile-item[data-id="${deckId}"]`);
        assert((await item.getAttribute('aria-label')).includes(`剩 ${group.cardCount - group.drawn} 张`));
      }
      assert.deepEqual(await catalog(src), library, '撤回不删库、不改库序');
      console.log(scene, '经典即时切换、翻开、牌义、拖动、切场、正背撤回、原堆计数与扇序 OK');
    }

    await p.reload(); await boot();
    assert.deepEqual(await mode(), [true, 'classic']);
    await draw(); await cards.tap(); await quiet('重启后经典翻开');
    await p.tap('#tabbar [data-goto="settings"]');
    await checkSettings('classic'); await choose('modern');
    await p.tap('#tabbar [data-goto="table"]');
    await cards.tap(); await quiet('切回新版后旧牌正面单击翻回');
    assert.equal(await faceUp(cards), false);
    await p.reload(); await boot();
    assert.deepEqual(await mode(), [false, 'modern']);
    assert.deepEqual(errors, []);
    console.log('新装与升级默认新版、两种选择重启持久化、切回新版立即生效 OK');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
