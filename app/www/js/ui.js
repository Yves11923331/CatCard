/* ============================================================
 * 猫卡 · UI 公共层 (ui.js)
 * ------------------------------------------------------------
 * 职责:
 *   - HTML 转义 (所有用户文本必须经 esc 再入模板)
 *   - 卡片正面 / 背面 的模板渲染 (占卜桌与牌库共用)
 *   - toast / 确认框 / 文本输入弹窗
 * ============================================================ */
(function (global) {
  'use strict';

  /* ---------- HTML 转义 ---------- */
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- 卡片模板 ---------- */
  // card: {symbolImg,symbol,name,keyword,faceText,meaning,color}
  //   symbolImg: 符号图（assets/sym/*.svg）。当 mask 用 → 颜色由 card.color 决定，
  //              所以同一个图标能跟着每张牌的颜色走，也不会被机型字形坑（见 data.js 的注释）。
  //   symbol:    老的文字符号，留着兜底（用户自己建的牌组没有图）。
  // 十六进制 + 透明度(0-100) → rgba
  function hexA(hex, aPct) {
    var h = String(hex || '#000000').replace('#','');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    var r = parseInt(h.substring(0,2),16) || 0;
    var g = parseInt(h.substring(2,4),16) || 0;
    var b = parseInt(h.substring(4,6),16) || 0;
    var a = Math.max(0, Math.min(1, (aPct==null ? 60 : aPct) / 100));
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  // 依据背景色自动取文字颜色（亮底深字 / 暗底白字）
  function textOn(hex) {
    var h = String(hex || '#ffffff').replace('#','');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    var r = parseInt(h.substring(0,2),16) || 0;
    var g = parseInt(h.substring(2,4),16) || 0;
    var b = parseInt(h.substring(4,6),16) || 0;
    return ((0.299*r + 0.587*g + 0.114*b) / 255) > 0.6 ? '#1c2536' : '#ffffff';
  }

  // 牌面渲染（v3）：无符号/无主题色条/无简介
  // 内容 = 卡名(必显) + 关键词(单卡可开关)；
  // 各自可设 垂直位置%(0上~100下)、水平对齐(l/c/r)、字号%、文字背景色/透明度
  // 字号始终是牌宽的比例。无 Canvas 的环境保留原有保守估算；测量结果不写回牌库。
  var FIT = { name: 13 / 90, kw: 10 / 90, safe: 0.57, floor: 0.25, adv: 1.10 };
  // 字号范围：20%~200%（2026-09-20 晚放宽下限，用户要求）
  function clampFs(v, fb) { v = parseFloat(v); return isNaN(v) ? fb : Math.max(20, Math.min(200, v)); }
  function textLen(txt) { return Array.from(String(txt || '')).length; }
  let pen, families;
  const advances = new Map();
  function initMetrics() {
    if (pen !== undefined) return pen;
    pen = null;
    if (!global.CanvasRenderingContext2D || !global.document || !document.body) return null;
    // 一次批量读取实际字体栈和 em 字距，不在输入、拖动或逐张画牌时读布局。
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;contain:strict';
    try {
      const fonts = Object.keys(FONT_CLS);
      fonts.forEach(id => {
        const n = document.createElement('span');
        n.className = 'fc-chip' + FONT_CLS[id]; n.style.fontSize = '100px'; box.appendChild(n);
      });
      document.body.appendChild(box);
      families = Object.create(null);
      fonts.forEach((id, i) => {
        const s = global.getComputedStyle(box.children[i]);
        families[id] = { family: s.fontFamily, spacing: (parseFloat(s.letterSpacing) || 0) / 100 };
      });
      pen = document.createElement('canvas').getContext('2d');
    } catch (_) { pen = null; } finally { box.remove(); }
    return pen;
  }

  // 净宽 = .fc-wrap 82.2% − 两端各 10%；通条用负 margin 恢复全宽，再扣各自边框和内边距。
  // hex 的斜边还会切到字角。留出小牌边框、取整和字形外伸的余量。
  const BAR_WIDTH = { plate: .96, scroll: .88, label: .77, hex: .56, notch: .82,
    ribbon2: .76, sidebar: .798, double: .832, stitch: .844, sqring: .842 };
  function measureLimit(kind, text, st) {
    const ft = families[st[kind + 'Font']] || families.sys;
    const bg = st[kind + 'BgStyle'];
    const room = (Object.prototype.hasOwnProperty.call(BAR_WIDTH, bg) ? BAR_WIDTH[bg] : (BG_BAR[bg] ? .80 : .622)) - .032;
    const fixed = kind === 'name' && ['amour', 'lovearmour'].includes(st.styleKey);
    const font = clampW(st[kind + 'Weight']) + ' 100px ' + ft.family;
    const key = font + '\n' + text;
    let em = advances.get(key);
    if (em === undefined) {
      pen.font = font;
      em = pen.measureText(text).width / 100;
      if (advances.size >= 512) advances.delete(advances.keys().next().value);
      if (text.length <= 128) advances.set(key, em);
    }
    const n = textLen(text);
    const width = em + (fixed ? 0 : n * ft.spacing);
    return Math.max(0, room - (fixed ? n * .024 : 0)) * 100 / (FIT[kind] * Math.max(.01, width));
  }

  function fitFs(kind, text, baseFs, autoFit, wrap2, wide, style) {
    const fs = clampFs(baseFs == null ? (kind === 'name' ? 100 : 76) : baseFs, 100);
    const manual = autoFit === false;
    const str = String(text || '').replace(/[\t\n\r ]+/g, ' ').trim();
    if (!str) return { fs, wrap: false, pin: false };
    const measured = initMetrics();
    const limit = part => measured ? measureLimit(kind, part, style || {}) :
      FIT.safe * 100 * (wide && manual ? .94 : 1) / (textLen(part) * FIT[kind] * FIT.adv);
    const one = limit(str);
    let max = one;
    // 长关键词按较宽的那一行算，奇数字和中英混排不能简单把一行容量乘二。
    const two = !manual && wrap2 && fs > one && str.length <= 64;
    if (two) {
      const chars = Array.from(str);
      for (let i = 1; i < chars.length; i++) {
        const a = limit(chars.slice(0, i).join(''));
        if (a <= max) break;
        max = Math.max(max, Math.min(a, limit(chars.slice(i).join(''))));
        if (max >= fs) break;
      }
    }
    const actual = Math.min(fs, Math.max(FIT.floor * 100, max));
    return { fs: actual, wrap: actual > one, pin: !manual && actual > one };
  }

  function fitCardText(st, kind, text, auto) {
    return fitFs(kind, text, st[kind + 'Fs'], auto === undefined ? st.autoFit : auto,
      kind === 'kw' && st.kwWrap2 === true, !!FONT_CLS[st[kind + 'Font']], st);
  }

  function clampW(v) { v = parseInt(v, 10); return [300, 400, 500, 600, 700, 800].indexOf(v) >= 0 ? v : 700; }

  /* ★ 2026-09-27：字号/底色之外，再加"字体"与"底色样式"两组外观字段。
     两者都是<class> 而不是行内 style —— 视觉全在 v3.css 里，这里只给类名。
     为什么要给类名：底色样式里有几种要**去掉底色**（无底/描边/下划线），
     而行内 background 会压过类，所以这类样式下**不写行内 background**。
     ★ 2026-10-11「鲸造」重构：这一整块从 faceHTML 体内提到模块级 ——
     编辑器的「样式实况预览」和台面渲染必须共用**同一份** chipHTML 策略，
     否则又是"编辑页看到的 ≠ 台面上看到的"（历史上整组踩过的坑）。 */
  /* 字体 id → 类名（11 款）。★ 三处必须同步：这里 / v3.css 的 .is-ft-<id> / editor.js 的 FONT_LIST */
  const FONT_CLS  = { sys: '', kai: ' is-ft-kai', song: ' is-ft-song', ming: ' is-ft-ming',
    mao: ' is-ft-mao', xing: ' is-ft-xing', shou: ' is-ft-shou', you: ' is-ft-you',
    deyi: ' is-ft-deyi', hei: ' is-ft-hei', wei: ' is-ft-wei' };
  /* ★ 行内策略分三类（写错一类就是"死样式"或"设计被行内压掉"）：
       ① BG_KEEPS_BG   —— 行内写 background + 对比色字（颜色/深浅对它有用）
       ② BG_WHITE_TXT  —— 不画底，行内只给白字（CSS 配黑光晕兜可读性）
       ③ 其余（plain + 第二批 30 款）—— **一个行内样式都不写**：配色是设计的一部分，
          写在 CSS 里，行内 background/color 会把它整个盖掉。 */
  const BG_WHITE_TXT = { outline: 1, underline: 1, none: 1 };
  /* 第二批（用户挑的 30 款）：全是**通条** —— 不管牌名几个字，那块底都是同一条。 */
  const BG_BAR = { scroll: 1, bamboo: 1, rice: 1, carve: 1, ledger: 1, label: 1, neon: 1, halo: 1,
    spot: 1, glass: 1, hex: 1, notch: 1, stripe: 1, dotgrid: 1, gridpaper: 1, sidebar: 1, double: 1,
    stitch: 1, ribbon2: 1, sqring: 1, twinline: 1, emboss: 1, deboss: 1, gold: 1, copper: 1,
    velvet: 1, papercut: 1, holo: 1, leather: 1, mist: 1 };
  const BG_STYLE  = Object.assign({ soft: 1, pill: 1, tag: 1, plate: 1, ribbon: 1, plain: 1 },
                                  BG_WHITE_TXT, BG_BAR);
  /* 只有这五种还画那块底；outline/underline/none 三种不画 ——
     写了行内 background 会压过 CSS 里的 transparent（描边会变成实心块）。 */
  const BG_KEEPS_BG = { soft: 1, pill: 1, tag: 1, plate: 1, ribbon: 1 };

  // 字体 swap 之后不重建卡片 DOM。已落桌的卡可能是旧快照，不能再从牌库重读。
  const fonts = global.document && global.document.fonts;
  if (fonts && fonts.addEventListener) fonts.addEventListener('loadingdone', function () {
    advances.clear();
    document.querySelectorAll('.fc-wrap[data-refit]').forEach(wrap => {
      const [font, bg, size, autoFit, kwWrap2, styleKey, vy] = JSON.parse(wrap.dataset.refit);
      if (!fonts.check('100px "MK-' + font + '"')) return;
      wrap.removeAttribute('data-refit');
      const kind = wrap.dataset.kind;
      const chip = wrap.querySelector('.fc-chip');
      if (!chip || wrap.closest('#ed-card')) return; // 编辑器使用当前草稿，不使用初始尺码
      const st = { autoFit, kwWrap2, styleKey, [kind + 'Font']: font, [kind + 'BgStyle']: bg,
        [kind + 'Fs']: size, [kind + 'Weight']: chip.style.fontWeight };
      const fit = fitCardText(st, kind, chip.textContent);
      Object.assign(wrap.style, wrapPosStyle(kind, vy, fit.wrap, fit.pin));
      setChipSize(chip, kind, fit);
    });
  });

  function setChipSize(chip, kind, fit) {
    chip.style.fontSize = fontSizeCSS(kind, fit.fs);
    chip.style.whiteSpace = fit.wrap ? 'normal' : 'nowrap';
    chip.style.wordBreak = fit.wrap ? 'break-word' : '';
  }

  /* 一块文字的完整 chip 渲染（台面 faceHTML 与编辑器共用，唯一真源）。
     ★ 2026-09-28 的教训全在这一段里：折行必须显式 white-space:normal（CSS 基础是 nowrap），
     一行优先写死 nowrap；`max-width:100%` 在 CSS 上，折行后一定在牌面里。 */
  function fontSizeCSS(kind, fs) {
    return 'calc(var(--card-w, 90px) * ' + (FIT[kind] * clampFs(fs, 100) / 100).toFixed(5) + ')';
  }

  function chipHTMLFor(st, kind, fs, chipCls, bg, bga, text, weight, wrap, shift) {
    const isName = (kind === 'name');
    const ft = String((isName ? st.nameFont : st.kwFont) || 'sys');
    const bs = String((isName ? st.nameBgStyle : st.kwBgStyle) || 'soft');
    const fontCls = FONT_CLS[ft] || '';
    const bgCls = (BG_STYLE[bs] ? (' is-bg-' + bs) : ' is-bg-soft') + (BG_BAR[bs] ? ' is-bar' : '');
    /* ★ 字号 = 相对牌面宽度的比例（基准 90px 牌宽：卡名 13px / 关键词 10px），
       设置页改牌面大小、字跟着等比放大。 */
    /* ★ 2026-10-11：字色覆盖（朱砂/烫金/墨绿…）—— 排在样式策略**之后**，
       所以它压过自动对比色，但不动底块与光晕（可读性仍由 CSS 兜着）。 */
    const tc = (kind === 'name') ? st.nameColor : st.kwColor;
    /* ⚠ 必须带**前导分号**：前面拼的是 `font-weight:700`（没有尾分号，
       它的分号原来由后面的 white-space 分支提供）。2026-10-11 实测踩过：
       写成尾分号会拼出 `font-weight:700color:#a8302a` —— 整条作废，
       于是**字色和字重一起丢**（朱砂/烫金主题全变回默认深墨色＋不加粗）。 */
    const tcCss = (tc && typeof tc === 'string') ? (';color:' + esc(tc)) : '';
    return '<span class="fc-chip ' + chipCls + fontCls + bgCls + '" style="font-size:' + fontSizeCSS(kind, fs) +
      ';' + (BG_KEEPS_BG[bs]
                ? 'background:' + esc(hexA(bg, bga)) + ';color:' + esc(textOn(bg)) + ';'
                // 描边/下划线/无底：不画底，文字一律白＋CSS 光晕 ——
                // 不能再用 textOn(bg) 推色（那是"假设底画出来了"才成立的算法）
                : (BG_WHITE_TXT[bs] ? 'color:#fff;'
                   // plain + 第二批 30 款：一个行内样式都不写（配色是设计本身）
                   : '')) +
      'font-weight:' + (weight ? clampW(weight) : 700) + tcCss +
      (wrap === false ? ';white-space:nowrap' : ';white-space:normal;word-break:break-word') +
      (shift ? (';transform:' + shift) : '') +
      (BG_BAR[bs] || bs === 'plate' ? ';--fc-align:' + hPct(st[kind + 'H']) : '') + '">' + esc(text) + '</span>';
  }

  /* ★ 2026-10-11「鲸造」编辑器：样式实况预览专用。
     给定一张卡（或含样式字段的对象）和一段文字，输出"这块文字在台面上的真实样子"的 chip HTML。
     编辑器的样式网格直接用它渲染每个格子的迷你预览 —— 保证预览 = 台面。 */
  function previewChip(kind, card, text) {
    const DD = (typeof global !== 'undefined' && global.MoKa && global.MoKa.data) ? global.MoKa.data : null;
    const st = DD ? DD.withCardStyle(card || {}) : (card || {});
    const P = kind === 'kw' ? 'kw' : 'name';
    const txt = String(text == null ? (P === 'kw' ? st.keyword : st.name) : text);
    const fit = fitCardText(st, P, txt);
    return chipHTMLFor(st, P, fit.fs, P === 'kw' ? 'fc-keyword' : 'fc-name',
                       st[P + 'Bg'], st[P + 'BgA'], txt, st[P + 'Weight'], fit.wrap);
  }

  /* ★ 2026-10-11「鲸造」重构：图片图层。
     牌面图从"全幅背景"升级为**可平移/缩放/加滤镜的图层**：
       imgScale 100 = 铺满整卡（object-fit:cover 兜底），放大后 imgX/imgY 平移选景；
       滤镜走 CSS filter（人话档位：原图/压暗/更暗/模糊/黑白/暖调）。
     ⚠ 旧数据没有这些字段 → withCardStyle 补默认值，行为 = 旧的全幅图，零迁移成本。 */
  const IMG_FILTERS = { none: '', dim: 'brightness(.72)', dark: 'brightness(.48)',
    blur: 'blur(3px)', gray: 'grayscale(1)', warm: 'sepia(.35) saturate(1.25)' };
  function fcImgHTML(card, st) {
    const s = Math.max(50, Math.min(400, parseFloat(st.imgScale) || 100));
    const x = Math.max(-100, Math.min(100, parseFloat(st.imgX) || 0));
    const y = Math.max(-100, Math.min(100, parseFloat(st.imgY) || 0));
    const f = String(st.imgFilter || 'none');
    const fl = IMG_FILTERS[f] != null ? IMG_FILTERS[f] : '';
    const style = 'transform:translate(' + x + '%,' + y + '%) scale(' + (s / 100) + ');' +
      (fl ? ('filter:' + fl + ';') : '');
    return '<img src="' + esc(card.image) + '" alt="" style="' + style + '">';
  }

  /* ★ 2026-10-11 主题升级：牌面质感层。
     assets/tex/<id>.png = 程序化生成的灰度纹理（512×768，与牌面 1:1.5 同比例，cover 不变形）。
     叠在图片之上、文字之下（靠 DOM 顺序，不动任何 z-index —— 纸边(2)/文字(1) 的老层级一根手指没碰）。 */
  const TEX_IDS = { paper: 1, grain: 1, stone: 1, crack: 1, fiber: 1, brushed: 1,
    watercolor: 1, stars: 1, nebula: 1, frost: 1 };
  function texHTML(st) {
    const id = String(st.faceTex || '');
    if (!TEX_IDS[id]) return '';
    const a = Math.max(0, Math.min(100, parseFloat(st.faceTexA)));
    const op = (isNaN(a) ? 45 : a) / 100;
    if (op <= 0) return '';
    return '<div class="fc-tex is-tex-' + id + '" style="background-image:url(assets/tex/' + id + '.png);opacity:' + op.toFixed(2) + '"></div>';
  }

  /* ★ 2026-11-29（用户：「其实我的意思是你把三个位置增加到 5 个」）：
     左右位置从 左/中/右 扩成 5 档 —— l / lm / c / rm / r，对应横尺的 0 / 25 / 50 / 75 / 100。
     旧数据只有 'l' / 'c' / 'r'（内置牌组、17 个主题 patch 里都是），照旧认；
     数字 0–100 也认，方便调试与将来的迁移。 */
  function hPct(h) {
    if (h === 'l') return 0;
    if (h === 'lm') return 25;
    if (h === 'rm') return 75;
    if (h === 'r') return 100;
    if (h === 'c' || h == null || h === '') return 50;
    const n = parseFloat(h);
    return isNaN(n) ? 50 : Math.max(0, Math.min(100, Math.round(n)));
  }
  // 以中心为原点，按字块实际宽度限制可移动距离。不能用 padding 推位置：它会挤掉文字净宽。
  function hStyle(h, bg) {
    const p = hPct(h);
    if (bg === 'plate' || BG_BAR[bg] || p === 50) return { jc: 'center', shift: '' };
    if (p === 0 || p === 100) return { jc: p ? 'flex-end' : 'flex-start', shift: '' };
    const edge = 'var(--card-w, 90px) * .411';
    return { jc: 'center', shift: 'translateX(clamp(50% - ' + edge + ', var(--card-w, 90px) * ' +
      ((p - 50) / 100) + ', ' + edge + ' - 50%))' };
  }

  function faceHTML(card, opts) {
    opts = opts || {};
    const c = card || {};
    const D = (typeof global !== 'undefined' && global.MoKa && global.MoKa.data) ? global.MoKa.data : null;
    const st = D ? D.withCardStyle(c) : c;   // 兼容旧卡缺失字段
    const name = String(c.name || '');
    /* ★ 2026-11-19：卡名/关键词各有一个上牌面开关（nameOn / kwOn）。
       缺字段（老数据）一律按"显示"处理；编辑页为了能调样式会强制两块都渲染，再压暗。 */
    const nameOn = st.nameOn !== false && name;
    const kwOn = st.kwOn !== false && c.keyword;
    const artRaw = cardArt(c);
    const artColor = palColor(c.color, '#343a45');
    const hexArt = artRaw ? hexDryBrushSVG(artRaw, artColor) : null;

    function block(kind, vy, text) {
      const { fs, wrap, pin } = fitCardText(st, kind, text);
      const hs = hStyle(st[kind + 'H'], st[kind + 'BgStyle']);
      const P = wrapPosStyle(kind, vy, wrap, pin);
      const posStyle = 'top:' + P.top + ';bottom:' + P.bottom + ';transform:' + P.transform;
      const font = st[kind + 'Font'];
      const pending = fonts && FONT_CLS[font] && !fonts.check('100px "MK-' + font + '"');
      const refit = pending ? ' data-refit="' + esc(JSON.stringify([font, st[kind + 'BgStyle'], st[kind + 'Fs'],
        st.autoFit, st.kwWrap2, st.styleKey, vy])) + '"' : '';
      return '<div class="fc-wrap" data-kind="' + kind + '"' + refit + ' style="' + posStyle + ';justify-content:' + hs.jc + '">' +
        chipHTMLFor(st, kind, fs, kind === 'name' ? 'fc-name' : 'fc-keyword', st[kind + 'Bg'],
          st[kind + 'BgA'], text, st[kind + 'Weight'], wrap, hs.shift) +
      '</div>';
    }

    // ★ 有层级条时名字药丸自动下移（条占掉牌顶那一条），不动用户存的 nameVy
    const bandOn = !!bandText(c);      // 有层级条：名字要下移，下面画条/符号也要让位
    const nameVy = effNameVy(c, st);   // ★ 位置算法抽成函数，编辑页的 paintBlock 也必须用同一个
    let faceInner = nameOn ? block('name', nameVy, name) : '';
    if (kwOn) faceInner += block('kw', st.kwVy, c.keyword);
    // 牌面纸边：★ 2026-11-29 只剩**牌组级**一个开关（opts.edge ← deck.faceEdge，
    // 在牌背设定页里改）。卡级 st.faceEdge 已删 —— 那个开关没人用，还容易让人以为
    // "编辑器里关了就等于牌背页也关了"。
    // ★ 2026-12-15：不传 opts.edge 时，有 deck 就跟随 deck.faceEdge；
    // 之前一律默认画，牌义示意图/放大图就漏掉了牌组"关纸边"的设置。
    const edgeOn = (typeof opts.edge === 'boolean') ? opts.edge
      : !(opts.deck && opts.deck.faceEdge === false);
    const faceEdge = edgeOn ? ' is-edge' : '';
    /* ★ 2026-10-11「鲸造」重构：牌面底色走 CSS 变量 --fc-face。
       v3.css 的 .tcard-face 用 `background: var(--fc-face, #fff) !important` 兜底，
       所以行内设 --fc-face 就能覆盖，不必和 !important 打架；faceBg 为 null 时沿用默认（纸白/深色主题深底）。 */
    /* ★ 2026-11-17：牌面素字（.is-bg-plain）的墨色跟着**牌面底色**走，而不是跟着主题走。
       带自定义 faceBg 的卡（love/stories 那类固定深底）不吃主题那套，所以在这里把对比色
       按这块底算出来，行内写 --fc-plain-ink（v3.css 的 .is-bg-plain 读它，缺省仍 #1c2536）。
       没有 faceBg 的卡一个字节都不写 —— 浅色仍是 #1c2536、深色由主题那条给 var(--ink)。 */
    const faceBgStyle = (st.faceBg && typeof st.faceBg === 'string')
      ? ' style="--fc-face:' + esc(st.faceBg) + ';--fc-plain-ink:' + esc(textOn(st.faceBg)) + '"'
      : '';
    /* ★ 2026-09-23：牌面专属样式钩子。卡上写 styleKey:'hero' → 外壳多一个 is-fc-hero 类，
       v3.css 里就能只给这一副改版式（放大图形区、名字/关键词让位），不必写死类名去猜是哪副牌。 */
    const styleCls = c.styleKey ? ' is-fc-' + String(c.styleKey).replace(/[^a-z0-9_-]/gi, '') : '';
    return '' +
      '<div class="tcard-side tcard-face' + faceEdge + styleCls + '"' + faceBgStyle + '>' +
        // 逆位和长按看图共用同一旋转中心，光泽和侧面留在图文层外。
        (opts.turnable ? '<div class="fc-content">' : '') +
        (c.image ? '<div class="fc-img">' + fcImgHTML(c, st) + '</div>' : '') +
        texHTML(st) +
        // 符号：只有"有身份的卡"才画（星语那 12 个，见 symForCard）。
        // ★ 2026-09-18：**不再有"文字字形兜底"了** —— 原来认不出图就把 card.symbol 直接印上去，
        //   于是每张默认卡正中都长出一颗 '✦'（用户截图指着的那颗星就是它）。
        //   现在没有身份 = 没有徽记：牌面就是名字 / 关键词 / 图片，干净。
        // ★ 2026-09-27：**有整幅牌面图就不再画徽记**（整幅图优先，比如英雄之旅那副）——
        //   徽记是"居中叠上去"的，会正好压在画的正中央（用户要的是整幅画，不是画上加符号）。
        //   `sym` 字段仍然留着 —— 它是星语符号的数据载体，也是图挂掉时的降级方案。
        // ★ 2026-11-30：身份判据从"卡名"改成"整副牌是不是星语那副"（见 symForCard）——
        //   卡名是用户可编辑的显示字段，单张改名不能再凭空长出徽记。
        (!c.image && symSVG(symForCard(c, opts.deck))
          ? '<div class="fc-emblem" style="color:' + esc(palColor(c.color, '#6f7f9c')) + '">' +
            symSVG(symForCard(c, opts.deck)) + '</div>'
          : '') +
        (bandOn
          ? '<div class="fc-band" style="background:' + esc(palColor(c.color, '#6f7f9c')) + '"></div>'
          : '') +
        (artRaw
          ? '<div class="fc-art' + (hexArt ? ' is-hex' : '') + (bandOn ? ' has-band' : '') +
            '" style="color:' + esc(artColor) + '">' +
            (hexArt || ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
            'stroke-linecap="round" stroke-linejoin="round">' + artRaw + '</svg>')) + '</div>'
          : '') +
        '<div class="face-stack">' + faceInner + '</div>' +
        (opts.turnable ? '</div>' : '') +
        (edgeOn ? paperHTML(opts.deck && opts.deck.paper) : '') +
      '</div>';
  }

  /* art（内置符号语言的六爻/骨架）包成一段内联 <svg> —— 牌面和**牌组页缩略卡**共用。
     属性与 faceHTML 里那个完全一致（24×24、currentColor、1.8 描边）。
     ★ 2026-09-21：牌组页原先只认 symbolImg，于是 Aegis 那副的缩略卡中间是空的（用户截图报的）。 */
  function artSVG(card) {
    const a = cardArt(card);
    return a ? ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
                'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + a + '</svg>') : '';
  }

  // 牌盒、牌堆和选牌台共用：牌组自己的图优先，其次是内置模板，最后才画 ✦/▶。
  function thumbOwnImg(deck) { return deck?.backImage || null; }
  function backThumbHasImg(deck) { return !!thumbOwnImg(deck); }
  function thumbTemplate(deck) { return global.MoKa.data?.builtinBackSvg(deck?.backTemplate); }
  function backThumbHasTpl(deck) { return !thumbOwnImg(deck) && !!thumbTemplate(deck); }

  /* ---------- 内联 CSS 里 url('…') 的统一安全化（2026-10-15）----------
     为什么不能只 esc：url() 是**单引号**包裹的，而 esc 把 ' 变成 &#39; ——
     HTML 解析属性值时会把它**还原成裸单引号**，于是 url(' 提前闭合，
     后面的内容直接变成 CSS 声明（背景图被换成任意 url / 覆盖别的属性）。
     合法值（data:image/…;base64,… 与 blob:）里本来就不含单引号，
     所以把 ' 换成 %27 对任何正常牌背图都是**零影响**，只让恶意串失效。
     ★ 三处调用：backThumbStyle / pileBackHTML / backHTML —— 以后再加内联 url 也走这里。 */
  function cssUrl(v) { return esc(String(v == null ? '' : v).replace(/'/g, '%27')); }
  // 供两张桌子的网格根节点设置 CSS 变量；不是 HTML 属性，不能二次实体转义。
  function backThumbUrl(deck, src = thumbOwnImg(deck)) {
    return src ? "url('" + String(src).replace(/[\\'\r\n\f]/g, c => encodeURIComponent(c).replace(/'/g, '%27')) + "')" : '';
  }
  function backThumbStyle(deck) {
    const img = thumbOwnImg(deck);
    return img ? ("background-image:url('" + cssUrl(img) + "');background-size:cover;background-position:center") : '';
  }

  function thumbMark(active) { return active ? '▶' : '✦'; }
  function backThumbInner(deck, tplCls, markCls, active = false) {
    // ★ 有自己放的牌背图 → 只画图，不再往图上压一颗 ✦（和 backHTML 同一个规矩）
    if (thumbOwnImg(deck)) return '';
    const bsvg = thumbTemplate(deck);
    if (bsvg) return '<div class="' + (tplCls || 'dbb-tpl') + '">' + bsvg + '</div>';
    return '<span class="' + (markCls || 'dbb-mark') + '">' + thumbMark(active) + '</span>';
  }
  // 牌堆的图单独放在子元素上，不被外层背景覆盖。
  function pileBackHTML(deck, active) {
    const img = thumbOwnImg(deck);
    if (!img) return backThumbInner(deck, 'ps-tpl', 'ps-mark', active);
    return '<span class="ps-img" style="background-image:url(\'' +
      cssUrl(img) + '\')"></span>';
  }
  /* ============================================================
   * 牌堆栏 · 一摞牌（占卜桌 / 周易页共用；2026-10-20 重构）
   * ------------------------------------------------------------
   * 病根：两页**各拼一份一模一样的 HTML**（数字角标 / 牌背图 / 内置模板 / ✦▶ 兜底
   * 四件事各写一遍，历史上就漏过 .ps-tpl）；而且"一摞"的厚度是靠 .pile-stack
   * 的 ::before / ::after 画的 —— 伪元素没有 z-index，画在 .ps-img / .ps-tpl
   * （z-index:1）**底下**。于是带整幅插画牌背的英雄之旅 / Overflow 把它整块盖住，
   * 只剩牌面外 2px 的淡边，在浅色底上根本看不见 —— 四副牌里两副是平的、
   * 两副（深色纯底 + 模板）看起来才是一摞（用户 2026-10-20 截图报的就是这个）。
   *
   * 现在：一摞牌 = N 层真实子元素（.ps-layer，厚度）+ 一层牌面（.ps-face，牌背图 /
   * 模板 / ✦▶）+ 一颗剩余张数角标（.ps-left）。谁盖谁由 CSS 层叠说了算，
   * 不依赖牌背图是"整幅"还是"纯色"。
   *
   * 层数跟**剩下几张**走（pileDepth）：抽到只剩一张就该是薄薄一张，
   * 牌还满着才是一摞。
   * ★ 2026-11-06（P8 注释纠偏）：厚度与角标是**分工**，不是二选一 ——
   *   厚度 = 量感（0/1/2 三档，回答"这摞还很满吗"），角标 = 精确数（回答"还剩几张"）。
   *   两者同源于 left（P3 后同源于 pileRemainingCards），不会互相打架；
   *   但厚度只有三档，12 张和 64 张一样厚 —— 所以厚度不能被读成精确张数。
   *   （旧注释写"厚度本身就是信息，不用再另写一行数字"，与下面仍渲染 .ps-left 的事实矛盾。）
   *
   * ★★ 厚度层的颜色**跟着这副牌自己的牌背主色**（deck.backColor）走，而且**朝白里调**：
   *   一摞牌的侧边就是一层"纸"，原版第三、四副露出来的就是这道很淡的纸边。
   *   四副牌都垫同一条黑边的话，紫插画（英雄之旅）/ 浅紫插画（Overflow）下面
   *   突然一条黑边，一眼就出戏（用户 2026-10-20：「下面的不能也是黑色的」）。
   *   牌背设定页选图后本来就会 extractColor 把主色写回 backColor，所以这个值可信。
   *   → 内联 --ps-tint / --ps-shade（主色朝白调两档），CSS 只负责画。
   * ============================================================ */
  /* 颜色混白：k = 原色占多少（0~1）。给"一摞牌的纸边"用 —— 比牌背浅、比纯白带色。 */
  function mixWhite(hex, k) {
    const h = String(hex || '').replace('#', '');
    if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return '';
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const f = function (i) {
      const v = Math.round(parseInt(full.substr(i, 2), 16) * k + 255 * (1 - k));
      return ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2);
    };
    return '#' + f(0) + f(2) + f(4);
  }

  // 圆角跟着来源牌组走。只在各自的外壳上设值，让正背面、纸边和侧壁一起继承。
  function cardRadiusPx(deck) {
    return global.MoKa.data.cardRadiusOf(deck) + 'px';
  }
  function setCardRadius(el, deck) {
    el.style.setProperty('--card-r', cardRadiusPx(deck));
  }

  function pileDepth(left) {
    const n = Math.max(0, Math.floor(Number(left) || 0));
    if (n <= 1) return 0;      // 0 / 1 张：一张牌没有厚度
    if (n <= 11) return 1;     // 剩下不多：薄薄一层
    return 2;                  // 还满着：两层 —— 原版就是两层伪元素的量，再多就显笨
  }

  function pileLayerHTML(i) {
    return '<i class="ps-layer" style="--i:' + i + '" aria-hidden="true"></i>';
  }

  /* 只是那一摞（不含名字）。opts: { left, active } */
  function pileStackHTML(deck, opts) {
    opts = opts || {};
    const d = deck || {};
    const left = opts.left == null ? ((d.cards && d.cards.length) || 0) : opts.left;
    const depth = pileDepth(left);
    const active = !!opts.active;
    // 纸边色 = 这副牌牌背主色朝白调两档（没有 backColor 就交给 CSS 兜底）
    const tint = d.backColor ? mixWhite(d.backColor, .45) : '';
    const tintStyle = tint
      ? ' style="--ps-tint:' + esc(tint) + ';--ps-shade:' + esc(mixWhite(d.backColor, .34)) + '"'
      : '';
    let layers = '';
    // 远的先写、近的后写；再叠一层 z-index（--i 越大越靠下），桌面端 / WebView 都不会反
    for (let i = depth; i >= 1; i--) {
      layers += pileLayerHTML(i);
    }
    return '<div class="pile-stack' + (d.backEdge === false ? '' : ' is-edge') + '"' +
        ' data-depth="' + depth + '"' + tintStyle + '>' +
      layers +
      '<div class="ps-face">' +
        pileBackHTML(d, active) +
        (d.backEdge === false ? '' : paperHTML(d.paper, true)) +
      '</div>' +
      '<span class="ps-left" aria-hidden="true">' + left + '</span>' +
    '</div>';
  }

  function pileLabel(name, left, active) {
    return name + '，剩 ' + left + ' 张' + (active ? '，当前牌堆' : '') + '，长按展开牌扇';
  }

  /* 一整项：那一摞 + 名字（名字带 title；触摸端看全名走顶栏，P5-B）。
     opts: { left, active, name, id } —— 两页现在都只调它。
     ★ 2026-11-06（P11）：补语义 —— role=button + aria-label（名字 + 剩余张数 +
       是否当前堆）+ aria-current；角标 aria-hidden（数字已经在 label 里，别读两遍）。
       不加 tabindex：触摸端 TalkBack 用"探索 + 双击"激活（会派发 click），
       没有键盘激活逻辑时给 tabindex 反而制造"能聚焦但按不动"的坑。 */
  function pileItemHTML(deck, opts) {
    opts = opts || {};
    const d = deck || {};
    const left = opts.left == null ? ((d.cards && d.cards.length) || 0) : opts.left;
    const name = opts.name == null ? (d.name || '') : opts.name;
    const id = opts.id == null ? (d.id || '') : opts.id;
    const label = esc(pileLabel(name, left, opts.active));
    return '<div class="pile-item' + (opts.active ? ' is-active' : '') + (left === 0 ? ' pile-item-empty' : '') +
        '" data-id="' + esc(id) + '" role="button" tabindex="0" aria-label="' + label + '"' +
        (opts.active ? ' aria-current="true"' : '') + '>' +
      pileStackHTML(d, { left: left, active: opts.active }) +
      '<div class="pile-item-name" title="' + esc(name) + '">' + esc(name) + '</div>' +
    '</div>';
  }

  // 只同步局内变化。牌背、纸边和名字由牌组数据变更时的完整渲染负责。
  function updatePileItem(item, name, left, active) {
    const stack = item.firstElementChild;
    if (!stack?.classList.contains('pile-stack') || !item.lastElementChild.classList.contains('pile-item-name')) return false;
    const badge = stack.lastElementChild;
    const face = badge?.previousElementSibling;
    const back = face?.firstElementChild;
    if (!badge?.classList.contains('ps-left') || !face?.classList.contains('ps-face') ||
        !back?.matches('.ps-img, .ps-tpl, .ps-mark')) return false;

    const depth = pileDepth(left);
    const oldDepth = stack.childElementCount - 2;
    if (oldDepth > 2 || stack.dataset.depth !== String(oldDepth)) return false;
    for (let i = 0; i < oldDepth; i++) {
      if (!stack.children[i].classList.contains('ps-layer')) return false;
    }
    // 增减最远层，保留近层以及整张牌背。
    for (let i = oldDepth; i > depth; i--) stack.firstElementChild.remove();
    for (let i = oldDepth + 1; i <= depth; i++) stack.insertAdjacentHTML('afterbegin', pileLayerHTML(i));
    if (depth !== oldDepth) stack.dataset.depth = depth;
    if (badge.textContent !== String(left)) badge.textContent = left;
    item.classList.toggle('pile-item-empty', left === 0);
    item.classList.toggle('is-active', active);
    if (back.classList.contains('ps-mark') && back.textContent !== thumbMark(active)) back.textContent = thumbMark(active);
    item.setAttribute('aria-label', pileLabel(name, left, active));
    if (!active) item.removeAttribute('aria-current');
    else if (item.getAttribute('aria-current') !== 'true') item.setAttribute('aria-current', 'true');
    return true;
  }

  // 原色由材质决定。预览、牌面和翻牌时的侧壁都从这里取色。
  function edgeColor(p) {
    if (p.mode === 'custom') return p.color;
    if (p.mode === 'auto' && p.sample) return p.sample.color;
    return { classic:'#c9bfb0', game:'#b4a481', crystal:'#ededeb' }[p.finish];
  }
  function paperHTML(value, small) {
    const p = global.MoKa.data.normalizePaper(value);
    const color = edgeColor(p);
    const style = '--thickness:' + p.depth / 100 + ';--gloss:' + p.gloss / 100 + ';--stock:' + color;
    return '<i aria-hidden="true" class="paper-rim rim-' + p.finish +
      (small ? ' rim-mini' : '') + '" style="' + style + '"></i>';
  }

  // 设置页和两张桌共用局部更新，不动图片、翻面状态和手势。
  function updateEdge(el, enabled, paper) {
    if (!el) return;
    el.classList.toggle('is-edge', enabled);
    const rim = el.querySelector('.paper-rim');
    if (rim) rim.remove();
    if (enabled) el.insertAdjacentHTML('beforeend', paperHTML(paper));
  }

  // 翻牌轴上另有实体侧壁。仅在桌上创建，避免缩略牌也承担 3D 合成开销。
  function setCardDepth(el, deck) {
    const inner = el.querySelector('.tcard-inner');
    if (!inner) return;
    const active = deck.backEdge !== false || deck.faceEdge !== false;
    inner.classList.toggle('has-depth', active);
    if (!active) {
      delete inner.dataset.finish;
      inner.style.removeProperty('--stock');
      inner.style.removeProperty('--thickness');
      return;
    }
    const p = global.MoKa.data.normalizePaper(deck.paper);
    inner.dataset.finish = p.finish;
    inner.style.setProperty('--thickness', p.depth / 100);
    inner.style.setProperty('--stock', edgeColor(p));
  }

  // 光照跟着屏幕方向。只保留最新手势坐标，每个显示帧最多更新一次。
  // 牌位仍直接跟手，只有倾角和高光做按时间计算的低通滤波。
  const lightStates = new WeakMap();
  const reduceMotion = global.matchMedia?.('(prefers-reduced-motion: reduce)');
  function tiltLight(el, x, y, side) {
    if (reduceMotion?.matches || !global.requestAnimationFrame) return;
    let s = lightStates.get(el);
    if (!s) {
      // 桌上只动可见面的反光层，避免整张牌、图文和背面继承逐帧变化的变量。
      const rim = side ? el.querySelector(side + ' .paper-rim') : el;
      if (!rim) return;
      s = { rim, inner: side && el.querySelector('.tcard-inner'), x:0, y:0, frame:null };
      lightStates.set(el, s);
    }
    // 位移以牌宽/牌高为单位。长距离缓慢趋向最大倾角，不在一张牌宽处截断。
    const length = Math.hypot(1, x, y);
    s.tx = x / length;
    s.ty = y / length;
    if (s.frame !== null) return;
    s.time = performance.now();
    s.frame = global.requestAnimationFrame(step);

    function step(now) {
      s.frame = null;
      if (!s.rim.isConnected || reduceMotion?.matches) { resetLight(el); return; }
      const ease = 1 - Math.exp(-Math.max(1, now - s.time) / 32);
      s.time = now;
      s.x += (s.tx - s.x) * ease;
      s.y += (s.ty - s.y) * ease;
      if (Math.hypot(s.tx - s.x, s.ty - s.y) > .0008) {
        s.frame = global.requestAnimationFrame(step);
      } else {
        s.x = s.tx; s.y = s.ty;
      }
      const r = Math.hypot(s.x, s.y);
      const power = r / Math.hypot(.26, r);
      // 反光层自身抵消长按转角，横纵位移始终使用屏幕方向。
      const u = -24 * s.x - 7 * s.y, v = -12 * s.y;
      s.rim.style.setProperty('--glint', 'translate3d(' + u.toFixed(3) + '%,' + v.toFixed(3) + '%,0)');
      s.rim.style.setProperty('--light-power', power.toFixed(4));
      if (s.inner) {
        // 只有确实产生了倾角才交给 3D 法线裁背；按下等待下一次轻点时仍按整面显示。
        s.inner.classList.toggle('has-drag-tilt',r >= .0001);
        s.inner.style.rotate = r < .0001 ? 'none' :
          (-s.y).toFixed(4) + ' ' + s.x.toFixed(4) + ' 0 ' + (r * 13).toFixed(3) + 'deg';
      } else {
        el.style.setProperty('--tilt', s.x.toFixed(4));
      }
    }
  }
  function resetLight(el) {
    const s = lightStates.get(el);
    if (!s) return;
    lightStates.delete(el);
    if (s.frame !== null) global.cancelAnimationFrame(s.frame);
    if (s.inner) {
      s.inner.classList.remove('has-drag-tilt');
      s.inner.style.removeProperty('rotate');
    } else el.style.removeProperty('--tilt');
    s.rim.style.removeProperty('--glint');
    s.rim.style.removeProperty('--light-power');
  }
  function dragLight(tc, dx, dy, slop) {
    if (!tc.paper || (tc.flipped ? tc.faceEdge : tc.backEdge) === false) return;
    // 扣掉点击容差，刚越过判定线时从零起亮。缩放画布时容差与拖动同单位。
    const gain = slop ? 1 - slop / Math.max(slop, Math.hypot(dx, dy)) : 1;
    tiltLight(tc.el, gain * dx / tc.w, gain * dy / tc.h, tc.flipped ? '.tcard-face' : '.tcard-back');
  }

  // 每张牌只允许当前这一段翻面交接状态。切场、快速折返都可能先终止旧动画。
  const flips = new WeakMap();

  // 长按时翻面可能还剩最后几帧。等 Y 轴交接完再转 Z 轴，避免动画覆盖转向。
  function turnCard(el, turned) {
    const body = el.querySelector('.tcard-inner') || el;
    begin();

    function begin() {
      if (!el.isConnected) return;
      const flip = flips.get(el);
      if (flip) {
        const next = () => global.requestAnimationFrame(begin);
        flip.finished.then(next, next);
        return;
      }
      el.classList.toggle('is-turned', turned);
      if (reduceMotion?.matches || !body.getAnimations || !el.querySelector('.tcard-face .paper-rim')) return;
      el.classList.add('is-turning');
      const turn = body.getAnimations().find(a => a.transitionProperty === 'transform');
      const done = () => {
        // 极快地再按一次时，前一段被取消，清理交给新的转向。
        if (el.classList.contains('is-turned') === turned) el.classList.remove('is-turning');
      };
      if (turn) turn.finished.then(done, done);
      else done();
    }
  }

  // 同一段翻牌可以随时折返；刷新材质、恢复牌桌时不重播。
  function flipCard(el, faceUp = true) {
    const cls = el.classList;
    if (cls.contains('flipped') === faceUp) return;
    const inner = el.querySelector('.tcard-inner');
    const active = flips.get(el);
    cls.toggle('flipped', faceUp);
    if (!inner?.getAnimations) {
      // 旧 WebView 继续使用基础 CSS 过渡，按实际 Y 轴角度裁背。
      cls.add('flip-native');
      return;
    }
    if (reduceMotion?.matches) {
      flips.delete(el);
      cls.remove('is-flipping', 'flip-from-face');
      return;
    }
    if (active && (active.playState === 'running' || active.playState === 'paused')) {
      // 保持起始方向不变，原地反播同一组动画，不先改变 animation-direction 再逐条跳帧。
      for (const a of el.getAnimations({subtree:true})) {
        if (/^card(Turn|Lift|Footprint|ReflectionBack|ReflectionFace)$/.test(a.animationName)) a.reverse();
      }
      return;
    }
    cls.toggle('flip-from-face', !faceUp);
    cls.add('is-flipping');
    const flip = inner.getAnimations().find(a => a.animationName === 'cardTurn');
    if (!flip) {
      cls.remove('is-flipping', 'flip-from-face');
      return;
    }
    flips.set(el, flip);
    const done = () => {
      if (flips.get(el) !== flip) return;
      flips.delete(el);
      cls.remove('is-flipping', 'flip-from-face');
    };
    flip.finished.then(done, done);
  }

  function backHTML(deckName, back) {
    back = back || {};
    const color = back.color || '#2f6fed';
    const image = back.image || null;
    const DD = global.MoKa && global.MoKa.data;
    const bsvg = DD && DD.builtinBackSvg(back.template);
    let inner = '';
    if (image) {
      /* ★★ 2026-10-15 修（安全问题）：**这里原来漏了转义** ——
         同一个函数里 deckName / color / template 都转了，只有 image 没转。
         而 back.image 来自 deck.backImage，导入路径是"原样收下"
         （io.js 的纯文本 JSON 分支 → data.js 的 importDeck），
         于是串里带一个双引号就能闭合 style="…" 属性、把 <img onerror> 注入进来，
         每次渲染这张牌背都会执行（存储型：重启还在，只认删牌组才好）。
         现在统一走 cssUrl（= 转义 + 单引号转 %27），HTML 属性和 CSS url() 两层都闭合不出去。 */
      inner = '<div class="cb-img" style="background-image:url(\'' + cssUrl(image) + '\');background-size:cover;background-position:center"></div>';
    } else if (bsvg) {
      // ★ 内置牌背统一走注册表（decks/<key>/back.svg），只有图，不叠 ✦ 和牌名
      inner = '<div class="cb-tpl">' + bsvg + '</div>';
    } else {
      inner = '<div class="cb-logo">✦</div>' +
        '<div class="cb-name">' + esc(deckName || '猫卡') + '</div>';
    }
    const tpl = bsvg ? ' is-tpl-' + esc(back.template) : '';
    // 纸边：每副牌组自己的设定（deck.backEdge），默认开；关了就不加这个类
    const edge = (back.edge === false) ? '' : ' is-edge';
    return '' +
      '<div class="tcard-side tcard-back' + tpl + edge + '" style="--bk:' + esc(color) + '">' +
        inner + (edge ? paperHTML(back.paper) : '') +
      '</div>';
  }


  /* 2026-09-20：下架过一整张符号表（那 24 条 path 不再进包）。 */

  /* 取"图形本体"：只认星语那 12 个的 SYM_PATH。
     ★ 只认 id，**不关心后缀**：老数据里可能是 .svg 也可能是 .png
       （别的版本一度把它们渲染成 PNG 图片），统一按 id 找表。 */
  function symInner(id) {
    const DD = global.MoKa && global.MoKa.data;
    return (id && DD && DD.builtinSym(id)) || null;
  }
  /* ---------- 内置「符号语言」（Aegis 那副，2026-09-20 晚）---------
     ★ 和符号（星语/Psyche）同一套机制：内联 SVG、不落图片文件、颜色走 currentColor。
     ★ 区别：符号是"图形的身份"（认名字），art 是**牌组自带的整段牌面符号**
       （8 种层级外框 + 15 副骨架 + 变量，见 设计-界面/38-Aegis符号语言-v2.md）。
     认法最简单：卡上带 art 就画，没带就不画 —— 不需要身份表，也不会误伤用户自己的卡。 */
  /* ★ 2026-09-23：从"必须以 < 开头"（等于只认单标签）放宽成**白名单片段**。
     为什么：易经牌组每张的 art 是 6~12 条 `<line>`（一幅卦画本来就是好几段），
     旧判据看到 `<line …/><line …/>` 一样以 < 开头、也能过，但那个写法本身是"任何以 < 开头的
     字符串都放行"，反倒把 <img>/<iframe>/on…= 也放进来了。现在**换成显式白名单**：
     ① 首尾都是标签（不许夹纯文本）；② 只认下面这些画图标签；③ 出现 <script/<img/<iframe/<svg
     或任何 on…= 事件属性，一律不画。 */
  /* ★★ 2026-10-02 修「64 卦符号没有颜色」：
     卡片上的 color 从第一天起就是 **PALETTE 的下标（数字）**（易经按上卦取 0~7、Aegis 8、
     Psyche/星语 0~3…），但渲染时被当成 CSS 颜色直接写进 style —— `.fc-art` 更是写死 #343a45。
     于是「color:3」这种无效值一直不生效、卦画全成了同一个深灰，数据里的颜色等于白存。
     这里统一解析：数字 → PALETTE[n]，'#xxx' → 原样，其余 → fallback。 */
  var _palCache = null;
  function palColor(v, fallback) {
    const fb = fallback || '#6f7f9c';
    if (v === null || v === undefined || v === '') return fb;
    if (typeof v === 'string' && v.charAt(0) === '#') return v;
    const n = parseInt(v, 10);
    if (isNaN(n)) return fb;
    if (!_palCache) {
      const DD = (typeof global !== 'undefined' && global.MoKa && global.MoKa.data) ? global.MoKa.data : null;
      if (DD && DD.pickPalette) _palCache = DD.pickPalette();
    }
    const p = _palCache;
    if (p && n >= 0 && n < p.length) return p[n];
    return fb;
  }

  var ART_TAGS = ['path', 'circle', 'rect', 'line', 'g', 'polyline', 'polygon', 'ellipse'];
  function cardArt(card) {
    const a = card && card.art;
    if (typeof a !== 'string') return null;
    const s = a.trim();
    if (s.charAt(0) !== '<' || s.charAt(s.length - 1) !== '>') return null;
    if (/<(script|img|iframe|svg|use|foreignObject)\b/i.test(s) || /\son[a-z]+\s*=/i.test(s)) return null;
    // 每个标签名都得在白名单里
    const tags = s.match(/<\/?([A-Za-z][A-Za-z0-9]*)/g) || [];
    if (!tags.length) return null;
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i].replace(/[<\/]/g, '').toLowerCase();
      if (ART_TAGS.indexOf(t) < 0) return null;
    }
    return s;
  }

  /* ============================================================
   * 六爻「枯笔丰富版」（2026-12-25 用户定）
   * ------------------------------------------------------------
   * 用户选了枯笔，并要求笔画更丰富（不是更方正）。这一块仍是模板，
   * 不是逐张画：
   *   ① 只吃 art 里 6 行水平 <line>（6 条阳爻 / 阴爻拆两段，最多 12 条）；
   *   ② 一行一爻用 Ma Shan Zheng 的「一」字轮廓，按种子做行高 / 上下微差；
   *   ③ 主墨层 + 外沿深墨层各拿一条拉丝飞白蒙版，再叠水彩 / 拉丝 / 颗粒；
   *   ④ 位移滤镜收尾毛边，不用糖果高光、不用黑色暗部。
   * 配色取 PALETTE 20~27 的八宫主色；亮/暗只认下面 8 个 Tailwind 官方
   * 400/600 阶。用户自己改过色或复制出去的牌会走同色相提亮/压暗的兜底。
   * 图形是内联 SVG，外层只管 70% 尺寸。
   * ============================================================ */
  var HEX_ART_SEQ = 0;
  var HEX_TONES = {
    '#ef4444': ['#f87171', '#dc2626'],   // 乾 · Tailwind red
    '#f97316': ['#fb923c', '#ea580c'],   // 兑 · orange
    '#f59e0b': ['#fbbf24', '#d97706'],   // 离 · amber
    '#22c55e': ['#4ade80', '#16a34a'],   // 震 · green
    '#14b8a6': ['#2dd4bf', '#0d9488'],   // 巽 · teal
    '#3b82f6': ['#60a5fa', '#2563eb'],   // 坎 · blue
    '#6366f1': ['#818cf8', '#4f46e5'],   // 艮 · indigo
    '#a855f7': ['#c084fc', '#9333ea']    // 坤 · purple
  };
  function hexCssColor(v) {
    var s = String(v || '').trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-f]{6}$/.test(s) ? s : '';
  }
  function hexDark(hex, k) {
    var b = hexCssColor(hex);
    if (!b) return '#333333';
    var n = parseInt(b.slice(1), 16);
    function part(shift) {
      var s = Math.round(((n >> shift) & 255) * k).toString(16);
      return s.length < 2 ? '0' + s : s;
    }
    return '#' + part(16) + part(8) + part(0);
  }
  function hexTones(hex) {
    var b = hexCssColor(hex) || '#343a45';
    if (HEX_TONES[b]) return HEX_TONES[b];
    return [mixWhite(b, .72) || b, hexDark(b, .78)];
  }
  /* 从 art 里还原 6 个爻位；只要有一笔不是“水平 line”、不是 6 行、
   * 或者某行超过两段，就整张不认（交回老的 24×24 原样渲染）。 */
  function hexRows(art) {
    if (typeof art !== 'string') return null;
    var s = art.trim();
    if (!s || !/^(?:\s*<line\b[^>]*\/>\s*)+$/.test(s)) return null;
    var re = /<line\b([^>]*?)\/>/g, m, rows = {}, n = 0;
    while ((m = re.exec(s))) {
      var attrs = {}, ar = /([a-zA-Z][a-zA-Z0-9]*)\s*=\s*"([^"]*)"/g, am;
      while ((am = ar.exec(m[1]))) attrs[am[1]] = am[2];
      var x1 = parseFloat(attrs.x1), y1 = parseFloat(attrs.y1);
      var x2 = parseFloat(attrs.x2), y2 = parseFloat(attrs.y2);
      if (!isFinite(x1) || !isFinite(y1) || !isFinite(x2) || !isFinite(y2)) return null;
      if (Math.abs(y1 - y2) > 0.001 || x2 <= x1) return null;
      var key = y1.toFixed(2);
      (rows[key] = rows[key] || []).push({ x1: x1, x2: x2, y: y1 });
      n++;
    }
    var keys = Object.keys(rows);
    if (keys.length !== 6 || n < 6 || n > 12) return null;
    var out = [];
    for (var i = 0; i < keys.length; i++) {
      var segs = rows[keys[i]].sort(function (a, b) { return a.x1 - b.x1; });
      if (segs.length > 2) return null;
      if (segs.length === 2 && !(segs[0].x2 < segs[1].x1)) return null;
      out.push({ y: segs[0].y, segs: segs });
    }
    return out;
  }
  /* ★ 2026-12-25 六爻「枯笔丰富版」：
     笔形取自项目自带 Ma Shan Zheng 的「一」字轮廓（归一化到 0..1，矢量内联），
     每张牌从 art 的六行还原爻位，再用 art 的哈希当确定性种子逐张生成，不是逐张手画。
     一道墨层 + 一道外沿深墨层，各拿一条不同的拉丝飞白蒙版；再叠水彩 / 拉丝 / 颗粒，
     最后加一点位移毛边。行高、飞白取哪一段都由种子决定，重渲染不会变。 */
  var HEX_BRUSH_GLYPH = 'M0.81 0.05Q0.83 0 0.84 0Q0.85 -0 0.89 0.04Q0.93 0.07 0.94 0.1Q0.96 0.13 0.98 0.22Q0.99 0.28 0.99 0.33Q1 0.37 1 0.49Q1 0.71 0.99 0.79Q0.97 0.88 0.93 0.85Q0.9 0.83 0.9 0.82Q0.9 0.8 0.83 0.74Q0.76 0.67 0.67 0.67Q0.58 0.67 0.43 0.71Q0.28 0.75 0.26 0.78Q0.14 0.93 0.14 0.98Q0.13 1 0.11 1Q0.09 1 0.08 0.97Q0.06 0.92 0.03 0.78Q0 0.65 0 0.61Q-0 0.59 0.01 0.52Q0.03 0.45 0.03 0.44Q0.09 0.36 0.14 0.32Q0.18 0.28 0.3 0.23Q0.39 0.19 0.43 0.17Q0.48 0.15 0.58 0.12Q0.68 0.1 0.73 0.1Q0.79 0.1 0.81 0.05Z';
  var HEX_BRUSH_OFFSETS = [320, 336, 352, 368, 384, 400, 416];
  function hexHash(s) {
    var h = 2166136261 >>> 0;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
    return h >>> 0;
  }
  function hexRand(seed, n) {
    var x = (seed + Math.imul(n + 1, 0x9e3779b1)) >>> 0;
    x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
    x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }
  function hexBrushUses(rows, gid, rowH, rowY, hMul, yShift) {
    var out = '';
    rows.forEach(function (row, ri) {
      var h = rowH[ri] * hMul;
      var y = rowY[ri] + yShift - h / 2;
      row.segs.forEach(function (l, si) {
        var w = l.x2 - l.x1;
        var flip = ((ri + si) % 2 === 1);
        var tx = flip ? (l.x1 + w) : l.x1;
        var sx = flip ? -w : w;
        out += '<use href="#' + gid + '" transform="translate(' + tx.toFixed(2) + ' ' + y.toFixed(3) +
          ') scale(' + sx.toFixed(2) + ' ' + h.toFixed(3) + ')"/>';
      });
    });
    return out;
  }
  function hexDryBrushSVG(art, color) {
    var rows = hexRows(art);
    if (!rows) return null;
    var base = hexCssColor(color) || '#343a45';
    var tone = hexTones(base), light = tone[0], shade = tone[1];
    var seq = ++HEX_ART_SEQ;
    var seed = hexHash(art);
    var gid = 'hbg' + seq, fid = 'hbf' + seq, mid = 'hbs' + seq, uid = 'hbu' + seq;
    var cid = 'hbc' + seq, rid = 'hbr' + seq, lid = 'hbl' + seq;
    var maid = 'hba' + seq, mbid = 'hbb' + seq;
    var wid = 'hbw' + seq, tid = 'hbt' + seq, nid = 'hbn' + seq;
    var rowH = [], rowY = [];
    rows.forEach(function (row, ri) {
      rowH.push(1.9 * (0.92 + 0.16 * hexRand(seed, ri * 5 + 1)));
      rowY.push(row.y + (hexRand(seed, ri * 3 + 2) - 0.5) * 0.04);
    });
    var mainUses = hexBrushUses(rows, gid, rowH, rowY, 1, 0);
    var underUses = hexBrushUses(rows, gid, rowH, rowY, 1.08, 0.02);
    var yA = HEX_BRUSH_OFFSETS[seed % HEX_BRUSH_OFFSETS.length];
    var yB = HEX_BRUSH_OFFSETS[Math.floor(seed / 7) % HEX_BRUSH_OFFSETS.length];
    var defs = '<defs>' +
      '<path id="' + gid + '" d="' + HEX_BRUSH_GLYPH + '"/>' +
      '<linearGradient id="' + fid + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="' + light + '"/><stop offset=".42" stop-color="' + base + '"/>' +
        '<stop offset="1" stop-color="' + shade + '"/></linearGradient>' +
      '<g id="' + mid + '">' + mainUses + '</g>' +
      '<g id="' + uid + '">' + underUses + '</g>' +
      '<clipPath id="' + cid + '"><use href="#' + mid + '"/></clipPath>' +
      '<pattern id="' + wid + '" width="24" height="24" patternUnits="userSpaceOnUse">' +
        '<image href="assets/tex/watercolor.png" x="-84" y="-132" width="192" height="288" preserveAspectRatio="none"/>' +
      '</pattern>' +
      '<pattern id="' + tid + '" width="24" height="24" patternUnits="userSpaceOnUse">' +
        '<image href="assets/tex/brushed.png" x="-224" y="-352" width="64" height="64" preserveAspectRatio="none"/>' +
      '</pattern>' +
      '<pattern id="' + nid + '" width="24" height="24" patternUnits="userSpaceOnUse">' +
        '<image href="assets/tex/grain.png" x="-84" y="-132" width="192" height="288" preserveAspectRatio="none"/>' +
      '</pattern>' +
      '<filter id="' + rid + '" filterUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">' +
        '<feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="' + (seed % 97) + '"/>' +
        '<feDisplacementMap in="SourceGraphic" scale=".34"/>' +
      '</filter>' +
      '<filter id="' + lid + '" filterUnits="userSpaceOnUse" x="0" y="0" width="24" height="24" color-interpolation-filters="sRGB">' +
        '<feComponentTransfer><feFuncR type="linear" slope=".8" intercept=".2"/><feFuncG type="linear" slope=".8" intercept=".2"/><feFuncB type="linear" slope=".8" intercept=".2"/></feComponentTransfer>' +
      '</filter>' +
      '<mask id="' + mbid + '" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">' +
        '<g filter="url(#' + lid + ')"><svg x="0" y="0" width="24" height="24" viewBox="192 ' + yB + ' 64 64" preserveAspectRatio="none">' +
          '<image href="assets/tex/brushed.png" x="0" y="0" width="512" height="768" preserveAspectRatio="none"/></svg></g>' +
      '</mask>' +
      '<mask id="' + maid + '" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">' +
        '<g filter="url(#' + lid + ')"><svg x="0" y="0" width="24" height="24" viewBox="224 ' + yA + ' 64 64" preserveAspectRatio="none">' +
          '<image href="assets/tex/brushed.png" x="0" y="0" width="512" height="768" preserveAspectRatio="none"/></svg></g>' +
      '</mask>' +
    '</defs>';
    var under = '<g mask="url(#' + mbid + ')" opacity=".36"><use href="#' + uid + '" fill="' + shade + '"/></g>';
    var main = '<g mask="url(#' + maid + ')">' +
      '<use href="#' + mid + '" fill="url(#' + fid + ')"/>' +
      '<g clip-path="url(#' + cid + ')" style="mix-blend-mode:overlay" opacity=".68"><rect width="24" height="24" fill="url(#' + wid + ')"/></g>' +
      '<g clip-path="url(#' + cid + ')" style="mix-blend-mode:overlay" opacity=".28"><rect width="24" height="24" fill="url(#' + tid + ')"/></g>' +
      '<g clip-path="url(#' + cid + ')" style="mix-blend-mode:overlay" opacity=".32"><rect width="24" height="24" fill="url(#' + nid + ')"/></g>' +
      '<use href="#' + mid + '" fill="none" stroke="' + shade + '" stroke-opacity=".22" stroke-width=".09"/>' +
    '</g>';
    return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" data-hex="brush">' + defs +
      '<g filter="url(#' + rid + ')">' + under + main + '</g></svg>';
  }

  /* 层级条（Aegis 那副）：卡上带 band 就画一条全宽色条（底色＝层级色、字自动反色）。
     ★ 判定只看"卡上有没有 band"，不绑牌组 —— 用户自己的牌以后想贴也能贴。 */
  /* ★★ 2026-09-27：**位置这件事只能有一份算法**。
     踩的坑（用户报的）：带 `band`（层级条）的卡，画牌面时名字要从 14% 下压到 26% 躲开那条；
     可编辑页的 paintBlock 是另写的一份，用的是原始 nameVy=14 ——
     于是"在编辑页换个样式，名字直接上移、上移到默认位置"（A字牌组 78 张全带层级条，一换就中）。
     现在 effNameVy / wrapPosStyle 都由这里出，两处共用。 */
  function effNameVy(card, st) {
    const s0 = st || ((D0() && D0().withCardStyle) ? D0().withCardStyle(card) : card) || {};
    const vy = s0.nameVy == null ? 14 : s0.nameVy;
    return bandText(card) ? Math.max(vy, 26) : vy;   // 条加粗后跟着下移
  }
  function D0() { return (typeof global !== 'undefined' && global.MoKa && global.MoKa.data) ? global.MoKa.data : null; }
  /* 贴边（wrap）时不能用"以中线对齐"的定位：两行会顶出牌面被裁 —— 名字贴上边、关键词贴下边。
     ⚠ pin=false（手动适配）时不贴边：用户自己设的 vy 说了算。 */
  function wrapPosStyle(kind, vy, wrap, pin) {
    if (wrap === true && pin !== false) {
      return (kind === 'name') ? { top: '4%', bottom: 'auto', transform: 'none' }
                               : { top: 'auto', bottom: '4%', transform: 'none' };
    }
    const y = clampNum(vy, 50);
    // 极端位置、大字号也要保留整行。百分比相对字块本身，牌高按 1.5 倍牌宽计算。
    const transform = 'translateY(clamp(var(--card-w, 90px) * ' + (-y * .015 + .025).toFixed(4) +
      ', -50%, var(--card-w, 90px) * ' + ((100 - y) * .015 - .025).toFixed(4) + ' - 100%))';
    return { top: y + '%', bottom: 'auto', transform };
  }
  function clampNum(v, fb) { v = parseFloat(v); return isNaN(v) ? fb : Math.max(0, Math.min(100, v)); }

  function bandText(card) {
    const b = card && card.band;
    return (typeof b === 'string' && b.trim()) ? b.trim() : null;
  }

  function symId(src) {
    // ★ 允许连字符/下划线：Psyche 那套 id 是 libido-invest / high-n 这种（2026-09-20）
    const m = /([a-z0-9_-]+)(?:\.(?:svg|png))?$/i.exec(String(src || '').trim());
    return m ? m[1].toLowerCase() : null;
  }
  function symSVG(src) {
    const id = symId(src);
    const inner = symInner(id);
    if (!inner) return '';
    const w = '1.8';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + w + '" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  }

  /* ---------- Toast ---------- */
  let _toastTimer = null;
  function toast(msg, ms) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    /* 占卜桌和周易都有底部牌堆；由当前场景决定，切页后不沿用上一条的位置。 */
    const pile = document.querySelector && document.querySelector('.scene.is-active .pile-strip-wrap');
    el.classList.toggle('is-raised', !!pile);
    el.classList.remove('is-hidden');
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function () { el.classList.add('is-hidden'); }, ms || 1800);
  }

  /* ★ 这张卡到底该画哪个符号 —— 渲染层的唯一入口。
     ★★ 2026-11-30：判据从"卡名"改成"整副牌"：
       · 只有**星语那副**（含克隆/导入后 ≥80% 卡名命中的那副）才画徽记；
       · 用户自建 / 导入的牌组，哪怕某张卡改名成「种子」，也不画。
     起因：用户把自建牌组里的「种」改名「种子」，重启后 migrateSymbolImgs 按名字
     补上 seed.svg，牌面正中长出一枚粉色徽记（截图）。卡名不该是身份主键。
     为什么还要看 symbolImg：星语副里用户新加的卡没有图 → 没身份，不画；
     老装机的星语副用 repairBuiltinSymbols 补图。 */
  function symForCard(card, deck) {
    const DD = global.MoKa && global.MoKa.data;
    if (!DD || !DD.isStarDeck || !DD.isStarDeck(deck)) return null;   // 不是星语那副 → 不画
    const src = card && card.symbolImg;
    const id = symId(src);
    if (!id || !DD.builtinSym(id)) return null;   // 没有图 / 认不出的图 → 不画
    return src;
  }

  /* ---------- 通用遮罩容器 ---------- */
  const root = () => document.getElementById('overlay-root');
  function clearOverlay() { root().innerHTML = ''; }

  /* ---------- 确认框 ---------- */
  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML =
        '<div class="dialog">' +
          (opts.icon ? '<div class="dialog-icon">' + esc(opts.icon) + '</div>' : '') +
          '<div class="dialog-title">' + esc(opts.title || '确认') + '</div>' +
          (opts.sub ? '<div class="dialog-sub">' + esc(opts.sub) + '</div>' : '') +
          '<button type="button" class="btn btn-primary btn-ok">' + esc(opts.okText || '确定') + '</button>' +
          (opts.cancelText !== false ? '<button type="button" class="btn btn-ghost btn-cancel">' + esc(opts.cancelText || '取消') + '</button>' : '') +
        '</div>';
      mask.querySelector('.btn-ok').addEventListener('click', function () {
        mask.remove(); resolve(true);
      });
      const cancel = mask.querySelector('.btn-cancel');
      if (cancel) cancel.addEventListener('click', function () { mask.remove(); resolve(false); });
      mask.addEventListener('click', function (e) {
        if (e.target !== mask) return;
        mask.remove();
        // 草稿恢复：「返回」/ 点击空白不是明确选择「不要了」。其它弹窗沿用 false。
        resolve(opts.distinguishDismiss ? null : false);
      });
      root().appendChild(mask);
    });
  }

  /* ---------- 文本输入弹窗 ---------- */
  function promptDialog(opts) {
    return new Promise(function (resolve) {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML =
        '<div class="dialog">' +
          '<div class="dialog-title">' + esc(opts.title || '输入') + '</div>' +
          '<div class="field" style="margin:14px 0 16px">' +
            '<input class="input" type="text" maxlength="' + (opts.maxlength || 30) + '" value="' + esc(opts.value || '') + '" placeholder="' + esc(opts.placeholder || '') + '">' +
          '</div>' +
          (opts.extraText
            /* ★ 2026-12-03：可选的并列动作（如「新建牌组」旁边放「导入」）。
               两者同一行等宽，取消仍是下面一行纯文字 —— 不给三个实心块互相打架。 */
            ? '<div class="dialog-row">' +
                '<button type="button" class="btn btn-primary btn-ok">' + esc(opts.okText || '确定') + '</button>' +
                '<button type="button" class="btn btn-extra">' + esc(opts.extraText) + '</button>' +
              '</div>'
            : '<button type="button" class="btn btn-primary btn-ok">' + esc(opts.okText || '确定') + '</button>') +
          '<button type="button" class="btn btn-ghost btn-cancel">取消</button>' +
        '</div>';
      const input = mask.querySelector('.input');
      function submit() { mask.remove(); resolve(input.value.trim()); }
      mask.querySelector('.btn-ok').addEventListener('click', submit);
      const extraBtn = mask.querySelector('.btn-extra');
      if (extraBtn) extraBtn.addEventListener('click', function () {
        mask.remove();
        resolve(opts.extraValue != null ? opts.extraValue : '\u0000extra');
      });
      mask.querySelector('.btn-cancel').addEventListener('click', function () { mask.remove(); resolve(null); });
      mask.addEventListener('click', function (e) { if (e.target === mask) { mask.remove(); resolve(null); } });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit(); });
      root().appendChild(mask);
      setTimeout(function () { input.focus(); }, 60);
    });
  }

  // 本地 file:// 画布不能可靠读回 APK 内的 JPEG；随包图使用离线边缘取样值。
  // 用户裁剪图只在换图/第一次选跟随时读取一次，提取外圈主色。
  function samplePaper(back, done) {
    const fallback = { color: /^#[0-9a-f]{6}$/i.test(back.color) ? back.color : '#ebdfca' };
    if (!back.image) {
      const presets = {
        lovearmour: '#2e5449', psycho: '#102e36', xiangchao: '#e6d8ce', guax: '#272c34'
      };
      const stock = Object.prototype.hasOwnProperty.call(presets, back.template) && presets[back.template];
      done(stock ? { color: stock } : fallback);
      return;
    }
    const img = new Image();
    let finished = false;
    const finish = s => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      done(s);
    };
    const timer = setTimeout(() => finish(fallback), 5000);
    img.onerror = () => finish(fallback);
    img.onload = function () {
      let result = fallback;
      try {
        const tile = document.createElement('canvas');
        const w = tile.width = 96, h = tile.height = 144;
        const ctx = tile.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const raw = ctx.getImageData(0, 0, w, h).data;
        const buckets = new Map();
        let best;
        for (let y=1; y<h-1; y++) for (let x=1; x<w-1; x++) {
          if (x>=10 && x<w-10 && y>=20 && y<h-20) continue;
          const a = (y*w+x)*4;
          if (raw[a+3] < 128) continue;
          const r=raw[a], g=raw[a+1], b=raw[a+2];
          const key = (r>>5)*64 + (g>>5)*8 + (b>>5);
          let c = buckets.get(key);
          if (!c) { c={n:0,r:0,g:0,b:0}; buckets.set(key,c); }
          c.n++; c.r+=r; c.g+=g; c.b+=b;
          if (!best || c.n>best.n) best=c;
        }
        if (best) {
          const avg = k => Math.round(best[k]/best.n);
          result = { color: rgbToHex(avg('r'),avg('g'),avg('b')) };
        }
      } catch (_) { /* 跨域或失效图片回退到已有主色，不能阻断保存。 */ }
      finish(result);
    };
    img.src = back.image;
  }

  // 从图片提取"主色"(取缩略画布的平均色调 → hex)
  function extractColor(src, cb) {
    const img = new Image();
    img.onload = function () {
      try {
        const c = document.createElement('canvas');
        const S = 24;
        c.width = S; c.height = S;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, S, S);
        const d = ctx.getImageData(0, 0, S, S).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
        }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        cb(rgbToHex(r, g, b));
      } catch (e) { cb('#8a7a3a'); }
    };
    img.onerror = function () { cb('#8a7a3a'); };
    img.src = src;
  }
  function rgbToHex(r, g, b) {
    function h(v) { var x = v.toString(16); return x.length < 2 ? '0' + x : x; }
    return '#' + h(r) + h(g) + h(b);
  }

  // 归星 A：只用于抽屉五个目的页的「返回占卜桌」，不接管任何导航事件。
  const rest = 'M10 5.75L3.75 12L10 18.25M3.75 12H13.25';
  const starBack = '<svg xmlns="http://www.w3.org/2000/svg" data-back-icon="a" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="' + rest + '"/><path fill="currentColor" stroke="none" style="transform-origin:18.75px 12px" d="M18.75 7.55C19.3 10.7 19.9 11.45 22.7 12C19.9 12.55 19.3 13.3 18.75 16.45C18.2 13.3 17.6 12.55 14.8 12C17.6 11.45 18.2 10.7 18.75 7.55Z"/></svg>';
  let playingBack = null;
  function playStarBack(button) {
    playingBack?.stop();
    const svg = button.querySelector('svg[data-back-icon="a"]');
    if (!svg || !global.CSS?.supports?.('d', 'path("M0 0L1 1")') ||
        global.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const [arrow, star] = svg.querySelectorAll('path');
    if (!arrow?.animate || !star?.animate) return;
    const tracks = [], duration = 320;
    const frame = (d, offset, easing = 'linear') => ({ d: 'path("' + d + '")', offset, easing });
    let menu;
    function stop() {
      if (playingBack?.stop !== stop) return;
      playingBack = null;
      tracks.forEach(track => track.cancel());
      if (menu) {
        svg.remove();
        menu.classList.remove('star-arriving');
      }
    }
    // 复用正在播放的两轨，原位补静态图。只借用菜单的图标位，不占点击层。
    function arrive(target) {
      if (menu || !target || !button.contains(svg)) return stop();
      menu = target;
      button.replaceChild(svg.cloneNode(true), svg);
      menu.appendChild(svg);
      menu.classList.add('star-arriving');
    }
    playingBack = { button, stop, arrive };
    try {
      tracks.push(arrow.animate([
        frame(rest, 0, 'ease-out'),
        frame('M8.85 6.1L2 12L8.85 17.9M2 12H11.6', .34, 'ease-in-out'),
        frame('M10.2 5.65L4 12L10.2 18.35M4 12H13.4', .78, 'ease-out'),
        frame(rest, 1)
      ], duration));
      tracks.push(star.animate([
        { transform: 'none', easing: 'ease-in-out' },
        { transform: 'translateX(-3px) scale(.68)', offset: .45, easing: 'ease-in-out' },
        { transform: 'translateX(.25px) scale(1.07)', offset: .82, easing: 'ease-out' },
        { transform: 'none' }
      ], duration));
      tracks[0].onfinish = tracks[0].oncancel = stop;
    } catch (_) { stop(); } // WebView 不支持路径动画时保留静态图
  }
  function bindStarBack() {
    const zy = document.getElementById('zy-btn-drawer');
    if (zy) zy.innerHTML = starBack;
    document.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.isPrimary === false) return;
      const button = e.target.closest?.('button.star-back');
      if (button) playStarBack(button);
      else playingBack?.stop();
    }, true);
    document.addEventListener('click', e => {
      const button = e.target.closest?.('button.star-back');
      if (!button) return;
      if (!e.detail && playingBack?.button !== button) playStarBack(button);
      // 周易可能先收起本页浮层；只有本次 click 确实回桌才交接图标。
      const motion = playingBack;
      if (motion?.button !== button) return;
      motion.click = e;
    }, true);
  }
  function leaveStarBack(destination) {
    if (!playingBack) return;
    if (destination === 'table' && playingBack.click?.eventPhase) playingBack.arrive(document.getElementById('btn-drawer'));
    else playingBack.stop();
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.ui = { starBack, bindStarBack, leaveStarBack, esc, faceHTML, backHTML, paperHTML, updateEdge, setCardDepth, flipCard, turnCard, dragLight, tiltLight, resetLight, edgeColor, samplePaper, texHTML, backThumbUrl, hexA, textOn, toast, confirmDialog, promptDialog, clearOverlay, extractColor,
    symSVG: symSVG, symId: symId, symInner: symInner, symForCard: symForCard, cardArt: cardArt, bandText: bandText,
    textOn: textOn,
    // 编辑页要拿它算"设置 X% → 实际 Y%"（和画牌面用的是同一套算法）
    fitFs, fitCardText, setChipSize, textLen, FIT,
    // ★ 牌面文字的**位置**只有这一份算法，编辑页的 paintBlock 也必须用它（2026-09-27）
    effNameVy: effNameVy, wrapPosStyle: wrapPosStyle, hPct: hPct, hStyle: hStyle,
    // ★ 2026-10-11「鲸造」编辑器：样式实况预览（与台面共用 chipHTMLFor，唯一真源）
    previewChip: previewChip,
    thumbOwnImg, backThumbInner, backThumbHasTpl,
    // ★ 牌堆栏：占卜桌 + 周易页共用同一份渲染（2026-10-20）
    setCardRadius, pileDepth: pileDepth, pileStackHTML: pileStackHTML, pileItemHTML: pileItemHTML, updatePileItem,
    mixWhite: mixWhite,
    backThumbStyle: backThumbStyle, backThumbHasImg: backThumbHasImg, artSVG: artSVG,
    // 编辑页图片滤镜的实时更新与台面共用同一份映射
    IMG_FILTERS: IMG_FILTERS };
})(window);
