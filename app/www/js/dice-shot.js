/* ============================================================
 * 猫卡 · 星骰截图 (dice-shot.js)
 * ------------------------------------------------------------
 * 星骰页底部相机键：把这一投画成一张 1760 宽的 PNG。
 *   · 左侧 = 星骰 + 落点与投影（跟着当前配色重画，不截 WebView）
 *   · 右侧 = 本次三个符号的词义池（每枚十词，五列两行）
 * 骰子本身由 dice.js 的同一套 draw 画到离屏画布，避免两套画法走样。
 * 落地走 io.saveImageFile（原生桥 → Download/猫卡/ + 分享面板），
 * 浏览器调试时退回下载。
 * ============================================================ */
(function (global) {
  'use strict';

  const W=1760, H=1020, DIVIDER=1020, STAGE_W=826;
  const SANS='"MK-Hei", "PingFang SC", system-ui, sans-serif';
  const SERIF='"MK-Song", "Songti SC", serif';
  const pad2=n=>String(n).padStart(2,'0');
  function fileName(dt=new Date()) {
    return '猫卡-星骰-'+dt.getFullYear()+pad2(dt.getMonth()+1)+pad2(dt.getDate())+'-'+pad2(dt.getHours())+pad2(dt.getMinutes())+'.png';
  }
  // 纸张选色与骰面分离。投影和小菱形仍保留用户原色；晕染避开黄绿、灰绿，
  // 从蜜杏过渡到晴蓝。控制亮度使金色刻度和两种主题的文字始终可读。
  const pigments = [
    // 骰色角度、浅纸、深纸
    [0,   '#ff94a5','#bc3969'], [31,  '#ffb375','#bc5d31'],
    [67,  '#ffcd87','#c68446'], [123, '#86c9ff','#2868ba'],
    [185, '#82c9ff','#216dc7'], [225, '#91aaff','#4654cd'],
    [270, '#bf9cff','#7547cc'], [315, '#ff99d9','#ac3f9b'],
    [360, '#ff94a5','#bc3969']
  ];
  const rgb=hex=>hex.slice(1).match(/../g).map(s=>parseInt(s,16));
  function pigment(angle,dark){
    const hue=(angle+360)%360, slot=dark?2:1;
    const j=pigments.findIndex(row=>row[0]>hue);
    const a=pigments[j-1], b=pigments[j];
    // 黄绿区不把橙蓝直接混成灰泥，取相邻的干净冷暖色。
    if(b[0]===123)return hue<82?a[slot]:b[slot];
    const t=(hue-a[0])/(b[0]-a[0]), end=rgb(b[slot]);
    return '#'+rgb(a[slot]).map((n,k)=>Math.round(n+t*(end[k]-n)).toString(16).padStart(2,'0')).join('');
  }
  // 在色相圆上合并主色和末色，以彩度加权；中性色和互补色不强行染色。
  function paperTint(colors,ends,dark){
    const hues=colors.concat(ends).map(hex=>{
      const [r,g,b]=rgb(hex).map(n=>n/255);
      return [r-(g+b)/2,.866*(g-b)];
    });
    const [x,y]=hues.reduce(([u,v],[a,b])=>[u+a,v+b],[0,0]);
    const chroma=Math.hypot(x,y)/hues.length;
    const strength=Math.min(1,chroma/.56);
    const angle=Math.atan2(y,x)*180/Math.PI;
    return {color:pigment(angle,dark),strength};
  }
  // 横版图鉴：左页是同一投的骰面、方位及光影，右页是完整词义池。
  // 全部用离线矢量绘制，避免 Android file:// 画布因载入外部图片而无法导出。
  async function render(data) {
    if(document.fonts?.load) await Promise.all(['400 26px '+SANS,'600 49px '+SERIF].map(f=>document.fonts.load(f).catch(()=>{})));
    const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
    const c=cv.getContext('2d'); if(!c) throw new Error('画布不可用');
    const dark=document.documentElement.dataset.uiTheme==='dark';
    const ink=dark?'#f8f0df':'#1e343a', body=dark?'#dadbd8':'#34484d', muted=dark?'#beb5a2':'#75654e';
    const gold=dark?'#ddb97b':'#aa8146', paper=dark?'#151a30':'#fcf8f2';
    const date=data.date || new Date();
    const fill=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    const line=(x,y,u,v,color,width=1)=>{c.beginPath(); c.moveTo(x,y); c.lineTo(u,v);c.strokeStyle=color;c.lineWidth=width;c.stroke();};
    const text=(value,x,y,font,col,align='left',maxWidth=700)=>{
      c.textAlign=align;c.textBaseline='middle';c.fillStyle=col;c.font=font;c.fillText(value,x,y,maxWidth);
    };
    function star(x,y,r,col){
      c.beginPath();c.moveTo(x,y-r);c.quadraticCurveTo(x+r*.1,y-r*.1,x+r*.74,y);c.quadraticCurveTo(x+r*.1,y+r*.1,x,y+r);
      c.quadraticCurveTo(x-r*.1,y+r*.1,x-r*.74,y);c.quadraticCurveTo(x-r*.1,y-r*.1,x,y-r);c.fillStyle=col;c.fill();
    }
    fill(0,0,W,H,paper);
    const cx=DIVIDER/2,cy=H/2;
    // 彩墨晕染和铜版细线仅用于分享图，不叠在可交互的骰桌上。
    function wash(x,y,r,color,alpha){
      const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color+'00');
      c.globalAlpha=alpha;fill(x-r,y-r,r*2,r*2,g);c.globalAlpha=1;
    }
    // 每枚骰子在实际落点外侧各染一片纸，避免三枚互补时整体抵消。
    // 高光轻微外移，使换色后的变化露在骰子外面，不被骰体遮住。
    const points=data.positions.map(({x,y})=>[cx+(x-.5)*STAGE_W,cy+(y-.5)*STAGE_W]);
    c.save();c.beginPath();c.rect(0,0,DIVIDER,H);c.clip();
    points.forEach(([x,y],i)=>{
      const local=paperTint([data.colors[i]],[data.ends[i]],dark);
      const ghost=dark?'#526698':'#c1cfea';
      const color=local.strength<.12?ghost:local.color;
      const strength=.19+.32*local.strength;
      wash(cx+(x-cx)*1.22,cy+(y-cy)*1.22,600,color,strength);
    });
    // 让晕色在分隔线前回到纸色，右侧另算低对比底色。
    const veil=c.createLinearGradient(DIVIDER-220,0,DIVIDER,0);
    veil.addColorStop(0,paper+'00');veil.addColorStop(1,paper);
    fill(DIVIDER-220,0,220,H,veil);c.restore();
    const tint=paperTint(data.colors,data.ends,dark);
    const fade=c.createRadialGradient(W+40,-30,0,W+40,-30,735);
    fade.addColorStop(0,tint.color);fade.addColorStop(1,paper);
    c.globalAlpha=(dark?.14:.17)*tint.strength;fill(DIVIDER,0,W-DIVIDER,H,fade);c.globalAlpha=1;
    const grain=c.getImageData(0,0,W,H);let seed=731;
    for(let i=0;i<grain.data.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const value=(seed/4294967296-.5)*(dark?6:9);
      for(let j=0;j<3;j++)grain.data[i+j]+=value;
    }
    c.putImageData(grain,0,0);
    c.save();c.translate(cx,cy);c.scale(1.23,1.23);
    function orbit(a,b,color,w=1){c.beginPath();c.ellipse(0,0,a,b,0,0,Math.PI*2);c.strokeStyle=color;c.lineWidth=w;c.stroke();}
    orbit(322,322,gold+'96',1.5);orbit(313,313,gold+'72');orbit(286,286,gold+'63');
    c.save();c.rotate(-.56);orbit(366,121,gold+'84',1.4);orbit(365,115,gold+'36');star(-366,0,16,gold);star(366,0,16,gold);c.restore();
    for(let i=0;i<144;i++){
      c.rotate(Math.PI/72);line(0,-313,0,i%12===0?-287:i%3===0?-298:-306,gold+'95',i%12===0?1.6:1);
      if(i%12===0)star(0,-322,i%36===0?13:6,gold);
    }
    c.restore();
    for(const [x,y,r] of [[123,179,12],[146,161,5],[890,225,6],[858,834,13],[876,852,5],[96,767,5]])star(x,y,r,gold);
    const size=STAGE_W*.339;
    points.forEach(([x,y],i)=>{
      c.save();c.translate(x+size*.055,y+size*.13);c.scale(1,.68);
      wash(0,0,size*.59,data.colors[i],.57);wash(-9,-7,size*.51,'#14101d',.51);c.restore();
    });
    points.forEach(([x,y],i)=>{
      c.save();c.shadowColor=dark?'#03040a9a':'#39241645';c.shadowBlur=14;c.shadowOffsetY=12;
      c.drawImage(data.renderDie(i,Math.round(size*2)),x-size/2,y-size/2,size,size);c.restore();
    });
    // 页眉和落款不跟随骰子散落而移动。
    text('星 骰',68,77,'600 46px '+SERIF,ink);
    line(205,76,744,76,gold+'8c');star(761,76,8,gold);
    text('A S T R O   D I C E',950,77,'19px Georgia, serif',muted,'right');
    text('猫 卡',68,946,'600 27px '+SERIF,ink);
    line(156,945,745,945,gold+'86');
    text([date.getFullYear(),pad2(date.getMonth()+1),pad2(date.getDate())].join('  /  '),950,946,'23px Georgia, serif',muted,'right');
    line(DIVIDER,60,DIVIDER,H-60,gold+'8c');star(DIVIDER,49,9,gold);star(DIVIDER,H-49,9,gold);
    data.entries.forEach((entry,i)=>{
      const y=154+i*300;
      const start=DIVIDER+60, right=W-60;
      const color=data.colors[i];
      c.save();c.translate(start+12,y);c.rotate(Math.PI/4);
      const stone=c.createLinearGradient(-12,-12,12,12);stone.addColorStop(0,color);stone.addColorStop(1,data.ends[i]);
      fill(-11,-11,22,22,stone);c.strokeStyle=gold+'88';c.strokeRect(-15,-15,30,30);c.restore();
      text(['行 星','星 座','宫 位'][i],start+46,y,'22px '+SANS,muted);
      text(entry.name,start+139,y-2,'600 49px '+SERIF,ink);
      text(entry.cue,right,y,'26px '+SERIF,muted,'right');
      const step=(right-start)/5;
      entry.words.forEach((word,j)=>{
        const x=start+step*(j%5), top=y+84+Math.floor(j/5)*54;
        text(word,x,top,'26px '+SANS,body,'left',step-10);
      });
      if(i<2){line(start,y+219,right-26,y+219,gold+'68');star(right-8,y+219,8,gold);}
    });
    return cv;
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
