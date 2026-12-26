/* 牌桌拟音剪自 Kenney Casino Audio 1.1 (CC0)。只复用页面预留的几个本地播放器。 */
(function (M) {
  'use strict';
  const players = new Map();
  const pending = new Map();
  const bags = new Map();
  const deals = ['deal', 'deal-2', 'deal-3'];
  const drops = ['drop', 'drop-2'];
  const shuffleSizes = [36, 28, 22, 17, 13, 10, 8, 6, 5, 4, 3, 2];
  let dealIndex = 0, dropIndex = 0, flipping = null, lastDeal = -Infinity;

  // 每组先用完一轮。换轮时避开上轮末尾的几声，即使重洗前 clear() 也保留历史。
  function choose(group, size) {
    let bag = bags.get(group);
    if (!bag) {
      bag = { left: [], recent: [] };
      bags.set(group, bag);
    }
    if (!bag.left.length) bag.left = M.random.shuffle(Array.from({length: size}, (_, i) => i));
    const index = bag.left.findIndex(i => !bag.recent.includes(i));
    const [value] = bag.left.splice(index, 1);
    bag.recent.push(value);
    if (bag.recent.length > Math.floor(size / 2)) bag.recent.shift();
    const suffix = group.startsWith('shuffle') ? ['', '-b', '-c'][value] : value ? '-' + (value + 1) : '';
    return group + suffix;
  }

  // 只采样最后 100ms 的屏幕位移（CSS px/ms）。抬手也计入时间，快拖后停住会自然变成轻放。
  function trackDrag(start) {
    const samples = [];
    function move(e) {
      const t = e.timeStamp;
      while (samples.length > 1 && samples[1].t <= t - 100) samples.shift();
      samples.push({ x: e.clientX, y: e.clientY, t });
    }
    move(start);
    return { move, release(e) {
      move(e);
      const a = samples[0], b = samples[1];
      const dt = e.timeStamp - a.t;
      // 窗口起点落在两个事件之间时插值，避免低帧率或长按后第一步被放大。
      const u = dt > 100 ? (dt - 100) / (b.t - a.t) : 0;
      return Math.hypot(e.clientX - a.x - u * (b.x - a.x), e.clientY - a.y - u * (b.y - a.y)) /
        Math.max(24, Math.min(dt, 100));
    } };
  }

  function stop(name) {
    const el = players.get(name);
    if (!el) return;
    players.delete(name);
    try { el.pause(); el.currentTime = 0; } catch (_) {}
  }
  function play(name, value) {
    if (document.hidden) return;
    let clip, volume = 1;
    if (name === 'deal') {
      stop('shuffle');
      const now = performance.now(), interval = now - lastDeal;
      lastDeal = now;
      clip = interval < 320 ? choose('deal-fast', 5) : value === 'pick' ? choose('deal-pick', 4) : choose('deal', 8);
      if (interval < 180) volume = .78;
      name = deals[dealIndex++ % deals.length];
    } else if (name === 'drop') {
      const speed = Number.isFinite(value) ? value : .5;
      clip = choose(speed < .22 ? 'drop-soft' : speed < .85 ? 'drop' : 'drop-fast', 4);
      volume = .83 + .17 * Math.min(1, speed / 1.4);
      name = drops[dropIndex++ % drops.length];
    } else if (name === 'shuffle') {
      const size = shuffleSizes.find(n => value >= n);
      clip = choose(size ? 'shuffle-' + size : 'shuffle', 3);
    } else if (name === 'flip' || name === 'turn' || name === 'undo') {
      clip = choose(name, 3);
    }
    const el = document.getElementById(name + '-audio');
    if (!el) return;
    stop(name);
    players.set(name, el);
    try {
      if (clip) {
        const src = 'assets/audio/' + clip + '.mp3';
        if (el.getAttribute('src') !== src) el.src = src;
        el.volume = volume;
      }
      el.currentTime = 0;
      const result = el.play();
      if (result && result.catch) result.catch(() => {});
    } catch (_) {}
    return clip;
  }
  // 翻面立即开始。等这张牌的双击窗口过去再播放落定声，别的牌互不取消。
  function cancelFlip(card) {
    clearTimeout(pending.get(card));
    pending.delete(card);
    // 翻到一半被拖走，真正放下时才响。
    if (flipping === card) {
      stop('flip');
      flipping = null;
    }
  }
  function flip(card, delay) {
    cancelFlip(card);
    pending.set(card, setTimeout(() => {
      pending.delete(card);
      if (card.isConnected && card.closest('.scene.is-active')) {
        flipping = card;
        play('flip');
      }
    }, delay + 1));
  }
  function clear() {
    lastDeal = -Infinity;
    flipping = null;
    pending.forEach(id => clearTimeout(id));
    pending.clear();
    players.forEach((el,name) => stop(name));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  M.sounds = { play, stop, flip, cancelFlip, clear, trackDrag };
})(window.MoKa);
