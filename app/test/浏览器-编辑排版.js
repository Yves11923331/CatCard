/* 可选真排版回归：NODE_PATH 指向已安装 Playwright 的 node_modules，使用独立 Chromium 配置。 */
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.CHROMIUM ? 'playwright-core' : 'playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 720 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(pathToFileURL(path.join(__dirname, '../www/index.html')).href);
    await page.waitForSelector('#splash', { state: 'hidden' });
    await page.evaluate(async () => {
      const { app, editor, data } = window.MoKa;
      app.gotoScene('library');
      const deck = data.createDeck('排版检查');
      const card = data.addCard(deck.id, { name: '原卡', keyword: '长风破浪会有时', kwFs: 100 });
      await editor.open(deck.id, card.id);
    });
    const name = page.locator('#ed-name');
    assert.equal(await page.locator('#ed-bgstyle .fc-chip').count(), 0, '文字页不提前绘制样式网格');
    await name.fill('力比多·投注');
    await name.dispatchEvent('compositionstart');
    await name.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ed-name', '中文组字时回车不能跳走');
    await name.dispatchEvent('compositionend');
    await name.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ed-keyword');
    await page.locator('#ed-keyword').press('Enter');
    await page.click('#ec-preview');
    assert.equal(await page.textContent('#ed-proof .fc-name'), '力比多·投注');
    await page.click('#ed-proof-original');
    assert.equal(await page.textContent('#ed-proof .fc-name'), '原卡');
    assert.equal(await page.getAttribute('#ed-proof-current', 'aria-pressed'), 'false');
    await page.click('#ed-proof-current');
    assert.equal(await page.textContent('#ed-proof .fc-name'), '力比多·投注');
    assert.equal(await page.getAttribute('#ed-proof-current', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#ed-proof-original', 'aria-pressed'), 'false');
    await page.click('#ed-proof-small');
    assert.equal(await page.evaluate(() => document.querySelector('#ed-proof-card').offsetWidth), 100);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#ed-proof'), false);
    assert.equal(await page.isVisible('#overlay-root .modal-mask'), false, '退出预览不能再退出编辑页');
    assert.equal(await name.inputValue(), '力比多·投注');
    // 桥仅记录请求，不写手机文件。长牌义收走编辑画布时，导出必须仍有独立、无遮挡的牌。
    await page.evaluate(() => {
      window.captures = [];
      window.CatCard = { capturePNG(file, x, y, w, h) {
        const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        const surface = hit && hit.closest('#ed-export-stage');
        window.captures.push({ file, x, y, w, h, clean: !!surface,
          name: surface?.querySelector('.fc-name')?.textContent,
          back: !!surface?.querySelector('.tcard-back') });
        if (window.captures.length === 2) throw Error('模拟原生失败');
        return file;
      } };
    });
    await page.click('#ed-mz-toggle');
    await page.fill('#ed-meaning', '展开长牌义。'.repeat(150));
    await page.waitForSelector('#lib-editor.is-mz-full');
    for (const [i, kind] of ['face', 'back', 'face'].entries()) {
      await page.click('#ed-more');
      await page.click('#ed-export-' + kind);
      await page.waitForFunction(n => captures.length === n, i + 1);
      const c = await page.evaluate(() => captures.at(-1));
      assert.ok(c.w > 300 && c.h === c.w * 1.5 && c.x >= 0 && c.y >= 0 && c.x + c.w <= 360 && c.y + c.h <= 720,
        '满高牌义也能截到完整的 2:3 卡片：' + JSON.stringify(c));
      assert.ok(c.clean && c.back === (kind === 'back'), '不能截到更多面板、遮罩或错误的面');
      if (kind === 'face') assert.equal(c.name, '力比多·投注');
      assert.equal(await page.locator('#ed-export-stage').count(), 0, '成功、失败均移除导出层');
      assert.ok(await page.isVisible('#lib-editor.is-mz-full #ed-meaning'), '不破坏阅读位置');
    }
    await page.fill('#ed-meaning', '短');
    await page.click('#ed-mz-toggle');
    await page.click('#ed-scene-next');
    await page.click('#ec-detail');
    await page.click('#ed-tabs [data-pane="text"]');
    await page.click('#ed-size-target');
    assert.equal(await page.isVisible('#ed-wrap-two'), false);
    await page.click('#ed-size-target');
    await page.click('#ed-wrap-two');
    assert.equal(await page.getAttribute('#ed-wrap-two', 'aria-pressed'), 'true');
    await page.click('#ed-undo2');
    assert.equal(await page.getAttribute('#ed-wrap-two', 'aria-pressed'), 'false');
    await page.click('#ed-redo2');
    await page.click('#ed-font [data-font="song"]');
    await page.evaluate(async () => { await document.fonts.ready; });
    const result = await page.evaluate(async () => {
      const { ui, editor } = window.MoKa;
      const bg = Array.from(document.querySelectorAll('#ed-bgstyle [data-bgstyle]'), n => n.dataset.bgstyle);
      const fonts = Array.from(document.querySelectorAll('#ed-font [data-font]'), n => n.dataset.font);
      // 对比渲染后的文字实际边界与卡面，不用 JS 估算公式来证明公式自己。
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none';
      document.body.appendChild(host);
      const draft = editor._draft();
      const sample = (c, w) => `<div class="cv-card" style="--card-w:${w}px">${ui.faceHTML(c)}</div>`;
      for (const nameBgStyle of ['plate', 'gold', 'hex']) {
        host.innerHTML = [0, 25, 50, 75, 100].map(nameH => sample({ name: '星', nameH, nameBgStyle }, 224)).join('');
        const xs = Array.from(host.querySelectorAll('.fc-name'), n => {
          const r = document.createRange(); r.selectNodeContents(n);
          if (Math.abs(n.getBoundingClientRect().width - 224) > 1) throw Error('通条不再铺满：' + nameBgStyle);
          return r.getBoundingClientRect().left;
        });
        if (xs.some((x, i) => i && x <= xs[i - 1])) throw Error('横尺没移动文字：' + nameBgStyle);
      }
      host.innerHTML = sample(draft, 100);
      const ratio = el => parseFloat(getComputedStyle(el).fontSize) / el.closest('.cv-card').offsetWidth;
      const delta = Math.abs(ratio(host.querySelector('.fc-keyword')) - ratio(document.querySelector('#ed-card .fc-keyword')));
      const cases = [];
      for (const nameBgStyle of bg) for (const nameH of [0, 25, 50, 75, 100]) {
        cases.push({ name: '跨越归返的门槛', nameH, nameBgStyle, nameFs: 180, nameVy: nameH < 50 ? 4 : 96 });
      }
      for (const nameFont of fonts) for (const name of ['力比多·投注', 'WiFi 赢家', '咨询师A（女）', 'WWWiii', '体验😀']) {
        cases.push({ nameFont, name, nameFs: 180, keyword: '长风破浪会有时', kwWrap2: true, kwFont: nameFont, kwFs: 140 });
      }
      cases.push({ name: '一二三四五六七八九十', styleKey: 'lovearmour', nameFont: 'song', nameFs: 160 });
      // 既有 1224 个边界样本之外，补齐完整交叉矩阵：每组同时检测卡名与长关键词。
      for (const style of bg) for (const font of fonts) {
        cases.push({ name: '春风又绿江南岸', nameFont: font, nameBgStyle: style, nameFs: 180,
          keyword: '长风破浪会有时', kwFont: font, kwBgStyle: style, kwFs: 140, kwWrap2: true });
      }
      let checked = 0;
      const failures = [];
      for (const w of [40, 66, 100, 224]) {
        host.innerHTML = cases.map(c => sample(c, w)).join('');
        host.getBoundingClientRect();
        await document.fonts.ready;
        Array.from(host.children).forEach((box, i) => {
          const b = box.getBoundingClientRect();
          for (const el of box.querySelectorAll('.fc-chip')) {
            const range = document.createRange(); range.selectNodeContents(el);
            const rects = Array.from(range.getClientRects());
            const r = el.getBoundingClientRect();
            const outside = rects.some(t => t.left < Math.max(r.left, b.left) - 1 || t.right > Math.min(r.right, b.right) + 1 ||
              t.top < b.top - 1 || t.bottom > b.bottom + 1);
            if (outside || rects.length > 2) failures.push({ w, ...cases[i], text: el.textContent, lines: rects.length, outside });
            checked++;
          }
        });
      }
      host.remove();
      const size = (text, nameBgStyle) => ui.fitCardText({ nameFs: 150, nameBgStyle }, 'name', text).fs;
      return { checked, styles: bg.length, fonts: fonts.length, delta, failures: failures.length, examples: failures.slice(0, 3),
        marker: size('力比多·投注', 'soft'), full: size('力比多与投注', 'soft'), bar: size('力比多与投注', 'plate') };
    });
    console.log(result);
    assert.equal(result.styles, 39); assert.equal(result.fonts, 11);
    assert.equal(result.checked, 1224 + 39 * 11 * 4 * 2);
    assert.ok(result.marker > result.full && result.bar > result.full, '标点、宽底板应释放字号空间');
    assert.ok(result.delta < .001, '编辑器和成品的相对字号一致');
    assert.equal(result.failures, 0);
    await page.click('#ed-tabs [data-pane="style"]');
    const visible = await page.locator('#ed-bgstyle .ed-bgcell:visible').count();
    assert.ok(visible > 0 && visible < 39);
    assert.equal(await page.locator('#ed-bgstyle .fc-chip').count(), visible);
    for (const tab of await page.locator('#ed-bgcat .seg-btn').all()) {
      await tab.click();
      const labels = await page.locator('#ed-bgstyle .ed-bgcell:visible .fc-chip').allTextContents();
      assert.ok(labels.length && labels.every(t => t === '长风破浪会有时'), '切分类后应显示当前关键词');
    }
    for (const [width, height] of [[320, 568], [720, 360], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.waitForFunction(() => !document.querySelector('#lib-editor').classList.contains('is-kb'));
      const fits = await page.evaluate(() => ['#ed-foot', '#ed-tabs', '.ed-head', '#ed-proof-open', '#ed-scene-next'].every(id => {
        const el = document.querySelector(id);
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
      }));
      assert.ok(fits, `${width}×${height} 工具栏应可见`);
    }
    assert.deepEqual(errors, []);
    await page.close();

    /* ============================================================
       2026-12-16 · 宽屏写作区 / 横屏 / 320 小屏 / 键盘模拟
       ============================================================ */
    const p2 = await browser.newPage({ viewport: { width: 768, height: 1024 } });
    p2.setDefaultTimeout(8000);
    const errors2 = [];
    p2.on('pageerror', err => errors2.push(err.message));
    await p2.goto(pathToFileURL(path.join(__dirname, '../www/index.html')).href);
    await p2.waitForSelector('#splash', { state: 'hidden' });
    await p2.evaluate(async () => {
      const { app, editor, data } = window.MoKa;
      app.gotoScene('library');
      const deck = data.createDeck('宽屏检查');
      const card = data.addCard(deck.id, {
        name: '星夜同行', keyword: '在不确定里彼此照亮',
        meaning: '有些路要一起走，才知道自己并不孤单。'
      });
      await editor.open(deck.id, card.id);
    });
    await p2.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const wide = await p2.evaluate(() => {
      const rect = s => { const r = document.querySelector(s).getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
      const stage = rect('#ed-stage');
      const card = rect('#ed-card');
      return {
        isWide: document.querySelector('#lib-editor').classList.contains('is-mz-open'),
        meaningVisible: getComputedStyle(document.querySelector('#ed-meaning')).display !== 'none',
        columns: getComputedStyle(document.querySelector('.ed-body')).gridTemplateColumns,
        stage, card, overflowX: document.documentElement.scrollWidth - innerWidth
      };
    });
    assert.equal(wide.isWide, true, '宽屏默认摊开右侧牌义写作区');
    assert.equal(wide.meaningVisible, true, '宽屏写作区真的可见');
    assert.ok(wide.columns.split(' ').length === 2, '宽屏采用画布 + 工具两栏');
    assert.ok(wide.card.y >= wide.stage.y - 1 && wide.card.bottom <= wide.stage.bottom + 1,
      '宽屏牌面完整落在画布内');
    assert.equal(wide.overflowX, 0, '宽屏没有横向溢出');

    await p2.setViewportSize({ width: 844, height: 390 });
    await p2.evaluate(() => new Promise(r => setTimeout(r, 300)));
    const land = await p2.evaluate(() => {
      const rect = s => { const r = document.querySelector(s).getBoundingClientRect(); return { y: r.y, w: r.width, h: r.height, bottom: r.bottom }; };
      const stage = rect('#ed-stage'), card = rect('#ed-card');
      return { stage, card, isWide: document.querySelector('#lib-editor').classList.contains('is-mz-open') };
    });
    assert.ok(land.card.y >= land.stage.y - 1 && land.card.bottom <= land.stage.bottom + 1,
      '844×390 横屏牌面不再被画布裁掉');
    assert.ok(land.card.w >= 180, '横屏牌面有足够大的创作视窗（修复前约 101px）');
    assert.equal(land.isWide, true, '横屏写作区仍可使用');

    await p2.click('#ed-scene-next');
    await p2.click('#ec-detail');
    await p2.evaluate(() => new Promise(r => setTimeout(r, 300)));
    const landLook = await p2.evaluate(() => {
      const rect = s => { const r = document.querySelector(s).getBoundingClientRect(); return { y: r.y, w: r.width, h: r.height, bottom: r.bottom }; };
      const stage = rect('#ed-stage'), card = rect('#ed-card');
      return { stage, card };
    });
    assert.ok(landLook.card.y >= landLook.stage.y - 1 && landLook.card.bottom <= landLook.stage.bottom + 1,
      '横屏外观页的牌面也完整可见');
    assert.ok(landLook.card.w >= 160, '横屏外观页牌面尺寸可用');
    await p2.setViewportSize({ width: 1280, height: 800 });
    await p2.waitForTimeout(250);
    assert.ok(await p2.locator('#ed-themes').evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.lastElementChild.getBoundingClientRect().top > el.firstElementChild.getBoundingClientRect().top &&
        [...el.children].every(item => item.getBoundingClientRect().right <= r.right + 1);
    }), '桌面主题分行，鼠标无需横滑找最后一项');

    // 桌面浏览器同宽调整窗口高度不是手机键盘；700px 以下的矮窗口也要有可用画布。
    for (const [width, height] of [[568, 320], [667, 375], [699, 390], [700, 390], [844, 660], [844, 350]]) {
      await p2.setViewportSize({ width, height });
      await p2.waitForTimeout(230);
      const view = await p2.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        const stage = rect('#ed-stage'), card = rect('#ed-card'), foot = rect('#ed-foot');
        return { w: card.width, y: card.top, bottom: card.bottom, left: card.left, right: card.right,
          usable: card.top >= stage.top - 1 && card.bottom <= stage.bottom + 1 &&
            card.left >= stage.left && card.right <= stage.right && foot.height >= 44 && foot.bottom <= innerHeight + 1 &&
            rect('#ed-pos-reset').right <= stage.right && rect('#ed-pos-v').left >= stage.left &&
            rect('#ed-tabs').height > 0 && !document.querySelector('#lib-editor').classList.contains('is-kb') };
      });
      assert.ok(view.usable && view.w >= 125, `${width}×${height} 小横屏不能只剩位置尺：${JSON.stringify(view)}`);
    }
    await p2.setViewportSize({ width: 844, height: 390 });
    await p2.waitForTimeout(250);

    await p2.click('#ed-more');
    await p2.waitForTimeout(450);
    const sheetLand = await p2.evaluate(() => {
      const box = document.querySelector('.ed-sheet-box');
      const items = Array.from(box.querySelectorAll('.ed-sheet-item, .ed-sheet-chip'));
      return {
        columns: getComputedStyle(box).gridTemplateColumns.split(' ').length,
        actionsFit: items.every(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.bottom <= innerHeight + 1;
        })
      };
    });
    assert.equal(sheetLand.columns, 2, '横屏更多面板改成两列');
    assert.equal(sheetLand.actionsFit, true, '横屏更多面板的动作全部可达（不再裁掉底部）');
    await p2.evaluate(() => document.querySelector('#ed-sheet-mask').click());
    await p2.waitForTimeout(350);

    await p2.setViewportSize({ width: 320, height: 568 });
    await p2.evaluate(() => new Promise(r => setTimeout(r, 300)));
    const small = await p2.evaluate(() => {
      const stage = document.querySelector('#ed-stage').getBoundingClientRect();
      const card = document.querySelector('#ed-card').getBoundingClientRect();
      const groups = Array.from(document.querySelectorAll('#ed-tabs .ed-group'));
      return {
        labels: groups.every(b => (b.textContent || '').trim().length > 0 &&
          parseFloat(getComputedStyle(b).fontSize) > 0),
        names: groups.map(b => b.textContent.trim()),
        cardW: card.width,
        fits: card.top >= stage.top - 1 && card.bottom <= stage.bottom + 1,
        overflowX: document.documentElement.scrollWidth - innerWidth
      };
    });
    assert.equal(small.labels, true, '320 宽工具组仍然显示文字（不只留图标）');
    assert.ok(small.names.includes('底子') && small.names.includes('字体'), '320 宽组名完整');
    assert.ok(small.cardW >= 140, '320 宽外观页的牌面不再小到看不清');
    assert.equal(small.fits, true, '320 宽牌面完整可见');
    assert.equal(small.overflowX, 0, '320 宽没有横向溢出');
    const tabWidths = [];
    for (const tab of await p2.locator('#ed-tabs .ed-group').all()) {
      await tab.click();
      tabWidths.push(await p2.locator('#ed-card').evaluate(el => el.offsetWidth));
    }
    assert.equal(new Set(tabWidths).size, 1, '手机切五组工具画布不跳动');
    await p2.click('#ed-tabs [data-pane="theme"]');
    await p2.click('#ed-themes .ed-theme');
    assert.ok(await p2.isVisible('#ed-apply-yes'));
    await p2.click('#ed-apply-no');

    // 直接拖字也走五档，和画布下的横尺一致（以前拖字只有左/中/右三档）。
    const dragH = await p2.evaluate(async () => {
      const q = s => document.querySelector(s);
      const wrap = q('#ed-card .fc-wrap[data-kind="name"]');
      const card = q('#ed-card');
      const cr = card.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      const fire = (type, x, y) => window.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true
      }));
      wrap.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, pointerId: 77, pointerType: 'touch',
        clientX: cr.left + cr.width * .5, clientY: wr.top + 5, isPrimary: true
      }));
      const out = [];
      for (const f of [.05, .25, .5, .75, .95]) {
        fire('pointermove', cr.left + cr.width * f, wr.top + 5);
        await new Promise(r => requestAnimationFrame(r));
        out.push(window.MoKa.editor._draft().nameH);
      }
      fire('pointerup', cr.left + cr.width * .95, wr.top + 5);
      return out;
    });
    assert.deepEqual(dragH, ['l', 'lm', 'c', 'rm', 'r'], '拖字横移与横尺五档一致');

    // 键盘模拟：可视高度缩到屏幕一半。牌面完整留在上半屏，输入条仍可用。
    await p2.setViewportSize({ width: 390, height: 844 });
    await p2.evaluate(() => new Promise(r => setTimeout(r, 250)));
    await p2.click('#ed-scene-next');
    await p2.waitForSelector('#ec-proof .tcard-face');
    await p2.click('[data-scene="write"]');
    await p2.evaluate(() => new Promise(r => setTimeout(r, 200)));
    await p2.focus('#ed-name');
    await p2.setViewportSize({ width: 390, height: 420 });
    await p2.evaluate(() => new Promise(r => setTimeout(r, 350)));
    const kb = await p2.evaluate(() => {
      const stage = document.querySelector('#ed-stage').getBoundingClientRect();
      const card = document.querySelector('#ed-card').getBoundingClientRect();
      const quick = document.querySelector('#ed-quick').getBoundingClientRect();
      return {
        isKb: document.querySelector('#lib-editor').classList.contains('is-kb'),
        cardFits: card.top >= stage.top - 1 && card.bottom <= stage.bottom + 1,
        quickVisible: quick.width > 0 && quick.bottom <= innerHeight + 1 || false,
        footHidden: getComputedStyle(document.querySelector('#ed-foot')).display === 'none'
      };
    });
    assert.equal(kb.isKb, true, '高度缩半进入键盘态');
    assert.equal(kb.cardFits, true, '键盘态牌面完整留在可见画布');
    assert.equal(kb.quickVisible, true, '键盘态输入条可见');
    assert.equal(kb.footHidden, true, '键盘态底栏让位');
    assert.equal(await p2.getAttribute('#ed-draft-status', 'role'), 'status');
    await p2.focus('#ed-name');
    await p2.setViewportSize({ width: 390, height: 844 });
    await p2.evaluate(() => new Promise(r => setTimeout(r, 250)));

    // 顶栏草稿状态出现时不能推动标题/完成按钮。
    const head0 = await p2.evaluate(() => {
      const h = document.querySelector('.ed-head').getBoundingClientRect();
      const b = document.querySelector('#ed-save').getBoundingClientRect();
      return { h: h.height, bx: b.x, by: b.y, bw: b.width, bh: b.height };
    });
    await p2.fill('#ed-name', '草稿状态测试');
    await p2.waitForTimeout(650);
    assert.ok((await p2.textContent('#ed-draft-status')).length > 0, '输入后草稿状态出现');
    const head1 = await p2.evaluate(() => {
      const h = document.querySelector('.ed-head').getBoundingClientRect();
      const b = document.querySelector('#ed-save').getBoundingClientRect();
      return { h: h.height, bx: b.x, by: b.y, bw: b.width, bh: b.height };
    });
    assert.ok(Math.abs(head0.h - head1.h) < 1 && head0.bx === head1.bx && head0.by === head1.by,
      '草稿状态变化不推动顶栏完成按钮');

    // 真实的系统返回入口会向弹窗遮罩派发 click：不把“返回”解释为“不要了”。
    await p2.evaluate(() => {
      const { data: D } = MoKa;
      const d = D.createDeck('草稿隔离');
      const c = D.addCard(d.id, { name: '原始', keyword: '长风破浪会有时', kwWrap2: true,
        faceTex: 'paper', nameOn: false, image: 'assets/deckimg/lovearmour/01.jpg' });
      window.qaIds = [d.id, c.id];
      localStorage.setItem('catcard.editor.draft.v1', JSON.stringify({deckId: d.id, cardId: c.id,
        draft: { ...c, name: '恢复的卡名' }}));
      MoKa.editor.open(...qaIds);
    });
    await p2.waitForSelector('#overlay-root .modal-mask');
    await p2.evaluate(() => window.catcardBack());
    await p2.waitForSelector('#overlay-root .modal-mask', { state: 'hidden' });
    assert.equal(await p2.evaluate(() => JSON.parse(localStorage.getItem('catcard.editor.draft.v1')).draft.name), '恢复的卡名');
    await p2.evaluate(() => { MoKa.editor.open(...qaIds); });
    await p2.click('#overlay-root .btn-ok');
    assert.equal(await p2.inputValue('#ed-name'), '恢复的卡名');
    await p2.evaluate(() => {
      window.CatCard = { capturePNG(name) {
        const layer = document.querySelector('#ed-export-stage');
        window.exportCheck = { img: layer.querySelector('img').naturalWidth > 0,
          tex: !!layer.querySelector('.fc-tex'), hidden: !layer.querySelector('.fc-name') };
        return name;
      } };
    });
    await p2.click('#ed-more'); await p2.click('#ed-export-face');
    await p2.waitForFunction(() => !!window.exportCheck);
    assert.deepEqual(await p2.evaluate(() => window.exportCheck), { img: true, tex: true, hidden: true });
    assert.deepEqual(errors2, [], '宽屏 / 横屏 / 小屏检查无 JS 报错');
    await p2.close();
    console.log('通过 ' + result.checked + ' 项排版样例、宽窄屏、拖字、键盘、草稿恢复及导出');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
