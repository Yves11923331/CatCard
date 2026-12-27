/* 占星用十二面体水晶投影，周易用素墨立方体投影。只有掷骰时才请求帧。 */
(function (win) {
  'use strict';
  const M = win.MoKa, RND = M.random;
  const key = 'moka.crystal.v1';
  const ids = ['planet', 'sign', 'house', 'yao'];
  const labels = ['行星', '星座', '宫位', '周易'];
  // 每一对依次是朝光面、背光面的颜色，套色与表面材质可以自由组合。
  const suites = [
    ['星云焰', ['#ff9676','#bf1265'], ['#c778ff','#4023bb'], ['#49f3dd','#0850ac']],
    ['孔雀夜', ['#62efc7','#006669'], ['#33bde4','#211874'], ['#ffe497','#b66012']],
    ['落日海', ['#ffd66b','#fc5033'], ['#ff907e','#9e1763'], ['#60dbee','#303aaf']],
    ['月光石', ['#ffedfa','#a695ef'], ['#defbff','#599dec'], ['#ffe6bb','#d883ac']],
    ['青金殿', ['#68a5ff','#14288b'], ['#ffe299','#984008'], ['#55e8ec','#15407f']],
    ['玫瑰窗', ['#ff94a8','#ad1239'], ['#ffa65b','#cf1d69'], ['#ed6dcc','#620861']],
    ['北极光', ['#c1ff71','#00a58b'], ['#49ffdf','#164eba'], ['#58baff','#a020cd']],
    ['熔金蚀', ['#ffc755','#5a2212'], ['#b2784c','#201224'], ['#dca85b','#101f39']],
    ['海盐蓝', ['#82f9ff','#0885bf'], ['#68c2ff','#3430c2'], ['#56ffcd','#06588e']],
    ['鸢尾梦', ['#ff98ea','#7e28cb'], ['#ddaeff','#4132b4'], ['#97bcff','#7b1ec6']],
    ['翡翠林', ['#d9f863','#32894e'], ['#6dffc2','#046154'], ['#ffc479','#ac5229']],
    ['夜火山', ['#ff643d','#6c0c32'], ['#ffb150','#b92d11'], ['#9572b8','#220e38']]
  ];
  const finishes = [
    ['prism','晶钻'], ['pearl','珠光'], ['agate','玛瑙'],
    ['gilt','暗金'], ['nebula','星砂'], ['frost','雾凇']
  ];
  const inks = [['松烟','#272927'],['朱砂','#ae392d'],['黛青','#264d60'],['松石','#266350'],['赭石','#884b32'],['雅紫','#634569']];
  const defaults = [...suites[0].slice(1).map(pair=>pair[0]), inks[0][1]];
  const valid = s => typeof s === 'string' && /^#[\da-f]{6}$/i.test(s);
  let saved;
  try { saved = JSON.parse(win.localStorage.getItem(key)); } catch (_) {}
  const colors = ids.map((id,i) => saved && valid(saved[id]) ? saved[id].toLowerCase() : defaults[i]);
  // 旧版单色存档仍用自动末色。仅无有效主色的新骰子采用预设双色。
  const ends = [0,1,2].map(i=>valid(saved?.ends?.[i]) ? saved.ends[i].toLowerCase() :
    valid(saved?.[ids[i]]) ? null : suites[0][i+1][1]);
  let finish = finishes.some(([id])=>id===saved?.finish) ? saved.finish : finishes[0][0];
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
    const depth = .07+.36*(1-nz)+.45*Math.max(0,-key);
    polygon(ctx,points);
    // 用同一空间渐变贯穿各面；只降低玻璃的覆盖率，金属字、棱线和镜面光保持清晰。
    ctx.globalAlpha=1-transparency[k]/100;
    ctx.fillStyle=gradient(ctx,-.285,-.866,.285,.866,[
      [0,mix(base,white,.37+.28*key)], [.31,mix(base,white,Math.max(0,.09*key))],
      [.71,mix(end,dark,depth)], [.86,mix(end,dark,depth+.07)], [1,mix(end,white,.56)]
    ]);
    ctx.fill(); ctx.globalAlpha=1;
    ctx.clip();
    // 宽窗反射：强光面随法线掠过，不把高光烘在贴图里。
    const spec=Math.max(0,-.35*nx-.44*ny+.825*nz)**12;
    if(spec>.012) {
      ctx.fillStyle=gradient(ctx,-.7,-.35,.45,.35,[[0,'#fff0'],[.25,'#fffd'],[.48,'#fff9'],[.49,'#fff0'],[.53,'#fff0'],[.54,'#fff9'],[1,'#fff0']]);
      ctx.globalAlpha=spec*(finish==='frost'?.18:.76);ctx.fill();ctx.globalAlpha=1;
    }
  }

  // 纹理锁定在骰面的局部坐标里。每种只栅格化一次，调色、滚动和出图共用；
  // 固定种子的纹理噪声不消耗投骰随机数，动画中也不会重新生成颗粒。
  const tiles=new Map();
  function texture(id) {
    if(tiles.has(id)) return tiles.get(id);
    const tile=document.createElement('canvas');
    tile.width=tile.height=256;
    const c=tile.getContext('2d');
    if(!c) return null;
    let seed=19255;
    const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    c.translate(128,128); c.scale(128,128);
    function wash(fill) { c.fillStyle=fill; c.fillRect(-1,-1,2,2); }
    function halo(x,y,r,color) {
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
      dot(c,x,y,r,g);
    }
    if(id==='prism') {
      // 截角、色散与反射的窄亮边，中心保留一块透窗。
      const corners=twelve.local.map(([x,y])=>[x/twelve.r,y/twelve.r]);
      for(let i=0;i<5;i++) {
        const [x,y]=corners[i], [a,b]=corners[(i+1)%5];
        const m=[(x+a)*.29,(y+b)*.29];
        polygon(c,[[x,y],[a,b],m]);
        c.fillStyle=gradient(c,x,y,a,b,[[0,'#d4ffff85'],[.32,'#42ffff32'],[.33,'#25066347'],[1,'#24002400']]); c.fill();
        polygon(c,[[x,y],m,[x*.41,y*.41]]);
        c.fillStyle=i%2 ? '#9afbff4f' : '#ffc1df4d'; c.fill();
        polygon(c,[[x*.94,y*.94],[a*.94,b*.94],[a*.89,b*.89]]);
        c.fillStyle='#e5ffffa5'; c.fill();
      }
    } else if(id==='pearl') {
      // 珍珠层的环状干涉光与柔白反射。
      const shell=c.createRadialGradient(-.31,-.43,.03,-.2,-.28,1.32);
      ['#fffefbf2','#ffe4ef96','#f7b8ff5f','#9bfbff8c','#f7fff56d','#ffdab991','#beacff8c','#fff9d0c4']
        .forEach((color,i)=>shell.addColorStop(i/7,color));
      wash(shell); halo(.54,.24,.53,'#fffdceab'); halo(-.45,.37,.42,'#c3ffe9a6');
    } else if(id==='agate') {
      // 不规则的细密矿脉，带半透明层理。
      const bands=['#2312446e','#fff2cd91','#130b343a','#8deaff7a','#fff6deb5','#150b3352'];
      c.lineJoin='round';
      for(let i=0;i<32;i++) {
        const r=.13+i*.052;
        c.beginPath();
        for(let j=0;j<=144;j++) {
          const a=TAU*j/144, d=r*(1+.12*sin(a*3+r*2)+.055*cos(a*7)+.026*sin(a*14+r))+.012*noise();
          c.lineTo(.35+d*cos(a),-.54+d*sin(a)*1.14);
        }
        c.lineWidth=i%6===2 ? .098 : .008+noise()*.032;
        c.strokeStyle=bands[i%6]; c.stroke();
      }
    } else if(id==='gilt') {
      // 黑金拉丝表面与不规则的金箔碎片。
      wash(gradient(c,-.78,-.72,.78,.72,[[0,'#100c1ddc'],[.29,'#ffb74997'],[.36,'#fff7b6c9'],
        [.44,'#7c3a1277'],[.55,'#170d1bbd'],[.83,'#0a0715d9'],[1,'#f4a33ccc']]));
      c.rotate(-.43);
      for(let i=0;i<160;i++) {
        c.fillStyle=i%2 ? '#ffe5913b' : '#0b061142';
        c.fillRect(noise()*2-1.5,noise()*2-1,.5+noise(),.005);
      }
      for(let i=0;i<72;i++) {
        const a=TAU*noise(), r=.52+noise()*.4, x=r*cos(a),y=r*sin(a), d=.013+noise()*.05;
        polygon(c,[[x,y],[x+d,y-d],[x+d*.65,y+d*.5],[x,y+d*.8]]);
        c.fillStyle=i%3 ? '#f3b454bd':'#fff1b1ed'; c.fill();
      }
    } else if(id==='nebula') {
      wash('#05052060');
      halo(.52,-.1,.78,'#63eeff9c'); halo(-.44,.51,.72,'#ff61be8c');
      for(let i=0;i<200;i++) {
        const x=noise()*2-1, y=(i%3 ? -.55*x+.32 : 0)+(noise()-.5)*(i%3 ? .48 : 2);
        if(i%17===0) {
          halo(x,y,.12,'#ffcf7fb0');
          c.fillStyle='#fffde4'; c.fillRect(x-.052,y-.007,.104,.014); c.fillRect(x-.007,y-.069,.014,.138);
        }
        dot(c,x,y,.003+noise()*.014,i%4 ? '#fffdeec9':'#ffcf89');
      }
    } else {
      // 磨砂散射底上析出树状冰花。
      wash('#d8f7ff50');
      for(let i=0;i<1900;i++) {
        c.fillStyle=i%2 ? '#f4ffff77' : '#2c3f7366';
        c.fillRect(noise()*2-1,noise()*2-1,.014,.014);
      }
      c.strokeStyle='#f0ffffb5'; c.lineWidth=.012; c.beginPath();
      for(let i=0;i<12;i++) {
        c.rotate(PI/6);
        const tip=.25+noise()*.3;
        c.moveTo(0,1); c.lineTo(0,tip);
        for(let y=.85;y>tip+.05;y-=.069) {
          const d=.04+noise()*.094;
          c.moveTo(-d,y-d); c.lineTo(0,y); c.lineTo(d,y-d);
        }
      }
      c.stroke();
    }
    tiles.set(id,tile); return tile;
  }

  // 光源方向来自世界坐标；转动时反射带掠过随骰面旋转的纹理。
  function jewelFace(ctx,k,value,base,end,u,v,nz,flash) {
    const {local,r}=twelve;
    const lx = u[0]*.56+u[1]*.83, ly = v[0]*.56+v[1]*.83;
    const main = nz>.86, metal=finish==='gilt', pearl=finish==='pearl';
    const lightness=(luminance(base)+luminance(end))*(1-transparency[k]/100);
    const bright = !metal && (pearl || lightness>(finish==='frost' ? 204 : 306));
    const tile=texture(finish);
    if(tile && nz>.06) {
      ctx.save();
      if(!pearl && !metal) ctx.rotate((value+k)*TAU/5);
      ctx.globalAlpha=(1-transparency[k]*.003)*(main ? 1 : .9);
      ctx.drawImage(tile,-r,-r,2*r,2*r); ctx.restore();
    }
    polygon(ctx,local);
    ctx.fillStyle=gradient(ctx,-lx*r,-ly*r,lx*r,ly*r,metal ?
      [[0,'#fff3c629'],[.21,'#ffe58b88'],[.33,'#fffbe507'],[.76,'#10040a52'],[1,'#ffdc7e97']] :
      [[0,'#ffffffa0'],[.22,pearl ? '#fff8e97e':'#ffffff23'],[.32,'#ffffff08'],[.7,'#11042827'],[1,'#dfffff67']]);
    ctx.fill();
    if(flash>0 && flash<1) {
      const offset=flash*2.3-1.15;
      ctx.fillStyle=gradient(ctx,offset-.3,0,offset+.3,.16,[[0,'#fff0'],[.47,'#fff7e879'],[1,'#fff0']]); ctx.fill();
    }
    for(let i=0;i<5;i++) {
      const [ax,ay]=local[i], [bx,by]=local[(i+1)%5];
      const shine = (1-(ax+bx)*lx-(ay+by)*ly)*.5;
      polygon(ctx,[[ax,ay],[bx,by],[bx*.855,by*.855],[ax*.855,ay*.855]]);
      ctx.fillStyle=metal ? (shine>.5 ? '#ffe59bc9' : '#ac6717b0') : `rgba(255,251,238,${.04+.67*shine**3})`; ctx.fill();
      if(main) {
        dot(ctx,ax*.72,ay*.72,.018,'#fff3c9');
        dot(ctx,ax*.625,ay*.625,.007,'#fff3c9');
      }
    }
    polygon(ctx,local,.858); ctx.lineWidth=metal ? .019 : .008; ctx.strokeStyle=metal ? '#ffe7a4' : '#fff4e1bc'; ctx.stroke();
    if(nz<.09) return;
    ctx.globalAlpha=main ? 1 : .11+.44*nz;
    const scale=r*(main ? .61 : .51);
    ctx.save(); ctx.translate(0,.015);
    mark(ctx,k,value,bright ? '#fff9f1ea':'#100622ea',scale,3.35); ctx.restore();
    mark(ctx,k,value,bright ? '#1b1738' : gradient(ctx,0,-.3,0,.31,[[0,'#fffff8'],[.64,metal ? '#ffda77' : '#ffe8b9'],[1,'#fff9db']]),scale,2.12);
  }

  function drawEdges(ctx,points,projected,k) {
    ctx.beginPath();
    for(const {a,b,neighbors} of mesh.edges) {
      if(!neighbors.some(i=>projected[i].n[2]>0)) continue;
      ctx.moveTo(points[a][0],points[a][1]); ctx.lineTo(points[b][0],points[b][1]);
    }
    ctx.lineWidth=.018; ctx.strokeStyle='#36153872'; ctx.stroke();
    ctx.lineWidth=finish==='gilt' ? .026 : .014;
    ctx.strokeStyle=gradient(ctx,-.45,-.95,.45,.95,finish==='frost' || finish==='pearl' ?
      [[0,'#ffffff'],[.23,'#b6fbff'],[.43,'#94aff8'],[.6,'#fff5fc'],[.84,'#c2daff'],[1,'#ffffff']] :
      [[0,'#fffdea'],[.23,'#ffdba0'],[.43,'#cd9469'],[.6,'#fff4ca'],[.84,'#ce9f6b'],[1,'#fff8e6']]);
    ctx.stroke();
    const front=projected.find(o=>o.n[2]>.8);
    if(front) {
      const [x,y]=points[front.f.indices[[4,2,1][k]]];
      ctx.globalAlpha=clamp((front.n[2]-.80)*4.3);
      ctx.translate(x,y);
      const glow=ctx.createRadialGradient(0,0,0,0,0,.18);
      glow.addColorStop(0,'#fff0c5d9'); glow.addColorStop(1,'#ffdfab00');
      dot(ctx,0,0,.18,glow);
      polygon(ctx,[[0,-.128],[.015,-.016],[.105,0],[.015,.016],[0,.128],[-.015,.016],[-.105,0],[-.015,-.016]]);
      ctx.fillStyle='#fffef7'; ctx.fill();
    }
  }

  function draw(canvas,k,from,to,t,flash=0,orientation=null) {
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
      : orientation || (p => ry(rx(rz(rx(rz(ry(p,y+spin),b+(k%2 ? spin : -spin)),x),twist),tilt),-tilt));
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
    if(!cube && transparency[k]) {
      const back=gradient(ctx,-.45,-.72,.45,.72,[[0,mix(end,[255,255,255],.74)],[.5,colors[k]],[1,endColor(k)]]);
      ctx.save();
      for (const {f,n} of projected) {
        if(n[2]>=0) continue;
        polygon(ctx,f.indices.map(i=>points[i]));
        ctx.globalAlpha=1; ctx.lineWidth=.009; ctx.strokeStyle=finish==='prism' ? '#b6edff62' : '#b6edff1c'; ctx.stroke();
        ctx.globalAlpha=.52; ctx.fillStyle=back; ctx.fill();
      }
      ctx.restore();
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
    const duo=([a,b])=>`linear-gradient(145deg,${a} 16%,${b} 90%)`;
    panel.innerHTML=`<div class="cr-targets" role="group" aria-label="单骰调色">${ids.map((id,i)=>`<button type="button" data-target="${id}">${swatch(colors[i])}${labels[i]}</button>`).join('')}</div>
      <div class="cr-studio">
        <div class="cr-caption">三骰套色<small class="cr-suite-name"></small></div>
        <div class="cr-sets" role="group" aria-label="三骰套色">${suites.map(([name,...cs],i)=>
          `<button type="button" data-suite="${i}"><span>${cs.map(pair=>swatch(duo(pair))).join('')}</span>${name}</button>`).join('')}</div>
        <div class="cr-caption">三骰材质<small class="cr-finish-name"></small></div>
        <div class="cr-finishes" role="group" aria-label="三骰材质">${finishes.map(([id,name])=>
          `<button type="button" data-finish="${id}"><canvas width="64" height="64" aria-hidden="true"></canvas>${name}</button>`).join('')}</div>
      </div>
      <div class="cr-inks" role="group" aria-label="周易墨色" hidden>${inks.map(([name,c])=>`<button type="button" data-ink="${c}">${swatch(c)}${name}</button>`).join('')}</div>
      <div class="cr-caption cr-edit-name"></div>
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
        <button type="button" class="cr-undo">撤销</button><button type="button" class="cr-reset">重置本骰</button>
      </div>`;
    const inputs=all('[data-color]'), targets=all('[data-target]'), sets=all('[data-suite]'), pigments=all('[data-ink]');
    const surfaces=all('[data-finish]');
    const field=el('.cr-hex'), hue=el('.cr-hue'), sv=el('.cr-sv');
    const sky=root.querySelector('.cr-sky'), sample=root.querySelector('.cr-preview');
    const glass=el('.cr-glass'), alpha=el('.cr-alpha'), start=el('.cr-start'), end=el('.cr-end');
    let active=0, editingEnd=false, h=0,s,v, original, drag=null;
    const history=[];
    const snapshot=()=>[...colors,...ends,...transparency,finish];
    const same=cs=>snapshot().every((c,i)=>cs[i]===c);
    function restore(cs) {
      colors.splice(0,4,...cs.slice(0,4)); ends.splice(0,3,...cs.slice(4,7));
      transparency.splice(0,3,...cs.slice(7,10)); finish=cs[10];
    }
    const current=()=>editingEnd ? endColor(active) : colors[active];
    function assign(c) { (editingEnd ? ends : colors)[active]=c; }
    const matches=cs=>cs.every(([a,b],i)=>colors[i]===a && endColor(i)===b);
    // 缩略图共用同一底色，直接叠加实物纹理以便横向比较。首次打开时才生成。
    function surfaceSamples() {
      surfaces.forEach(btn=>{
        const ctx=btn.querySelector('canvas').getContext('2d');
        if(!ctx) return;
        ctx.fillStyle=gradient(ctx,8,4,50,61,[[0,'#b5fffe'],[.4,'#387cba'],[1,'#521875']]);
        ctx.fillRect(0,0,64,64);
        const tile=texture(btn.dataset.finish);
        if(tile) ctx.drawImage(tile,0,0,64,64);
      });
    }
    function sync(fromHex=true,onlyActive=false) {
      const c=current();
      if(fromHex) [h,s,v]=hsv(c,h);
      const yao=active===3;
      sample.hidden=!yao; sky.hidden=yao;
      el('.cr-studio').hidden=yao; el('.cr-inks').hidden=!yao;
      el('.cr-edit-name').textContent=yao ? '周易墨色' : labels[active]+'调色';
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
        targets[i].firstElementChild.style.setProperty('--swatch',i===3 ? colors[i] : duo([colors[i],endColor(i)]));
        targets[i].setAttribute('aria-pressed',String(i===active));
      });
      const selected=suites.findIndex(suite=>matches(suite.slice(1)));
      sets.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===selected)));
      el('.cr-suite-name').textContent=selected<0 ? '自定义' : suites[selected][0];
      surfaces.forEach((btn,i)=>{
        const chosen=btn.dataset.finish===finish;
        btn.setAttribute('aria-pressed',String(chosen));
        if(chosen) el('.cr-finish-name').textContent=finishes[i][1];
      });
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
      if(!matches(cs)) {
        remember();
        cs.forEach(([a,b],k)=>{colors[k]=a; ends[k]=b;});
        editingEnd=false; sync();
      }
    });
    surfaces.forEach(btn=>btn.onclick=()=>{
      if(finish!==btn.dataset.finish) { remember(); finish=btn.dataset.finish; sync(); }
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
      if(active!==3) {ends[active]=suites[0][active+1][1]; transparency[active]=38;}
      editingEnd=false; sync();
    };
    return (open,commit)=>{
      if(open) {
        if(!original) surfaceSamples();
        original=snapshot(); history.length=0; active=0; editingEnd=false; sync();
      }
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
  // 三骰只是阅读线索，不把随机组合写成确定预言。
  function reading(values) {
    const [p,s,h]=values.map((v,k)=>lexicon[k][v]);
    const info=M.astroGuide.read(...values);
    return `<div class="cr-reading"><h3>${p.name} · ${s.name} · ${h.name}</h3>
      ${info.badges.length?`<b class="cr-dignity">${info.badges.join(' · ')}</b>`:''}
      <p>${info.note}</p>
      ${info.echo?`<h3>${info.echo.title} · 自然对应</h3><p>${info.echo.text}</p>`:''}
      ${[h,p,s].map((item,i)=>`<button type="button" data-read="${[2,0,1][i]}"><b>${item.name}</b><span>${item.plain}</span></button>`).join('')}
      <h3>星座守护</h3><p>${info.ruler}</p><h3>宫位轴线</h3><p>${info.axis}</p></div>`;
  }
  function symbol(k, v) {
    return k === 2 ? '<span class="cr-number" aria-hidden="true">'+(v+1)+'</span>' :
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k][v]+'"/></svg>';
  }
  function dictionary(root, values, hasRoll) {
    const get = s => root.querySelector(s), book = get('.cr-book'), panel = get('.cr-scroll');
    const selected = [0,0,0];
    let group=0, source, offset, advanced=false;
    const guide=get('.cr-guide');
    const glossary=get('.cr-glossary');
    glossary.innerHTML='<summary>占星基础</summary>'+M.astroGuide.terms.map(t=>
      `<details><summary>${t.title}</summary><p>${t.body}</p></details>`).join('');
    glossary.ontoggle=()=>{if(glossary.open)guide.open=false;};
    guide.ontoggle=()=>{if(guide.open)glossary.open=false;};
    function show(k, v, keepPosition=false) {
      glossary.open=false;
      group=k; selected[k]=v;
      const item=lexicon[k][v];
      const hit = hasRoll() && values[k] === v;
      get('.cr-home').hidden = !hasRoll() || hit;
      book.querySelectorAll('[data-group]').forEach((b,i)=>b.setAttribute('aria-pressed',String(k===i)));
      get('.cr-symbols').innerHTML = lexicon[k].map((it,i)=>
        `<button type="button" data-meaning="${i}" aria-pressed="${i===v}">${symbol(k,i)}${it.name}</button>`).join('');
      get('.cr-definition').innerHTML = `<div class="cr-term">${symbol(k,v)}<h2>${item.name}</h2><span>${item.cue}</span>${hit?'<small>本次</small>':''}</div>
        <p class="cr-plain">${item.plain}</p>
        <div class="cr-level">${['入门','进阶'].map((t,i)=>`<button type="button" data-level="${i}" aria-pressed="${advanced===!!i}">${t}</button>`).join('')}</div>
        <div class="cr-words">${item.words.map(w=>'<span>'+w+'</span>').join('')}</div>
        <div ${advanced?'hidden':''}><p>${item.meaning}</p>
          <h3>日常情境</h3><p>${item.example}</p>
          <h3>另一面</h3><p>${item.shadow}</p></div>
        <div ${advanced?'':'hidden'}><p class="cr-tech">${item.tech}</p>
          <h3>解读线索</h3><p>${item.focus}</p>
          <h3>容易混淆</h3><p>${item.contrast}</p>
          <button type="button" class="cr-pair" data-pair="${item.pair}">对照 · ${lexicon[k][item.pair].name} →</button></div>`;
      if(!keepPosition) book.scrollTop=0;
    }
    book.onclick=e=>{
      const tab=e.target.closest('[data-group]'), btn=e.target.closest('[data-meaning]');
      const level=e.target.closest('[data-level]'), pair=e.target.closest('[data-pair]'), read=e.target.closest('[data-read]');
      if(level) {
        advanced=level.dataset.level==='1'; show(group,selected[group],true);
        get('.cr-level [aria-pressed=true]').focus({preventScroll:true});
      }
      if(pair) {
        show(group,+pair.dataset.pair);get('.cr-term').scrollIntoView({block:'nearest'});
      }
      if(read) {
        guide.open=false; const k=+read.dataset.read; show(k,values[k]);
      }
      if(tab) { guide.open=false; const k=+tab.dataset.group; show(k,selected[k]); }
      if(btn) {
        guide.open=false;
        show(group,+btn.dataset.meaning);
        get('.cr-symbols [aria-pressed=true]').focus({preventScroll:true});
      }
    };
    get('.cr-home').onclick=()=>{guide.open=false;show(group,values[group]);get('.cr-symbols [aria-pressed=true]').focus({preventScroll:true});};
    function open(k, btn, explain=false) {
      if (root.getAttribute('aria-busy')==='true') return;
      source=btn; offset=panel.scrollTop;
      if(hasRoll()) selected.splice(0,3,...values);
      panel.hidden=true; book.hidden=false;
      root.classList.add('is-book');
      get('.cr-colors').hidden=true;
      get('.lib-title').textContent='星骰词典';
      guide.innerHTML=`<summary>${hasRoll()?'本次三骰联读':'读骰入门'}</summary>`+(hasRoll()?reading(values):
        '<div class="cr-reading"><h3>先看领域，再看动力和方式</h3><p>宫位说事情发生在哪里，行星说什么在推动它，星座说它如何表现。点下方符号，先读「入门」里的情境，再切到「进阶」对照相近的含义。</p><h3>例如 · 水星 × 白羊座 × 第七宫</h3><p>第七宫把场景放在一对一的合作里。水星提示信息交换，白羊座偏向直接开口。三者合在一起，可以指合伙人当面谈清分工，而不是靠猜测来安排工作。</p></div>');
      guide.open=explain;
      show(k,selected[k]);
      get(explain?'.cr-guide summary':'[data-group="'+k+'"]').focus({preventScroll:true});
    }
    get('.cr-result').onclick=e=>{
      const btn=e.target.closest('[data-lookup]');
      if(btn) open(+btn.dataset.lookup,btn);
      const help=e.target.closest('.cr-explain');
      if(help) open(0,help,true);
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
    const motion=M.diceMotion;
    let layout=yao ? null : motion.initial(), shadows, held=null, gatherFrame=null;
    let queuedRoll=null;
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
            <button type="button" class="cr-sky" aria-label="轻点收骰，快速滑动直接投掷">
              ${kinds.map(()=>'<span class="cr-shade" aria-hidden="true"></span>').join('')}${kinds.map(gem).join('')}
            </button>
            <canvas class="cr-preview" width="320" height="320" hidden aria-label="周易墨色预览，五点"></canvas>
            <div class="cr-result" role="status" aria-atomic="true"></div>
            <div id="cr-palette" hidden></div>
          </div></div>
          <div class="cr-book" hidden><div class="cr-book-inner">
            <div class="cr-guides"><details class="cr-guide"></details><details class="cr-glossary"></details></div>
            <div class="cr-index"><div class="cr-groups" role="group" aria-label="符号分类">
              ${roles.map((r,i)=>`<button type="button" data-group="${i}">${labels[i]}<small>${r}</small></button>`).join('')}
            </div><div class="cr-symbols" role="group" aria-label="选择符号"></div></div>
            <article class="cr-definition" aria-live="polite"></article>
          </div></div>
          <div class="cr-bar"><div class="cr-bar-inner">
            <button type="button" class="cr-shot" title="截图" aria-label="截图 · 存成一张图">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 18.4a1.9 1.9 0 0 1-1.9 1.9H3.9A1.9 1.9 0 0 1 2 18.4V8.7a1.9 1.9 0 0 1 1.9-1.9h3.4l1.7-2.6h6l1.7 2.6h3.4A1.9 1.9 0 0 1 22 8.7z"/><circle cx="12" cy="13.2" r="3.6"/></svg>
            </button>
            <button type="button" class="cr-roll">收骰</button>
            <button type="button" class="cr-lookup" title="符号词典" aria-label="符号词典">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>
            </button>
          </div></div>`;
        closeBook=dictionary(root,values,()=>rolled);
        el('.cr-back').onclick = () => { if (!back()) M.app.gotoScene('table'); };
        el('.cr-colors').onclick = () => palette(el('#cr-palette').hidden,true);
        shadows=Array.from(root.querySelectorAll('.cr-shade'));
        motion.bind(el('.cr-sky'),roll);
        el('.cr-roll').onclick=()=>roll();
        el('.cr-shot').onclick = shot;
        picker=colorPanel(root,only=>dice.forEach((canvas,i)=>{
          if(only===undefined || only===i) paintRest(canvas,i);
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
      el('.lib-title').textContent=open?'星骰调色':'星骰';
      el('.cr-sky').disabled = open;
      picker(open,commit);
    }
    function back() {
      if (!root) return false;
      if (held) { release(); settle(); return true; }
      if (closeBook && closeBook()) return true;
      if (el('#cr-palette').hidden) return false;
      palette(false);
      return true;
    }
    function render() {
      init();
      if (root && frame===null && !held) settle();
    }
    // 随高度缩放接触影，落点和转角留到下一投；调色时并排预览。
    function place(canvas,i,p) {
      const shadow=shadows[i], lift=p.z||0;
      const editing=root.classList.contains('cr-editing');
      const x=100*(editing?p.x:.038+.924*p.x)+'%', y=100*(editing?p.y:.038+.924*p.y)+'%';
      shadow.style.left=canvas.style.left=x; shadow.style.top=canvas.style.top=y;
      canvas.style.zIndex=String(2+Math.round(lift*100));
      canvas.style.transform=`translateY(${-lift*44}%) scale(${1+lift*.42})`;
      shadow.style.transform=`translate(3%,10%) scale(${1+lift*1.4})`;
      shadow.style.opacity=String(.95/(1+lift*7));
      shadow.style.setProperty('--tint',endColor(i));
    }
    function paintRest(canvas,i) {
      const v=values[i], editing=root.classList.contains('cr-editing');
      const p=editing?{x:(i+.5)/3,y:.5,yaw:0}:layout[i];
      place(canvas,i,p);
      draw(canvas,i,v,v,1,0,motion.pose(twelve.faces[v].angles,p.yaw));
    }
    function release() {
      if(gatherFrame!==null) win.cancelAnimationFrame(gatherFrame);
      gatherFrame=null;held=null;queuedRoll=null;
      root.classList.remove('cr-held');
      el('.cr-back').textContent='‹ 返回';
    }
    function gather() {
      held=motion.gather(layout);
      root.classList.add('cr-held');
      el('.cr-back').textContent='取消';
      el('.cr-sky').setAttribute('aria-label','轻点或甩出三颗星骰');
      el('.cr-roll').textContent='投掷';
      el('.cr-colors').disabled=el('.cr-lookup').disabled=el('.cr-shot').disabled=true;
      el('.cr-result').innerHTML='<div class="cr-ready">再点一次，或滑动掷出</div>';
      const start=performance.now();
      function pull(now) {
        const t=clamp((now-start)/265), u=t*t*(3-2*t);
        dice.forEach((canvas,i)=>{
          const a=layout[i],b=held[i],v=values[i];
          const lift=sin(t*PI);
          place(canvas,i,{x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,z:lift*(.11+.05*i)});
          draw(canvas,i,v,v,1,0,motion.pose(twelve.faces[v].angles,a.yaw+(b.yaw-a.yaw)*u+lift*(i===1?-.22:.22)));
        });
        gatherFrame=t<1 ? win.requestAnimationFrame(pull) : null;
        if (t===1 && queuedRoll) roll(queuedRoll.gesture);
      }
      if(reduced())pull(start+265);else gatherFrame=win.requestAnimationFrame(pull);
    }
    function reduced(){return !win.requestAnimationFrame || win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}
    function settle() {
      root.setAttribute('aria-busy','false');
      dice.forEach((canvas,i) => {
        const k = kinds[i], v = values[i];
        if(yao) draw(canvas,k,v,v,1); else paintRest(canvas,i);
        canvas.dataset.value = v+1;
        canvas.setAttribute('aria-label',labels[k]+'：'+(yao ? (v+1)+'点' : lexicon[k][v].name));
      });
      if (yao) return;
      el('.cr-roll').disabled = el('.cr-colors').disabled = false;
      el('.cr-roll').textContent = '收骰';
      el('.cr-sky').setAttribute('aria-label','轻点收骰，快速滑动直接投掷');
      el('.cr-lookup').disabled = false;
      el('.cr-shot').disabled = !rolled;
      const info=rolled ? M.astroGuide.read(...values) : null;
      const tags=info ? info.badges.concat(info.echo?[info.echo.title]:[]) : [];
      const prompt=rolled ? (tags.length ? tags.join(' · ')+'　查看联读' : '本次三骰联读') : '轻点收骰，快甩直掷 · 读骰示例';
      el('.cr-result').innerHTML = '<div class="cr-trio">'+values.map((v,i) => {
        const it=lexicon[i][v];
        return `<button type="button" data-lookup="${i}" aria-label="查阅${labels[i]}${rolled?it.name:''}词义">
          <small><i style="--start:${colors[i]};--end:${endColor(i)}"></i>${labels[i]}</small><strong>${rolled?it.name:roles[i]}</strong><span>${rolled?it.cue:['什么在推动','如何表现','发生在哪里'][i]}</span></button>`;
      }).join('')+`</div><button type="button" class="cr-explain">${prompt} <b>›</b></button>`;
    }
    function renderDie(k, value, px, yaw) {
      const cv = win.document.createElement('canvas');
      cv.width = cv.height = px;
      const ctx = cv.getContext('2d');
      if (!ctx) return cv;
      ctx.scale(px / 320, px / 320);
      draw(cv,k,value,value,1,0,motion.pose(twelve.faces[value].angles,yaw));
      return cv;
    }
    function shot() {
      if (yao || shooting || held) return;
      if (!rolled || frame !== null) {
        if (!rolled) M.ui?.toast('先投掷一次');
        return;
      }
      const S = M.diceShot;
      if (!S) { M.ui?.toast('截图模块没加载，这个版本不完整'); return; }
      shooting = true;
      M.ui?.toast('生成中…');
      const captured=values.slice(), positions=layout.map(({x,y,yaw})=>({x:.038+.924*x,y:.038+.924*y,yaw}));
      return S.shot({
        entries: kinds.map((k, i) => lexicon[k][values[i]]),
        colors: colors.slice(0, 3), ends: kinds.map(endColor),
        positions,
        date: new Date(),
        renderDie: (i, px) => renderDie(kinds[i],captured[i],px,positions[i].yaw)
      }).then(r => {
        shooting = false;
        M.ui?.toast(r && r.name ? '已保存' : ((r && r.err) || '截图失败'));
      }, e => {
        shooting = false;
        M.ui?.toast('截图失败：' + ((e && e.message) || e));
      });
    }
    function roll(gesture) {
      init();
      if (!root || frame!==null) return;
      if (!yao && !el('.cr-book').hidden) return;
      if (!yao && !el('#cr-palette').hidden) return;
      if (!yao && !held && !gesture) return gather();
      // 收拢中只记第一次投掷意图；直接从目标位起飞会跳帧，取消/切页由 release 清掉。
      if (gatherFrame!==null) {
        if (!queuedRoll) queuedRoll={gesture};
        return;
      }
      const startLayout=held||layout;
      if (held) release();
      const next = kinds.map(() => RND.int(yao ? 6 : 12));
      function land() {
        frame = null;
        rolled = true;
        next.forEach((v,i) => { values[i] = v; });
        settle();
        if (yao && M.zhouyi) M.zhouyi.setYao(values[0]+1);
      }
      if (reduced()) {
        land();
        return;
      }
      root.setAttribute('aria-busy','true');
      if(yao) M.sounds?.play('zhouyi');
      if (!yao) {
        el('.cr-roll').disabled = el('.cr-colors').disabled = el('.cr-lookup').disabled = el('.cr-shot').disabled = true;
        root.querySelectorAll('[data-lookup]').forEach(btn=>btn.disabled=true);
        el('.cr-roll').textContent = '投掷中…';
        el('.cr-result').innerHTML='<div class="cr-ready">投掷中…</div>';
      }
      const angles=list=>list.map(v=>twelve.faces[v].angles);
      const flight=yao ? null : motion.plan(startLayout,angles(values),angles(next),gesture);
      if(flight) M.sounds?.diceStart?.(finish,flight.power);
      let start,event=0;
      function step(now) {
        if(start===undefined) start=now;
        const elapsed=(now-start)/1000;
        if(yao) {
          if(elapsed>=.61) return land();
          const q=Math.min(1,elapsed/.61*1.12);
          draw(dice[0],3,values[0],next[0],1-(1-q)**2);
        } else {
          const tick=Math.round(elapsed*flight.hz);
          while(event<flight.events.length && flight.events[event].time<=elapsed) {
            const e=flight.events[event++];
            if(elapsed-e.time<.09) M.sounds?.diceHit?.(e.kind,e.strength,e.pan);
          }
          if(tick>=flight.frames.length) { layout=flight.final; return land(); }
          flight.frames[tick].forEach((p,i)=>{
            place(dice[i],i,p);
            draw(dice[i],i,values[i],next[i],1,p.impact,p.turn);
          });
        }
        frame=win.requestAnimationFrame(step);
      }
      frame=win.requestAnimationFrame(step);
    }
    function stop(keepDraft=false) {
      if (held) { release(); settle(); }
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
    const data = {ends,transparency,finish};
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
