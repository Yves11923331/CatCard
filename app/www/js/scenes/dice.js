/* 占星与周易共用水晶投影。所有面都固定在模型上，只有掷骰时才请求帧。 */
(function (win) {
  'use strict';
  const M = win.MoKa, RND = M.random;
  const key = 'moka.crystal.v1';
  const ids = ['planet', 'sign', 'house', 'yao'];
  const labels = ['行星', '星座', '宫位', '周易'];
  const defaults = ['#c85880', '#7758ca', '#218e9d', '#117e78'];
  const valid = s => typeof s === 'string' && /^#[\da-f]{6}$/i.test(s);
  let saved;
  try { saved = JSON.parse(win.localStorage.getItem(key)); } catch (_) {}
  const colors = ids.map((id,i) => saved && valid(saved[id]) ? saved[id] : defaults[i]);
  const names = [
    '太阳 月亮 水星 金星 火星 木星 土星 天王星 海王星 冥王星 北交点 南交点',
    '白羊座 金牛座 双子座 巨蟹座 狮子座 处女座 天秤座 天蝎座 射手座 摩羯座 水瓶座 双鱼座',
    '第一宫 第二宫 第三宫 第四宫 第五宫 第六宫 第七宫 第八宫 第九宫 第十宫 第十一宫 第十二宫'
  ].map(s => s.split(' '));
  const cues = [
    '自我表达 情绪需求 沟通与思考 爱与价值 行动力 成长机会 责任与边界 自由与变革 想象与理想 深层转变 成长方向 习惯模式',
    '直接果断 稳健务实 灵活好奇 细腻体贴 热情自信 细致有序 公平协调 深入专注 开放乐观 自律耐心 独立创新 感性包容',
    '自我形象 金钱与资源 学习与交流 家庭与根基 创作与恋爱 日常与健康 伴侣与合作 亲密与共享 远行与深造 事业与声望 社群与愿景 独处与潜意识'
  ].map(s => s.split(' '));

  // 24 × 24 的线刻图案：不使用可能被系统替换为 emoji 或空框的占星字符。
  const glyphs = [[
    'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M11 12h2',
    'M16 2a10 10 0 0 0 0 20Q4 12 16 2Z',
    'M7 2q5 8 10 0M17 11a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 16v6m-4-3h8',
    'M18 9a6 6 0 1 1-12 0 6 6 0 1 1 12 0M12 15v7M8 19h8',
    'M15 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0M13.5 10.5 21 3h-7m7 0v7',
    'M5 8C2 2 13 1 11 8q-1 4-7 7h17M16 3v18',
    'M8 2v16M4 6h8M8 14c4-9 12-6 9-1s-5 9 1 8',
    'M5 4v11M19 4v11M5 9h14M12 3v12M15 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    'M4 5q0 10 8 10t8-10M12 2v20M8 19h8M2 7l2-3 2 3M18 7l2-3 2 3',
    'M15.5 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M4 7a8 8 0 0 0 16 0M12 15v7M8 19h8',
    'M7 15C-6 0 30 0 17 15M7 15a3 3 0 1 1-1-.7M17 15a3 3 0 1 0 1-.7',
    'M7 9C-6 24 30 24 17 9M7 9a3 3 0 1 0-1 .7M17 9a3 3 0 1 1 1 .7'
  ],[
    'M5 10C-3 3 12-5 12 16v5M19 10C27 3 12-5 12 16',
    'M3 3q9 10 18 0M18.5 14.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0',
    'M4 3q8 3 16 0M4 21q8-3 16 0M8 5v14M16 5v14',
    'M21 6C15 3 3 4 3 10a3.5 3.5 0 1 0 7 0q0-4-5-4M3 18c6 3 18 2 18-4a3.5 3.5 0 1 0-7 0q0 4 5 4',
    'M10 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M9 14C-2-5 26 0 17 14q-5 10 4 5',
    'M2 4q2 0 2 4v9M4 8q5-9 5 0v9M9 8q5-9 5 0v6q0 6 7 7M14 12c6-12 12 3-3 9',
    'M2 20h20M2 15h7a6 6 0 1 1 6 0h7',
    'M2 4q2 0 2 4v9M4 8q5-9 5 0v9M9 8q5-9 5 0v6q0 7 7 4m-4-2 4 2-2 4',
    'M3 21 20 4H9m11 0v11M4 11l9 9',
    'M2 5q4-4 5 2v8M7 9q4-11 6-2l2 8c1 7 10 2 6-3s-7 8-12 9',
    'M2 10l5-4 2 4 5-4 2 4 5-4M2 18l5-4 2 4 5-4 2 4 5-4',
    'M5 3q7 9 0 18M19 3q-7 9 0 18M3 12h18'
  ]].map(group => group.map(path => new Path2D(path)));

  const { sin, cos, PI } = Math, TAU = 2 * PI;
  const rx = ([x,y,z],a) => [x,y*cos(a)-z*sin(a),y*sin(a)+z*cos(a)];
  const ry = ([x,y,z],a) => [z*sin(a)+x*cos(a),y,z*cos(a)-x*sin(a)];
  const rz = ([x,y,z],a) => [x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),z];

  // 单位外接球：一个正面及其邻面，再将半球翻转得到背面。六面骰对面和为 7。
  function model(cube) {
    const n = cube ? 4 : 5, z = cube ? 1 / Math.sqrt(3) : Math.sqrt((5 + 2 * Math.sqrt(5)) / 15);
    const r = Math.sqrt(1-z*z), step = TAU/n, a = cube ? PI/2 : Math.acos(1/Math.sqrt(5));
    const faces = [];
    function face(value,x,b,y) {
      const twist = !cube && x ? PI : 0;
      const turn = p => ry(rz(rx(rz(p,twist),x),b),y);
      const vertices = [];
      for (let i=0;i<n;i++) {
        const t = PI/2 + (i+.5)*step;
        vertices.push(turn([r*cos(t),r*sin(t),z]));
      }
      faces[value] = { value, angles:[-y,-b,-x,-twist], vertices, u:turn([1,0,0]), v:turn([0,1,0]), normal:turn([0,0,1]) };
    }
    face(0,0,0,0);
    if (cube) {
      [1,2,4,3].forEach((k,i) => face(k,-a,i*step,0));
    } else {
      for (let i=0;i<n;i++) {
        face(i+1,-a,i*step,0);
        face(i+6,-a,i*step+PI,PI);
      }
    }
    face(cube ? 5 : 11,0,cube ? 0 : PI,PI);
    return {faces,z,r};
  }
  const twelve = model(false), six = model(true);

  // 周易骰的坐标是当前面的局部平面，点数和反光都随面转动。
  function crystalFace(ctx, value, hex, light, front) {
    const a = 1 / Math.sqrt(3);
    ctx.scale(a,a);
    function edge(r,corner) {
      ctx.beginPath();
      ctx.moveTo(0,-r);
      ctx.arcTo(r,-r,r,0,corner); ctx.arcTo(r,r,0,r,corner);
      ctx.arcTo(-r,r,-r,0,corner); ctx.arcTo(-r,-r,0,-r,corner);
      ctx.closePath();
    }
    const body = ctx.createLinearGradient(-.8,-1,.65,1);
    body.addColorStop(0,'#eaffffa8'); body.addColorStop(.16,hex+'c8');
    body.addColorStop(.55,hex); body.addColorStop(.84,hex+'bc'); body.addColorStop(1,'#eefffeb5');
    edge(1,.31);ctx.fillStyle=body;ctx.fill();
    ctx.strokeStyle='#fffffde0';ctx.lineWidth=.026;ctx.stroke();
    const shade=ctx.createLinearGradient(-.72,-1,.74,.93);
    shade.addColorStop(0,'#ffffff8c');shade.addColorStop(.25,'#ffffff0a');
    shade.addColorStop(.48,'#13204525');shade.addColorStop(.78,'#05153162');shade.addColorStop(1,'#f2ffff40');
    edge(.88,.24);ctx.fillStyle=shade;ctx.fill();
    ctx.strokeStyle='#fff6d886';ctx.lineWidth=.024;ctx.stroke();
    ctx.save();ctx.clip();
    const gleam=ctx.createLinearGradient(-.5,-1,.35,.91);
    gleam.addColorStop(0,'#ffffff87');gleam.addColorStop(.32,'#ffffff05');
    gleam.addColorStop(.33,'#ffffff28');gleam.addColorStop(.7,'#ffffff00');gleam.addColorStop(1,'#d9fff550');
    ctx.fillStyle=gleam;ctx.fillRect(-1,-1,2,2);ctx.restore();
    ctx.beginPath();ctx.moveTo(-.86,-.54);ctx.quadraticCurveTo(-.9,-.87,-.52,-.87);
    ctx.strokeStyle='#ffffffcc';ctx.lineWidth=.045;ctx.stroke();
    const points = [];
    if (value%2) points.push([0,0]);
    if (value>=2) points.push([-.46,-.46],[.46,.46]);
    if (value>=4) points.push([-.46,.46],[.46,-.46]);
    if (value===6) points.push([-.46,0],[.46,0]);
    ctx.globalAlpha=front ? 1 : .52;
    for (const [x,y] of points) {
      const radius=value===1 ? .245 : .153;
      const pearl=ctx.createRadialGradient(x-.045,y-.055,.005,x,y,radius);
      pearl.addColorStop(0,light?'#62728c':'#ffffff');
      pearl.addColorStop(.72,light?'#18243c':'#fff4d7');
      pearl.addColorStop(1,light?'#091324':'#dbb776');
      ctx.beginPath();ctx.arc(x,y,radius+.025,0,TAU);ctx.fillStyle='#0b142965';ctx.fill();
      ctx.beginPath();ctx.arc(x,y+.012,radius,0,TAU);ctx.fillStyle=pearl;ctx.fill();
      ctx.lineWidth=.017;ctx.strokeStyle='#fffbeaac';ctx.stroke();
    }
  }

  function mark(ctx,k,value,ink,scale) {
    ctx.scale(scale/12,scale/12);
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineWidth = 2;
    if (k<2) {
      ctx.translate(-12,-12);
      ctx.stroke(glyphs[k][value]);
    } else {
      ctx.font = 'bold 21px serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(value+1),0,7,21);
      if (k===2 && (value===5 || value===8)) ctx.fillRect(-3,9,6,1);
    }
  }

  function draw(canvas,k,from,to,t) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cube = k===3, {faces,z,r} = cube ? six : twelve;
    const [y,b,x,twist] = faces[to].angles.map((a,i) => a+(faces[from].angles[i]-a)*(1-t));
    const spin = TAU*(1-t), tilt = cube ? .32 : .105;
    const turn = p => ry(rx(rz(rx(rz(ry(p,y+spin),b+(k%2 ? spin : -spin)),x),twist),cube ? -tilt : tilt),-tilt);
    const hex = colors[k];
    const [red,green,blue] = hex.slice(1).match(/../g).map(h => parseInt(h,16));
    const light = .299*red+.587*green+.114*blue > 151;
    const ink = light ? '#1a1425' : '#fffae8';
    ctx.clearRect(0,0,320,320);
    ctx.save();
    ctx.translate(160,160);
    const size = cube ? 160 : 148;
    ctx.scale(size,size);
    ctx.lineJoin = ctx.lineCap = 'round';
    function polygon(points,scale) {
      ctx.beginPath();
      points.forEach(([px,py]) => ctx.lineTo(px*scale,py*scale));
      ctx.closePath();
    }
    // 先绘背面与暗棱，再透叠正面晶体、切边和反射。正交投影下整个刻纹共用面的仿射基。
    for (const rear of [true,false]) for (const f of faces) {
      const [nx,ny,nz] = turn(f.normal);
      if ((nz<0)!==rear || Math.abs(nz)<.001) continue;
      const pts = f.vertices.map(turn);
      if (cube) {
        const u = turn(f.u), v = turn(f.v);
        ctx.save();
        ctx.transform(u[0],u[1],v[0],v[1],nx*z,ny*z);
        if (rear) {
          ctx.fillStyle=hex+'7a';ctx.fillRect(-z*.93,-z*.93,z*1.86,z*1.86);
        } else crystalFace(ctx,f.value+1,hex,light,nz>.78);
        ctx.restore();
        continue;
      }
      polygon(pts,1);
      ctx.fillStyle = hex + (rear ? '88' : 'bb');
      ctx.fill();
      ctx.lineWidth = rear ? .011 : .018;
      ctx.strokeStyle = rear ? '#15112833' : '#ffffffad';
      ctx.stroke();
      if (rear) continue;
      const shine = ctx.createLinearGradient(nx*z-.21,ny*z-.45,nx*z+.2,ny*z+.54);
      const bright = -nx*.55-ny*.74;
      shine.addColorStop(0,`rgba(255,255,255,${.4+.29*bright})`);
      shine.addColorStop(.32,`rgba(255,255,255,${.09+.08*bright})`);
      shine.addColorStop(.68,`rgba(12,6,41,${.16-.15*bright})`);
      shine.addColorStop(1,'#fffaff60');
      ctx.fillStyle = shine;
      ctx.fill();
      const u = turn(f.u), v = turn(f.v);
      ctx.save();
      ctx.transform(u[0],u[1],v[0],v[1],nx*z,ny*z);
      const local = f.vertices.map((_,i) => {
        const a = PI/2+(i+.5)*TAU/pts.length;
        return [r*cos(a),r*sin(a)];
      });
      local.forEach(([ax,ay],i) => {
        const [bx,by] = local[(i+1)%local.length];
        polygon([[ax,ay],[bx,by],[bx*.88,by*.88],[ax*.88,ay*.88]],1);
        ctx.fillStyle = pts[i][1]<pts[(i+1)%pts.length][1] ? '#20093128' : '#ffffff59';
        ctx.fill();
      });
      polygon(local,.89);
      ctx.lineWidth = .009;
      ctx.strokeStyle = '#ffffffa8';
      ctx.stroke();
      ctx.globalAlpha = nz>.78 ? 1 : .45;
      mark(ctx,k,f.value,ink,r*.55);
      ctx.restore();
    }
    ctx.restore();
  }

  const byId = id => document.getElementById(id);
  function scene(yao) {
    const kinds = yao ? [3] : [0,1,2];
    const values = yao ? [0] : [0,3,6];
    let root, dice, frame = null, rolled = false;
    const gem = k => `<canvas width="320" height="320" role="img" data-die="${ids[k]}"></canvas>`;
    const el = sel => root.querySelector(sel);
    function init() {
      const host = byId(yao ? 'zy-crystal' : 'crystal-dice');
      if (!host || host===root) return;
      stop();
      root = host;
      if (yao) root.innerHTML = gem(3);
      else {
        root.innerHTML = `<div class="lib-head">
          <button type="button" class="btn-mini cr-back">‹ 返回</button><div class="lib-title">占星骰</div>
          <button type="button" class="btn-mini cr-colors" aria-controls="cr-palette" aria-expanded="false">调色</button></div>
          <div class="cr-scroll"><div class="cr-body">
            <button type="button" class="cr-sky" aria-label="同时掷出三颗占星骰">
              <span class="cr-orbit"></span>${kinds.map(gem).join('')}
            </button>
            <div class="cr-result" role="status" aria-atomic="true"></div>
            <div id="cr-palette" hidden>${ids.map((id,i) => `<label>${labels[i]}<input type="color" data-color="${id}" value="${colors[i]}"></label>`).join('')}
              <button type="button" class="cr-reset">恢复默认颜色</button></div>
            <button type="button" class="cr-roll">三骰同掷</button>
          </div></div>`;
        el('.cr-back').onclick = () => { if (!back()) M.app.gotoScene('table'); };
        el('.cr-colors').onclick = () => palette(el('#cr-palette').hidden);
        el('.cr-sky').onclick = el('.cr-roll').onclick = roll;
        const inputs = Array.from(root.querySelectorAll('[data-color]'));
        inputs.forEach((input,i) => {
          input.onchange = input.oninput = () => {
            if (!valid(input.value) || input.value===colors[i]) return;
            colors[i] = input.value;
            save();
          };
        });
        el('.cr-reset').onclick = () => {
          inputs.forEach((input,i) => { input.value = colors[i] = defaults[i]; });
          save();
        };
      }
      dice = Array.from(root.querySelectorAll('canvas'));
      settle();
    }
    function palette(open) {
      el('#cr-palette').hidden = !open;
      el('.cr-result').hidden = open;
      el('.cr-colors').setAttribute('aria-expanded',String(open));
      el('.cr-colors').textContent = open ? '完成' : '调色';
      el('.cr-roll').textContent = open ? '完成调色' : '三骰同掷';
      el('.cr-sky').disabled = open;
    }
    function back() {
      if (!root || el('#cr-palette').hidden) return false;
      palette(false);
      return true;
    }
    function render() {
      init();
      if (root && frame===null) settle();
    }
    function settle() {
      root.setAttribute('aria-busy','false');
      dice.forEach((canvas,i) => {
        const k = kinds[i], v = values[i];
        draw(canvas,k,v,v,1);
        canvas.dataset.value = v+1;
        canvas.setAttribute('aria-label',labels[k]+'：'+(yao ? (v+1)+'点' : names[k][v]));
      });
      if (yao) return;
      el('.cr-roll').disabled = el('.cr-colors').disabled = false;
      el('.cr-roll').textContent = el('#cr-palette').hidden ? '三骰同掷' : '完成调色';
      el('.cr-result').innerHTML = `<div class="cr-trio">${values.map((v,i) =>
        `<div><small>${labels[i]}</small><strong>${rolled ? names[i][v] : ['动力','方式','领域'][i]}</strong></div>`).join('')}</div>` +
        `<p>${rolled ? `在${cues[2][values[2]]}方面，以${cues[1][values[1]]}的方式，关注${cues[0][values[0]]}。` : '想好一个问题，轻触水晶或下方按钮。'}</p>`;
    }
    function roll() {
      init();
      if (!root || frame!==null) return;
      if (!yao && back()) return;
      const next = kinds.map(() => RND.int(yao ? 6 : 12));
      function finish() {
        frame = null;
        rolled = true;
        next.forEach((v,i) => { values[i] = v; });
        settle();
        if (yao && M.zhouyi) M.zhouyi.setYao(values[0]+1);
      }
      if (!win.requestAnimationFrame || (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        finish();
        return;
      }
      root.setAttribute('aria-busy','true');
      if (!yao) {
        el('.cr-roll').disabled = el('.cr-colors').disabled = true;
        el('.cr-roll').textContent = '投掷中…';
      }
      let start;
      function step(now) {
        if (start===undefined) start = now;
        const p = (now-start)/(yao ? 610 : 810);
        if (p>=1) { finish(); return; }
        dice.forEach((canvas,i) => {
          const q = Math.min(1,p*(1.12-.06*i));
          draw(canvas,kinds[i],values[i],next[i],1-(1-q)**2);
        });
        frame = win.requestAnimationFrame(step);
      }
      frame = win.requestAnimationFrame(step);
    }
    function stop() {
      if (frame!==null) {
        win.cancelAnimationFrame(frame);
        frame = null;
        settle();
      }
      if (!yao) back();
    }
    return yao ? {init,render,roll,stop} : {init,render,roll,stop,back};
  }
  function save() {
    const data = {};
    ids.forEach((id,i) => { data[id] = colors[i]; });
    try { win.localStorage.setItem(key,JSON.stringify(data)); } catch (_) {
      if (M.ui) M.ui.toast('当前颜色仅本次有效');
    }
    M.dice.render();
    M.zhouyiDice.render();
  }
  M.dice = scene(false);
  M.zhouyiDice = scene(true);
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) { M.dice.stop(); M.zhouyiDice.stop(); }
  });
})(window);
