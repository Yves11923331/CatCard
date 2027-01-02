/* ============================================================
 * catcard · 启动页收尾（splash.js）
 * ------------------------------------------------------------
 * 干两件事：
 *   1. 把法阵里那一百多个小元素现场生成出来（刻度 / 地支 / 罗马数字 / 弧段 / 几何）；
 *   2. 决定这一层什么时候淡出。
 *
 * 谁触发：app.js 的 bootReveal() 在「页面真的准备好了」的那一刻调
 *         window.MoKaSplash.hide()（见那边 done() 里的三行）。
 * 什么时候允许淡：
 *   · 至少展示 MIN_MS；正常启动在字标落定后才开始加载业务。
 *   · init 慢就等 bootReveal，超时由 index.html 在本层提示，不提前淡出。
 *
 * ★ 不监听 DOMContentLoaded 自己判断"好了没"：启动完成的唯一真源在 app.js，
 *   这里只负责"到点了就退场"，两边不要各判各的。
 * ============================================================ */
(function () {
  'use strict';

  var el = document.getElementById('splash');
  if (!el) return;

  var MIN_MS = 2250;      // 仅作提前调用 hide() 的下限，正常启动等字标落定。
  var FADE_MS = 520;      // 与 splash.css 的 .46s 过渡对齐，多留一点余量


  /* ============================================================
     法阵：现场生成。一百多个节点手写太蠢，这里按角度算。
     C 是 SVG 里的中心（viewBox 0 0 400 400）。
     ============================================================ */
  (function () {
    var NS = 'http://www.w3.org/2000/svg';
    var C = 200;
    function mk(tag, attrs) {
      var el = document.createElementNS(NS, tag);
      for (var k in attrs) if (attrs.hasOwnProperty(k)) el.setAttribute(k, attrs[k]);
      return el;
    }
    function line(deg, r1, r2, extra) {
      var a = { x1: C, y1: C - r1, x2: C, y2: C - r2,
                transform: 'rotate(' + deg + ' ' + C + ' ' + C + ')',
                pathLength: '100' };
      for (var k in extra) if (extra.hasOwnProperty(k)) a[k] = extra[k];
      return mk('line', a);
    }

    /* ---- 外圈 60 根刻度（每 5 根加长） ---- */
    var g = document.getElementById('spTickOuter');
    if (g) for (var i = 0; i < 60; i++) {
      var lg = (i % 5 === 0);
      var l = line(i * 6, 180, lg ? 165 : 174);
      l.style.animationDelay = (0.10 + i * 0.010).toFixed(3) + 's';
      g.appendChild(l);
    }

    /* ---- 内圈 60 根极细刻度 ---- */
    g = document.getElementById('spTickFine');
    if (g) for (var j = 0; j < 60; j++) {
      var l2 = line(j * 6, 122, 118);
      l2.style.animationDelay = (0.50 + j * 0.007).toFixed(3) + 's';
      g.appendChild(l2);
    }

    /* ---- 内环 24 段刻度 ---- */
    g = document.getElementById('spTickInner');
    if (g) for (var k = 0; k < 24; k++) {
      var lg2 = (k % 3 === 0);
      var l3 = line(k * 15, 128, lg2 ? 121 : 124.5);
      l3.style.animationDelay = (0.50 + k * 0.018).toFixed(3) + 's';
      g.appendChild(l3);
    }

    /* ---- 12 条放射线 ---- */
    g = document.getElementById('spRays');
    if (g) for (var m = 0; m < 12; m++) {
      var l4 = line(m * 30, 92, 148);
      l4.style.animationDelay = (0.38 + m * 0.032).toFixed(3) + 's';
      g.appendChild(l4);
    }

    /* ---- 十二地支 ---- */
    g = document.getElementById('spZodiac');
    if (g) {
      var z = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
      for (var p = 0; p < 12; p++) {
        var t = mk('text', {
          x: C, y: C - 162,
          transform: 'rotate(' + (p * 30) + ' ' + C + ' ' + C + ')'
        });
        t.textContent = z[p];
        t.style.animationDelay = (0.42 + p * 0.030).toFixed(3) + 's';
        g.appendChild(t);
      }
    }

    /* ---- 最外：十二个罗马数字 ---- */
    g = document.getElementById('spRomans');
    if (g) {
      var R = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
      for (var q2 = 0; q2 < 12; q2++) {
        var t2 = mk('text', {
          x: C, y: C - 197,
          transform: 'rotate(' + (q2 * 30) + ' ' + C + ' ' + C + ')'
        });
        t2.textContent = R[q2];
        t2.style.animationDelay = (0.02 + q2 * 0.018).toFixed(3) + 's';
        g.appendChild(t2);
      }
    }

    /* ---- 12 段黄道弧（每段 26°，留 4° 缝） ---- */
    g = document.getElementById('spArcs');
    if (g) for (var r2 = 0; r2 < 12; r2++) {
      var a0 = r2 * 30 - 90, Rr = 172;
      var a1 = a0, a2 = a0 + 26;
      var d = 'M ' + (C + Rr * Math.cos(a1 * Math.PI / 180)).toFixed(2) + ' ' +
                    (C + Rr * Math.sin(a1 * Math.PI / 180)).toFixed(2) +
              ' A ' + Rr + ' ' + Rr + ' 0 0 1 ' +
                    (C + Rr * Math.cos(a2 * Math.PI / 180)).toFixed(2) + ' ' +
                    (C + Rr * Math.sin(a2 * Math.PI / 180)).toFixed(2);
      var pa = mk('path', { d: d, 'class': 'sp-arc', pathLength: '100' });
      pa.style.animationDelay = (0.32 + r2 * 0.028).toFixed(3) + 's';
      g.appendChild(pa);
    }

    /* ---- 星结：以圆心为原点，旋转复制每组笔画 ---- */
    var knot = document.getElementById('spKnot');
    function strokes(name, count, d) {
      for (var j = 0; j < count; j++) {
        knot.appendChild(mk('path', {
          'class': 'sp-dr ' + name, d: d, pathLength: '100',
          transform: 'rotate(' + (j * 360 / count) + ')'
        }));
      }
    }
    if (knot) {
      // 每段跨过一个交点，在下一个交点前留白，形成上下穿插的六芒星。
      strokes('sp-strand', 6, 'M-24.06 -50.33 L0 -92 L50.62 -4.33');
      strokes('sp-ring', 2, 'M4 -35.78 A36 36 0 0 1 4 35.78');
      strokes('sp-spark', 2, 'M0 -29 C1.4 -8 3.8 -3 18 0 C3.8 3 1.4 8 0 29');
    }
  })();

  // 同一轮样式更新启动描线、收拢和出牌，不另加定时等待。
  el.classList.add('is-ready');
  var t0 = now();
  var wanted = false, gone = false;

  function now() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  function fade() {
    if (gone) return;
    gone = true;
    el.classList.add('is-out');
    setTimeout(function () {
      if (el.parentNode) {
        el.parentNode.removeChild(el);
        /* 启动层真正离开 DOM 后通知引导：这是比焦点/可见性更确定的
           “首屏已经结束”时刻。只作为页面事件，不碰存储和用户数据。 */
        window.dispatchEvent(new Event('moka:splash-removed'));
      }
    }, FADE_MS);
  }

  /* app.js 在 bootReveal 的 done() 里调这个 */
  function hide() {
    if (wanted || gone) return;
    wanted = true;
    var left = MIN_MS - (now() - t0);
    if (left > 0) setTimeout(fade, left);
    else fade();
  }

  // 正常跟随最后一行字标的实际结束时间，留 90ms 呈现最后一帧。
  // 减动沿用原有静态展示时长；动画事件缺失时也不能卡死在启动层。
  var logo = el.querySelector('.sp-logo .en');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var initTimer = setTimeout(notifyInit, reduced ? 2650 : 4000);
  function notifyInit() {
    if (logo) logo.removeEventListener('animationend', landed);
    window.dispatchEvent(new Event('moka:splash-init'));
  }
  function landed(event) {
    if (event.animationName !== 'sp-fade-in') return;
    logo.removeEventListener('animationend', landed);
    clearTimeout(initTimer);
    initTimer = setTimeout(notifyInit, 90);
  }
  if (logo && !reduced) logo.addEventListener('animationend', landed);

  window.MoKaSplash = {
    hide: hide,
    /* 调试用：在控制台敲 MoKaSplash.drop() 可以立刻收掉 */
    drop: fade,
    shownMs: function () { return now() - t0; }
  };

})();
