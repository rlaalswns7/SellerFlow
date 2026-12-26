import React,{useEffect,useRef} from "react";

const {PI,sin,cos,sqrt}=Math;
const sphere=Array.from({length:1050},(_,i)=>{
  const y=(i+.5)/525-1,a=i*2.39996323,h=sqrt(1-y*y);
  return [h*cos(a),y,h*sin(a)];
});

function paint(ctx,t,danger,pulse,expanded,offline,light){
  const rgb=light ? (danger?"214,8,54":"0,96,214") : danger?"255,24,43":"24,171,255";
  const neon=a=>"rgba("+rgb+","+a+")";
  const breath=sin(t*(danger?3:1.7));
  const kick=sin(pulse*PI);
  ctx.save();
  ctx.setTransform(4,0,0,4,200,200);
  ctx.clearRect(-50,-50,100,100);
  ctx.globalAlpha=offline ? .65 : 1;
  function glow(r,stops){
    const g=ctx.createRadialGradient(0,0,0,0,0,r);
    for(const [k,v] of stops)g.addColorStop(k,v);
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,r,0,2*PI);ctx.fill();
  }
  if(light){
    glow(47,[[0,"white"],[.54,danger?"#fff0f3":"#e5f8ff"],[.77,danger?"#ffc6d2ed":"#badfffea"],[1,"#ffffff00"]]);
  }else{
    glow(48,[[0,"#03091c"],[.67,"#051027fa"],[.8,"#071530c0"],[1,"#04162900"]]);
    ctx.globalCompositeOperation="lighter";
    glow(49,[[0,neon(.23)],[.7,neon(.09)],[1,neon(0)]]);
  }
  const angle=t*.46,C=cos(angle),S=sin(angle);
  const R=36+breath+2*kick;
  for(const [u,y,v] of sphere){
    const x=C*u-S*v,z=C*v+S*u;
    const r=R+1.6*sin(6*y+t*2+x*3);
    const size=(light ? .52 : .34)+.5*(z+1)/2;
    ctx.fillStyle=light ? neon(z<0 ? .34 : .89) : z<0?neon(.33):z>.42?(danger?"#ff7774":"#74ecff"):neon(.92);
    ctx.fillRect(r*(x*.96-y*.28),r*(y*.96+x*.28),size,size);
  }
  // Drifting translucent aurora folds.
  for(let i=0;i<48;i++){
    const f=i/47;
    ctx.beginPath();
    for(let m=0;m<=120;m++){
      const a=m*PI/60,b=a+.27*t;
      const r=23+f*6+6*sin(3*a+f*3+t*.6)+3*cos(2*a-f*4-t);
      ctx.lineTo(r*cos(b),r*sin(b));
    }
    ctx.strokeStyle=light ? (danger?neon(.19):f<.55?"rgba(82,47,220,.19)":"rgba(0,150,228,.22)") : danger?neon(.12):f<.55?"rgba(91,80,255,.137)":"rgba(10,204,255,.14)";
    ctx.lineWidth=light ? .39 : .29;ctx.stroke();
  }
  // Tapered signal passing through the central light.
  for(let i=0;i<25;i++){
    ctx.beginPath();
    for(let x=-49;x<=49;x++){
      const f=i/24,q=x/49;
      const h=(1-q*q)**2*(1+kick*.45);
      ctx.lineTo(x,h*(10*sin(q*6+t*1.6+f*3)+6*sin(q*9-t-f*3)));
    }
    ctx.strokeStyle=neon(light ? .34 : .21);ctx.lineWidth=light ? .45 : .32;ctx.stroke();
  }
  if(pulse<1){
    ctx.beginPath();ctx.arc(0,0,8+40*pulse,0,2*PI);
    ctx.lineWidth=1.2-pulse;ctx.strokeStyle=neon(1-pulse);ctx.stroke();
  }
  const r=7+.6*breath+2*kick+(expanded?1:0);
  if(light){
    glow(2.5*r,[[0,"white"],[.37,neon(.99)],[.59,neon(.39)],[1,neon(0)]]);
    glow(r,[[0,"white"],[.29,"#fff"],[.68,danger?"#ff6570":"#25eaff"],[1,danger?"#cb0036":"#0840ca"]]);
  }else{
    glow(2.9*r,[[0,"white"],[.28,neon(.97)],[.55,neon(.37)],[1,neon(0)]]);
    ctx.globalCompositeOperation="source-over";
    glow(r,[[0,"white"],[.53,"#ffffff"],[.83,danger?"#ffc0a4":"#a1fcff"],[1,neon(.84)]]);
  }
  if(danger){
    ctx.fillStyle=light?"#cf0030":"#fa1737";ctx.beginPath();ctx.arc(30,-29,7,0,2*PI);ctx.fill();
    ctx.fillStyle="white";ctx.fillRect(29,-34,2,6);ctx.fillRect(29,-27,2,2);
  }
  ctx.restore();
}
export default function EnergyCore({tone,expanded,dragging,light}){
  const canvas=useRef(null),clock=useRef(0),touch=useRef(-1e5);
  useEffect(()=>{
    const el=canvas.current,ctx=el.getContext("2d");
    if(!ctx)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    let frame,last=-100;
    function draw(now){
      if(document.hidden)return;
      if(!motion.matches)frame=requestAnimationFrame(draw);
      if(now-last<32&&!motion.matches)return;
      const dt=Math.min(50,now-last)/1000;last=now;
      const tap=motion.matches?1:Math.max(0,Math.min(1,(now-touch.current)/800));
      clock.current+=dt*((dragging?3:tone==="working"?2:1)+3*(1-tap));
      paint(ctx,clock.current,tone==="review",tap,expanded,tone==="offline",light);
    }
    function resume(){cancelAnimationFrame(frame);last=-100;draw(performance.now());}
    resume();motion.addEventListener("change",resume);document.addEventListener("visibilitychange",resume);
    return ()=>{cancelAnimationFrame(frame);motion.removeEventListener("change",resume);document.removeEventListener("visibilitychange",resume);};
  },[tone,expanded,dragging,light]);
  return <canvas aria-hidden="true" ref={canvas} width="400" height="400" onPointerDown={()=>touch.current=performance.now()}/>;
}
