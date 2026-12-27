/* 主桌两步引导共用启动、空闲和中断判断，两步独立记读。 */
(function (global) {
  'use strict';

  const KEY = 'moka.tut.gestures.v1';
  const id = 'cc-gesture-guide';
  let current = null, acknowledged = false;
  let timer = null, bootObserver = null, pending = null, blurred = false;

  function seen() {
    try { return acknowledged || localStorage.getItem(KEY) === '1'; }
    catch (_) { return true; }  // 存储不可读，不打扰用户
  }

  // 真正的牌桌操作优先；开屏图上的触摸不等于已经开始玩牌。
  const interrupts = ['pointerdown', 'keydown', 'wheel', 'click'];
  function interrupt(e) { if (!e.target.closest?.('#splash')) cancel(); }
  function pause() {
    if (timer !== null) { clearTimeout(timer); timer = null; }
  }
  function cancel() {
    if (!pending) return;
    pending = null;
    if (bootObserver) { bootObserver.disconnect(); bootObserver = null; }
    pause();
    interrupts.forEach(type => global.removeEventListener(type, interrupt, true));
    global.removeEventListener('pagehide', cancel);
    global.removeEventListener('blur', blur);
    global.removeEventListener('focus', focus);
    document.removeEventListener('visibilitychange', ready);
  }

  function busy() {
    return document.hidden || document.querySelector('#splash, html.booting') ||
      !document.querySelector('#scene-table.is-active') ||
      document.querySelector('dialog[open], #overlay-root > *, .crop-mask, #pull-drawer.is-open, ' +
        '#edge-pull.is-drag, #scene-table .tray-layer:not(.is-hidden), #et-layer:not(.is-hidden), ' +
        '#drawer:not(.is-hidden), #meaning-layer:not(.is-hidden), #table-cover:not(.is-hidden), ' +
        '#save-warn:not(.is-hidden), input:focus, textarea:focus, [contenteditable]:focus');
  }

  function blur() { blurred = true; pause(); }
  function focus() { blurred = false; ready(); }
  function ready() {
    if (!pending) return;
    pause();
    if (document.hidden || blurred || document.getElementById('splash') ||
        document.documentElement.classList.contains('booting')) return;
    if (bootObserver) { bootObserver.disconnect(); bootObserver = null; }
    // WebView 首次获焦可能晚于 DOM 启动。没有焦点事件的内核在前台稳定后也有一次机会。
    timer = setTimeout(function () {
      if (!pending || document.hidden || blurred) return;
      const { idle, first } = pending;
      cancel();
      if (busy() || !idle() || document.querySelector('#toast:not(.is-hidden)')) return;
      if (first) first(!seen());
      else if (!seen()) show();
    }, document.hasFocus() ? pending.delay : 1400);
  }
  function enter(idle, {first, delay = 250} = {}) {
    if ((!first && seen()) || current || pending) return;
    pending = {idle, first, delay};
    blurred = false;
    interrupts.forEach(type => global.addEventListener(type, interrupt, true));
    global.addEventListener('pagehide', cancel);
    global.addEventListener('blur', blur);
    global.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', ready);
    bootObserver = new MutationObserver(ready);
    bootObserver.observe(document.body, {childList: true});
    bootObserver.observe(document.documentElement, {attributes: true, attributeFilter: ['class']});
    ready();
  }

  // 用户主动翻页：在当前点击/返回里直接接手，不再等待获焦或被一次临时 toast 打断。
  function next(idle) {
    if (!seen() && !busy() && idle()) show();
  }

  function dismiss(mark) {
    if (!current) return false;
    const sheet = current;
    current = null;
    if (mark) {
      acknowledged = true;
      try { localStorage.setItem(KEY, '1'); } catch (_) {}  // 写失败时本次会话仍只看一次
    }
    if (sheet.open && typeof sheet.close === 'function') sheet.close();
    if (sheet.parentElement?.classList.contains('guide-mask')) sheet.parentElement.remove();
    else sheet.remove();
    return true;
  }

  function show() {
    if (current) return;
    cancel();
    const sheet = document.createElement('dialog');
    sheet.id = id;
    sheet.className = 'et-sheet';
    sheet.setAttribute('aria-labelledby', `${id}-title`);

  const star = (x, y, size, color = '#ffe2aa') => `
    <path fill="${color}" transform="translate(${x} ${y}) scale(${size})"
      d="M0 -1 Q.1 -.11 .78 0 Q.1 .1 0 1 Q-.1 .1 -.78 0 Q-.1 -.11 0 -1"/>`;

  // A tiny night landscape. The same face is repeated on the reading sheet.
  const face = `
    <g id="ccg-face">
      <rect width="52" height="78" rx="5" fill="url(#ccg-night)"/>
      <g clip-path="url(#ccg-cut)">
        <circle cx="21" cy="27" r="23" fill="url(#ccg-light)"/>
        <circle cx="21" cy="27" r="12" fill="#ffe7ae"/>
        <path d="M1 39 Q10 36 15 38 T27 39 Q38 37 43 38 T54 35 V66H0Z" fill="#edbc85"/>
        <path d="M-1 47 10 42 21 47 34 40 53 36 V68H0Z" fill="#af8c76"/>
        <path d="M-2 42 Q9 45 20 50 T54 42 V70H0Z" fill="#466865"/>
        <path d="M-2 52 Q9 51 19 56 T56 49 V83H-2Z" fill="#143b3c"/>
        <path d="M3 33H20 M22 30H37 M28 28H42 M6 35H13" stroke="#fff0bd" stroke-width=".8" stroke-linecap="round" opacity=".85"/>
        <path d="M1 56 Q8 55 17 56 T36 55 L52 51 V80H0Z" fill="#112a30"/>
        <g fill="#112a30">
          <path d="M16 54 Q13 51 16 46 L17 43 Q14 41 15 38 L15 34 18.5 36.7 Q20.5 36 22.5 36.5 L26 33.5 26 39 Q26 42 23 43 C23 46 29 51 25 54Z"/>
          <path d="M22 53 C31 53 32 59 26 60 Q21 61 22 65" fill="none" stroke="#112a30" stroke-width="2.6" stroke-linecap="round"/>
        </g>
        <path d="M8 56 Q10 52 6 47 M9 53 Q6 53 5 51 M9 52Q12 51 12 49 M41 56Q39 49 46 43 M42 50Q40 48 41 45 M43 48Q46 49 48 47" fill="none" stroke="#102e33" stroke-width="1.5" stroke-linecap="round"/>
      </g>
      <rect x="2.6" y="2.6" width="46.8" height="72.8" rx="3" fill="none" stroke="#ebcb93" stroke-width=".75"/>
      ${star(11, 13, 2.8)}${star(30, 9, 1.9)}${star(40, 19, 3.4)}${star(26, 68, 3.6)}
      <path d="M12 68H20M32 68H40" stroke="#deb782" stroke-width=".8"/>
    </g>`;

  const back = `
    <g id="ccg-back">
      <rect width="44" height="66" rx="4" fill="url(#ccg-jade)" stroke="#f5e4bf" stroke-width="1.15"/>
      <g fill="none" stroke="#e5bc7d" stroke-width=".8">
        <rect x="2.7" y="2.7" width="38.6" height="60.6" rx="2"/>
        <path d="M3 13 Q11 12 13 3 M31 3 Q33 12 41 13 M3 53 Q11 54 13 63 M31 63 Q33 54 41 53"/>
        <ellipse cx="22" cy="33" rx="16.5" ry="20.5"/>
        <ellipse cx="22" cy="33" rx="14" ry="18" stroke-dasharray=".8 2.1"/>
        <path d="M22 26 C13 14 3 31 22 42 C41 31 31 14 22 26Z" stroke-width="1.4"/>
        <path d="M14 35 Q10 41 17 44 M30 35 Q34 41 27 44 M17 19Q22 24 27 19 M18 48Q22 43 26 48"/>
      </g>
      ${star(22, 12, 5)}${star(22, 54, 5)}${star(22, 32, 4)}
      ${[6.5, 37.5].map(x => star(x, 6.5, 2) + star(x, 59.5, 2)).join('')}
    </g>`;

  const hand = `
    <g id="ccg-hand" transform="rotate(-24)" stroke="#1b2329" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
      <path fill="#fff" d="M-4.6 21 V0 C-4.6 -6.2 4.6 -6.2 4.6 0 V12 C4.6 6.9 13 6.9 13 12 V14 C13 9 21 9.7 21 14 V17 C21 12.6 28.4 13.3 28.4 18 V26 Q28.4 31 24.2 37 Q23 39 23 43 H.4 Q.5 40 -2.8 37 L-14.3 23 C-17.7 18 -12.4 14 -8.7 17Z"/>
      <path d="M4.6 10V16 M13 12V17 M21 16V19" fill="none"/>
      <path d="M-1 35 Q8 38 25 32 L22 38.5 V41.8 H1.5Z" fill="#dce3e6" stroke="none"/>
    </g>`;

  const definitions = `
    <defs>
      <linearGradient id="ccg-night" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="#183b46"/><stop offset=".34" stop-color="#477775"/><stop offset=".58" stop-color="#efc08e"/>
      </linearGradient>
      <radialGradient id="ccg-light"><stop stop-color="#fff1b6" stop-opacity=".72"/><stop offset="1" stop-color="#ffda86" stop-opacity="0"/></radialGradient>
      <linearGradient id="ccg-jade" x1="0" y1="0" x2=".8" y2="1">
        <stop stop-color="#36786a"/><stop offset=".52" stop-color="#17544e"/><stop offset="1" stop-color="#0a3433"/>
      </linearGradient>
      <clipPath id="ccg-cut"><rect width="52" height="78" rx="5"/></clipPath>
      ${face}${back}${hand}
    </defs>`;

  const classic = global.MoKa.settings?.classicGestures?.();
  const rings = 'M-10 7 A12 12 0 1 1 11 5' + (classic ? '' : ' M-15 10 A18 18 0 1 1 17 6');
  const tap = `
    <use href="#ccg-face" class="paper" transform="translate(30 14) rotate(-7 26 39)"/>
    <g transform="translate(76 54)" fill="none" stroke-linecap="round">
      <path d="${rings}" stroke="#fff" stroke-width="4.4"/>
      <path d="${rings}" stroke="#20282e" stroke-width="2.1"/>
      <use href="#ccg-hand" class="finger"/>
    </g>
    <rect x="88" y="15" width="32" height="21" rx="10.5" fill="var(--ink)"/>
    <text x="104" y="30.5" text-anchor="middle" font-size="15" font-weight="750" fill="var(--panel)">${classic ? '×1' : '×2'}</text>`;

  const reading = `
    <g transform="translate(175 15)">
      <rect width="106" height="82" rx="10" class="paper" fill="var(--page)" stroke="var(--line-hard)"/>
      <use href="#ccg-face" transform="translate(10 9) scale(.42)"/>
      <text x="39" y="25" font-weight="700" font-size="13" fill="var(--ink)">月亮</text>
      <g fill="none" stroke-linecap="round">
        <path d="M40 35H69" stroke="var(--ink-3)" stroke-width="2.7"/>
        <g stroke="var(--ink-2)" stroke-width="1.6">
          <circle cx="87" cy="20" r="5"/><path d="M91 24L95 28"/>
        </g>
        <path d="M10 49H96" stroke="var(--line-hard)"/>
        <path d="M12 58H94 M12 65H87 M12 72H64" stroke="var(--ink-3)" opacity=".65" stroke-width="2.7"/>
      </g>
    </g>`;

  const hold = `
    <g class="paper" transform="translate(35 14)">
      ${[12, 8, 4].map(y => `<rect y="${y}" width="44" height="66" rx="4" stroke="#44645d" stroke-width="1.35" fill="#fcf2db"/>`).join('')}
      <use href="#ccg-back"/>
    </g>
    <g transform="translate(76 54)" fill="none">
      <circle r="17" stroke="#fff" stroke-width="7"/>
      <circle r="17" stroke="#c7cfd1" stroke-width="4"/>
      <path d="M0 -17 A17 17 0 1 1 -16.25 -5" stroke="#1b2329" stroke-width="4.2" stroke-linecap="round"/>
      <use href="#ccg-hand" class="finger"/>
    </g>`;

  const fan = `
    <g transform="translate(228 108)" class="paper">
      ${[-30,-20,-10,0,10,20,30].map(angle => `<use href="#ccg-back" transform="rotate(${angle}) translate(-19.8 -87) scale(.9)"/>`).join('')}
    </g>
    <rect x="205" y="97" width="46" height="3" rx="1.5" fill="var(--line-hard)"/>
    <rect x="220" y="97" width="16" height="3" rx="1.5" fill="var(--ink-2)"/>`;

  const scene = (art, action, result, defs = '') => `
    <section>
      <svg viewBox="0 0 296 112" aria-hidden="true">
        ${defs}${art}
        <path d="M134 55H160 M152 48L160 55 152 62" fill="none" stroke="var(--ink-2)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <p><b>${action}</b><span>→</span>${result}</p>
    </section>`;

  sheet.innerHTML = `
    <style>
      #${id} {
        --page: #fff;
        max-width: none; max-height: calc(100% - 24px); margin: auto;
      }
      #${id}::backdrop {background: rgba(20, 24, 30, .36); backdrop-filter: blur(1.5px)}
      .guide-mask {position:fixed;inset:0;z-index:10000;display:flex;background:rgba(20,24,30,.46)}
      .guide-mask #${id} {display:block;position:relative;inset:auto}
      html[data-ui-theme="dark"] #${id} {--page: #2b3138}
      html[data-ui-theme="dark"] #${id}::backdrop {background: rgba(0, 0, 0, .58)}
      #${id} section > svg {display: block; width: 100%; height: auto}
      #${id} .paper {filter: drop-shadow(0 3px 3px rgba(12,22,25,.17))}
      #${id} .finger {filter: drop-shadow(0 1.5px 1px rgba(12,22,25,.16))}
      #${id} section + section {margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--line)}
      #${id} p {
        display: grid; grid-template-columns: 46% 8% 46%; align-items: center;
        margin: 4px 0 0; font-size: clamp(14px,4.2vw,16px); font-weight: 550;
        line-height: 1.55; color: var(--ink-2); letter-spacing: .2px;
      }
      #${id} b {font-weight: 730; color: var(--ink)}
      #${id} p span {opacity: 0}
      @media (max-height: 600px) {
        #${id} section + section {margin-top: 14px; padding-top: 7px}
      }
    </style>
    <div class="et-step">第二步 · 2/2</div>
    <h2 id="${id}-title">牌桌手势</h2>
    ${scene(tap + reading, classic ? '单击牌面' : '双击桌上的牌', '查看牌义', definitions)}
    ${scene(hold + fan, '长按底部牌堆', '展开牌扇')}
    <button type="button">知道了</button>`;

    sheet.querySelector('button').addEventListener('click', () => dismiss(true));
    sheet.addEventListener('cancel', e => { e.preventDefault(); dismiss(true); });
    document.body.appendChild(sheet);
    try { sheet.showModal(); }
    catch (_) {
      // 旧内核不支持顶层 dialog，仍可看同一张图并用返回键关闭。
      const mask = document.createElement('div');
      mask.className = 'guide-mask';
      sheet.setAttribute('open','');
      sheet.setAttribute('role','dialog');
      sheet.setAttribute('aria-modal','true');
      mask.appendChild(sheet);
      document.body.appendChild(mask);
      sheet.querySelector('button').focus();
    }
    current = sheet;
  }

  global.MoKa = global.MoKa || {};
  global.MoKa.gestureGuide = {
    enter, next, cancel,
    leave() { cancel(); dismiss(false); },
    back() { cancel(); return dismiss(true); }
  };
})(window);
