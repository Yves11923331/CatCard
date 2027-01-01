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
    ['夜火山', ['#ff643d','#6c0c32'], ['#ffb150','#b92d11'], ['#9572b8','#220e38']],
    ['月潮花庭', ['#ffddb1','#df2667'], ['#edb8ff','#7838cd'], ['#95ffdb','#0a84b1']],
    ['极光棱镜', ['#19ffae','#04667e'], ['#51c0ff','#330acd'], ['#ff55ba','#761297']],
    ['日蚀星仪', ['#c24854','#380f39'], ['#565bcc','#12173d'], ['#178f97','#062338']],
    ['金缮云岫', ['#ffe4bb','#bf533e'], ['#d4fff4','#007978'], ['#d8eeff','#174884']],
    ['霓虹机芯', ['#ff6e23','#cc0936'], ['#1ffffb','#0740ce'], ['#db64ff','#6700d6']],
    ['蝶翼彩窗', ['#fff13e','#de1629'], ['#ff58b8','#7212df'], ['#31fbbb','#1154e8']]
  ];
  const finishes = [
    ['prism','晶钻'], ['pearl','珠光'], ['agate','玛瑙'],
    ['gilt','暗金'], ['nebula','星砂'], ['frost','雾凇'],
    ['bloom','花釉'], ['aurora','极光'], ['eclipse','星仪'],
    ['kintsugi','金缮'], ['circuit','机芯'], ['wing','彩窗']
  ];
  const looks = [
    {suite:12, finish:'bloom', transparency:[19,23,22]},
    {suite:13, finish:'aurora', transparency:[32,28,29]},
    {suite:14, finish:'eclipse', transparency:[9,12,10]},
    {suite:15, finish:'kintsugi', transparency:[4,6,5]},
    {suite:16, finish:'circuit', transparency:[7,8,8]},
    {suite:17, finish:'wing', transparency:[16,15,18]},
    {suite:0, finish:'prism', transparency:[38,38,38]},
    {suite:3, finish:'pearl', transparency:[28,28,28]},
    {suite:7, finish:'gilt', transparency:[15,15,15]}
  ].map(look=>({...look,name:suites[look.suite][0]}));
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
    ctx.lineWidth = weight;
    if (k<2) ctx.translate(-12,-12);
    // 渐变字在 24×24 字形坐标中取样，避免缩放后只剩末色。
    const y=k<2 ? 12 : 0;
    ctx.strokeStyle=ctx.fillStyle=Array.isArray(ink) ? gradient(ctx,0,y-10,0,y+10,ink) : ink;
    if (k<2) {
      ctx.stroke(glyphs[k][value]);
    } else {
      ctx.font = 'bold 22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(value+1),0,7,21);
      if (k===2 && (value===5 || value===8)) ctx.fillRect(-3,9,6,1);
    }
    ctx.restore();
  }

  // 独立面纹自带内框；反射、共边和字面仍在投影之后按光向绘制。
  const inlays={
    kintsugi:{
      // 金缮只留下窄而有起伏的金属边，避免缩图时变成一圈粗黑描边。
      spec:.24, width:.014, bevel:.022, shadow:'#7c381a58',
      edge:[[0,'#be6b17'],[.24,'#fff4ac'],[.41,'#ba6014'],[.58,'#fff6b4'],[.87,'#b75d11'],[1,'#fffabe']],
      light:[[0,'#fffdf8c2'],[.38,'#fffff62a'],[.77,'#502a2910'],[1,'#ffe5b141']],
      ink:'#15223a', relief:'#fffdf3', scale:.57
    },
    circuit:{
      // 机芯边缘是深色装甲缝，不是黑色粗框。
      spec:.18, width:.010, bevel:.028, shadow:'#08071a64',
      edge:[[0,'#ffffff'],[.17,'#94aecb'],[.34,'#14122d'],[.55,'#aec6e5'],[.69,'#322e48'],[1,'#858cad']],
      light:[[0,'#d7eaff49'],[.23,'#bfc7ff10'],[.24,'#04002712'],[.83,'#00011752'],[1,'#b4e6ff30']],
      ink:'#f7ffff', relief:'#00001c', scale:.55
    },
    wing:{
      spec:.46, width:.007, bevel:.024, shadow:'#180e2c58',
      edge:[[0,'#fffbe0'],[.39,'#774681'],[.52,'#fff3a1'],[.76,'#463559'],[1,'#9df6ff']],
      light:[[0,'#b2faff89'],[.29,'#fff1ef11'],[.67,'#26053137'],[1,'#ffda4e46']],
      ink:[[0,'#fffde5'],[.52,'#ffde99'],[1,'#fffef2']], relief:'#100524', scale:.54
    }
  };

  // 用屏幕坐标填充完整五边形，即使侧面几乎平行视线也不依赖接近奇异的变换矩阵。
  function glassSurface(ctx,points,base,end,nx,ny,nz,finish,alpha) {
    const dark=[10,5,39], white=[255,250,255];
    const key = -.48*nx-.76*ny+.42*nz;
    const depth = .07+.36*(1-nz)+.45*Math.max(0,-key);
    polygon(ctx,points);
    // 用同一空间渐变贯穿各面；只降低玻璃的覆盖率，金属字、棱线和镜面光保持清晰。
    ctx.globalAlpha=1-alpha/100;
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
      ctx.globalAlpha=spec*(inlays[finish]?.spec ?? (finish==='frost' ? .18 : finish==='eclipse' ? .24 : finish==='bloom' ? .34 : .76));ctx.fill();ctx.globalAlpha=1;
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
    if(id==='kintsugi') {
      // 瓷胎透出套色。用三层有留白的山脊压住底边，金缮沿断面分叉。
      wash(gradient(c,0,-1,0,1,[[0,'#fffcebc9'],[.43,'#fffef9a4'],[.8,'#fff2ce33'],[1,'#deb97854']]));
      // 朱砂是断面印记而非大色块：保留一枚小而克制的手工点。
      dot(c,-.36,-.49,.125,'#ffeadb'); dot(c,-.36,-.49,.103,'#df5a3d');
      for(let j=0;j<3;j++) {
        c.beginPath(); c.moveTo(-1,1);
        for(let i=0;i<=100;i++) {
          const x=i/50-1, y=.33+j*.17-.55*x*x+.13*sin(7*x+j*4)+.065*cos(14*x+j*3)+noise()*.041;
          c.lineTo(x,y);
        }
        c.lineTo(1,1); c.closePath();
        c.fillStyle=gradient(c,0,.1+j*.17,0,.69+j*.17,[[0,['#204961a6','#124864ce','#081933f2'][j]],[1,'#f4ffed4a']]); c.fill();
        c.lineWidth=.014; c.strokeStyle='#ffffecc0'; c.stroke();
      }
      halo(0,0,.66,'#fffdf1ff');
      c.lineJoin='round'; c.lineCap='round';
      const gold=gradient(c,-.7,-.56,.8,.5,[[0,'#b35507'],[.36,'#ffdc6c'],[.6,'#ac5518'],[.85,'#ffe386'],[1,'#ca6b1a']]);
      for(const [d,w] of [
        ['M.16 -1L.12 -.74 .28 -.62 .46 -.57 .51 -.32 .72 -.14 .65 .06 .78 .27',.051],
        ['M.46 -.57L.7 -.47 .75 -.55M.65 .06L.52 .25 .57 .38 .43 .55 .36 .9',.025],
        ['M-1 -.07L-.71 .06 -.77 .24 -.52 .4 -.47 .58 -.2 .71 -.17 .95',.043],
        ['M-.52 .4L-.34 .46 -.29 .56M-.71 .06L-.59 -.1 -.66 -.26',.02]
      ]) {
        const crack=new Path2D(d);
        c.lineWidth=w+.011; c.strokeStyle='#8d411d72'; c.stroke(crack);
        c.lineWidth=w; c.strokeStyle=gold; c.stroke(crack);
        c.lineWidth=w*.2; c.strokeStyle='#fff2a8cc'; c.stroke(crack);
      }
    } else if(id==='circuit') {
      // 错层装甲下留出通电的色槽。角部金属插片与两端的细小灯条交错。
      wash('#04091f62');
      const shell=gradient(c,-.2,-.94,.15,-.58,[[0,'#939db4'],[.18,'#303445'],[.52,'#101120'],[.55,'#555e78'],[1,'#080719']]);
      const core=c.createRadialGradient(0,0,0,0,0,.68);
      core.addColorStop(0,'#080821f9'); core.addColorStop(.63,'#090827cb'); core.addColorStop(1,'#05022200');
      wash(core); c.lineJoin='round';
      for(let i=0;i<4;i++) {
        polygon(c,[[0,-1],[.38,-.735],[.23,-.6],[.16,-.62],[.09,-.54],[-.18,-.54],[-.27,-.66],[-.41,-.706]]);
        c.fillStyle=shell; c.fill(); c.lineWidth=.025; c.strokeStyle='#0406169c'; c.stroke();
        polygon(c,[[-.33,-.7],[-.065,-.9],[.06,-.9],[.24,-.77],[.1,-.8],[-.12,-.62],[-.21,-.62]]);
        c.fillStyle='#c2d4fc92'; c.fill();
        for(const x of [-.11,-.03,.05]) {
          c.fillStyle='#080a20'; c.fillRect(x,-.758,.056,.092);
          c.fillStyle='#ffffffa3'; c.fillRect(x,-.758,.056,.015);
        }
        c.rotate(PI/5);
        c.beginPath(); c.moveTo(-.23,-.61); c.lineTo(-.14,-.676); c.lineTo(.14,-.676); c.lineTo(.23,-.61);
        c.lineWidth=.11; c.strokeStyle='#100d2480'; c.stroke();
        c.lineWidth=.072; c.strokeStyle='#000'; c.globalCompositeOperation='destination-out'; c.stroke();
        c.globalCompositeOperation='source-over'; c.lineWidth=.024; c.strokeStyle='#d9f7ffcc'; c.stroke();
        dot(c,0,-.546,.022,'#fff'); c.rotate(PI/5);
      }
    } else if(id==='wing') {
      // 左右蝶翼以弧形铅条分格。透色窗保留底釉，边缘用错落的白斑收束。
      halo(0,0,.79,'#10052dfd');
      c.lineJoin='round';
      for(const side of [-1,1]) {
        c.save(); c.scale(side,1);
        for(const [d,color] of [
          ['M0 -.99Q.05 -.56 .47 -.23Q.44 -.64 0 -.99Z','#ffdb4ab5'],
          ['M0 -.99Q.48 -.69 .47 -.23Q.72 -.43 .67 -.56Z','#fff7be49'],
          ['M.67 -.56Q.71 -.43 .47 -.23Q.66 -.07 .94 -.31Z','#ff526685'],
          ['M.94 -.31Q.82 -.15 .47 -.23Q.48 .1 .82 .14Z','#7fffee79'],
          ['M.82 .14Q.52 .08 .47 -.23Q.43 .22 .72 .46Z','#ffadd25c'],
          ['M.72 .46Q.43 .22 .47 -.23Q.38 .48 .5 .69Z','#fff48886'],
          ['M.5 .69Q.39 .45 .47 .13Q.17 .54 .06 .75Z','#79dfff75']
        ]) {
          const pane=new Path2D(d);
          c.fillStyle=color; c.fill(pane); c.strokeStyle='#1c0b2c99'; c.lineWidth=.028; c.stroke(pane);
        }
        c.strokeStyle='#140b2575'; c.lineWidth=.064;
        c.stroke(new Path2D('M0 -1L.951 -.309 .588 .81 0 .81'));
        for(const [x,y] of [[.16,-.831],[.38,-.67],[.74,-.41],[.86,-.22],[.69,.31],[.55,.68],[.27,.76]]) dot(c,x,y,.026,'#fffde6d9');
        c.restore();
      }
    } else if(id==='aurora') {
      // 透晶下不同深度的极光帘，上半偏青，下半呈紫；小棱面折射出断续亮带。
      wash('#15045425');
      for(let j=0;j<2;j++) {
        const y=j ? .57 : -.24;
        for(let i=0;i<128;i++) {
          const x=i/64-1, foot=y-.42*x+.155*sin(x*5+j*3), h=.34+.38*noise();
          c.fillStyle=gradient(c,x,foot,x-.16,foot-h,[[0,'#f0fffece'],[.075,j?'#ef7bffbd':'#52ffcfde'],[.32,j?'#bf15ef8c':'#00fecba5'],[1,'#1646bc00']]);
          polygon(c,[[x,foot],[x+.025,foot],[x-.14,foot-h],[x-.16,foot-h]]); c.fill();
        }
      }
      halo(-.38,-.21,.55,'#0ef7ff87'); halo(.52,.45,.47,'#c357ff96');
      for(let i=0;i<36;i++) dot(c,noise()*2-1,noise()*2-1,.005+noise()*.011,'#dbfffabf');
      for(let i=0;i<5;i++) {
        polygon(c,[[0,-.99],[.4,-.7],[.22,-.43],[-.15,-.53]]);
        c.fillStyle=gradient(c,0,-.98,.1,-.45,[[0,'#fcffffc2'],[.51,'#8ca8ff66'],[.53,'#28028265'],[1,'#08076b48']]); c.fill();
        polygon(c,[[0,-.99],[-.55,-.59],[-.15,-.53]]);
        c.fillStyle=i%2 ? '#632ad38f' : '#0042ad91'; c.fill();
        polygon(c,[[0,-.99],[-.15,-.53],[-.122,-.6]]); c.fillStyle='#ddfffece'; c.fill();
        c.rotate(TAU/5);
      }
      halo(0,0,.68,'#0e054bd6');
    } else if(id==='eclipse') {
      // 深色珐琅上的星仪：日冕刻度、双层黄铜轨道，交点嵌五颗猫眼石。
      wash('#08052b5e');
      const brass=gradient(c,-.63,-.75,.63,.75,[[0,'#ffb44d'],[.21,'#fff4af'],[.38,'#b65f26'],[.52,'#ffe299'],[.67,'#ffb950'],[.86,'#fff8ba'],[1,'#9a4618']]);
      c.strokeStyle=brass;
      for(let i=0;i<60;i++) {
        const length=i%12===0 ? .91 : i%3===0 ? .75 : .68;
        c.beginPath(); c.moveTo(0,-.623); c.lineTo(0,-length);
        c.lineWidth=i%12===0 ? .024 : i%3===0 ? .018 : .009; c.stroke(); c.rotate(TAU/60);
      }
      for(const r of [.59,.79]) {
        c.beginPath(); c.arc(0,0,r,0,TAU); c.lineWidth=r===.59 ? .031 : .014; c.stroke();
      }
      halo(0,0,.65,'#06032fe9');
      for(let i=0;i<5;i++) {
        polygon(c,[[0,-.97],[.138,-.74],[0,-.55],[-.138,-.74]]); c.fillStyle=brass; c.fill();
        dot(c,0,-.739,.064,'#421124'); dot(c,0,-.75,.047,'#d95b3e'); dot(c,-.012,-.767,.022,'#fffab7');
        c.rotate(TAU/5);
      }
    } else if(id==='prism') {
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

  // 月潮花庭。面心为原点，顶角半径 1000。花叶只绘制一次，珍珠按面内光向单独投光。
  function shade(c,x,y,r,colors) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    for(const [t,color] of colors) g.addColorStop(t,color);
    return g;
  }
  const roseGold=[[0,'#99512d'],[.16,'#ffe2a0'],[.28,'#fffce5'],[.47,'#d18a49'],[.69,'#fff0b5'],[.81,'#fffce7'],[1,'#be6e3c']];
  function petals(large) {
    // 桌面与翻滚共用小纹理；仅大图输出时保留高清底片。
    if(!large) {
      if(!tiles.has('bloom')) {
        const small=document.createElement('canvas');small.width=small.height=320;
        const brush=small.getContext('2d');brush.imageSmoothingQuality='high';
        brush.drawImage(petals(true),0,0,320,320);
        tiles.set('bloom',small);tiles.delete('garden');
      }
      return tiles.get('bloom');
    }
    if(tiles.has('garden')) return tiles.get('garden');
    const tile=document.createElement('canvas');tile.width=tile.height=1152;
    const c=tile.getContext('2d');c.translate(576,576);c.scale(.576,.576);
    c.lineCap=c.lineJoin='round';
    const line=(path,color,width)=>{c.lineWidth=width;c.strokeStyle=color;c.stroke(new Path2D(path))};
    const fill=(path,color)=>{c.fillStyle=color;c.fill(new Path2D(path))};
    const grad=(x,y,u,v,colors)=>gradient(c,x,y,u,v,colors);
    // 柔光从贝母下透出，保留套色的冷暖过渡。
    dot(c,0,0,980,shade(c,-60,-90,940,[[0,'#fffdf0ee'],[.34,'#fff3df9a'],[.58,'#ffc4b642'],[.8,'#b9255814'],[1,'#85113d6b']]));
    // 花丝从叶根绕到珠托背后；先画这一层，不让接头穿过花瓣。
    for(let i=0;i<5;i++) for(const s of [-1,1]) {
      c.save();c.rotate((i+.5)*TAU/5);c.scale(s,1);
      line('M0 -552 C144 -524 288 -570 353 -684','#aa465657',13);
      line('M0 -555 C144 -527 288 -573 353 -687',grad(0,-555,360,-670,roseGold),7);
      c.restore();
    }
    for(let i=0;i<5;i++) {
      c.save();c.rotate(i*TAU/5);
      const gold=grad(-170,-805,170,-665,roseGold);
      // 两片内瓣在珠托下交叠。
      const petal='M0 -555 C-48 -603 -158 -640 -151 -747 C-147 -816 -62 -879 0 -911 C62 -879 147 -816 151 -747 C158 -640 48 -603 0 -555Z';
      line(petal,'#78214652',25);
      fill(petal,grad(-150,-732,148,-780,[[0,'#9d2c65'],[.18,'#eb7299'],[.37,'#ffb1b5'],[.52,'#ffe8cc'],[.68,'#ff90a0'],[.86,'#db477a'],[1,'#822659']]));
      for(const s of [-1,1]) {
        c.save();c.scale(s,1);
        fill('M0 -565 C33 -656 144 -723 87 -835 Q178 -719 0 -565Z',grad(10,-814,85,-625,[[0,'#fff8e9'],[.45,'#ffe6eb90'],[.8,'#eec8f8'],[1,'#ab3069']]));
        fill('M0 -891 Q91 -795 18 -705 Q39 -800 0 -891Z','#fff1d2aa');
        line('M9 -579 C51 -654 156 -702 99 -825','#fffbefc4',5);
        line('M35 -632 Q119 -751 72 -824','#a52d544c',4);
        line('M29 -603 Q168 -707 119 -788','#ffdee9b3',4);
        c.restore();
      }
      line(petal,gold,13);
      // 珠托的暗槽、反光内圈与花丝。
      dot(c,0,-733,79,'#83154984');dot(c,0,-737,73,grad(-43,-801,20,-673,roseGold));
      dot(c,0,-737,61,'#86374c');
      c.rotate(PI/5);
      for(const s of [-1,1]) {
        c.save();c.scale(s,1);
        const leaf='M0 -573 C52 -583 46 -730 264 -717 C200 -652 209 -573 0 -573Z';
        line(leaf,'#67285759',16);
        fill(leaf,grad(96,-727,181,-583,[[0,'#6d9dac'],[.28,'#8ddbd2'],[.54,'#f5ffe6'],[.74,'#b3dae3'],[1,'#c490c5']]));
        fill('M0 -573 C110 -611 115 -689 264 -717 C200 -652 209 -573 0 -573Z','#58529f4c');
        line('M27 -582 C110 -611 115 -689 255 -714','#ffffed',8);
        line('M101 -628 Q149 -623 194 -664 M143 -665 Q157 -692 186 -706 M71 -602 Q102 -685 152 -694','#fffdecb0',4);
        line(leaf,grad(0,-592,220,-730,roseGold),8);
        c.restore();
      }
      const star='M0 -765 Q8 -711 52 -700 Q8 -689 0 -632 Q-8 -689 -52 -700 Q-8 -711 0 -765Z';
      line(star,'#c86e4b9c',10);fill(star,'#fff9d9');
      dot(c,0,-700,15,'#eda366');dot(c,-4,-705,7,'#fff');
      c.restore();
    }
    tiles.set('garden',tile);return tile;
  }

  // 月牙两端收尖，太阳改用圆形日心。
  const crescent=new Path2D('M17.6 2.95 C9.35 .3 1.3 4.9 1.3 12 C1.3 19.1 9.35 23.7 17.6 21.05 C7.1 18.1 7.1 5.9 17.6 2.95Z');
  const sun=new Path2D('M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z');
  // 宫位用等线矢量字，避免系统字体替换；6、9 以短底线辨向。
  const houseDigits=[
    'M0 -8 C-6 -8 -6 8 0 8 S6 -8 0 -8Z', 'M-3 -5L0 -8V8M-3 8H3',
    'M-4 -4C-4 -10 5 -9 4 -3Q4 -1 -4 8H4', 'M-4 -7C4 -11 7 -2 0 0C7 0 5 11 -4 7',
    'M2 8V-8L-5 3H5', 'M4 -8H-3L-4 -1C7 -6 7 12 -4 7',
    'M3 -8Q-5 -6 -4 4A4 4 0 1 0 4 4A4 4 0 0 0 -4 4', 'M-4 -8H4L-2 8',
    'M0 0C-5 -1 -5 -8 0 -8S5 -1 0 0C-6 1 -6 8 0 8S6 1 0 0Z',
    'M-3 8Q5 6 4 -4A4 4 0 1 0 -4 -4A4 4 0 0 0 4 -4'
  ].map(d=>new Path2D(d));
  const houseMarks=Array.from({length:12},(_,i)=>{
    const path=new Path2D(), digits=String(i+1), under=i===5 || i===8;
    [...digits].forEach((n,j)=>path.addPath(houseDigits[n],{e:digits.length===1?12:7+j*10,f:under?10.5:12}));
    if(under){path.moveTo(10,22);path.lineTo(14,22);}
    return path;
  });
  const gardenSizes=[
    [41,39,38,40,36,39,39,38,38,38,38,38],
    [38,38,39,38,38,37,39,36,36,37,38,38],
    [48,48,48,48,48,42,48,48,42,38,40,38]
  ];
  const gardenInks=[['#311235','#74284f','#52163d','#2a1235','#63204a'],
    ['#211539','#603479','#472361','#241337','#432269'],
    ['#103342','#15576a','#123d5c','#10253e','#155364']];
  function gardenMark(c,k,value,front) {
    c.save();
    const s=gardenSizes[k][value], ink=gardenInks[k];
    const moon=k===0 && value===1, solar=k===0 && value===0;
    c.scale(s,s);c.translate(moon?-10:-12,-12);
    const shape=moon?crescent:solar?sun:k===2?houseMarks[value]:glyphs[k][value];
    const draw=(color,width)=>{
      c.strokeStyle=c.fillStyle=color;c.lineWidth=width;c.stroke(shape);
      if(moon)c.fill(shape);
      if(solar)dot(c,12,12,1+width/2,color);
    };
    c.save();c.translate(0,.37);draw('#73204977',moon?1.35:3.24);c.restore();
    draw(gradient(c,4,1,17,23,roseGold),moon?1.02:2.97);
    draw(gradient(c,6,1,15,23,[[0,ink[0]],[.26,ink[1]],[.44,ink[2]],[.77,ink[3]],[1,ink[4]]]),moon?.13:2.14);
    if(front && moon) {
      c.strokeStyle='#ffc4bf9c';c.lineWidth=.21;
      c.stroke(new Path2D('M2.3 12C2.3 6.4 8 2.85 13 3.35 M11.6 19.7Q8.1 17.5 8.65 11.7'));
      c.fillStyle='#ffeab6';c.fill(new Path2D('M5.12 9.3Q5.23 11.75 6.7 12Q5.23 12.25 5.12 14.7Q5 12.25 3.54 12Q5 11.75 5.12 9.3Z'));
      dot(c,5.35,8.4,.21,'#fffce6');dot(c,5.46,15.65,.21,'#fffce6');
    }
    c.restore();
  }
  function gardenFace(c,k,value,nz,lx,ly,alpha,flash) {
    if(nz<.055)return;
    const {r,local}=twelve;
    const front=clamp((nz-.72)/.22);
    c.save();c.scale(r/1000,r/1000);
    c.globalAlpha=(.64+.36*front)*(1-alpha*.002);
    c.drawImage(petals(c.canvas.width>480),-1000,-1000,2000,2000);
    c.globalAlpha=1;
    for(let i=0;i<5;i++) {
      const a=i*TAU/5,x=737*sin(a),y=-737*cos(a);
      const u=x-lx*19,v=y-ly*19;
      dot(c,x,y,56,shade(c,u,v,83,[[0,'#fff'],[.25,'#fffcea'],[.51,'#ffe1c4'],[.74,'#c48183'],[.88,'#f7abb1'],[1,'#ffe2a7']]));
      dot(c,u-6,v-5,11,'#fff');
    }
    c.fillStyle=gradient(c,-900*lx,-900*ly,900*lx,900*ly,[[0,'#fffde979'],[.29,'#fffbec0d'],[.65,'#92043409'],[.9,'#52224c35'],[1,'#ffcc9c52']]);
    c.fillRect(-1000,-1000,2000,2000);
    if(flash>0 && flash<1) {
      const x=(flash*2.3-1.15)*1000/r;
      c.fillStyle=gradient(c,x-300/r,0,x+300/r,160/r,[[0,'#fff0'],[.47,'#fff7e879'],[1,'#fff0']]);
      c.fillRect(-1000,-1000,2000,2000);
    }
    c.globalAlpha=.34+.66*front;
    gardenMark(c,k,value,front>.9);
    c.restore();
    // 每条倒角随所在面的方向吃光；留出中央金线的宽度。
    for(let i=0;i<5;i++) {
      const [a,b]=local[i],[x,y]=local[(i+1)%5];
      const key=-(a+x)*lx-(b+y)*ly;
      polygon(c,[[a,b],[x,y],[x*.954,y*.954],[a*.954,b*.954]]);
      c.fillStyle=gradient(c,a,b,x,y,key>0?[[0,'#fffad9cf'],[.46,'#ffe2aa8f'],[1,'#fff7eacd']]:[[0,'#76193467'],[.56,'#9c3d4a46'],[1,'#70264d6b']]);c.fill();
    }
    polygon(c,local,.95);c.lineWidth=.004;c.strokeStyle='#ffefd1c7';c.stroke();
  }
  function gardenEdges(c,points,projected,k) {
    c.lineWidth=.016;c.strokeStyle='#8f434b';c.stroke();
    c.lineWidth=.012;c.strokeStyle=gradient(c,-.48,-.9,.48,.9,roseGold);c.stroke();
    c.lineWidth=.004;c.strokeStyle='#fffde7bb';c.stroke();
    const front=projected.find(o=>o.n[2]>.8);
    if(!front)return;
    const [x,y]=points[front.f.indices[[4,2,1][k]]];
    c.translate(x,y);c.globalAlpha=clamp((front.n[2]-.8)*5);
    dot(c,0,0,.109,shade(c,0,0,.109,[[0,'#fff4ced9'],[1,'#ffdfab00']]));
    c.fillStyle='#fffef7';c.fill(new Path2D('M0 -.093 Q.004 -.005 .078 0 Q.004 .005 0 .093 Q-.004 .005 -.078 0 Q-.004 -.005 0 -.093Z'));
  }


  // 光源方向来自世界坐标；转动时反射带掠过随骰面旋转的纹理。
  function jewelFace(ctx,k,value,base,end,u,v,nz,flash,finish,alpha) {
    const {local,r}=twelve;
    const lx = u[0]*.56+u[1]*.83, ly = v[0]*.56+v[1]*.83;
    if(finish==='bloom') return gardenFace(ctx,k,value,nz,lx,ly,alpha,flash);
    const aurora=finish==='aurora', eclipse=finish==='eclipse';
    const main = nz>.86, metal=finish==='gilt', pearl=finish==='pearl';
    const lightness=(luminance(base)+luminance(end))*(1-alpha/100);
    const bright = (!aurora && !eclipse && !metal && (pearl || lightness>(finish==='frost' ? 204 : 306)));
    const tile=texture(finish), inlay=inlays[finish];
    if(tile && nz>.06) {
      ctx.save();
      if(!pearl && !metal && !eclipse && !inlay) ctx.rotate((value+k)*TAU/5);
      ctx.globalAlpha=(1-alpha*.003)*(main ? 1 : .9);
      ctx.drawImage(tile,-r,-r,2*r,2*r); ctx.restore();
    }
    polygon(ctx,local);
    ctx.fillStyle=gradient(ctx,-lx*r,-ly*r,lx*r,ly*r,inlay ? inlay.light : eclipse ?
      [[0,'#fff6bf73'],[.19,'#ffd2811a'],[.35,'#ffc24800'],[.68,'#04002133'],[1,'#d68f3145']] : aurora ?
      [[0,'#d9ffffce'],[.21,'#98fff73e'],[.26,'#b6f5ff09'],[.64,'#17015733'],[1,'#2affef6c']] : metal ?
      [[0,'#fff3c629'],[.21,'#ffe58b88'],[.33,'#fffbe507'],[.76,'#10040a52'],[1,'#ffdc7e97']] :
      [[0,'#ffffffa0'],[.22,pearl ? '#fff8e97e':'#ffffff23'],[.32,'#ffffff08'],[.7,'#11042827'],[1,'#dfffff67']]);
    ctx.fill();
    if(flash>0 && flash<1) {
      const offset=flash*2.3-1.15;
      ctx.fillStyle=gradient(ctx,offset-.3,0,offset+.3,.16,[[0,'#fff0'],[.47,'#fff7e879'],[1,'#fff0']]); ctx.fill();
    }
    if(inlay) {
      if(nz<.09) return;
      const scale=r*(main ? inlay.scale : .5);
      ctx.globalAlpha=main ? 1 : .07+.37*nz;
      if(main && finish==='circuit') {
        mark(ctx,k,value,mix(base,end,.29),scale,4.5);
      }
      ctx.save(); ctx.translate(0,.014);
      mark(ctx,k,value,inlay.relief,scale,2.35); ctx.restore();
      mark(ctx,k,value,inlay.ink,scale,2.05);
      return;
    }
    // 星仪的珠钉已嵌在纹理里；避免再叠通用金点和边框。
    if(!eclipse) for(let i=0;i<5;i++) {
      const [ax,ay]=local[i], [bx,by]=local[(i+1)%5];
      const shine = (1-(ax+bx)*lx-(ay+by)*ly)*.5;
      polygon(ctx,[[ax,ay],[bx,by],[bx*.855,by*.855],[ax*.855,ay*.855]]);
      ctx.fillStyle=metal ? (shine>.5 ? '#ffe59bc9' : '#ac6717b0') : `rgba(255,251,238,${.04+.67*shine**3})`; ctx.fill();
      if(main && !aurora) {
        dot(ctx,ax*.72,ay*.72,.018,'#fff3c9');
        dot(ctx,ax*.625,ay*.625,.007,'#fff3c9');
      }
    }
    if(!eclipse) {
      polygon(ctx,local,.858); ctx.lineWidth=metal ? .019 : .008;
      ctx.strokeStyle=metal ? '#ffe7a4' : aurora ? '#baffff97' : '#fff4e1bc'; ctx.stroke();
    }
    if(nz<.09) return;
    ctx.globalAlpha=main ? 1 : (eclipse || aurora ? .06+.37*nz : .11+.44*nz);
    const scale=r*(main ? (eclipse ? .53 : .61) : .51);
    ctx.save(); ctx.translate(0,.015);
      mark(ctx,k,value,bright ? '#fff9f1dc':'#100622c8',scale,2.45); ctx.restore();
    const ink=aurora ? [[0,'#ffffff'],[.6,'#baffff'],[1,'#efffff']] :
      eclipse ? [[0,'#ffffdf'],[.35,'#fff1ad'],[.65,'#ffca61'],[1,'#fffbdb']] :
      bright ? '#1b1738' : gradient(ctx,0,-.3,0,.31,[[0,'#fffff8'],[.64,metal ? '#ffda77' : '#ffe8b9'],[1,'#fff9db']]);
     mark(ctx,k,value,ink,scale,eclipse || aurora ? 2.12 : 1.92);
  }

  function drawEdges(ctx,points,projected,k,finish) {
    ctx.beginPath();
    for(const {a,b,neighbors} of mesh.edges) {
      if(!neighbors.some(i=>projected[i].n[2]>0)) continue;
      ctx.moveTo(points[a][0],points[a][1]); ctx.lineTo(points[b][0],points[b][1]);
    }
    if(finish==='bloom') return gardenEdges(ctx,points,projected,k);
    const inlay=inlays[finish];
     ctx.lineWidth=inlay ? inlay.bevel : .011; ctx.strokeStyle=inlay ? inlay.shadow : '#3615384c'; ctx.stroke();
     ctx.lineWidth=inlay ? inlay.width : finish==='gilt' || finish==='eclipse' ? .021 : .011;
    ctx.strokeStyle=gradient(ctx,-.45,-.95,.45,.95,inlay ? inlay.edge : finish==='aurora' ?
      [[0,'#f2ffff'],[.23,'#72fff5'],[.42,'#989bff'],[.56,'#ffffff'],[.79,'#59f2ff'],[1,'#a765ff']] : finish==='frost' || finish==='pearl' ?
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

  function draw(canvas,k,from,to,t,flash=0,orientation=null,look=null) {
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
    const surface=look ? look.finish : finish, alpha=(look ? look.transparency : transparency)[k];
    const primary=look ? suites[look.suite][k+1][0] : colors[k];
    const secondary=cube ? null : look ? suites[look.suite][k+1][1] : endColor(k);
    const base=rgb(primary), end=cube ? null : rgb(secondary);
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
    if(!cube && alpha) {
      const back=gradient(ctx,-.45,-.72,.45,.72,[[0,mix(end,[255,255,255],.74)],[.5,primary],[1,secondary]]);
      ctx.save();
      for (const {f,n} of projected) {
        if(n[2]>=0) continue;
        polygon(ctx,f.indices.map(i=>points[i]));
        ctx.globalAlpha=1; ctx.lineWidth=.009; ctx.strokeStyle=surface==='prism' ? '#b6edff62' : '#b6edff1c'; ctx.stroke();
        ctx.globalAlpha=.52; ctx.fillStyle=back; ctx.fill();
      }
      ctx.restore();
    }
    const visible=projected.filter(o=>o.n[2]>0).sort((a,b)=>a.n[2]-b.n[2]);
    for (const {f,n:[nx,ny,nz]} of visible) {
      const u=turn(f.u), v=turn(f.v);
      ctx.save();
      if(!cube) glassSurface(ctx,f.indices.map(i=>points[i]),base,end,nx,ny,nz,surface,alpha);
      if(nz>.001) {
        ctx.transform(u[0],u[1],v[0],v[1],nx*z,ny*z);
        if(cube) porcelainFace(ctx,f.value+1,base,nx,ny,nz);
        else jewelFace(ctx,k,f.value,base,end,u,v,nz,flash,surface,alpha);
      }
      ctx.restore();
    }
    if(!cube) drawEdges(ctx,points,projected,k,surface);
    ctx.restore();
  }

  // 与调色台的正视角相同，缩图只读预设，不切换任何正在编辑的参数。
  function drawLook(canvas,look,k=1,value=4) {
    const ctx=canvas.getContext('2d');
    if(!ctx) return;
    ctx.save();
    ctx.scale(canvas.width/320,canvas.height/320);
    draw(canvas,k,value,value,1,0,M.diceMotion.pose(twelve.faces[value].angles,0),look);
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
    panel.innerHTML=`<nav class="cr-panes" aria-label="调色方式">${[['looks','一键风格'],['sets','12 套色'],['finishes','6 材质'],['fine','微调']].map(([id,n],i)=>`<button type="button" data-pane="${id}" aria-pressed="${i===0}">${n}</button>`).join('')}</nav>
      <section class="cr-pane" data-page="looks"><div class="cr-look-grid" role="group" aria-label="一键风格">${looks.map((look,i)=>`<button type="button" data-look="${i}" aria-pressed="false"><canvas width="320" height="320" aria-hidden="true"></canvas><span>${look.name}</span></button>`).join('')}</div><p class="cr-hint">点选即预览 · 完成保存，取消还原</p></section>
      <section class="cr-pane" data-page="sets" hidden><div class="cr-caption">三骰套色<small class="cr-suite-name"></small></div><div class="cr-sets" role="group" aria-label="三骰套色">${suites.slice(0,12).map(([name,...cs],i)=>`<button type="button" data-suite="${i}"><span>${cs.map(pair=>swatch(duo(pair))).join('')}</span>${name}</button>`).join('')}</div></section>
      <section class="cr-pane" data-page="finishes" hidden><div class="cr-caption">真实材质预览<small class="cr-finish-name"></small></div><div class="cr-finishes" role="group" aria-label="三骰材质">${finishes.slice(0,6).map(([id,name])=>`<button type="button" data-finish="${id}"><canvas width="320" height="320" aria-hidden="true"></canvas>${name}</button>`).join('')}</div></section>
      <section class="cr-pane" data-page="fine" hidden><div class="cr-targets" role="group" aria-label="单骰调色">${ids.map((id,i)=>`<button type="button" data-target="${id}">${swatch(colors[i])}${labels[i]}</button>`).join('')}</div>
      <div class="cr-inks" role="group" aria-label="周易墨色" hidden>${inks.map(([name,c])=>`<button type="button" data-ink="${c}">${swatch(c)}${name}</button>`).join('')}</div><div class="cr-caption cr-edit-name"></div>
      <div class="cr-glass"><button type="button" class="cr-start">${swatch(colors[0])}主色</button><button type="button" class="cr-end">${swatch(endColor(0))}渐变</button><label>透明度<input type="range" min="0" max="80" class="cr-alpha"><output></output></label></div>
      <div class="cr-sv" tabindex="0" role="group" aria-label="左右调饱和度，上下调明度"><i></i></div><input type="range" class="cr-hue" min="0" max="360" aria-label="色相">
      <div class="cr-tools"><div class="cr-sample">${ids.map((id,i)=>`<input type="color" aria-label="系统选色：${labels[i]}" data-color="${id}" value="${colors[i]}">`).join('')}</div><input type="text" class="cr-hex" spellcheck="false" autocomplete="off" autocapitalize="characters" maxlength="7" aria-label="十六进制色值"><button type="button" class="cr-undo">撤销</button><button type="button" class="cr-reset">重置本骰</button></div></section>`;
    const inputs=all('[data-color]'), targets=all('[data-target]'), sets=all('[data-suite]'), pigments=all('[data-ink]');
    const surfaces=all('[data-finish]'), lookButtons=all('[data-look]'), paneButtons=all('[data-pane]');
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
        const look={...looks[0],suite:0,finish:btn.dataset.finish};
        drawLook(btn.querySelector('canvas'),look);
      });
      lookButtons.forEach((btn,i)=>drawLook(btn.querySelector('canvas'),looks[i]));
    }
    function showPane(name) {
      panel.dataset.page=name;
      panel.querySelectorAll('[data-page]').forEach(p=>p.hidden=p.dataset.page!==name);
      paneButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pane===name)));
    }
    paneButtons.forEach(b=>b.onclick=()=>{
      const name=b.dataset.pane;
      if(name!=='fine' && active===3) { active=0; editingEnd=false; }
      showPane(name); sync();
    });
    function sync(fromHex=true,onlyActive=false) {
      const c=current();
      if(fromHex) [h,s,v]=hsv(c,h);
      const yao=active===3;
      sample.hidden=!yao; sky.hidden=yao;
      el('.cr-inks').hidden=!yao;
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
      surfaces.forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.finish===finish)));
      el('.cr-finish-name').textContent=finishes.find(([id])=>id===finish)?.[1]||'自定义';
      pigments.forEach(button=>button.setAttribute('aria-pressed',String(c===button.dataset.ink)));
      lookButtons.forEach((button,i)=>{
        const look=looks[i], chosen=!!look && look.suite===selected && look.finish===finish && look.transparency.every((n,k)=>n===transparency[k]);
        button.setAttribute('aria-pressed',String(chosen));
      });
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
    lookButtons.forEach((btn,i)=>btn.onclick=()=>{
      const look=looks[i]; if(!look) return;
      if(!lookButtonSelected(btn)) remember();
      const suite=suites[look.suite]; suite.slice(1).forEach(([a,b],k)=>{colors[k]=a;ends[k]=b;transparency[k]=look.transparency[k];});
      finish=look.finish; editingEnd=false; sync();
    });
    function lookButtonSelected(btn) { return btn.getAttribute('aria-pressed')==='true'; }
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
        original=snapshot(); history.length=0; active=0; editingEnd=false; showPane('looks'); sync();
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
  function wordGroups(item) {
    const extra=item.words.filter(w=>!item.primary.includes(w));
    return `<details class="keywords"><summary aria-label="${item.primary.join('、')}，更多关键词">
      <span class="keys">${item.primary.join('<i></i>')}</span>${chev}</summary>
      <div class="more"><p class="note">${extra.map(w=>`<span>${w}</span>`).join(' · ')}</p></div></details>`;
  }
  const chev='<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  function fold(title,body) {
    return `<details><summary>${title}${chev}</summary><div class="more">${body}</div></details>`;
  }
  // 三骰只是阅读线索，不把随机组合写成确定预言。
  function reading(values) {
    const items=values.map((v,k)=>lexicon[k][v]);
    const info=M.astroGuide.read(...values);
    return `${[2,0,1].map(k=>`<button type="button" class="nav" data-read="${k}">
        <b>${symbol(k,values[k])}${items[k].name}<small>${roles[k]}</small>${chev}</b>
        <span class="note">${items[k].def.split('。')[0]}。</span></button>`).join('')}
      <h3>组合含义</h3>
      ${info.badges.length?`<b class="cr-dignity">${info.badges.join(' · ')}</b>`:''}
      <p>${items[2].name}指向${items[2].cue}。${info.note}</p>
      ${info.echo?`<h3>${info.echo.title} · 自然对应</h3><p>${info.echo.text}</p>`:''}
      <h3>星座守护</h3><p>${info.ruler}</p><h3>宫位轴线</h3><p>${info.axis}</p>`;
  }
  function symbol(k, v) {
    return k === 2 ? '<span class="cr-number" aria-hidden="true">'+(v+1)+'</span>' :
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k][v]+'"/></svg>';
  }
  function setBack(button, text) {
    button.classList.toggle('star-back', !text);
    button.parentElement.classList.toggle('drawer-root-head', !text);
    if (text) {
      button.removeAttribute('aria-label');
      button.textContent = text;
    } else {
      button.setAttribute('aria-label', '返回占卜桌');
      button.innerHTML = M.ui.starBack;
    }
  }
  function dictionary(root, values, hasRoll) {
    const get = s => root.querySelector(s), book = get('.cr-book'), panel = get('.cr-scroll');
    const selected = [0,0,0];
    let group=0, source, offset;
    const guide=get('.cr-guide'), guideBtn=get('.cr-guide-btn'), glossary=get('.cr-glossary');
    function sheet(dialog,title,body) {
      dialog.setAttribute('aria-label',title);
      dialog.innerHTML=`<div class="row"><b>${title}</b><button type="button" aria-label="关闭" autofocus>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18L18 6"/></svg>
        </button></div><div class="sheetbody">${body}</div>`;
      dialog.showModal();
      dialog.scrollTop=0;
    }
    guideBtn.onclick=()=>sheet(guide,guideBtn.textContent,hasRoll()?reading(values):
      `<h3>先看领域，再看动力和方式</h3>
       <p>宫位对应生活领域，行星代表推动事情的动力，星座描述这种动力的表达方式。</p>
       <h3>读骰示例 · 水星 × 白羊座 × 第七宫</h3>
       <p>第七宫代表一对一关系，水星代表沟通，白羊座的表达直接、迅速。</p>
       <p>谈合伙分工时，这组符号可以理解为双方当面说明各自的职责。放在客户沟通中，则可能是说得太快，漏掉了重要条件。</p>`);
    function show(k,v) {
      group=k; selected[k]=v;
      const item=lexicon[k][v], other=lexicon[k][item.pair];
      const hit = hasRoll() && values[k] === v;
      const mark=hit?'<span class="stamp">本次</span>':hasRoll()?'<button type="button" class="cr-home link">回本次</button>':'';
      book.querySelectorAll('[data-group]').forEach((b,i)=>b.setAttribute('aria-pressed',String(k===i)));
      get('.cr-symbols').innerHTML = lexicon[k].map((it,i)=>
        `<button type="button" data-meaning="${i}" aria-pressed="${i===v}">${symbol(k,i)}${it.name}</button>`).join('');
      get('.cr-definition').innerHTML = `<h1>${item.name}<span class="sub">${item.cue}</span>${mark}</h1>
        ${wordGroups(item)}
        <p class="definition">${item.def}</p>
        <button type="button" class="facts" aria-label="${item.tech}，查看占星基础" aria-haspopup="dialog"><span>${item.tech}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2" stroke-width="2"/></svg></button>
        ${fold('常见表现',`<p>${item.example}</p>`)}
        ${fold(`与${other.name}的区别`,`<p>${item.name}侧重${item.cue}，${other.name}侧重${other.cue}。</p>
          <p class="note">${other.def}</p><button type="button" class="pair" data-pair="${item.pair}">查看${other.name}${chev}</button>`)}`;
      book.scrollTop=0;
    }
    get('.cr-definition').addEventListener('toggle',e=>{
      const detail=e.target;
      if(!detail.matches('details[open]:not(.keywords)')) return;
      const rect=detail.getBoundingClientRect(), viewport=book.getBoundingClientRect();
      const gap=rect.bottom-viewport.bottom+14;
      if(gap>0) book.scrollTop+=Math.max(0,Math.min(gap,rect.top-viewport.top));
    },true);
    book.onclick=e=>{
      if(e.target.matches('dialog')) {
        const rect=e.target.getBoundingClientRect();
        if(e.clientY<rect.top || e.clientX<rect.left || e.clientX>rect.right) e.target.close();
        return;
      }
      const btn=e.target.closest('button');
      if(!btn) return;
      if(btn.matches('.row button')) return btn.closest('dialog').close();
      if(btn.matches('.facts')) return sheet(glossary,'占星基础',M.astroGuide.terms.map(t=>fold(t.title,`<p>${t.body}</p>`)).join(''));
      const data=btn.dataset;
      if(data.group!==undefined) return show(+data.group,selected[+data.group]);
      if(data.read!==undefined) {
        guide.close(); show(+data.read,values[+data.read]);
      } else if(data.pair!==undefined) show(group,+data.pair);
      else if(data.meaning!==undefined) show(group,+data.meaning);
      else if(btn.matches('.cr-home')) show(group,values[group]);
      else return;
      get('.cr-symbols [aria-pressed=true]').focus({preventScroll:true});
    };
    function open(k, btn, explain=false) {
      if (root.getAttribute('aria-busy')==='true') return;
      source=btn; offset=panel.scrollTop;
      if(hasRoll()) selected.splice(0,3,...values);
      panel.hidden=true; book.hidden=false;
      root.classList.add('is-book');
      setBack(get('.cr-back'), '‹ 返回');
      get('.cr-colors').hidden=true;
      get('.lib-title').textContent='星骰词典';
      guideBtn.hidden=false;
      guideBtn.textContent=hasRoll()?'本次联读':'读骰入门';
      show(k,selected[k]);
      (explain?guideBtn:get(`[data-group="${k}"]`)).focus({preventScroll:true});
      if(explain) guideBtn.click();
    }
    get('.cr-result').onclick=e=>{
      const btn=e.target.closest('[data-lookup]');
      if(btn) open(+btn.dataset.lookup,btn);
      const help=e.target.closest('.cr-explain');
      if(help) open(0,help,true);
    };
    get('.cr-lookup').onclick=e=>open(0,e.currentTarget);
    return (all=false)=>{
      if(book.hidden) return false;
      const active=book.querySelector('dialog[open]');
      if(active) {
        active.close();
        if(!all) return true;
      }
      book.hidden=true; panel.hidden=false;
      root.classList.remove('is-book');
      setBack(get('.cr-back'));
      get('.cr-colors').hidden=false; guideBtn.hidden=true;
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
    let warmup=null;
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
          <button type="button" class="btn-mini cr-back"></button><div class="lib-title">星骰</div>
          <button type="button" class="btn-mini cr-guide-btn" aria-haspopup="dialog" hidden>读骰入门</button>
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
            <div class="cr-index"><div class="cr-groups" role="group" aria-label="符号分类">
              ${roles.map((_,i)=>`<button type="button" data-group="${i}">${labels[i]}</button>`).join('')}
            </div><div class="cr-symbols" role="group" aria-label="选择符号"></div></div>
            <article class="cr-definition" aria-live="polite"></article>
          </div><dialog class="cr-guide"></dialog><dialog class="cr-glossary"></dialog></div>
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
        setBack(el('.cr-back'));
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
      // 节点、事件和读屏信息先就绪；隐藏场景只在空闲时逐颗绘制。
      const defer=typeof win.__catcardIdle==='function' &&
        !!root.closest(yao ? '.is-hidden' : '.scene:not(.is-active)');
      settle(defer);
    }
    function palette(open,commit=false) {
      cancelWarmup();
      el('#cr-palette').hidden = !open;
      root.classList.toggle('cr-editing',open);
      el('.cr-scroll').scrollTop=0;
      setBack(el('.cr-back'), open ? '取消' : null);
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
    function render(force=false) {
      init();
      if (!root || frame!==null || held || root.classList.contains('cr-editing')) return;
      if (force) settle();
      else if (warmup) {
        const first=warmup.next;
        cancelWarmup();
        for(let i=first;i<dice.length;i++) paintDie(i);
      }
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
      setBack(el('.cr-back'));
    }
    function gather() {
      held=motion.gather(layout);
      root.classList.add('cr-held');
      setBack(el('.cr-back'), '取消');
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
    function paintDie(i) {
      if(yao) draw(dice[i],3,values[i],values[i],1); else paintRest(dice[i],i);
    }
    function cancelWarmup() {
      const job=warmup;
      warmup=null;
      job?.cancel?.();
    }
    function preheat() {
      const job=warmup={next:0};
      function one() {
        if(warmup!==job || !root.isConnected) return;
        // 周易墨色在调色期间是草稿，不把它画到正式骰面。
        if(yao && byId('crystal-dice')?.classList.contains('cr-editing')) return;
        paintDie(job.next);
        if(++job.next===dice.length) warmup=null;
        else job.cancel=win.__catcardIdle(one);
      }
      job.cancel=win.__catcardIdle(one);
    }
    function settle(defer=false) {
      cancelWarmup();
      root.setAttribute('aria-busy','false');
      dice.forEach((canvas,i) => {
        const k = kinds[i], v = values[i];
        if(!defer) paintDie(i);
        canvas.dataset.value = v+1;
        canvas.setAttribute('aria-label',labels[k]+'：'+(yao ? (v+1)+'点' : lexicon[k][v].name));
      });
      if(defer) preheat();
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
      cancelWarmup();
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
      if (!yao && !keepDraft && !closeBook?.(true)) back();
    }
    return yao ? {init,render,roll,stop} : {init,render,roll,stop,back,shot};
  }
  function save() {
    const data = {ends,transparency,finish};
    ids.forEach((id,i) => { data[id] = colors[i]; });
    // 周易墨色与星骰同属一份偏好；一键风格只改前三颗，手动改墨色则写入当前值。
    data.yao=colors[3];
    try { win.localStorage.setItem(key,JSON.stringify(data)); } catch (_) {
      if (M.ui) M.ui.toast('当前颜色仅本次有效');
    }
    M.dice.render(true);
    M.zhouyiDice.render(true);
  }
  M.dice = scene(false);
  M.zhouyiDice = scene(true);
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) { M.dice.stop(true); M.zhouyiDice.stop(); }
  });
})(window);
