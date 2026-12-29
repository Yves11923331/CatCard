/* 两桌共用。牌序和抽牌归牌桌；这里的 offset 只表示可见窗口。 */
(function (M) {
  'use strict';
  const fans = new WeakMap(), span = 9, hold = 390;
  const clamp = (v, max) => Math.min(Math.max(0,v), Math.max(0,max));
  const motion = () => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function sound(name,volume) {
    // 音频不可用、被系统拒播或尚未载入时，不阻塞手势和动画。
    try { M.sounds?.play?.(name,volume)?.catch?.(()=>{}); } catch (_) {}
  }
  const center = r => ({x:r.left+r.width/2, y:r.top+r.height/2});
  const openNow = s => s.scene.classList.contains('fan-open');
  // 不让整张 PNG 的 base64 跟着每张牌继承并在滑动时反复解析。只解包字节，不转码。
  function releaseBack(s) {
    if (s.backUrl) URL.revokeObjectURL(s.backUrl);
    s.backUrl=s.backSource=null;
  }
  function backUrl(layer,deck) {
    const s=fans.get(layer), src=M.ui.thumbOwnImg(deck);
    if(s.backSource!==src) {
      releaseBack(s);
      const header=typeof src==='string' && /^data:(image\/(?:png|jpe?g|webp|gif|avif));base64,/i.exec(src);
      if(header && URL.createObjectURL) {
        try {
          const text=src.slice(header[0].length);
          let bytes;
          if(Uint8Array.fromBase64) bytes=Uint8Array.fromBase64(text);
          else {
            const binary=atob(text);
            bytes=new Uint8Array(binary.length);
            for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
          }
          s.backUrl=URL.createObjectURL(new Blob([bytes],{type:header[1]}));
          s.backSource=src;
        } catch (_) { /* 兼容旧 WebView 和非标准导入，仍由浏览器直接读取原图。 */ }
      }
    }
    return M.ui.backThumbUrl(deck,s.backUrl || src);
  }
  function pose(x,y,angle,scale=1) {
    return `translate3d(${x}px,${y}px,0) rotate(${angle}deg) scale(${scale})`;
  }
  function label(el,index) {
    el.setAttribute('aria-label','抽取第 '+(index+1)+' 张');
  }
  function windowOf(s,next) {
    for(const el of s.visible) if(!next.includes(el)) el.hidden=true;
    for(const el of next) if(el.hidden) el.hidden=false;
    s.visible=next;
  }
  // 同一扇内的背图、纸边完全相同。跟手和惯性共用原来的 9 张 + 1 张淡入牌，
  // 只动合成层，不反复 display:none / 重画 SVG、原图和材质遮罩。DOM 顺序和 id 不动。
  function paint(s, value, sliding=false) {
    const n=s.cards.length, count=Math.min(span,n), last=n-count;
    s.offset=clamp(value,last);
    const first=Math.floor(s.offset), fraction=s.offset-first;
    if(sliding && last) {
      if(!s.slots) {
        const start=Math.min(s.visible[0].fanIndex,last-1);
        windowOf(s,s.cards.slice(start,start+span+1));
        s.first=start;
        s.slots=true;
      }
      if(first!==s.first) s.visible.forEach((el,i)=>label(el,first+i));
      const tail=s.visible[span];
      if(tail.inert!==!fraction) tail.inert=!fraction;
    } else {
      if(s.slots) {
        s.visible.forEach(el=>label(el,el.fanIndex));
        s.visible[span].inert=false;
        s.slots=false;
      }
      windowOf(s,s.cards.slice(first,Math.ceil(s.offset)+count));
    }
    s.first=first;
    for(let i=0;i<s.visible.length;i++) {
      const el=s.visible[i], d=i-fraction-(count-1)/2;
      const a=Math.min(1,5-Math.abs(d));
      el.style.transform=pose(d*s.pitch,d*d*s.width*.032,d*6.6,.88+.12*a);
      el.style.opacity=a;
    }
    if(last) s.marker.style.transform=`translateX(${100*s.offset/span}%)`;
  }
  // 在中断惯性、键盘操作或辅助点击的同一事件内，把视觉槽还原成原牌。
  function resolveCard(s,el) {
    if(!s.slots) return el;
    const i=s.visible.indexOf(el), card=i<0?el:s.cards[s.first+i];
    paint(s,s.offset);
    return card?.hidden?null:card;
  }
  function stop(s) {
    if(s.frame) cancelAnimationFrame(s.frame);
    s.frame=0;
  }
  function settle(s, velocity=0) {
    stop(s);
    const from=s.offset, dest=clamp(Math.round(from+Math.max(-3,Math.min(3,velocity*95))),s.cards.length-span);
    if(!motion() || Math.abs(dest-from)<.005) return paint(s,dest);
    const start=performance.now(), duration=112+Math.abs(dest-from)*43;
    function frame(now) {
      const f=clamp((now-start)/duration,1);
      paint(s,f===1?dest:from+(dest-from)*(1-(1-f)**3),f<1);
      s.frame=f<1?requestAnimationFrame(frame):0;
    }
    s.frame=requestAnimationFrame(frame);
  }
  function measure(s) {
    const w=s.grid.clientWidth||360;
    s.width=Math.min(86,w*.18,Math.max(44,innerHeight*.16));
    s.pitch=Math.min(s.width*.58,(w-s.width*1.78)/(span-1));
    s.layer.style.setProperty('--fan-w',s.width+'px');
    paint(s,Math.round(s.offset));
  }
  function layout(layer) {
    const s=fans.get(layer);
    endFold(s);
    stop(s);
    resolveCard(s);
    const before=new Map(s.visible.map(el=>[el,el.style.transform]));
    s.cards=Array.from(s.grid.children);
    const start=clamp(Math.round(s.offset),s.cards.length-span);
    s.cards.forEach((el,i)=>{
      el.fanIndex=i;
      label(el,i);
      if(i<start||i>=start+span) el.hidden=true;
    });
    s.marker.style.width=100*span/Math.max(span,s.cards.length)+'%';
    s.range.hidden=s.cards.length<=span;
    measure(s);
    if(before.size && motion()) for(const el of s.visible) {
      const from=before.get(el), to=el.style.transform;
      if(from!==to) el.animate?.(from ? [{transform:from},{transform:to}] : [{opacity:0},{opacity:1}],
        {duration:135,easing:'ease-out'});
    }
  }
  function land(el) {
    if(motion())el.animate?.([{transform:'scale(1.045)'},{transform:'scale(1)'}],{duration:95,easing:'ease-out'});
  }
  // 收放复用同一条时间轴。切向时从上一帧的进度继续，而不是跳到扇面或牌堆重播。
  function endFold(s) {
    const fold=s.fold;
    if(!fold)return;
    s.fold=null;
    const progress=fold.clock.effect.getComputedTiming().progress;
    fold.clock.onfinish=fold.clock.oncancel=null;
    for(const a of fold.tracks)a.cancel();
    fold.shadow.remove();
    fold.exit?.remove();
    if(fold.exit && !openNow(s))releaseBack(s);
    s.strip.parentElement.inert=false;
    if(s.strip.querySelector('.is-active')?.dataset.id===fold.id)return progress;
  }
  function fold(s,layer,opening,progress) {
    const pile=s.strip.querySelector('.is-active'), face=pile?.querySelector('.ps-face');
    const g=s.grid.getBoundingClientRect(), r=face?.getBoundingClientRect(), w=s.width;
    const x=r?.width?center(r).x-g.left-g.width/2:0;
    const y=r?.width?center(r).y-g.top-10-w*.75:w*.6;
    const origin=pose(x,y,0,r?.width?r.width/w:.5);
    const duration=opening?300:246, tracks=[];
    const timing={duration,direction:opening?'normal':'reverse',fill:'both'};
    function track(el,frames) {
      const a=el.animate(frames,timing);
      if(progress!=null)a.currentTime=duration*(opening?progress:1-progress);
      tracks.push(a);
      return a;
    }
    const clock=track(layer,[{opacity:0},{opacity:1,offset:.085},{opacity:1}]);
    const strip=s.strip.parentElement;
    strip.inert=opening;
    track(strip,[{opacity:1,visibility:'visible'}, {opacity:0,visibility:'visible',offset:.43},
      {opacity:0,visibility:opening?'hidden':'visible'}]);
    track(layer.querySelector('.fan-base'),[{opacity:0},{opacity:1,offset:.55},{opacity:1}]);
    track(layer.querySelector('.fan-range'),[{opacity:0},{opacity:0,offset:.48},{opacity:1}]);
    // 只在离桌的过程中投一层软影；不在每张带纸边的牌上逐帧重绘阴影。
    const shadow=document.createElement('div');
    shadow.className='fan-shadow';layer.querySelector('.tray-grid').before(shadow);
    track(shadow,[{transform:pose(x,y,0,.24),opacity:0},
      {offset:.42,transform:pose(x*.25,w*.12,0,.67),opacity:1},
      {transform:pose(0,w*.35,0,1),opacity:0}]);
    s.visible.forEach((el,i)=>{
      // 整叠先离开原位，再从中间向两翼摊开；越靠外的牌越晚收住。
      const d=i-(s.visible.length-1)/2, wing=Math.abs(d)/4;
      const raised=pose(x*.39+d*s.pitch*.26,y*.2-w*.08+d*d*w*.004,d*1.5,.87);
      track(el,[{transform:origin,easing:'cubic-bezier(.32,0,.58,.68)'},
        {transform:raised,offset:.35,easing:'cubic-bezier(.22,.68,.26,1)'},
        {transform:el.style.transform,offset:Math.min(1,.86+.14*wing)}]);
    });
    s.fold={clock,tracks,shadow,id:pile?.dataset.id,exit:opening?null:layer};
    clock.onfinish=clock.oncancel=()=>{if(s.fold?.clock===clock)endFold(s);};
  }
  function takeOver(s) {
    if(!s.fold)return;
    // 不再用开扇变换覆盖跟手位置。只让当前姿态相对终点的差量消退，
    // 这样下一帧 paint 就能正常平移，第一帧也不会从半开的扇面跳到终点。
    const blend=motion() && window.DOMMatrix && window.KeyframeEffect && 'composite' in KeyframeEffect.prototype;
    const deltas=blend && s.visible.map(el=>new DOMMatrix(el.style.transform).inverse()
      .multiply(new DOMMatrix(getComputedStyle(el).transform)));
    endFold(s);
    if(deltas)s.visible.forEach((el,i)=>el.animate([{transform:deltas[i].toString()},{transform:'none'}],
      {composite:'add',duration:100,easing:'ease-out'}));
  }
  function show(layer,deck) {
    const s=fans.get(layer), fresh=!openNow(s);
    cancelGesture(s);
    // 收扇时会克隆 grid，连同当前牌组的圆角一起保留。
    M.ui.setCardRadius(s.grid,deck);
    if(fresh) s.offset=0;
    s.scene.classList.add('fan-open');
    const progress=endFold(s);
    layer.classList.remove('is-hidden');
    layout(layer);
    if(!fresh) return;
    sound('fanOpen');
    if(motion() && layer.animate)fold(s,layer,true,progress);
  }
  function hide(layer) {
    const s=fans.get(layer);
    if(!s || !openNow(s)) return;
    cancelGesture(s);
    const progress=endFold(s);
    const hasCards=s.grid.childElementCount>0;
    // 立即归还操作权；仅把可见牌留作收扇动画，绝不克隆整副牌。
    if(hasCards && motion() && layer.animate) {
      const exit=layer.cloneNode(false);
      exit.removeAttribute('id'); exit.classList.add('fan-exit');exit.setAttribute('aria-hidden','true');
      const group=s.grid.cloneNode(false);group.removeAttribute('id');
      exit.append(layer.querySelector('.fan-base').cloneNode(false),group,s.range.cloneNode(true));
      s.scene.appendChild(exit);
      for(const el of s.visible) {
        el.disabled=true;group.appendChild(el);
      }
      fold(s,exit,false,progress);
    } else releaseBack(s);
    if(hasCards) sound('fanClose');
    s.scene.classList.remove('fan-open');
    layer.classList.add('is-hidden');
    s.cards=[];s.visible=[];s.slots=false;
    s.grid.textContent='';
  }
  function closeActive() {
    const layer=document.querySelector('.scene.is-active.fan-open .tray-layer');
    if(!layer) return false;
    fans.get(layer).actions.close();return true;
  }
  function cancelGesture(s) {
    stop(s);
    clearTimeout(s.holdTimer);
    if(s.drag?.card) s.drag.card.classList.remove('fan-lift');
    s.drag=null;
  }
  function bindStrip(s) {
    let press=null, block=false;
    function end(){clearTimeout(press?.timer);press=null;}
    s.strip.addEventListener('contextmenu',e=>e.preventDefault());
    s.strip.addEventListener('pointerdown',e=>{
      end();
      const item=e.target.closest('.pile-item');
      if(!item || !e.isPrimary || e.button!==0) return;
      block=false;
      press={id:e.pointerId,x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
        if(!item.isConnected || !s.scene.classList.contains('is-active') || document.visibilityState==='hidden') return;
        block=true; s.actions.open(item.dataset.id);
      },hold)};
    });
    s.strip.addEventListener('pointermove',e=>{
      if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>8){block=true;end();}
    });
    for(const event of ['pointerup','pointercancel','pointerleave']) s.strip.addEventListener(event,end);
    s.strip.addEventListener('click',e=>{
      if(block && e.detail) {e.preventDefault();e.stopImmediatePropagation();}
    },true);
    s.strip.addEventListener('keydown',e=>{
      const pile=e.target.closest('.pile-item');
      if(!pile || e.repeat) return;
      if(e.key==='ArrowUp' || e.key===' ') {
        e.preventDefault();if(s.actions.open(pile.dataset.id)) s.visible[0]?.focus({preventScroll:true});
      } else if(e.key==='Enter') pile.click();
    });
    window.addEventListener('blur',end);
    document.addEventListener('visibilitychange',end);
  }
  function lift(s,d) {
    d.mode='lift';
    const grid=s.grid.getBoundingClientRect();
    d.cx=grid.left+grid.width/2; d.cy=grid.top+10+s.width*.75;
    d.field=s.scene.querySelector('.playfield').getBoundingClientRect();
    const ground=s.scene.querySelector('.world-ground');
    const scale=ground.offsetWidth ? ground.getBoundingClientRect().width/ground.offsetWidth : 1;
    d.scale=(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w'))||100)*scale/s.width;
    d.card.classList.add('fan-lift');
    d.card.getAnimations?.().forEach(a=>a.cancel());
    d.card.style.opacity=1;
    sound('fanLift');
  }
  function move(s,d) {
    if(d.mode==='lift') {
      const f=clamp((d.y-d.py)/68,1);
      const angle=(d.card.fanIndex-s.offset-(Math.min(span,s.cards.length)-1)/2)*6.6;
      d.card.style.transform=pose(d.px-d.cx,d.py-d.cy,angle*(1-f),1+f*(d.scale*1.045-1));
    } else if(d.mode==='slide') paint(s,d.start+(d.x-d.px)/s.pitch,true);
  }
  function bind(layer,strip,actions) {
    if(fans.has(layer))return;
    const scene=layer.closest('.scene'), grid=layer.querySelector('.tray-grid');
    const base=document.createElement('div');base.className='fan-base';layer.prepend(base);
    const range=document.createElement('div'),marker=document.createElement('i');
    range.className='fan-range';range.setAttribute('aria-hidden','true');range.appendChild(marker);layer.appendChild(range);
    const s={scene,grid,strip,layer,actions,range,marker,visible:[],cards:[],offset:0,fromCard:false};
    fans.set(layer,s);bindStrip(s);
    grid.addEventListener('contextmenu',e=>e.preventDefault());
    // 牌面撤回会在 pointerup 同步移除节点；浏览器补发的 click 可能落到空白桌面。
    // 在捕获阶段记录这一次手势是否从牌开始，避免误收仍展开的牌扇。
    scene.addEventListener('pointerdown',e=>{
      if(e.isPrimary)s.fromCard=!!e.target.closest?.('.tcard');
    },true);
    grid.addEventListener('pointerdown',e=>{
      if(!e.isPrimary || e.button!==0 || s.drag) return;
      stop(s);
      if(!s.fold)for(const el of s.visible) el.getAnimations?.().forEach(a=>a.cancel());
      const card=resolveCard(s,e.target.closest('.tray-card')), x=e.clientX,y=e.clientY;
      const d=s.drag={id:e.pointerId,x,y,px:x,py:y,time:e.timeStamp,start:s.offset,card,mode:'tap',speed:0};
      grid.setPointerCapture?.(d.id);
      const r=grid.getBoundingClientRect();
      if(Math.abs(x-r.left-r.width/2)<=Math.max(30,s.pitch)) {
        s.holdTimer=setTimeout(()=>{if(s.drag===d && d.mode==='tap')actions.close();},hold);
      }
    });
    grid.addEventListener('pointermove',e=>{
      const d=s.drag;if(!d || d.id!==e.pointerId)return;
      const x=e.clientX,y=e.clientY,dx=x-d.x,dy=y-d.y;
      if(d.mode==='tap') {
        if(Math.hypot(dx,dy)<8)return;
        clearTimeout(s.holdTimer);
        takeOver(s);
        if(d.card && dy<0 && -dy>Math.abs(dx)*.9)lift(s,d);
        else d.mode='slide';
      }
      const dt=Math.max(5,e.timeStamp-d.time);
      d.speed=.6*d.speed+.4*(d.px-x)/s.pitch/dt;
      d.px=x;d.py=y;d.time=e.timeStamp;
      if(!s.frame)s.frame=requestAnimationFrame(()=>{s.frame=0;if(s.drag===d)move(s,d);});
    });
    function release(e) {
      const d=s.drag;if(!d || d.id!==e.pointerId)return;
      stop(s);clearTimeout(s.holdTimer);s.drag=null;
      const x=e.clientX,y=e.clientY, up=e.type==='pointerup';
      if(d.mode==='slide') {
        if(up){d.px=x;move(s,d);}
        settle(s,up && e.timeStamp-d.time<66?d.speed:0);
      } else if(d.mode==='lift') {
        const r=d.field, from=d.card.style.transform;
        d.card.classList.remove('fan-lift');
        if(up && x>=r.left && x<=r.right && y>=r.top && y<Math.min(d.cy-s.width*.82,r.bottom) && actions.drop(d.card,x,y)) {
          sound('drop',.15);
          return;
        }
        paint(s,Math.round(d.start));
        if(motion())d.card.animate?.([{transform:from},{transform:d.card.style.transform}],{duration:135,easing:'ease-out'});
      } else if(up && Math.hypot(x-d.x,y-d.y)<8) {
        if(d.card && d.card.parentNode===grid) d.card.click(); else actions.close();
      } else settle(s);
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])grid.addEventListener(event,release);
    // 只让键盘、辅助功能和上面的单次 click 到达牌桌；不重复处理浏览器合成点击。
    grid.addEventListener('click',e=>{
      if(e.detail && e.pointerType){e.preventDefault();e.stopImmediatePropagation();return;}
      if(s.slots) {
        e.stopImmediatePropagation();stop(s);
        resolveCard(s,e.target.closest('.tray-card'))?.click();
      }
    },true);
    grid.addEventListener('keydown',e=>{
      const step=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
      if(!step)return;
      endFold(s);
      e.preventDefault();stop(s);
      const card=resolveCard(s,e.target);
      if(!card)return;
      const i=clamp(card.fanIndex+step,s.cards.length-1);
      paint(s,Math.max(i-span+1,Math.min(i,Math.round(s.offset))));
      s.cards[i]?.focus({preventScroll:true});
    });
    scene.addEventListener('click',e=>{
      if(!openNow(s))return;
      if(s.fromCard){s.fromCard=false;if(e.detail)return;}
      if(e.target===layer || (e.target.closest('.playfield')&&!e.target.closest('.tcard,button,.et-layer')))actions.close();
    });
    const reset=()=>{endFold(s);if(openNow(s)){cancelGesture(s);measure(s);}};
    window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change',e=>{
      if(e.matches)endFold(s);
    });
    window.addEventListener('resize',reset);
    window.addEventListener('blur',reset);
  }
  M.fan={bind,show,hide,layout,closeActive,land,backUrl};
})(window.MoKa);
