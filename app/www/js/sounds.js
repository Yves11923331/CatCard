/* 牌桌拟音剪自 Kenney Casino Audio 1.1 (CC0)。星骰按实际接触合成，旧播放器作回退。 */
(function (M) {
  'use strict';
  const players = new Map();
  const pendingFlips = new Map();
  const bags = new Map();
  const deals = ['deal', 'deal-2', 'deal-3'];
  const drops = ['drop', 'drop-2'];
  const lifts = ['fanLift', 'fanLift-2'];
  const fanClips = new Map([
    ['fanOpen', 'fan-open'], ['fanClose', 'fan-close'],
    ['fanLift', 'fan-lift'], ['fanLift-2', 'fan-lift-2']
  ]);
  const shuffleSizes = [36, 28, 22, 17, 13, 10, 8, 6, 5, 4, 3, 2];
  let dealIndex = 0, dropIndex = 0, liftIndex = 0, soundingCard = null, lastDeal = -Infinity;

  // 同页两桌共享预载；不在手势中换源，也不随扇面卸载而截断收牌的轻叩。
  for (const [name, clip] of fanClips) {
    const id = name + '-audio';
    if (document.getElementById(id)) continue;
    const el = document.createElement('audio');
    el.id = id;
    el.preload = 'auto';
    el.src = 'assets/audio/' + clip + '.mp3';
    document.body.appendChild(el);
  }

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

  // 晶钻、珠光、玛瑙、暗金、星砂、雾凇：骰体共振频率比例、棱角硬度、余振长度。
  const materials = {
    prism: [1.08, 1, 1.06], pearl: [.97, .73, .88], agate: [.87, .94, 1],
    gilt: [1.02, .92, 1.24], nebula: [.95, .84, .98], frost: [1.03, .68, .81]
  };
  let context, cast;
  // 只用于合成接触噪声；同画面纹理一样，不取用占卜随机源。
  let grain = 92761;
  function noise() {
    grain = (Math.imul(grain, 1664525) + 1013904223) | 0;
    return grain / 2147483648;
  }

  // 一次触碰只需一个短立体声缓冲。桌面低频和骰体的非谐振动各自衰减，
  // 滚过棱角时压低高频，留下稍长的摩擦声；不预排弹跳次数或滚动节拍。
  function contact(kind, force, pan, volume) {
    const [pitch, hardness, sustain] = cast.material;
    const clack = kind === 'clack', roll = kind === 'roll', wall = kind === 'wall';
    const rate = 24000, length = Math.round(rate * (clack ? .049 : .075));
    const buffer = context.createBuffer(2, length, rate);
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    const edge = hardness * (.63 + .37 * force) * (roll ? .43 : 1);
    const body = pitch * (1 + .075 * noise());
    const board = (wall ? 1.47 : 1) * (1 + .06 * noise() + .035 * pan);

    // 每个模态都是阻尼冲激响应。高频先消失，避免持续的纯音。
    function mode(hz, ms, gain) {
      const decay = Math.exp(-1000 / (ms * rate));
      const w = 2 * Math.PI * hz / rate;
      const a = 2 * decay * Math.cos(w), b = decay * decay;
      let prev = 0, sample = gain * Math.sin(w);
      for (let i = 1; i < length; i++) {
        left[i] += sample;
        const next = a * sample - b * prev;
        prev = sample;
        sample = next;
      }
    }
    if (!clack) {
      mode(226 * board, 12, wall ? .18 : .34);
      mode(483 * board, 8.3, .28 + .07 * noise());
      mode(827 * board, 5.6, wall ? .34 : .19);
    }
    const strike = clack ? 1.35 : 1;
    mode(1290 * body, 4.8 * sustain, .33 * strike * (roll ? .44 : 1));
    mode(2140 * body, 3.7 * sustain, .41 * edge * strike);
    mode((3380 + 220 * noise()) * body, 2.1 * sustain, .28 * edge);
    if (clack) mode((1680 + 160 * noise()) * body, 4.1 * sustain, .37);

    let grit = 0, envelope = edge * (roll ? .48 : .95);
    const fade = Math.exp(-1 / (rate * (roll ? .009 : .0026)));
    for (let i = 1; i < length; i++) {
      grit += (.27 + .45 * edge) * (noise() - grit);
      left[i] += envelope * grit;
      envelope *= fade;
    }
    // 左右等功率分配，近场一次很轻的反射；倒序写回保留原始波形。
    const level = volume * (roll ? .32 : .51) * Math.pow(force, .63) * (1 + .09 * noise());
    const l = level * Math.sqrt(.5 - .36 * pan), r = level * Math.sqrt(.5 + .36 * pan);
    const delay = Math.round(rate * (.008 + .002 * noise()));
    for (let i = length - 1; i >= 0; i--) {
      const x = left[i], echo = i >= delay ? .095 * left[i - delay] : 0;
      const headroom = 1 / (1 + .16 * x * x);
      left[i] = l * x * headroom + r * echo;
      right[i] = r * x * headroom + l * echo;
    }
    return buffer;
  }

  function stopDice() {
    if (!cast) return;
    for (const source of cast.voices) {
      try { source.stop(); source.disconnect(); } catch (_) {}
    }
    cast = null;
  }
  function fallback(current) {
    // 异步 resume 失败时可能已经切场或重新投掷，不能让旧录音补响。
    if (cast !== current) return;
    stopDice();
    play('star-dice');
  }
  function diceStart(finish, power = .5) {
    stop('star-dice');
    const el = document.getElementById('star-dice-audio');
    if (document.hidden || el?.muted || el?.volume === 0) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return play('star-dice');
    const current = cast = {
      el, material: materials[finish] || materials.prism, voices: new Set(), last: new Map(), next: 0
    };
    try {
      if (!context || context.state === 'closed') context = new Audio({latencyHint: 'interactive'});
      if (context.state !== 'running') context.resume().catch(() => fallback(current));
      // 手中三骰松开的轻碰；其后的每一声都由物理接触触发。
      diceHit('clack', .24 + .36 * Math.max(0, Math.min(1, power)), .14 * noise());
    } catch (_) { fallback(current); }
  }
  function diceHit(kind, strength, pan = 0) {
    if (!cast || document.hidden || cast.el?.muted || !(strength > 0)) return;
    const volume = cast.el?.volume ?? 1;
    if (!volume) return;
    const {voices, last} = cast;
    pan = Math.max(-1, Math.min(1, pan)) || 0;
    const now = context.currentTime, key = kind + Math.round(pan);
    // 只合并同方位的密集接触；低帧率一帧内可同时碰到不同边壁或落桌。
    if (voices.size >= 12 || cast.next - now > .018 ||
        now - last.get(key) < (kind === 'roll' ? .044 : .012)) return;
    last.set(key, now);
    // 同帧撞击错开几个毫秒，避免几颗骰子的起音叠成削波的单响。
    const when = Math.max(now, cast.next);
    cast.next = when + .003 + .001 * noise();
    try {
      const source = context.createBufferSource();
      source.buffer = contact(kind, Math.min(strength, 1), pan, volume / Math.sqrt(1 + .18 * voices.size));
      source.connect(context.destination);
      source.onended = () => { voices.delete(source); source.disconnect(); };
      voices.add(source);
      source.start(when);
    } catch (_) { fallback(cast); }
  }

  function stop(name) {
    if (name === 'star-dice') stopDice();
    if (name === 'flip') soundingCard = null;
    const el = players.get(name);
    if (!el) return;
    players.delete(name);
    try { el.pause(); el.currentTime = 0; } catch (_) {}
  }
  function play(name, value) {
    if (document.hidden) return;
    let clip, volume = 1;
    if (fanClips.has(name)) {
      if (name === 'fanLift') name = lifts[liftIndex++ % lifts.length];
      clip = fanClips.get(name);
    } else if (name === 'deal') {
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
    if (name === 'flip' && (el.muted || el.volume === 0)) return;
    players.set(name, el);
    try {
      if (clip && !fanClips.has(name)) {
        const src = 'assets/audio/' + clip + '.mp3';
        if (el.getAttribute('src') !== src) el.src = src;
        if (name === 'flip') {
          // 揭牌用原声，盖回时把同组纸声压低一点；不改播放器的音量或静音设置。
          try {
            el.preservesPitch = false;
            el.playbackRate = value === false ? .9 : 1;
          } catch (_) {} // 不支持变速的 WebView 仍可播放原声。
        } else el.volume = volume;
      }
      el.currentTime = 0;
      const result = el.play();
      if (result && result.catch) result.catch(() => {});
    } catch (_) {}
    return clip;
  }
  // 牌越过侧面、开始落下时起声。快速双击或拖走只取消这张牌。
  function cancelFlip(card) {
    clearTimeout(pendingFlips.get(card));
    pendingFlips.delete(card);
    if (soundingCard === card) stop('flip');
  }
  function flip(card, faceUp) {
    cancelFlip(card);
    if (document.hidden) return;
    pendingFlips.set(card, setTimeout(() => {
      pendingFlips.delete(card);
      if (!card.isConnected || !card.closest('.scene.is-active')) return;
      if (play('flip', faceUp)) soundingCard = card;
    }, 301)); // 避开 300ms 双击边界。
  }
  function clear() {
    stopDice();
    // 切场或退后台后释放移动端音频输出；同一桌连续投掷仍复用上下文。
    if (context) {
      try { context.close().catch(() => {}); } catch (_) {}
      context = null;
    }
    lastDeal = -Infinity;
    pendingFlips.forEach(id => clearTimeout(id));
    pendingFlips.clear();
    players.forEach((el,name) => stop(name));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  M.sounds = { play, stop, flip, cancelFlip, clear, trackDrag, diceStart, diceHit };
})(window.MoKa);
