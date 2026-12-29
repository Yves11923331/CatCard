// 与「编辑排版」互补：单个隔离手机页面，走真实的分步校对和快速保存入口。
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    const p = await browser.newPage({ viewport: { width: 384, height: 800 },
      isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(8000);
    await p.addInitScript(() => {
      for (const k of ['pull', 'gestures']) localStorage.setItem('moka.tut.' + k + '.v1', '1');
    });
    await p.goto(pathToFileURL(path.join(__dirname, '../www/index.html')).href);
    await p.waitForSelector('#splash', { state: 'hidden' });
    const deckId = await p.evaluate(() => {
      const { app, data, library } = MoKa;
      app.gotoScene('library');
      const deck = data.createDeck('双模式检查');
      data.addCard(deck.id, { name: '原卡', keyword: '旧词', meaning: '旧牌义' });
      library.goDeck(deck.id);
      return deck.id;
    });
    const tap = s => p.locator(s).tap();
    const cards = () => p.evaluate(id => MoKa.data.findDeck(id).cards, deckId);
    const values = () => p.evaluate(() => ['name', 'keyword', 'meaning'].map(k => document.getElementById('ed-' + k).value));
    const pressed = s => p.getAttribute(s, 'aria-pressed');
    await tap('.deck-card .mg-open');
    assert.ok(await p.isVisible('#ed-scenes'), '首次默认分步');
    await p.fill('#ed-name', '新卡名');
    await tap('#ed-mode');
    assert.ok(await p.isVisible('#ec-continue'), '卡名仍在输入时切到快速表单');
    await p.fill('#ed-keyword', '新词');
    await tap('#ed-mode');
    assert.deepEqual(await values(), ['新卡名', '新词', '旧牌义']);
    await tap('[data-eye="name"]');
    assert.equal(await pressed('[data-eye="name"]'), 'false');
    assert.equal(await pressed('[data-eye="kw"]'), 'true');
    assert.equal(await p.locator('#ed-card [data-kind="name"]').evaluate(el => getComputedStyle(el).opacity),
      '0', '内容页关眼后不应留下灰字');
    await tap('[data-eye="name"]');
    await tap('[data-eye="kw"]');
    await tap('#ed-mz-toggle');
    await p.fill('#ed-meaning', '新牌义');
    await tap('#ed-mode');
    await tap('#ec-back');
    await tap('#lib-back.is-active #btn-back-home2');
    assert.deepEqual(await values(), ['新卡名', '新词', '新牌义'], '牌背返回仍是同一份草稿');
    assert.equal(await pressed('[data-eye="name"]'), 'true');
    assert.equal(await pressed('[data-eye="kw"]'), 'false');
    await tap('#ed-mode');
    await tap('[data-scene="review"]');
    const proof = () => p.evaluate(() => ['#ec-proof .fc-name', '#ec-proof .fc-keyword', '.ec-meaning p']
      .map(s => document.querySelector(s)?.textContent ?? null));
    assert.deepEqual(await proof(), ['新卡名', null, '新牌义']);
    await tap('[data-original="1"]');
    assert.deepEqual(await proof(), ['原卡', '旧词', '旧牌义']);
    await tap('[data-original="0"]');
    assert.deepEqual(await proof(), ['新卡名', null, '新牌义']);

    // 即使「减少动态效果」也有极短的尺寸过渡；测量最终帧而不是触摸抬起那一帧。
    const width = () => p.locator('#ec-proof').evaluate(async el => {
      await Promise.allSettled(el.getAnimations().map(a => a.finished));
      return el.offsetWidth;
    });
    const large = await width(), actual = await p.evaluate(() => MoKa.settings.getCardW());
    assert.ok(large > actual, '校对大图与桌面大小应可区分');
    await tap('#ec-actual');
    assert.equal(await pressed('#ec-actual'), 'true');
    assert.equal(await width(), actual);
    await tap('#ec-prev');
    await tap('#ed-scene-next');
    const small = await pressed('#ec-actual');
    assert.ok(['true', 'false'].includes(small));
    assert.equal(await width(), small === 'true' ? actual : large, '重进校对时按钮与牌宽一致');

    await tap('#ed-mode');
    await tap('#ed-save');
    await p.waitForSelector('#lib-deck.is-active');
    const saved = await cards();
    assert.deepEqual(saved.map(c => [c.name, c.keyword, c.meaning, c.nameOn, c.kwOn]),
      [['新卡名', '新词', '新牌义', true, false]], '快速保存改原卡，隐藏不清空关键词');
    await tap('#btn-add-card');
    await p.fill('#ed-keyword', '保留');
    await p.fill('#ed-name', '   ');
    await tap('#ec-continue');
    assert.ok(await p.isVisible('#ed-name:focus'), '空名拦截并聚焦卡名');
    assert.equal((await cards()).length, 1);
    assert.equal(await p.inputValue('#ed-keyword'), '保留');
    await p.fill('#ed-name', '第二张');
    await tap('#ec-continue');
    await p.waitForSelector('#ed-name:focus:placeholder-shown');
    assert.deepEqual(await values(), ['', '', ''], '保存并新建不沿用文字');
    await p.fill('#ed-name', '第三张');
    await tap('#ed-save');
    await p.waitForSelector('#lib-deck.is-active');
    const batch = await cards();
    assert.deepEqual(batch.map(c => c.name), ['新卡名', '第二张', '第三张']);
    assert.equal(batch[1].keyword, '保留');
    assert.equal(new Set(batch.map(c => c.id)).size, 3);

    // 不先点其他控件失焦，直接从系统返回入口退出。
    await tap('#btn-add-card');
    await p.fill('#ed-name', '待放弃');
    await p.evaluate(() => window.catcardBack());
    await tap('#overlay-root .btn-cancel');
    assert.equal(await p.inputValue('#ed-name'), '待放弃', '留下不丢字');
    await tap('#ed-back');
    await tap('#overlay-root .btn-ok');
    await tap('#lib-deck.is-active #btn-add-card');
    assert.equal(await p.inputValue('#ed-name'), '', '放弃后不恢复草稿');
    assert.deepEqual(await cards(), batch, '放弃不写入牌组');
    assert.deepEqual(errors, []);
    console.log('双模式切换、校对、快速保存、连续新建、牌背与退出保护通过');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
