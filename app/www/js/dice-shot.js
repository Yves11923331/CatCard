/* ============================================================
 * 猫卡 · 星骰截图 (dice-shot.js)
 * ------------------------------------------------------------
 * 星骰页底部相机键：把这一投画成一张 1500 宽的 PNG。
 *   · 左侧 = 星骰 + 星盘幕布（跟着当前配色重画，不截 WebView）
 *   · 右侧 = 本次三个符号的词义池（贴在侧边，用代码数组的写法）
 * 骰子本身由 dice.js 的同一套 draw 画到离屏画布，避免两套画法走样。
 * 落地走 io.saveImageFile（原生桥 → Download/猫卡/ + 分享面板），
 * 浏览器调试时退回下载。
 * ============================================================ */
(function (global) {
  'use strict';

  const W = 1500;
  const PAD = 64;
  const TOP = 72;
  const STAGE_W = 740;
  const STAGE_H = Math.round(STAGE_W / 1.12);
  const GAP = 40;
  const STAGE_R = 38;

  const SIDE_X = PAD + STAGE_W + GAP;
  const SIDE_W = W - PAD - SIDE_X;
  const CARD_R = 28;
  const CARD_PAD = 34;
  const HEAD_FS = 24;
  const HEAD_H = 32;
  const HEAD_GAP = 18;
  const NAME_FS = 30;
  const LABEL_FS = 19;
  const CUE_FS = 20;
  const ARRAY_FS = 21;
  const ARRAY_LH = 32;
  const GROUP_HEAD = 42;
  const GROUP_HEAD_GAP = 10;
  const FOOT_GAP = 24;
  const FOOT_FS = 18;
  const FOOT_H = 36;

  const SANS = '"MK-Hei",-apple-system,"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",system-ui,sans-serif';
  const MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,"Roboto Mono","MK-Hei","HarmonyOS Sans SC",monospace';

  const LIGHT = {
    page: '#f2f2f0', card: '#fffefb', ink: '#1c2026', ink2: '#4a515a',
    dim: '#9aa1a9', line: 'rgba(20,24,30,.09)', chip: '#f1efe9',
    shadow: 'rgba(20,24,30,.16)', cardShadow: 'rgba(20,24,30,.07)'
  };
  const DARK = {
    page: '#0f1113', card: '#191b1f', ink: '#ece7dc', ink2: '#c3c8ce',
    dim: '#848b92', line: 'rgba(255,255,255,.09)', chip: '#24272b',
    shadow: 'rgba(0,0,0,.5)', cardShadow: 'rgba(0,0,0,.35)'
  };

  function themeOf() {
    return global.document && document.documentElement.dataset.uiTheme === 'dark' ? DARK : LIGHT;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fileName(d) {
    const dt = d || new Date();
    return '猫卡-星骰-' + dt.getFullYear() + pad2(dt.getMonth() + 1) + pad2(dt.getDate()) +
      '-' + pad2(dt.getHours()) + pad2(dt.getMinutes()) + '.png';
  }
  function dateText(dt) {
    return dt.getFullYear() + '.' + pad2(dt.getMonth() + 1) + '.' + pad2(dt.getDate());
  }

  function rrect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function fontHead(fs) { return '600 ' + fs + 'px ' + SANS; }
  function fontBody(fs) { return '400 ' + fs + 'px ' + SANS; }
  function fontName(fs) { return '600 ' + fs + 'px ' + SANS; }
  function fontMono(fs) { return '400 ' + fs + 'px ' + MONO; }

  /* 词义池的「代码数组」换行：按词整体换行，`,` 留在行尾，`]` 跟在最后一行。 */
  function arrayRows(ctx, words, maxW, fs) {
    ctx.font = fontMono(fs);
    const sepW = ctx.measureText(', ').width;
    const openW = ctx.measureText('[').width;
    const closeW = ctx.measureText(']').width;
    const quoteW = ctx.measureText('"').width;
    const rows = [];
    let row = [], width = 0;
    const push = function (text, kind, w) { row.push({ text: text, kind: kind, w: w }); width += w; };
    const breakRow = function () { rows.push(row); row = []; width = 0; };
    push('[', 'dim', openW);
    words.forEach(function (word, i) {
      const wordW = ctx.measureText(word).width;
      const unitW = wordW + quoteW * 2 + (i < words.length - 1 ? sepW : 0);
      const tail = i === words.length - 1 ? closeW : 0;
      if (width + unitW + tail > maxW && row.length) breakRow();
      push('"', 'dim', quoteW);
      push(word, 'word', wordW);
      push('"', 'dim', quoteW);
      if (i < words.length - 1) push(', ', 'dim', sepW);
    });
    if (width + closeW > maxW && row.length) breakRow();
    push(']', 'dim', closeW);
    rows.push(row);
    return rows;
  }

  /* 先量出整张图的高度（换行结果受实际字体影响，不能拍脑袋）。
     左右两栏同高（左侧幕布高度为准）；词义池放不下时才把卡片加高。 */
  function measure(data) {
    const cv = global.document.createElement('canvas');
    const ctx = cv.getContext('2d');
    const innerW = SIDE_W - CARD_PAD * 2;
    const groups = (data.entries || []).map(function (entry) {
      const rows = arrayRows(ctx, entry.words || [], innerW, ARRAY_FS);
      return { entry: entry, rows: rows, h: GROUP_HEAD + GROUP_HEAD_GAP + rows.length * ARRAY_LH };
    });
    const fixed = CARD_PAD * 2 + HEAD_H + HEAD_GAP + FOOT_GAP + FOOT_H;
    const maxGroupH = groups.reduce(function (m, g) { return Math.max(m, g.h); }, 0);
    const needed = groups.length * maxGroupH;
    let cardH = STAGE_H;
    if (needed > cardH - fixed) cardH = needed + fixed;
    const blockH = groups.length ? (cardH - fixed) / groups.length : 0;
    return {
      groups: groups, cardH: cardH, blockH: blockH,
      cardX: SIDE_X, cardY: TOP, stageY: TOP + (cardH - STAGE_H) / 2,
      height: Math.ceil(TOP * 2 + cardH)
    };
  }

  /* CSS 线性渐变相同的走向（156deg 这类角度）。 */
  function linearPaint(ctx, x, y, w, h, deg, stops) {
    const rad = deg * Math.PI / 180;
    const dx = Math.sin(rad), dy = -Math.cos(rad);
    const len = Math.abs(w * dx) + Math.abs(h * dy);
    const cx = x + w / 2, cy = y + h / 2;
    const g = ctx.createLinearGradient(cx - dx * len / 2, cy - dy * len / 2, cx + dx * len / 2, cy + dy * len / 2);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function radialPaint(ctx, cx, cy, rx, ry, rgb, alpha, stop) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
    g.addColorStop(stop, 'rgba(' + rgb + ',0)');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function skyImage(markup, w, h) {
    return new Promise(function (resolve) {
      try {
        let svg = String(markup || '')
          .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" ')
          .replace(/currentColor/g, '#ebc38796');
        if (svg.indexOf('xmlns=') < 0) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        const img = new global.Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch (e) { resolve(null); }
    });
  }

  function drawStage(ctx, stage, data) {
    const pal = stage.pal;
    ctx.save();
    ctx.shadowColor = pal.shadow;
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 18;
    rrect(ctx, stage.x, stage.y, STAGE_W, STAGE_H, STAGE_R);
    ctx.fillStyle = '#0b0e20';
    ctx.fill();
    ctx.restore();

    ctx.save();
    rrect(ctx, stage.x, stage.y, STAGE_W, STAGE_H, STAGE_R);
    ctx.clip();

    ctx.fillStyle = linearPaint(ctx, stage.x, stage.y, STAGE_W, STAGE_H, 156, [[0, '#1e233f'], [.76, '#090c20'], [1, '#090c20']]);
    ctx.fillRect(stage.x, stage.y, STAGE_W, STAGE_H);
    radialPaint(ctx, stage.x + STAGE_W * .79, stage.y + STAGE_H * .79, STAGE_W * .62, STAGE_H * .62, '19,88,113', .39, .52);
    radialPaint(ctx, stage.x + STAGE_W * .18, stage.y + STAGE_H * .73, STAGE_W * .56, STAGE_H * .56, '100,62,146', .4, .47);
    radialPaint(ctx, stage.x + STAGE_W * .42, stage.y + STAGE_H * .12, STAGE_W * .55, STAGE_H * .55, '84,52,84', .52, .49);

    if (stage.sky) ctx.drawImage(stage.sky, stage.x, stage.y, STAGE_W, STAGE_H);

    const size = Math.round(STAGE_W * .39);
    const positions = [
      [stage.x + STAGE_W * .305, stage.y + STAGE_H * .04],
      [stage.x + STAGE_W * .08, stage.y + STAGE_H - STAGE_H * .07 - size],
      [stage.x + STAGE_W - STAGE_W * .08 - size, stage.y + STAGE_H - STAGE_H * .07 - size]
    ];
    positions.forEach(function (pos, i) {
      let cv = null;
      try { cv = data.renderDie ? data.renderDie(i, size * 2) : null; } catch (e) { cv = null; }
      if (!cv) return;
      ctx.save();
      ctx.shadowColor = 'rgba(3,2,16,.4)';
      ctx.shadowBlur = size * .04;
      ctx.shadowOffsetY = size * .045;
      ctx.drawImage(cv, pos[0], pos[1], size, size);
      ctx.restore();
    });

    rrect(ctx, stage.x + 14, stage.y + 14, STAGE_W - 28, STAGE_H - 28, STAGE_R - 12);
    ctx.strokeStyle = '#f8df9e44';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawWordArray(ctx, rows, x, y, pal) {
    ctx.font = fontMono(ARRAY_FS);
    ctx.textBaseline = 'middle';
    rows.forEach(function (row, i) {
      const cy = y + i * ARRAY_LH + ARRAY_LH / 2;
      let cx = x;
      row.forEach(function (seg) {
        ctx.fillStyle = seg.kind === 'word' ? pal.ink : pal.dim;
        ctx.fillText(seg.text, cx, cy);
        cx += seg.w;
      });
    });
  }

  function drawCard(ctx, layout, data, pal) {
    const x = layout.cardX, y = layout.cardY, w = SIDE_W, h = layout.cardH;
    ctx.save();
    ctx.shadowColor = pal.cardShadow;
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    rrect(ctx, x, y, w, h, CARD_R);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.restore();

    rrect(ctx, x, y, w, h, CARD_R);
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const left = x + CARD_PAD;
    const right = x + w - CARD_PAD;
    const headTop = y + CARD_PAD;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.dim;
    ctx.font = fontHead(HEAD_FS);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.fillText('词义池', left, headTop + HEAD_H / 2);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1.5;
    const headTextW = HEAD_FS * 3 + 12;
    ctx.beginPath();
    ctx.moveTo(left + headTextW + 14, headTop + HEAD_H / 2);
    ctx.lineTo(right, headTop + HEAD_H / 2);
    ctx.stroke();

    let slotTop = headTop + HEAD_H + HEAD_GAP;
    layout.groups.forEach(function (group, gi) {
      const g = group.entry, color = (data.colors && data.colors[gi]) || pal.ink2;
      const contentTop = slotTop + (layout.blockH - group.h) / 2;
      const baseY = contentTop + GROUP_HEAD / 2;

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(left + 5, baseY, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = fontBody(LABEL_FS);
      ctx.fillStyle = pal.ink2;
      const label = ['行星', '星座', '宫位'][gi] || '';
      const labelW = ctx.measureText(label).width;
      ctx.fillText(label, left + 20, baseY);

      ctx.font = fontName(NAME_FS);
      ctx.fillStyle = pal.ink;
      const nameX = left + 20 + labelW + 14;
      const nameW = ctx.measureText(g.name || '').width;
      ctx.fillText(g.name || '', nameX, baseY - 1);

      if (g.cue) {
        ctx.font = fontBody(CUE_FS);
        ctx.fillStyle = pal.dim;
        ctx.fillText(g.cue, nameX + nameW + 16, baseY);
      }

      drawWordArray(ctx, group.rows, left, contentTop + GROUP_HEAD + GROUP_HEAD_GAP, pal);

      if (gi < layout.groups.length - 1) {
        const lineY = slotTop + layout.blockH;
        ctx.strokeStyle = pal.line;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(left, lineY);
        ctx.lineTo(right, lineY);
        ctx.stroke();
      }
      slotTop += layout.blockH;
    });

    const fy = y + h - CARD_PAD - FOOT_H;
    const pillText = '猫卡 · 星骰';
    ctx.font = fontBody(FOOT_FS);
    const pillW = ctx.measureText(pillText).width + 30;
    rrect(ctx, left, fy, pillW, FOOT_H, FOOT_H / 2);
    ctx.fillStyle = pal.chip;
    ctx.fill();
    ctx.fillStyle = pal.ink2;
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, left + 15, fy + FOOT_H / 2 + 1);
    ctx.fillStyle = pal.dim;
    ctx.font = fontBody(FOOT_FS);
    ctx.textAlign = 'right';
    ctx.fillText(dateText(data.date || new Date()), right, fy + FOOT_H / 2 + 1);
    ctx.textAlign = 'left';
  }

  function fontsReady() {
    try {
      const F = global.document && document.fonts;
      if (!F || !F.load) return Promise.resolve();
      return Promise.all([
        F.load('400 ' + NAME_FS + 'px "MK-Hei"'),
        F.load('600 ' + NAME_FS + 'px "MK-Hei"'),
        F.load('400 ' + ARRAY_FS + 'px "MK-Hei"')
      ]).then(function () {}, function () {});
    } catch (e) { return Promise.resolve(); }
  }

  function render(data) {
    return fontsReady().then(function () {
      return skyImage(data.sky, STAGE_W, STAGE_H).then(function (sky) {
        const theme = themeOf();
        const layout = measure(data);
        const cv = global.document.createElement('canvas');
        cv.width = W;
        cv.height = layout.height;
        const ctx = cv.getContext('2d');
        if (!ctx) throw new Error('画布不可用');
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.page;
        ctx.fillRect(0, 0, W, layout.height);
        drawStage(ctx, { x: PAD, y: layout.stageY, pal: theme, sky: sky }, data);
        drawCard(ctx, layout, data, theme);
        return cv;
      });
    });
  }

  function save(cv, name) {
    const io = global.MoKa && global.MoKa.io;
    if (io && io.saveImageFile) {
      let url;
      try { url = cv.toDataURL('image/png'); } catch (e) { return Promise.resolve({ err: '截图失败：图片太大，手机内存不够' }); }
      const r = io.saveImageFile(name, url, { share: true });
      if (r && r.name) return Promise.resolve({ name: r.name });
      /* 只有在「文件通道不可用」时才退回浏览器下载；
         已经有原生通道但存盘失败，必须把失败报出来，不能假装已保存。 */
      if (r && r.err && r.err.indexOf('文件通道不可用') !== 0) return Promise.resolve({ err: r.err });
    }
    return browserFallback(cv, name);
  }

  function browserFallback(cv, name) {
    return new Promise(function (resolve) {
      if (!cv.toBlob) { resolve({ err: '这个环境不支持导出图片' }); return; }
      cv.toBlob(function (blob) {
        if (!blob) { resolve({ err: '截图失败' }); return; }
        let file = null;
        try { file = new File([blob], name, { type: 'image/png' }); } catch (e) {}
        if (file && global.navigator && navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: '猫卡 · 星骰' }).then(
            function () { resolve({ name: name, shared: true }); },
            function () { download(blob, name, resolve); });
          return;
        }
        download(blob, name, resolve);
      }, 'image/png');
    });
  }
  function download(blob, name, done) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {}
      }, 1000);
      done({ name: name, downloaded: true });
    } catch (e) { done({ err: '截图失败：' + ((e && e.message) || e) }); }
  }

  function shot(data) {
    return render(data).then(function (cv) {
      return save(cv, fileName(data.date || new Date()));
    }, function (e) {
      return { err: '截图失败：' + ((e && e.message) || e) };
    });
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.diceShot = {
    shot: shot,
    _stageGeom_: { W: W }
  };
})(window);
