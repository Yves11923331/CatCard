/* 星骰：以桌宽为 1，球形包络处理碰撞，四元数旋转真实十二面体网格。
 * 显示层不决定点数。先算完整轨迹，再把到指定面的角差分散在高速翻转段，
 * 最后一次触地后不再换面、不吸附回固定槽。各屏刷新率重放同一组接触事件。 */
(function(M){
  'use strict';
  const {sin,cos,hypot,abs,min,max,PI}=Math;
  const mul=([a,b,c,d],[w,x,y,z])=>[a*w-b*x-c*y-d*z,a*x+b*w+c*z-d*y,a*y-b*z+c*w+d*x,a*z+b*y-c*x+d*w];
  const spin=(x,y,z)=>{
    const r=hypot(x,y,z), k=r?sin(r/2)/r:0;
    return [cos(r/2),x*k,y*k,z*k];
  };
  const inv=([a,b,c,d])=>[a,-b,-c,-d];
  function fraction([a,b,c,d],t){
    const angle=Math.acos(min(1,abs(a)));
    const k=angle<1e-8 ? 0 : Math.sign(a||1)*sin(t*angle)/sin(angle);
    return [cos(t*angle),b*k,c*k,d*k];
  }
  function matrix([a,b,c,d]) {
    const A=1-2*(c*c+d*d), B=2*(b*c-a*d), C=2*(b*d+a*c);
    const D=2*(b*c+a*d), E=1-2*(b*b+d*d), F=2*(c*d-a*b);
    const G=2*(b*d-a*c), H=2*(c*d+a*b), I=1-2*(b*b+c*c);
    return ([x,y,z])=>[A*x+B*y+C*z,D*x+E*y+F*z,G*x+H*y+I*z];
  }
  function rest([y,b,x,t],yaw){
    const f=mul(spin(0,0,t+yaw),mul(spin(x,0,0),mul(spin(0,0,b),spin(0,y,0))));
    return mul(spin(0,-.106,0),mul(spin(.165,0,0),f));
  }
  const initial=()=>[[.48,.245,-.12],[.247,.67,.13],[.733,.624,-.07]].map(([x,y,yaw])=>({x,y,yaw}));
  function plan(start,from,to,gesture) {
    // 乱数仅用于惯量、角度和初速度，不消耗点数序列。
    const rand=(lo,hi)=>lo+Math.random()*(hi-lo);
    const power=gesture?gesture.power:rand(.42,.84);
    const heading=gesture?gesture.heading:rand(0,PI*2);
    const radius=.174, hz=120, dt=1/hz, events=[], frames=[];
    const bodies=start.map(({x,y,yaw},i)=>{
      const angle=heading+rand(-.42,.42)+(i-1)*(gesture ? .34 : .95), v=(.79+power*1.75)*rand(.81,1.2);
      const vx=cos(angle)*v,vy=sin(angle)*v;
      return {x,y,z:0,vx,vy,vz:rand(1.45,2.10)+.92*power, wx:-vy*6+rand(-12,12),wy:vx*6+rand(-11,11),wz:rand(-14,14),
        q:rest(from[i],yaw), twist:rand(-.24,.24), roll:0, delay:rand(.025,.065), impact:0};
    });
    let time=0;
    function hit(b,kind,v){
      const strength=min(1,v/2.8);
      if(strength<.048)return;
      b.impact=max(strength,b.impact);
      events.push({time,kind,strength,pan:b.x*2-1});
    }
    function wall(b,axis){
      const key='v'+axis;
      if(b[axis]<radius || b[axis]>1-radius){
        const sign=b[axis]<radius?1:-1;
        b[axis]=sign>0?radius:1-radius;
        if(sign*b[key]<0){
          hit(b,'wall',abs(b[key])); b[key]*=-.64;
          b.wz+=sign*b[key]*rand(-4,4);
          b[axis==='x'?'wy':'wx']*=-.48;
        }
      }
    }
    function collide(a,b){
      let x=a.x-b.x,y=a.y-b.y,z=a.z-b.z;
      const dist=hypot(x,y,z)||.0001;
      if(dist>=2*radius)return;
      x/=dist;y/=dist;z/=dist;
      const push=radius-dist/2;
      for(const [d,s] of [[a,1],[b,-1]]){
        d.x+=s*x*push;d.y+=s*y*push;d.z=max(0,d.z+s*z*push);
      }
      const approach=(a.vx-b.vx)*x+(a.vy-b.vy)*y+(a.vz-b.vz)*z;
      if(approach>=0)return;
      const impulse=-approach*.83;
      hit(a,'clack',impulse);b.impact=max(b.impact,a.impact);
      for(const [d,s] of [[a,1],[b,-1]]){
        d.vx+=s*x*impulse;d.vy+=s*y*impulse;d.vz+=s*z*impulse;
        d.wz+=s*impulse*3.3;d.wx-=s*y*impulse*2;d.wy+=s*x*impulse*2;
      }
    }
    for(let n=0;n<280;n++){
      time=n*dt;
      frames.push(bodies.map(b=>({x:b.x,y:b.y,z:b.z,q:b.q,impact:b.impact})));
      if(n>100 && bodies.every(b=>b.z===0 && hypot(b.vx,b.vy)<.008 && hypot(b.wx,b.wy,b.wz)<.11))break;
      for(const b of bodies){
        b.impact*=.84;
        if(time<b.delay)continue;
        b.x+=b.vx*dt;b.y+=b.vy*dt;b.z+=b.vz*dt;
        b.vz-=12.6*dt;
        if(b.z<=0){
          b.z=0;
          if(b.vz<-.33){
            hit(b,'floor',-b.vz);b.vz*=-rand(.31,.46);
            b.vx=b.vx*.8+b.wy*.009;b.vy=b.vy*.8-b.wx*.009;
            b.wz*=.68;
          }else b.vz=0;
          const speed=hypot(b.vx,b.vy);
          const drag=max(0,1-(1.26+speed*1.9)*dt/(speed||1));
          b.vx*=drag;b.vy*=drag;
          b.wx+=( -b.vy/radius-b.wx)*.21;b.wy+=(b.vx/radius-b.wy)*.21;b.wz*=.904;
          b.roll+=speed*dt;
          if(b.roll>.135){b.roll-=.135;hit(b,'roll',speed*.62);}
        }
        wall(b,'x');wall(b,'y');
        b.q=mul(spin(b.wx*dt,b.wy*dt,b.wz*dt),b.q);
      }
      // 重叠修正迭代，避免三颗同时靠墙时互相嵌入。
      for(let j=0;j<4;j++){
        collide(bodies[0],bodies[1]);collide(bodies[1],bodies[2]);collide(bodies[0],bodies[2]);
        for(const b of bodies){wall(b,'x');wall(b,'y');}
      }
    }
    const last=frames[frames.length-1];
    const final=last.map(({x,y},i)=>({x,y,yaw:bodies[i].twist}));
    const correction=last.map((f,i)=>mul(inv(f.q),rest(to[i],final[i].yaw)));
    const turns=frames.map((list,n)=>list.map((f,i)=>{
      const p=min(1,max(0,(n/hz-bodies[i].delay)/(.42+power*.2)));
      const q=mul(f.q,fraction(correction[i],p*p*(3-2*p)));
      const rock=sin(n*.4+i)*min(.08,f.impact*.19);
      return {...f,turn:matrix(mul(spin(rock,rock*.65,0),q))};
    }));
    return {final,frames:turns,hz,events,power};
  }
  // 就近收成一簇，尽量避免三颗骰子在收拢时穿过彼此。
  function gather(layout){
    const targets=[{x:.50,y:.31,yaw:.06},{x:.32,y:.62,yaw:-.12},{x:.68,y:.62,yaw:.14}];
    const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
    const cost=o=>o.reduce((sum,j,i)=>sum+(layout[i].x-targets[j].x)**2+(layout[i].y-targets[j].y)**2,0);
    return orders.reduce((best,o)=>cost(o)<cost(best)?o:best).map(i=>targets[i]);
  }
  function bind(el,roll){
    let drag=null, swallow=false;
    el.onpointerdown=e=>{
      if(!e.isPrimary || e.button!==0 || el.disabled)return;
      swallow=false;
      drag={x:e.clientX,y:e.clientY,t:e.timeStamp,id:e.pointerId,far:0,trail:[]};
      el.setPointerCapture(e.pointerId);
    };
    el.onpointermove=e=>{
      if(e.pointerId!==drag?.id)return;
      drag.far=max(drag.far,hypot(e.clientX-drag.x,e.clientY-drag.y));
      const samples=drag.trail;
      while(samples.length && samples[0].t<e.timeStamp-100)samples.shift();
      samples.push({x:e.clientX,y:e.clientY,t:e.timeStamp});
    };
    el.onpointercancel=el.onlostpointercapture=e=>{if(drag?.id===e.pointerId)drag=null;};
    el.onpointerup=e=>{
      if(!drag || e.pointerId!==drag.id)return;
      const moved=max(drag.far,hypot(e.clientX-drag.x,e.clientY-drag.y));
      const a=e.timeStamp-drag.t>100 ? drag.trail.find(p=>e.timeStamp-p.t<=100)||drag : drag;
      const dx=e.clientX-a.x,dy=e.clientY-a.y,dt=max(24,e.timeStamp-a.t);
      drag=null;
      if(moved<12)return;
      // 只吞掉同一个手势派生的 click，下一次轻点不受固定计时器限制。
      swallow=true;
      const dist=hypot(dx,dy);
      if(dist<18 || dist/dt<.32 || dt>140)return;
      roll({power:min(1,.14+.48*dist/dt+.54*dist/max(1,el.clientWidth)),heading:Math.atan2(dy,dx)});
    };
    el.onclick=e=>{if(!swallow || !e.detail)roll();swallow=false;};
  }
  M.diceMotion={initial,bind,plan,gather,pose:(angles,yaw)=>matrix(rest(angles,yaw))};
})(window.MoKa);
