// 两张牌桌共用的牌面查看器。缩放、跟手微倾、长按转向各用一层，不改牌的数据或抽牌结果。
(function (global) {
  'use strict';
  const UI = global.MoKa.ui;
  const reduced = global.matchMedia?.('(prefers-reduced-motion: reduce)');
  const SLOP = 10;

  const DOUBLE_MS = 300;
  const classicGestures = () => global.MoKa.settings?.classicGestures?.() === true;

  // 两桌共用同一个牌义层，切场时也由主桌收起。只允许最后一次点按等候弹层。
  let pendingTap = null;
  function cancelTap() {
    if (!pendingTap) return;
    clearTimeout(pendingTap.timer);
    pendingTap = null;
  }
  // 第二次按下即止住弹层，但同牌仍要等抬手，才能区分双击、拖动和长按。
  document.addEventListener('pointerdown', function (e) {
    if (!pendingTap?.classic) return;
    if (pendingTap.card.el.contains(e.target)) clearTimeout(pendingTap.timer);
    else cancelTap();
  }, true);
  global.addEventListener('blur', cancelTap);
  global.addEventListener('pagehide', cancelTap);
  document.addEventListener('visibilitychange', cancelTap);

  function withdrawCard(session, tc, index, refresh) {
    // 主桌已撤下的牌堆仍有本局进度；来源已删除时绝不能退到当前同 ID 的牌。
    const pile = session.pilesById?.get(tc.deckId) || session.piles.find(p => p.deckId === tc.deckId);
    pile?.drawn.delete(tc.card.id);
    session.tableCards.splice(index, 1);
    global.MoKa.sounds?.cancelFlip(tc.el);
    global.MoKa.sounds?.play('undo');
    tc.el.remove();
    refresh(tc.deckId);
    UI.toast('已撤回「' + (tc.card.name || tc.card.keyword || '猫卡') + '」');
  }

  function sameSpot(last, x, y) {
    if (x == null || last.x == null) return true;
    const dx = Math.abs(x - last.x), dy = Math.abs(y - last.y);
    // 经典版逐轴判定，新版沿用两点间的直线距离。
    return (last.classic ? Math.max(dx, dy) : Math.hypot(dx, dy)) <= 18;
  }

  function tapCard(session, tc, x, y, openMeaning, refresh) {
    if (!session || !tc) return;
    const index = session.tableCards.indexOf(tc);
    if (index < 0) return;
    const now = Date.now(), last = pendingTap, classic = classicGestures();
    const twice = last?.card === tc && last.classic === classic && now >= last.time &&
      now - last.time <= DOUBLE_MS && sameSpot(last, x, y);
    cancelTap();
    if (!twice) pendingTap = {card:tc, time:now, x, y, classic};
    if (classic && twice) return withdrawCard(session, tc, index, refresh);
    if (classic && tc.flipped) {
      pendingTap.timer = setTimeout(function () {
        pendingTap = null;
        if (!document.hidden && classicGestures() && tc.el.isConnected &&
            tc.el.closest('.scene.is-active') && session.tableCards.includes(tc)) openMeaning(tc);
      }, DOUBLE_MS + 1);
      return;
    }
    // 新版第一击直接翻转，双击从任一面开始都停在正面；经典只有背面会翻开。
    const up=twice || !tc.flipped;
    if (tc.flipped!==up) {
      tc.flipped=up;
      UI.flipCard(tc.el,up);
      // 同一桌面节点只需换入一次商店原图，不在每次翻面时重新读盘、解码。
      if (up && !tc.checkedOriginal && global.MoKa.shopMedia) {
        tc.checkedOriginal=true;
        global.MoKa.shopMedia.upgrade(tc.el,tc.card,false);
      }
    }
    if (twice) {
      global.MoKa.sounds?.cancelFlip(tc.el);
      openMeaning(tc);
    } else global.MoKa.sounds?.flip(tc.el,up);
  }

  function classes(tc) {
    return (!!tc.rev !== !!tc.viewTurned ? ' is-rev' : '') + (tc.viewTurned ? ' is-turned' : '');
  }

  // 复用桌上的长按判定。第二指即使落在舞台外，也要撤销计时。
  function bindTurn(el, tc, canStart, layer) {
    let timer = 0, held = false, pid, x, y;
    function cancel() {
      if (!timer) return;
      clearTimeout(timer);
      timer = 0;
      document.removeEventListener('pointerdown', cancel, true);
      global.removeEventListener('blur', cancel);
    }
    function finish(e) { if (e.pointerId === pid) cancel(); }
    el.addEventListener('pointerdown', function (e) {
      if (e.isPrimary === false || e.button !== 0) return;
      held = false;
      if (!canStart(e)) return;
      pid = e.pointerId; x = e.clientX; y = e.clientY;
      document.addEventListener('pointerdown', cancel, true);
      global.addEventListener('blur', cancel);
      timer = setTimeout(function () {
        cancel();
        if (!el.isConnected || el.closest('.is-hidden, .mv-covered')) return;
        held = true;
        tc.viewTurned = !tc.viewTurned;
        global.MoKa.sounds?.play('turn');
        if (tc.el) UI.turnCard(tc.el, tc.viewTurned);
        layer?.querySelectorAll('.mh-face .cv-card, .mv-face, .mv-back').forEach(function (face) {
          face.classList.toggle('is-rev', !!tc.rev !== tc.viewTurned);
          UI.turnCard(face, tc.viewTurned);
        });
      }, 480);
    });
    el.addEventListener('pointermove', function (e) {
      if (timer && e.pointerId === pid && Math.hypot(e.clientX - x, e.clientY - y) > SLOP) cancel();
    });
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('lostpointercapture', finish);
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    return { held: () => held, cancel };
  }

  function bindThumb(layer, tc, openViewer) {
    const thumb = layer.querySelector('#mh-face');
    const turn = bindTurn(thumb, tc, function (e) {
      try { thumb.setPointerCapture(e.pointerId); } catch (err) {}
      return true;
    }, layer);
    thumb.addEventListener('click', e => { if (!turn.held() || e.detail === 0) openViewer(); });
    thumb.addEventListener('keydown', e => {
      if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openViewer(); }
    });
    layer.querySelector('#mh-lens').addEventListener('click', openViewer);
  }

  function open(layer, tc, deck) {
    if (!layer || layer.querySelector('.mv')) return;
    const { card, rev } = tc;
    // 本地高清图优先；商店牌先显示预览，解码后原位换入原图。
    const vcard = card.imageHi ? Object.assign({}, card, { image: card.imageHi }) : card;
    const v = document.createElement('div');
    v.className = 'mv';
    UI.setCardRadius(v, deck);
    v.setAttribute('role','dialog');
    v.setAttribute('aria-modal','true');
    v.setAttribute('aria-label',card.name || card.keyword || '猫卡');
    v.innerHTML =
      '<div class="mv-top">' +
        '<button type="button" class="mv-x" id="mv-close" aria-label="关闭">✕</button>' +
        '<div class="mv-title">' + UI.esc(card.name || card.keyword || '猫卡') +
          (rev ? '<em>逆位</em>' : '') + '</div>' +
        '<span style="width:36px;flex:none"></span>' +
      '</div>' +
      '<div class="mv-stage" id="mv-stage">' +
        '<div class="mv-zoom" id="mv-zoom"><div class="mv-tilt">' +
          '<div class="mv-front-plane"><div class="cv-card mv-face' + classes(tc) + '">' +
            UI.faceHTML(vcard, { deck, turnable: true }) +
          '</div></div>' +
          '<div class="mv-back-plane"><div class="cv-card mv-back' + classes(tc) + '">' +
            UI.backHTML(deck?.name, { image:deck?.backImage, template:deck?.backTemplate,
              color:deck?.backColor, paper:deck?.paper, edge:deck?.backEdge!==false }) +
          '</div></div>' +
        '</div></div>' +
      '</div>' +
      '<div class="mv-hint">' + (reduced?.matches ? '' : '横滑翻看 · ') +
        '长按转向 · 双指缩放 · 双击复位 · 点空白关闭</div>';
    layer.querySelector('.meaning-panel')?.classList.add('mv-covered');
    layer.appendChild(v);
    if (deck && (deck.faceEdge!==false || deck.backEdge!==false)) {
      const body = v.querySelector('.mv-tilt'), paper=global.MoKa.data.normalizePaper(deck.paper);
      body.dataset.finish=paper.finish;
      body.style.setProperty('--stock',UI.edgeColor(paper));
      body.style.setProperty('--thickness',paper.depth/100);
    }
    if (!card.imageHi) global.MoKa.shopMedia?.upgrade(v, card, true);
    v.querySelector('#mv-close').addEventListener('click', () => close(layer));
    v._dispose = bindGestures(v, tc, layer);
  }

  function close(layer) {
    const v = layer?.querySelector('.mv');
    if (!v) return false;
    v._dispose();
    v.remove();
    layer.querySelector('.meaning-panel')?.classList.remove('mv-covered');
    return true;
  }

  // 将两张圆角矩形的正交截面连成一块实心纸芯。投影后凸体轮廓仍是凸的，
  // 整块底色衬在原始图文后面，四条边和圆角共享轮廓，没有分片间的透明缝。
  const perspective=1050;
  function paperCore(body) {
    if (!body.dataset.finish) return null;
    const plane=body.querySelector('.mv-face');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('class','mv-core');
    svg.setAttribute('aria-hidden','true');
    svg.innerHTML='<defs><linearGradient id="mv-edge-light" x2="0" y2="1">'+
      '<stop stop-color="white" stop-opacity=".19"/><stop offset=".3" stop-color="white" stop-opacity=".035"/>'+
      '<stop offset="1" stop-color="black" stop-opacity=".24"/></linearGradient></defs>'+
      '<polygon fill="currentColor"/><polygon fill="url(#mv-edge-light)"/>';
    body.before(svg);
    const [base,light]=svg.querySelectorAll('polygon');
    let hw,hh,halfDepth,outline;
    function measure() {
      const style=getComputedStyle(plane);
      hw=parseFloat(style.width)/2; hh=parseFloat(style.height)/2;
      halfDepth=(parseFloat(getComputedStyle(body,'::before').width)||0)/2;
      svg.style.color=getComputedStyle(body).getPropertyValue('--stock');
      const r=Math.min(hw,hh,parseFloat(style.borderTopLeftRadius)||0);
      outline=[];
      for(const x of [-1,1]) for(const y of [-1,1]) {
        for(let i=0;i<=(r?10:0);i++) {
          const a=i*Math.PI/20;
          outline.push([x*(hw-r+r*Math.cos(a)),y*(hh-r+r*Math.sin(a))]);
        }
      }
    }
    measure();
    const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    function draw(yaw,pitch,rest) {
      if(rest || !halfDepth) {svg.style.display='none';return false;}
      svg.style.display='';
      const ca=Math.cos(yaw),sa=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
      const pts=[],hull=[];
      for(const z of [-halfDepth,halfDepth]) for(const [x,y] of outline) {
        // 与 CSS 的 perspective · translateZ · rotateX · rotateY 共用中心和透视距离。
        const q=z*ca-x*sa, k=perspective/(perspective+halfDepth-y*sp-q*cp);
        pts.push({x:hw+k*(x*ca+z*sa),y:hh+k*(y*cp-q*sp)});
      }
      pts.sort((a,b)=>a.x-b.x||a.y-b.y);
      for(const dir of [1,-1]) {
        const start=hull.length;
        for(let i=dir>0?0:pts.length-1;i>=0&&i<pts.length;i+=dir) {
          const point=pts[i];
          while(hull.length>=start+2 && cross(hull[hull.length-2],hull[hull.length-1],point)<=0)hull.pop();
          hull.push(point);
        }
        hull.pop();
      }
      const points=hull.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
      base.setAttribute('points',points);light.setAttribute('points',points);
      return Math.abs((perspective+halfDepth)*ca*cp)<=halfDepth;
    }
    return {draw,measure};
  }

  // 角度不在正反面交界处取模；甩动、回正中途再按下也从当前帧接手。
  function rotation(body) {
    const core=paperCore(body);
    let angle=0, pitch=0, frame=0, origin=0, speed=0, time=0, previous=0;
    const frontRim=body.querySelector('.mv-face .paper-rim'), backRim=body.querySelector('.mv-back .paper-rim');
    let litRim=null;
    const half=a=>Math.round(a/180)*180;
    // 每次临近侧立时降低角速度，越过后逐渐放开；平放和整圈都不偏移。
    function brake(a) {
      const r=a*Math.PI/180;
      return 7*Math.sin(2*r)*Math.sin(r)**2;
    }
    function stop() { if(frame)cancelAnimationFrame(frame); frame=0; }
    function paint(a,p) {
      angle=a; pitch=p;
      const rest=a%180===0 && !p;
      // 俯仰不超过 18°，法线朝向只取决于横转角；拖动、折返、回正用同一帧切面。
      const radians=a*Math.PI/180, facing=Math.cos(radians), back=facing<0;
      body.style.transform=rest ? (back?'rotateY(180deg)':'') :
        `perspective(${perspective}px) translateZ(calc(var(--wall,0px) * -.5)) rotateX(${p}deg) rotateY(${a}deg)`;
      if(core)body.classList.toggle('is-edge-on',core.draw(radians,p*Math.PI/180,rest));
      body.classList.toggle('mv-show-back',back);
      body.classList.toggle('is-tilting',!rest);
      const rim=rest ? null : back ? backRim : frontRim;
      if(litRim && litRim!==rim) {
        litRim.style.removeProperty('--light-power');
        litRim.style.removeProperty('--glint');
      }
      litRim=rim;
      if(!rim)return;
      const x=Math.sin(radians), y=p/18;
      const light=Math.min(1,Math.hypot(x*2.6,y))*Math.abs(facing);
      rim.style.setProperty('--light-power',light.toFixed(3));
      rim.style.setProperty('--glint',`translate(${(-x*31*Math.sign(facing)).toFixed(2)}%,${(y*11).toFixed(2)}%)`);
    }
    function settle(to,fast=false) {
      stop();
      const from=angle, startPitch=pitch, delta=to-from;
      if(reduced?.matches || (!delta && !pitch)) {paint(to%360,0);return;}
      const start=performance.now(), duration=fast?315:Math.min(395,200+Math.abs(delta)*1.1);
      function tick(now) {
        const t=Math.max(0,Math.min(1,(now-start)/duration));
        if(t===1) {frame=0;paint(to%360,0);return;}
        const f=fast ? 1-(1-t)**2.35 : t*t*(3-2*t);
        paint(from+delta*f,startPitch*(1-t)**3);
        frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }
    return {
      resize() {core?.measure();},
      begin(e) {stop(); origin=angle;time=e.timeStamp;previous=e.clientX;speed=0;},
      move(e,dx,dy,w,h) {
        const dt=Math.max(5,e.timeStamp-time);
        speed=dt>95?0:speed*.35+.65*(e.clientX-previous)/dt;
        previous=e.clientX;time=e.timeStamp;
        // 先保留微倾的起步速度，持续用力才翻过侧边；长拖仍能完成整圈。
        const u=dx/w, v=dy/h;
        const yaw=u*(96+285*Math.min(1,(1.2*u)**2));
        const target=origin+yaw;
        paint(target+brake(target)-brake(origin), -18*v/Math.hypot(.25,v));
      },
      release(e,dragged) {
        const delta=angle-origin;
        const quick=dragged && e.timeStamp-time<85 && Math.abs(speed)>.85 && Math.abs(delta)>40;
        let to=half(angle);
        if(quick) {
          // 一次普通甩动只翻一面；已经主动拖过半圈后才允许继续转向下一面。
          to=half(angle+Math.sign(speed)*Math.min(72,Math.abs(speed)*68));
          if(Math.abs(delta)<185 && delta*speed>0)to=half(origin)+Math.sign(speed)*180;
        }
        settle(to,quick);
      },
      align() {stop();paint(half(angle)%360,0);},
      cancel() {settle(half(origin));},
      reset() {settle(Math.round(angle/360)*360);},
      stop
    };
  }

  function bindGestures(v, tc, layer) {
    const stage = v.querySelector('#mv-stage');
    const zoom = v.querySelector('#mv-zoom');
    const tilt = v.querySelector('.mv-tilt');
    const spin = rotation(tilt);
    const points = new Map();
    let sc = 1, tx = 0, ty = 0, start, moved, onCard, lastTap;
    const turn = bindTurn(stage, tc, e => !points.size && inside(e), layer);

    function inside(e) {
      const r = zoom.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    }
    function apply(size = start) {
      // 缩回 1× 自动居中；放大时允许每个角回到原牌框内，但不能拖丢整张牌。
      const lx = (sc - 1) * size.w / 2, ly = (sc - 1) * size.h / 2;
      tx = Math.max(-lx, Math.min(lx, tx));
      ty = Math.max(-ly, Math.min(ly, ty));
      zoom.style.transform = sc === 1 ? '' : 'translate(' + tx + 'px,' + ty + 'px) scale(' + sc + ')';
    }
    function pinch() {
      const [a,b] = points.values();
      return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, d:Math.hypot(a.x-b.x,a.y-b.y) || 1 };
    }
    function rearm() {
      if (!points.size) { start = null; return; }
      const r = stage.getBoundingClientRect();
      const p = points.size > 1 ? pinch() : points.values().next().value;
      start = { ...p, tx, ty, sc, cx:r.left+r.width/2, cy:r.top+r.height/2,
        w:zoom.offsetWidth || 258, h:zoom.offsetHeight || 387 };
    }
    function clear() {
      turn.cancel(); spin.align(); points.clear(); start = lastTap = null;
      global.removeEventListener('blur', clear);
    }
    // 横竖屏切换后旧偏移可能把整张牌推出舞台；保留倍率，按新牌框约束平移。
    function resize() {
      clear();
      spin.resize();
      if (sc > 1) apply({w:zoom.offsetWidth, h:zoom.offsetHeight});
    }
    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      zoom.classList.remove('is-resetting');
      points.set(e.pointerId, {x:e.clientX, y:e.clientY});
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      if (points.size === 1) {
        global.addEventListener('blur', clear);
        moved = false;
        onCard = inside(e);
        if(onCard)spin.begin(e);
      } else {
        moved = true; lastTap = null;
        spin.align();
      }
      rearm();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!points.has(e.pointerId)) return;
      points.set(e.pointerId, {x:e.clientX, y:e.clientY});
      e.preventDefault();
      if (points.size >= 2) {
        // 以手指中点下的图像为锚，禁止加入第二指后跳回图心。
        const p = pinch();
        sc = Math.max(1, Math.min(2.5, start.sc * p.d / start.d));
        tx = p.x - start.cx - (start.x - start.cx - start.tx) * sc / start.sc;
        ty = p.y - start.cy - (start.y - start.cy - start.ty) * sc / start.sc;
        apply();
        return;
      }
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      const distance = Math.hypot(dx, dy);
      if (!moved && distance <= SLOP) return;
      moved = true; lastTap = null;
      if (sc > 1) {
        tx = start.tx + dx; ty = start.ty + dy;
        apply();
      } else if (onCard && !start.afterPinch && !turn.held() && !reduced?.matches) {
        const gain = Math.max(0, 1 - SLOP / Math.max(distance, 1));
        spin.move(e,dx*gain,dy*gain,start.w,start.h);
      }
    });
    function up(e) {
      if (!points.delete(e.pointerId)) return;
      if (points.size) {
        rearm(); start.afterPinch = true;
        return;
      }
      global.removeEventListener('blur', clear);
      if(onCard && !start.afterPinch && sc===1) {
        if(e.type==='pointerup')spin.release(e,moved);else spin.cancel();
      }
      // 只认两个完整轻点。拖动、第二指、长按和取消都不能污染下一次点按。
      if (e.type !== 'pointerup' || moved || turn.held() ||
          Math.hypot(e.clientX-start.x, e.clientY-start.y) > SLOP) { lastTap = null; return; }
      if (!onCard) { if (!inside(e)) close(layer); return; }
      const now = Date.now();
      if (lastTap && now-lastTap.time < 300 && Math.hypot(e.clientX-lastTap.x, e.clientY-lastTap.y) < 24) {
        lastTap = null;
        zoom.classList.add('is-resetting');
        sc = 1; apply();spin.reset();
      } else lastTap = { time:now, x:e.clientX, y:e.clientY };
    }
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('lostpointercapture', up);
    global.addEventListener('resize', resize);
    return () => { clear(); spin.stop(); global.removeEventListener('resize', resize); };
  }

  global.MoKa.viewer = { tapCard, cancelTap, classes, bindTurn, bindThumb, open, close };
})(window);
