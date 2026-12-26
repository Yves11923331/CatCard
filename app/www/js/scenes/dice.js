/* 占星用十二面体水晶投影，周易用素墨立方体投影。只有掷骰时才请求帧。 */
(function (win) {
  'use strict';
  const M = win.MoKa, RND = M.random;
  const key = 'moka.crystal.v1';
  const ids = ['planet', 'sign', 'house', 'yao'];
  const labels = ['行星', '星座', '宫位', '周易'];
  const suites = [
    ['星云', '#ca466f', '#7044c8', '#108c9c'], ['极光', '#198678', '#157abe', '#6545ad'],
    ['琥珀', '#c87524', '#993948', '#335771'], ['月白', '#b9cddd', '#8d92c9', '#34718d'],
    ['蔷薇', '#b63762', '#d28083', '#853f73'], ['孔雀', '#15675e', '#254797', '#c79148']
  ];
  const inks = [['松烟','#272927'],['朱砂','#ae392d'],['黛青','#264d60'],['松石','#266350'],['赭石','#884b32'],['雅紫','#634569']];
  const defaults = [...suites[0].slice(1), inks[0][1]];
  const valid = s => typeof s === 'string' && /^#[\da-f]{6}$/i.test(s);
  let saved;
  try { saved = JSON.parse(win.localStorage.getItem(key)); } catch (_) {}
  const colors = ids.map((id,i) => saved && valid(saved[id]) ? saved[id].toLowerCase() : defaults[i]);
  // 渐变末色默认随主色变化；旧版只存了四个主色，不覆盖用户原来的选择。
  const ends = [0,1,2].map(i=>saved && valid(saved.ends?.[i]) ? saved.ends[i] : null);
  const transparency = [0,1,2].map(i=>{
    const n=saved?.transparency?.[i];
    return Number.isInteger(n) && n>=0 && n<=80 ? n : 38;
  });
  function endColor(i) {
    if(ends[i]) return ends[i];
    const [h,s,v]=hsv(colors[i],0);
    return toHex((h+[316,319,45][i])%360, Math.min(1,s*1.14),Math.max(.4,v*.86));
  }
  const lexicon = M.diceLexicon;

  // 24 × 24 的线刻图案：不使用可能被系统替换为 emoji 或空框的占星字符。
  const paths = [[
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
  ]];
  const glyphs = paths.map(group => group.map(path => new Path2D(path)));

  const { sin, cos, PI } = Math, TAU = 2 * PI;
  const rx = ([x,y,z],a) => [x,y*cos(a)-z*sin(a),y*sin(a)+z*cos(a)];
  const ry = ([x,y,z],a) => [z*sin(a)+x*cos(a),y,z*cos(a)-x*sin(a)];
  const rz = ([x,y,z],a) => [x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),z];

  // 单位外接球：十二面体用于占星，立方体用于周易；后者相对面点数之和为 7。
  function model(cube) {
    const n = cube ? 4 : 5, z = cube ? 1 / Math.sqrt(3) : Math.sqrt((5 + 2 * Math.sqrt(5)) / 15);
    const r = Math.sqrt(1-z*z), step = TAU/n, a = cube ? PI/2 : Math.acos(1/Math.sqrt(5));
    const faces = [], local = Array.from({length:n}, (_,i) => {
      const t = PI/2 + (i+.5)*step;
      return [r*cos(t),r*sin(t),z];
    });
    function face(value,x,b,y) {
      const twist = !cube && x ? PI : 0;
      const turn = p => ry(rz(rx(rz(p,twist),x),b),y);
      faces[value] = { value, angles:[-y,-b,-x,-twist], u:turn([1,0,0]), v:turn([0,1,0]), normal:turn([0,0,1]) };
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
    return {faces,z,r,local};
  }
  const twelve = model(false), six = model(true);

  // 每个顶点只投影一次。相邻五边形共用顶点和棱线，不分别描边。
  function weld({faces,local,z}) {
    const vertices=[], edges=new Map();
    for(const face of faces) {
      face.indices=local.map(([x,y])=>{
        const p=face.normal.map((n,i)=>z*n+x*face.u[i]+y*face.v[i]);
        const found=vertices.findIndex(q=>p.every((n,i)=>Math.abs(n-q[i])<1e-8));
        return found<0 ? vertices.push(p)-1 : found;
      });
      face.indices.forEach((a,i)=>{
        const b=face.indices[(i+1)%5], id=Math.min(a,b)+':'+Math.max(a,b);
        if(!edges.has(id)) edges.set(id,{a,b,neighbors:[]});
        edges.get(id).neighbors.push(face.value);
      });
    }
    return {vertices,edges:[...edges.values()]};
  }
  const mesh=weld(twelve);

  const rgb = hex => hex.slice(1).match(/../g).map(h => parseInt(h,16));
  const mix = (a,b,t) => `rgb(${a.map((v,i)=>Math.round(v+(b[i]-v)*t)).join(',')})`;
  const luminance = ([r,g,b]) => .299*r+.587*g+.114*b;
  function gradient(ctx,x,y,x2,y2,stops) {
    const fill = ctx.createLinearGradient(x,y,x2,y2);
    stops.forEach(([at,color])=>fill.addColorStop(at,color));
    return fill;
  }
  function polygon(ctx,points,scale=1) {
    ctx.beginPath();
    points.forEach(([x,y]) => ctx.lineTo(x*scale,y*scale));
    ctx.closePath();
  }
  function dot(ctx,x,y,r,fill) {
    ctx.beginPath(); ctx.arc(x,y,r,0,TAU); ctx.fillStyle=fill; ctx.fill();
  }

  // 内缩立方体的投影轮廓外扩一圈圆弧，在三面交点也不留白缝。
  function porcelain(ctx,turn) {
    const hull = [];
    const axes = [[1,0,0],[0,1,0],[0,0,1]].map(turn);
    for (const [x,y] of axes) for (const d of [-1,1]) hull.push([x*d,y*d]);
    hull.sort((a,b)=>Math.atan2(a[1],a[0])-Math.atan2(b[1],b[0]));
    const pts = [];
    let x=0,y=0;
    for (const [dx,dy] of hull) { x+=dx; y+=dy; pts.push([x,y]); }
    const cx=pts[2][0]/2, cy=pts[2][1]/2;
    const bevel=.119, scale=2*(six.z-bevel);
    const angles=hull.map(([dx,dy])=>Math.atan2(dy,dx)-PI/2);
    ctx.beginPath();
    pts.forEach(([px,py],i)=>ctx.arc((px-cx)*scale,(py-cy)*scale,bevel,angles[i],angles[(i+1)%6]));
    ctx.closePath();
    ctx.fillStyle=gradient(ctx,-.4,-.7,.3,.78,[[0,'#fffffc'],[.45,'#f1efe6'],[.74,'#fffef8'],[1,'#d6d4c8']]);
    ctx.fill(); ctx.lineWidth=.012; ctx.strokeStyle='#9c9b8a4a'; ctx.stroke(); ctx.clip();
  }
  function porcelainFace(ctx,value,ink,nx,ny,nz) {
    ctx.scale(six.z,six.z);
    const light = Math.max(0,.78*nz-.48*nx-.38*ny);
    const shade = [209,208,197], glaze = [255,255,250];
    ctx.beginPath();
    const a=.97, edge=.77;
    ctx.moveTo(-edge,-a);
    for(let i=0;i<4;i++) {
      ctx.lineTo(edge,-a); ctx.quadraticCurveTo(a,-a,a,-edge); ctx.rotate(PI/2);
    }
    ctx.closePath();
    ctx.fillStyle=gradient(ctx,-.7,-1,.5,1,[[0,mix(shade,glaze,Math.min(1,light+.28))],[.7,mix(shade,glaze,light+.01)],[1,mix(shade,glaze,light+.12)]]);
    ctx.fill();
    ctx.fillStyle=gradient(ctx,-1,-1,.26,.83,[[0,'#ffffff2a'],[.14,'#ffffffdb'],[.2,'#ffffff36'],[.43,'#fffffd00'],[1,'#fffbec24']]);
    ctx.fill();
    ctx.lineWidth=.035;
    ctx.strokeStyle=gradient(ctx,0,-1,0,1,[[0,'#ffffffeb'],[.68,'#ffffff68'],[1,'#8279641c']]); ctx.stroke();
    // 极浅墨色仍保留暗色凹口，侧面弱化，正面点数始终最醒目。
    const rim = mix(ink,[32,29,24],.62);
    const pigment = gradient(ctx,0,-.65,0,.65,[[0,mix(ink,[0,0,0],.2)],[1,mix(ink,[255,255,255],.06)]]);
    ctx.globalAlpha = .42+.58*nz*nz;
    const points = [];
    if (value % 2 === 1) points.push([0, 0]);
    if (value >= 2) points.push([-.46, -.46], [.46, .46]);
    if (value >= 4) points.push([-.46, .46], [.46, -.46]);
    if (value === 6) points.push([-.46, 0], [.46, 0]);
    points.forEach(([x, y]) => {
      const radius=value===1 ? .19 : .145;
      dot(ctx,x,y+.021,radius+.012,'#ffffffbb');
      dot(ctx,x,y-.01,radius+.012,rim);
      dot(ctx,x,y+.004,radius-.013,pigment);
    });
  }

  function mark(ctx,k,value,ink,scale,weight) {
    ctx.save();
    ctx.scale(scale/12,scale/12);
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineWidth = weight;
    if (k<2) {
      ctx.translate(-12,-12);
      ctx.stroke(glyphs[k][value]);
    } else {
      ctx.font = 'bold 22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(value+1),0,7,21);
      if (k===2 && (value===5 || value===8)) ctx.fillRect(-3,9,6,1);
    }
    ctx.restore();
  }

  // 用屏幕坐标填充完整五边形，即使侧面几乎平行视线也不依赖接近奇异的变换矩阵。
  function glassSurface(ctx,points,k,base,end,nx,ny,nz) {
    const dark=[10,5,39], white=[255,250,255];
    const key = -.48*nx-.76*ny+.42*nz;
    const depth = .05+.24*(1-nz)+.26*Math.max(0,-key);
    polygon(ctx,points);
    // 用同一空间渐变贯穿各面；只降低玻璃的覆盖率，金属字、棱线和镜面光保持清晰。
    ctx.globalAlpha=1-transparency[k]/100;
    ctx.fillStyle=gradient(ctx,-.285,-.866,.285,.866,[
      [0,mix(base,white,.46+.24*key)], [.28,mix(base,white,.14+.14*key)],
      [.72,mix(end,dark,depth)], [1,mix(end,white,.44)]
    ]);
    ctx.fill(); ctx.globalAlpha=1;
    ctx.clip();
  }

  // 面内的光源方向来自世界坐标；转动时各棱边依次反光。
  function jewelFace(ctx,k,value,base,end,u,v,nz,flash) {
    const {local,r}=twelve;
    const lx = u[0]*.56+u[1]*.83, ly = v[0]*.56+v[1]*.83;
    const main = nz>.8, bright = (luminance(base)+luminance(end))*(1-transparency[k]/100)>311;
    polygon(ctx,local);
    ctx.fillStyle=gradient(ctx,-lx*r,-ly*r,lx*r,ly*r,[[0,'#ffffff87'],[.32,'#ffffff08'],[.7,'#11042827'],[1,'#dfffff48']]);
    ctx.fill();
    if(flash>0 && flash<1) {
      const offset=flash*2.3-1.15;
      ctx.fillStyle=gradient(ctx,offset-.3,0,offset+.3,.16,[[0,'#fff0'],[.47,'#fff7e879'],[1,'#fff0']]); ctx.fill();
    }
    for(let i=0;i<5;i++) {
      const [ax,ay]=local[i], [bx,by]=local[(i+1)%5];
      const shine = (1-(ax+bx)*lx-(ay+by)*ly)*.5;
      const m=[(ax+bx)*.32,(ay+by)*.32];
      polygon(ctx,[[ax,ay],[bx,by],m]);
      ctx.fillStyle=shine>.56 ? '#fff4ea20' : '#18063227'; ctx.fill();
      polygon(ctx,[[ax,ay],[ax*.44-bx*.1,ay*.44-by*.1],m]);
      ctx.fillStyle=shine>.45 ? '#ffffff21':'#15072622'; ctx.fill();
      polygon(ctx,[[ax,ay],[bx,by],[bx*.855,by*.855],[ax*.855,ay*.855]]);
      ctx.fillStyle=`rgba(255,251,238,${.04+.65*shine**3})`; ctx.fill();
      if(main) {
        dot(ctx,ax*.72,ay*.72,.018,'#fff3c9');
        dot(ctx,ax*.625,ay*.625,.007,'#fff3c9');
      }
    }
    polygon(ctx,local,.858); ctx.lineWidth=.007; ctx.strokeStyle='#fff4e1a5'; ctx.stroke();
    if(nz<.09) return;
    ctx.globalAlpha=main ? 1 : .11+.44*nz;
    const scale=r*(main ? .57 : .48);
    ctx.save(); ctx.translate(0,.022);
    mark(ctx,k,value,bright ? '#fff9dfbf':'#140622bb',scale,2.95); ctx.restore();
    mark(ctx,k,value,bright ? '#231531' : gradient(ctx,0,-.3,0,.31,[[0,'#fffff8'],[.6,'#ffe7ad'],[1,'#fff9db']]),scale,2.12);
  }

  function drawEdges(ctx,points,projected,k) {
    ctx.beginPath();
    for(const {a,b,neighbors} of mesh.edges) {
      if(!neighbors.some(i=>projected[i].n[2]>0)) continue;
      ctx.moveTo(points[a][0],points[a][1]); ctx.lineTo(points[b][0],points[b][1]);
    }
    ctx.lineWidth=.018; ctx.strokeStyle='#36153872'; ctx.stroke();
    ctx.lineWidth=.011;
    ctx.strokeStyle=gradient(ctx,-.45,-.95,.45,.95,[[0,'#fffdea'],[.23,'#ffdba0'],[.43,'#cd9469'],[.6,'#fff4ca'],[.84,'#ce9f6b'],[1,'#fff8e6']]);
    ctx.stroke();
    const front=projected.find(o=>o.n[2]>.8);
    if(front) {
      const [x,y]=points[front.f.indices[[4,2,1][k]]];
      ctx.translate(x,y);
      const glow=ctx.createRadialGradient(0,0,0,0,0,.18);
      glow.addColorStop(0,'#fff0c5d9'); glow.addColorStop(1,'#ffdfab00');
      dot(ctx,0,0,.18,glow);
      polygon(ctx,[[0,-.128],[.015,-.016],[.105,0],[.015,.016],[0,.128],[-.015,.016],[-.105,0],[-.015,-.016]]);
      ctx.fillStyle='#fffef7'; ctx.fill();
    }
  }

  function draw(canvas,k,from,to,t,flash=0) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cube = k === 3, {faces,z} = cube ? six : twelve;
    const [y,b,x,twist] = faces[to].angles.map((a,i) => a+(faces[from].angles[i]-a)*(1-t));
    const spin = TAU*(1-t)*(cube ? 1 : 2), tilt = cube ? .32 : .065;
    // 周易是从骰子正上方俯视：结果面几乎正对镜头（顶面），只留一点倾斜露出瓷边。
    // 抛掷时绕水平轴翻滚，落定时收束到俯视姿态。
    const turn = cube
      ? p => {
          const rest = ry(rx(rz(rx(rz(ry(p,y),b),x),twist),.10),-.08);
          const airborne = TAU*(1-t);
          return rx(ry(rest, airborne*.5), -airborne);
        }
      : p => ry(rx(rz(rx(rz(ry(p,y+spin),b+(k%2 ? spin : -spin)),x),twist),tilt),-tilt);
    const base=rgb(colors[k]), end=cube ? null : rgb(endColor(k));
    ctx.clearRect(0,0,320,320);
    ctx.save();
    ctx.translate(160,160);
    const size = cube ? 149 : 151;
    ctx.scale(size,size);
    ctx.lineJoin = ctx.lineCap = 'round';
    if(cube) porcelain(ctx,turn);
    const projected=faces.map(f=>({f,n:turn(f.normal)}));
    const points=cube ? null : mesh.vertices.map(turn);
    // 透过正面能看见背棱与内层色散；不画背面的反字，避免干扰读数。
    if(!cube && transparency[k]) for (const {f,n} of projected) {
      if(n[2]>=0) continue;
      ctx.save();
      polygon(ctx,f.indices.map(i=>points[i]));
      ctx.lineWidth=.008; ctx.strokeStyle='#b6edff2b'; ctx.stroke();
      ctx.globalAlpha=.21;
      ctx.fillStyle=gradient(ctx,-.45,-.72,.45,.72,[[0,mix(end,[255,255,255],.74)],[.5,colors[k]+'28'],[1,endColor(k)]]);
      ctx.fill(); ctx.restore();
    }
    const visible=projected.filter(o=>o.n[2]>0).sort((a,b)=>a.n[2]-b.n[2]);
    for (const {f,n:[nx,ny,nz]} of visible) {
      const u=turn(f.u), v=turn(f.v);
      ctx.save();
      if(!cube) glassSurface(ctx,f.indices.map(i=>points[i]),k,base,end,nx,ny,nz);
      if(nz>.001) {
        ctx.transform(u[0],u[1],v[0],v[1],nx*z,ny*z);
        if(cube) porcelainFace(ctx,f.value+1,base,nx,ny,nz);
        else jewelFace(ctx,k,f.value,base,end,u,v,nz,flash);
      }
      ctx.restore();
    }
    if(!cube) drawEdges(ctx,points,projected,k);
    ctx.restore();
  }

  // 星盘矢量只生成一次，掷骰时由 CSS 旋转整层。
  function skyChart() {
    const ticks=Array.from({length:120},(_,i)=>`<path transform="rotate(${3*i})" d="M0 -140v${i%10===0?10:i%5===0?6:3}"/>`).join('');
    const stars=Array.from({length:96},(_,i)=>`<circle cx="${i*97%390-195}" cy="${i*i*31%337-168}" r="${i%9===0?1.15:.55}" opacity="${.35+i%5*.13}"/>`).join('');
    const compass=Array.from({length:8},(_,i)=>`<path transform="rotate(${i*45})" d="M0 -${i%2?11:22}L2 0H-2Z"/>`).join('');
    return `<svg class="cr-orbit" viewBox="-190 -170 380 340" aria-hidden="true" fill="#ffe6b7">
      ${stars}<g fill="none" stroke="currentColor" stroke-width=".8">
        <circle r="144"/><circle r="127"/><circle r="101" opacity=".48"/>${ticks}
        <path d="M0 -126L109 63H-109Z M0 126L109 -63H-109Z" opacity=".45"/>
        <path d="M-178 0H178M0 -156V156" opacity=".6"/>
      </g>${compass}<circle r="15" fill="none" stroke="currentColor" stroke-width=".65"/>
      <path id="cr-diamond" d="M-168 -9L-166 -2 -160 0 -166 2 -168 9 -170 2 -176 0 -170 -2Z"/><use href="#cr-diamond" x="336"/>
    </svg>`;
  }

  const clamp = n => Math.min(1,Math.max(0,n));
  function hsv(hex,previousHue) {
    const [r,g,b]=rgb(hex).map(v=>v/255), v=Math.max(r,g,b), d=v-Math.min(r,g,b);
    const h = !d ? previousHue : (360+60*(v===r ? (g-b)/d : v===g ? 2+(b-r)/d : 4+(r-g)/d))%360;
    return [h,v ? d/v : 0,v];
  }
  function toHex(h,s,v) {
    return '#'+[5,3,1].map(n=>{
      const k=(n+h/60)%6;
      return Math.round(255*v*(1-s*clamp(Math.min(k,4-k)))).toString(16).padStart(2,'0');
    }).join('');
  }

  function colorPanel(root,preview) {
    const panel=root.querySelector('#cr-palette'), el=sel=>panel.querySelector(sel);
    const all=sel=>Array.from(panel.querySelectorAll(sel));
    const swatch=c=>`<i style="--swatch:${c}"></i>`;
    panel.innerHTML=`<div class="cr-targets">${ids.map((id,i)=>`<button type="button" data-target="${id}">${swatch(colors[i])}${labels[i]}</button>`).join('')}</div>
      <div class="cr-sets" role="group" aria-label="三骰套色">${suites.map(([name,...cs],i)=>`<button type="button" data-suite="${i}"><span>${cs.map(swatch).join('')}</span>${name}</button>`).join('')}</div>
      <div class="cr-inks" hidden>${inks.map(([name,c])=>`<button type="button" data-ink="${c}">${swatch(c)}${name}</button>`).join('')}</div>
      <div class="cr-glass">
        <button type="button" class="cr-start">${swatch(colors[0])}主色</button>
        <button type="button" class="cr-end">${swatch(endColor(0))}渐变</button>
        <label>透明度<input type="range" min="0" max="80" class="cr-alpha"><output></output></label>
      </div>
      <div class="cr-sv" tabindex="0" role="group" aria-label="左右调饱和度，上下调明度"><i></i></div>
      <input type="range" class="cr-hue" min="0" max="360" aria-label="色相">
      <div class="cr-tools">
        <div class="cr-sample">${ids.map((id,i)=>`<input type="color" aria-label="系统选色：${labels[i]}" data-color="${id}" value="${colors[i]}">`).join('')}</div>
        <input type="text" class="cr-hex" spellcheck="false" autocomplete="off" autocapitalize="characters" maxlength="7" aria-label="十六进制色值">
        <button type="button" class="cr-undo">撤销</button><button type="button" class="cr-reset">恢复默认</button>
      </div>`;
    const inputs=all('[data-color]'), targets=all('[data-target]'), sets=all('[data-suite]'), pigments=all('[data-ink]');
    const field=el('.cr-hex'), hue=el('.cr-hue'), sv=el('.cr-sv');
    const sky=root.querySelector('.cr-sky'), sample=root.querySelector('.cr-preview');
    const glass=el('.cr-glass'), alpha=el('.cr-alpha'), start=el('.cr-start'), end=el('.cr-end');
    let active=0, editingEnd=false, h=0,s,v, original, drag=null;
    const history=[];
    const snapshot=()=>[...colors,...ends,...transparency];
    const same=cs=>snapshot().every((c,i)=>cs[i]===c);
    function restore(cs) {
      colors.splice(0,4,...cs.slice(0,4)); ends.splice(0,3,...cs.slice(4,7));
      transparency.splice(0,3,...cs.slice(7));
    }
    const current=()=>editingEnd ? endColor(active) : colors[active];
    function assign(c) { (editingEnd ? ends : colors)[active]=c; }
    const matches=cs=>cs.every((c,i)=>colors[i]===c && !ends[i]);
    function sync(fromHex=true,onlyActive=false) {
      const c=current();
      if(fromHex) [h,s,v]=hsv(c,h);
      const yao=active===3;
      sample.hidden=!yao; sky.hidden=yao;
      el('.cr-sets').hidden=yao; el('.cr-inks').hidden=!yao;
      glass.hidden=yao;
      if(!yao) {
        start.setAttribute('aria-pressed',String(!editingEnd)); end.setAttribute('aria-pressed',String(editingEnd));
        start.firstElementChild.style.setProperty('--swatch',colors[active]);
        end.firstElementChild.style.setProperty('--swatch',endColor(active));
        alpha.style.setProperty('--tint',c);
        alpha.value=transparency[active]; el('output').value=alpha.value+'%';
      }
      inputs.forEach((input,i)=>{
        input.hidden=i!==active; input.value=i===active ? c : colors[i];
        targets[i].firstElementChild.style.setProperty('--swatch',i===3 ? colors[i] : `linear-gradient(145deg,${colors[i]},${endColor(i)})`);
        targets[i].setAttribute('aria-pressed',String(i===active));
      });
      sets.forEach((button,i)=>button.setAttribute('aria-pressed',String(matches(suites[i].slice(1)))));
      pigments.forEach(button=>button.setAttribute('aria-pressed',String(c===button.dataset.ink)));
      sv.style.backgroundColor=toHex(h,1,1);
      sv.firstElementChild.style.left=s*100+'%'; sv.firstElementChild.style.top=(1-v)*100+'%';
      sv.firstElementChild.style.backgroundColor=c;
      hue.value=Math.round(h); field.value=c.toUpperCase(); field.removeAttribute('aria-invalid');
      el('.cr-undo').disabled=!history.length;
      if(yao) draw(sample,3,4,4,1); else preview(onlyActive ? active : undefined);
    }
    function remember() {
      if(!history.length || !same(history[history.length-1])) history.push(snapshot());
      if(history.length>30) history.shift();
    }
    function setColor(c) {
      if(valid(c) && c!==current()) { remember(); assign(c); sync(); }
    }
    function tint() { assign(toHex(h,s,v)); sync(false,true); }
    targets.forEach((btn,i)=>btn.onclick=()=>{active=i; editingEnd=false; sync();});
    start.onclick=()=>{editingEnd=false; sync();}; end.onclick=()=>{editingEnd=true; sync();};
    alpha.onpointerdown=alpha.onkeydown=remember;
    alpha.oninput=()=>{transparency[active]=Number(alpha.value); sync(false,true);};
    sets.forEach((btn,i)=>btn.onclick=()=>{
      const cs=suites[i].slice(1);
      if(!matches(cs)) { remember(); colors.splice(0,3,...cs); ends.fill(null); editingEnd=false; sync(); }
    });
    pigments.forEach(btn=>btn.onclick=()=>setColor(btn.dataset.ink));
    inputs.forEach((input,i)=>input.oninput=input.onchange=()=>{ active=i; setColor(input.value); });
    function pick(e) {
      if(e.pointerId!==drag) return;
      const b=sv.getBoundingClientRect();
      s=clamp((e.clientX-b.left)/b.width); v=1-clamp((e.clientY-b.top)/b.height); tint();
    }
    sv.onpointerdown=e=>{
      if(drag!==null || e.button!==0) return;
      remember(); drag=e.pointerId; sv.setPointerCapture(drag); pick(e);
    };
    sv.onpointermove=pick;
    sv.onlostpointercapture=()=>{ drag=null; };
    sv.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key)) return;
      e.preventDefault(); remember();
      s=clamp(s+(e.key==='ArrowRight' ? .01 : e.key==='ArrowLeft' ? -.01 : 0));
      v=clamp(v+(e.key==='ArrowUp' ? .01 : e.key==='ArrowDown' ? -.01 : 0)); tint();
    };
    hue.onpointerdown=remember; hue.onkeydown=remember;
    hue.oninput=()=>{h=Number(hue.value); tint();};
    const hexValue=()=> '#'+field.value.trim().replace(/^#/,'').toLowerCase();
    field.oninput=()=>{
      const c=hexValue(); field.setAttribute('aria-invalid',String(!valid(c)));
      if(valid(c)) setColor(c);
    };
    field.onblur=()=>{field.value=current().toUpperCase();field.removeAttribute('aria-invalid');};
    field.onkeydown=e=>{if(e.key==='Enter') field.blur();};
    el('.cr-undo').onclick=()=>{if(history.length) {restore(history.pop()); sync();}};
    el('.cr-reset').onclick=()=>{
      remember(); colors[active]=defaults[active];
      if(active!==3) {ends[active]=null; transparency[active]=38;}
      editingEnd=false; sync();
    };
    return (open,commit)=>{
      if(open) {original=snapshot(); history.length=0; active=0; editingEnd=false; sync();}
      else {
        sky.hidden=false; sample.hidden=true;
        if(!commit) restore(original);
        inputs.forEach((input,i)=>{input.value=colors[i];});
        if(!same(original)) save(); else preview();
      }
    };
  }

  // 词典与投掷分别保存位置，查词不触发掷骰。
  const roles = ['动力','方式','领域'];
  function symbol(k, v) {
    return k === 2 ? '<span class="cr-number" aria-hidden="true">'+(v+1)+'</span>' :
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k][v]+'"/></svg>';
  }
  function dictionary(root, values, hasRoll) {
    const get = s => root.querySelector(s), book = get('.cr-book'), panel = get('.cr-scroll');
    const selected = [0,0,0];
    let group=0, source, offset;
    function show(k, v) {
      group=k; selected[k]=v;
      const item=lexicon[k][v];
      const hit = hasRoll() && values[k] === v;
      get('.cr-home').hidden = !hasRoll() || hit;
      book.querySelectorAll('[data-group]').forEach((b,i)=>b.setAttribute('aria-pressed',String(k===i)));
      get('.cr-symbols').innerHTML = lexicon[k].map((it,i)=>
        `<button type="button" data-meaning="${i}" aria-pressed="${i===v}">${symbol(k,i)}${it.name}</button>`).join('');
      get('.cr-definition').innerHTML = `<div class="cr-term">${symbol(k,v)}<h2>${item.name}</h2><span>${item.cue}</span>${hit?'<small>本次</small>':''}</div>
        <div class="cr-words">${item.words.map(w=>'<span>'+w+'</span>').join('')}</div>
        <p>${item.meaning}</p>
        <h3>日常情境</h3><p>${item.example}</p>
        <h3>另一面</h3><p>${item.shadow}</p>
        <p class="cr-question">${item.question}</p>`;
      book.scrollTop=0;
    }
    book.onclick=e=>{
      const tab=e.target.closest('[data-group]'), btn=e.target.closest('[data-meaning]');
      if(tab) { const k=+tab.dataset.group; show(k,selected[k]); }
      if(btn) {
        show(group,+btn.dataset.meaning);
        get('.cr-symbols [aria-pressed=true]').focus({preventScroll:true});
      }
    };
    get('.cr-home').onclick=()=>{show(group,values[group]);get('.cr-symbols [aria-pressed=true]').focus({preventScroll:true});};
    function open(k, btn) {
      if (root.getAttribute('aria-busy')==='true') return;
      source=btn; offset=panel.scrollTop;
      if(hasRoll()) selected.splice(0,3,...values);
      panel.hidden=true; book.hidden=false;
      root.classList.add('is-book');
      get('.cr-colors').hidden=true;
      get('.lib-title').textContent='星骰词典';
      show(k,selected[k]);
      get('[data-group="'+k+'"]').focus({preventScroll:true});
    }
    get('.cr-result').onclick=e=>{
      const btn=e.target.closest('[data-lookup]');
      if(btn) open(+btn.dataset.lookup,btn);
    };
    get('.cr-lookup').onclick=e=>open(0,e.currentTarget);
    return ()=>{
      if(book.hidden) return false;
      book.hidden=true; panel.hidden=false;
      root.classList.remove('is-book');
      get('.cr-colors').hidden=false; get('.cr-home').hidden=true;
      get('.lib-title').textContent='星骰'; panel.scrollTop=offset;
      if(source && source.isConnected && root.closest('.is-active')) source.focus({preventScroll:true});
      return true;
    };
  }

  const byId = id => document.getElementById(id);
  function scene(yao) {
    const kinds = yao ? [3] : [0,1,2];
    const values = yao ? [0] : [0,3,6];
    let root, dice, picker, closeBook, frame = null, rolled = false, shooting = false;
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
          <button type="button" class="btn-mini cr-back">‹ 返回</button><div class="lib-title">星骰</div>
          <button type="button" class="btn-mini cr-home" hidden>看本次</button>
          <button type="button" class="btn-mini cr-colors" aria-controls="cr-palette" aria-expanded="false">调色</button></div>
          <div class="cr-scroll"><div class="cr-body">
            <button type="button" class="cr-sky" aria-label="同时掷出三颗占星骰">
              ${skyChart()}${kinds.map(gem).join('')}
              ${kinds.map(i=>`<span class="cr-burst" data-burst="${i}" aria-hidden="true">${Array.from({length:10},(_,j)=>`<i style="--angle:${j*36+i*13}deg;--reach:${j%2?49:62}%"></i>`).join('')}</span>`).join('')}
            </button>
            <canvas class="cr-preview" width="320" height="320" hidden aria-label="周易墨色预览，五点"></canvas>
            <div class="cr-result" role="status" aria-atomic="true"></div>
            <div id="cr-palette" hidden></div>
          </div></div>
          <div class="cr-book" hidden><div class="cr-book-inner">
            <div class="cr-index"><div class="cr-groups" role="group" aria-label="符号分类">
              ${roles.map((r,i)=>`<button type="button" data-group="${i}">${labels[i]}<small>${r}</small></button>`).join('')}
            </div><div class="cr-symbols" role="group" aria-label="选择符号"></div></div>
            <article class="cr-definition" aria-live="polite"></article>
          </div></div>
          <div class="cr-bar"><div class="cr-bar-inner">
            <button type="button" class="cr-shot" title="截图" aria-label="截图 · 存成一张图">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 18.4a1.9 1.9 0 0 1-1.9 1.9H3.9A1.9 1.9 0 0 1 2 18.4V8.7a1.9 1.9 0 0 1 1.9-1.9h3.4l1.7-2.6h6l1.7 2.6h3.4A1.9 1.9 0 0 1 22 8.7z"/><circle cx="12" cy="13.2" r="3.6"/></svg>
            </button>
            <button type="button" class="cr-roll">投掷</button>
            <button type="button" class="cr-lookup" title="符号词典" aria-label="符号词典">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>
            </button>
          </div></div>`;
        closeBook=dictionary(root,values,()=>rolled);
        el('.cr-back').onclick = () => { if (!back()) M.app.gotoScene('table'); };
        el('.cr-colors').onclick = () => palette(el('#cr-palette').hidden,true);
        el('.cr-sky').onclick = el('.cr-roll').onclick = roll;
        el('.cr-shot').onclick = shot;
        picker=colorPanel(root,only=>dice.forEach((canvas,i)=>{
          if(only===undefined || only===i) draw(canvas,i,values[i],values[i],1);
        }));
      }
      dice = Array.from(root.querySelectorAll('[data-die]'));
      settle();
    }
    function palette(open,commit=false) {
      el('#cr-palette').hidden = !open;
      root.classList.toggle('cr-editing',open);
      el('.cr-scroll').scrollTop=0;
      el('.cr-back').textContent=open ? '取消' : '‹ 返回';
      el('.cr-result').hidden = open;
      el('.cr-colors').setAttribute('aria-expanded',String(open));
      el('.cr-colors').textContent = open ? '完成' : '调色';
      el('.cr-sky').disabled = open;
      picker(open,commit);
    }
    function back() {
      if (!root) return false;
      if (closeBook && closeBook()) return true;
      if (el('#cr-palette').hidden) return false;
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
        canvas.setAttribute('aria-label',labels[k]+'：'+(yao ? (v+1)+'点' : lexicon[k][v].name));
      });
      if (yao) return;
      el('.cr-roll').disabled = el('.cr-colors').disabled = false;
      el('.cr-roll').textContent = '投掷';
      el('.cr-lookup').disabled = false;
      el('.cr-shot').disabled = !rolled;
      el('.cr-result').innerHTML = '<div class="cr-trio">'+values.map((v,i) => {
        const it=lexicon[i][v];
        return `<button type="button" data-lookup="${i}" aria-label="查阅${labels[i]}${rolled?it.name:''}词义">
          <small>${labels[i]}</small><strong>${rolled?it.name:roles[i]}</strong>${rolled?`<span>${it.cue}</span>`:''}</button>`;
      }).join('')+'</div>'+(rolled?'':'<p>想好一个问题，轻触水晶或下方按钮。</p>');
    }
    function renderDie(k, value, px) {
      const cv = win.document.createElement('canvas');
      cv.width = cv.height = px;
      const ctx = cv.getContext('2d');
      if (!ctx) return cv;
      ctx.scale(px / 320, px / 320);
      draw(cv, k, value, value, 1);
      return cv;
    }
    function shot() {
      if (yao || shooting) return;
      if (!rolled || frame !== null) {
        if (!rolled) M.ui?.toast('先投掷一次');
        return;
      }
      const S = M.diceShot;
      if (!S) { M.ui?.toast('截图模块没加载，这个版本不完整'); return; }
      shooting = true;
      M.ui?.toast('生成中…');
      return S.shot({
        entries: kinds.map((k, i) => lexicon[k][values[i]]),
        colors: colors.slice(0, 3),
        sky: skyChart(),
        date: new Date(),
        renderDie: (i, px) => renderDie(kinds[i], values[i], px)
      }).then(r => {
        shooting = false;
        M.ui?.toast(r && r.name ? '已保存' : ((r && r.err) || '截图失败'));
      }, e => {
        shooting = false;
        M.ui?.toast('截图失败：' + ((e && e.message) || e));
      });
    }
    function roll() {
      init();
      if (!root || frame!==null) return;
      if (!yao && !el('.cr-book').hidden) return;
      if (!yao && !el('#cr-palette').hidden) return;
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
      M.sounds?.play(yao ? 'zhouyi' : 'star-dice');
      if (!yao) {
        el('.cr-roll').disabled = el('.cr-colors').disabled = el('.cr-lookup').disabled = el('.cr-shot').disabled = true;
        root.querySelectorAll('[data-lookup]').forEach(btn=>btn.disabled=true);
        el('.cr-roll').textContent = '投掷中…';
      }
      let start;
      function step(now) {
        if (start===undefined) start = now;
        const p = (now-start)/(yao ? 610 : 1160);
        if (p>=1) { finish(); return; }
        dice.forEach((canvas,i) => {
          if(yao) {
            const q=Math.min(1,p*1.12);
            draw(canvas,3,values[i],next[i],1-(1-q)**2);
          } else {
            // 三颗依次弹起、落地并扫过一道反光；动画只使用已取好的点数。
            const q=clamp((now-start-i*85)/990);
            const turn=clamp(q/.83);
            draw(canvas,i,values[i],next[i],1-(1-turn)**2,clamp((q-.62)/.38));
          }
        });
        frame = win.requestAnimationFrame(step);
      }
      frame = win.requestAnimationFrame(step);
    }
    function stop(keepDraft=false) {
      if (frame!==null) {
        win.cancelAnimationFrame(frame);
        frame = null;
        settle();
      }
      M.sounds?.stop(yao ? 'zhouyi' : 'star-dice');
      if (!yao && !keepDraft) back();
    }
    return yao ? {init,render,roll,stop} : {init,render,roll,stop,back,shot};
  }
  function save() {
    const data = {ends,transparency};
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
    if (document.hidden) { M.dice.stop(true); M.zhouyiDice.stop(); }
  });
})(window);
