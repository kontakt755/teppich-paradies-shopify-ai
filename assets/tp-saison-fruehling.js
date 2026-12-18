/* Fruehlings-Leiste: Canvas 2D, ein rAF mit Delta-Zeit, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Grosse Motive nur oben (Kirschzweig, Sonne) und unten (Blumenwiese); durch die Textzeile ziehen nur blasse Bluetenblaetter. */
(()=>{const bar=document.querySelector('.tp-tb--fruehling'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,C=Math.cos,PI2=Math.PI*2;
let W=0,H=0,d=1,mob=0,b0=14,b1=46,zx=[],bg,veil,ray,pet=[],fl=[],P=[],F=[],Bf=[],Be=[],Bi=[],t=3,last=0,raf=0,sicht=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=Math.ceil(w*d);o.height=Math.ceil(h*d);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
/* Textband: Bluetenblaetter dort auf 30 % */
const band=y=>y<b0-5||y>b1+5?1:y<b0?1-.85*(y-b0+5)/5:y>b1?.15+.85*(y-b1)/5:.15;
function bluete(x,px,py,r,f1,f2){x.fillStyle=f1;for(let i=0;i<5;i++){const a=i*PI2/5-1.57;x.beginPath();x.ellipse(px+C(a)*r*.62,py+S(a)*r*.62,r*.55,r*.42,a,0,PI2);x.fill()}
  x.fillStyle=f2;x.beginPath();x.arc(px,py,r*.28,0,PI2);x.fill();x.fillStyle='#ffe27a';for(let i=0;i<5;i++){const a=i*PI2/5-1.2;x.fillRect(px+C(a)*r*.38-.4,py+S(a)*r*.38-.4,.8,.8)}}
/* Kirschzweig als Sprite: waechst von oben links in die Luecke, Blueten in Bueschen */
function zweig(L,flip,hh){const h=hh||Math.min(H*.45,27,b0+3),[o,x]=mk(L,h);if(flip){x.translate(L,0);x.scale(-1,1)}
  x.lineCap='round';x.strokeStyle='#4a2c22';x.lineWidth=3.2;x.beginPath();x.moveTo(-4,3);x.bezierCurveTo(L*.3,h*.32,L*.55,h*.12,L*.98,h*.4);x.stroke();
  x.lineWidth=1.6;const ast=[[.25,.2,.33,.7],[.48,.16,.6,.66],[.7,.22,.8,.05],[.38,.18,.42,.02]];x.beginPath();ast.forEach(a=>{x.moveTo(L*a[0],h*a[1]);x.quadraticCurveTo(L*(a[0]+a[2])/2,h*(a[1]+.1),L*a[2],h*a[3])});x.stroke();
  const pt=[];for(let i=0;i<=14;i++){const u=i/14;pt.push([L*(.05+u*.92),h*(.2+.24*u-.16*S(u*3.1))])}ast.forEach(a=>pt.push([L*a[2],h*a[3]],[L*(a[0]+a[2])/2,h*(a[1]+a[3])/2]));
  pt.forEach((p,i)=>{if(i%3==0){x.fillStyle='#6fae4a';x.beginPath();x.ellipse(p[0]+3,p[1]+2,3,1.3,.6,0,PI2);x.fill()}});
  pt.forEach((p,i)=>{const r=3.8+R()*2.4;bluete(x,p[0]+(R()-.5)*4,p[1]+(R()-.5)*3,r,i%4?'#ffd3df':'#fbe9ee','#e35d85')});
  for(let i=0;i<10;i++){const p=pt[(R()*pt.length)|0];x.fillStyle='#f7a9c0';x.beginPath();x.arc(p[0]+(R()-.5)*6,p[1]+(R()-.5)*5,1.3,0,PI2);x.fill()}
  return[o,L,h]}
/* Blumen-Sprites: Tulpe rot/gelb/rosa, Narzisse, Gaensebluemchen */
function blume(k){const w=12,h=22,[o,x]=mk(w,h),m=w/2;x.strokeStyle='#3f8a3a';x.lineWidth=1.2;x.beginPath();x.moveTo(m,h);x.lineTo(m,h*.3);x.stroke();
  x.fillStyle='#4e9c45';x.beginPath();x.ellipse(m-2.2,h*.72,1.4,4.6,-.35,0,PI2);x.ellipse(m+2.2,h*.78,1.3,4,.35,0,PI2);x.fill();
  if(k<3){const f=['#e8343c','#ffcc2e','#ff8fb3'][k],f2=['#a8141f','#e59a00','#d94d7e'][k];x.fillStyle=f;x.beginPath();x.moveTo(m-3.6,h*.12);x.lineTo(m-1.8,h*.26);x.lineTo(m,h*.08);x.lineTo(m+1.8,h*.26);x.lineTo(m+3.6,h*.12);x.quadraticCurveTo(m+4,h*.42,m,h*.43);x.quadraticCurveTo(m-4,h*.42,m-3.6,h*.12);x.fill();
    x.fillStyle=f2;x.beginPath();x.moveTo(m,h*.1);x.lineTo(m+1.6,h*.26);x.quadraticCurveTo(m+1.2,h*.42,m,h*.43);x.fill()}
  else if(k==3){x.fillStyle='#fff3a6';for(let i=0;i<6;i++){const a=i*PI2/6;x.beginPath();x.ellipse(m+C(a)*2.6,h*.22+S(a)*2.6,2.4,1.3,a,0,PI2);x.fill()}x.fillStyle='#ff9d1c';x.beginPath();x.arc(m,h*.22,1.9,0,PI2);x.fill();x.fillStyle='#e0621a';x.beginPath();x.arc(m,h*.22,.9,0,PI2);x.fill()}
  else{x.fillStyle='#fff';for(let i=0;i<10;i++){const a=i*PI2/10;x.beginPath();x.ellipse(m+C(a)*2.1,h*.3+S(a)*2.1,1.9,.7,a,0,PI2);x.fill()}x.fillStyle='#ffcf2a';x.beginPath();x.arc(m,h*.3,1.3,0,PI2);x.fill()}
  return o}
function neu(p,init){p.x=init?R()*W:-6-R()*W*.3;p.y=init?R()*H:-4+R()*H*.5;p.v=10+R()*18;p.f=8+R()*14;p.s=.8+R()*1;p.a=R()*9;p.w=1+R()*2.5;p.k=(R()*pet.length)|0;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=Math.min(2,devicePixelRatio||1);mob=W<768;
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width&&e.left<r.right).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]).sort((a,b)=>a[0]-b[0]);
b0=q.length?Math.min(...q.map(e=>e[1])):H*.3;b1=q.length?Math.max(...q.map(e=>e[1]+e[3])):H*.7;
/* freie Luecken in der Textzeile (fuer haengende Bluetenbueschel) */
zx=[];let x0=0;q.forEach(e=>{if(e[0]-x0>40)zx.push([x0,e[0]]);x0=Math.max(x0,e[0]+e[2])});if(W-x0>40)zx.push([x0,W]);
let x,g;[bg,x]=mk(W,H);g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#2f6f86');g.addColorStop(.42,'#245a5a');g.addColorStop(.72,'#24533c');g.addColorStop(1,'#3d7a35');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Sonne oben rechts mit Schein */
const sx=W*(mob?.93:.965);g=x.createRadialGradient(sx,-6,0,sx,-6,Math.min(W*.3,220));g.addColorStop(0,'rgba(255,246,190,.75)');g.addColorStop(.2,'rgba(255,230,150,.35)');g.addColorStop(1,'rgba(255,230,150,0)');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Wolken: weiche Ballen am oberen Rand */
for(let i=0,n=mob?3:8;i<n;i++){const cx=(i+.3+R()*.4)*W/n,cy=1+R()*5,s=mob?.8:1;x.fillStyle='rgba(255,255,255,.22)';for(let j=0;j<5;j++){x.beginPath();x.ellipse(cx+(j-2)*9*s,cy+Math.abs(j-2)*1.5,10*s,5*s,0,0,PI2);x.fill()}x.fillStyle='rgba(255,255,255,.16)';x.beginPath();x.ellipse(cx,cy-3,14*s,5*s,0,0,PI2);x.fill()}
/* Regenbogen-Bogen links, sehr zart, laeuft hinter dem Schleier */
const rx=W*(mob?.1:.04),rr=Math.min(W*.5,mob?220:520);['255,80,80','255,170,60','255,235,90','90,210,110','80,160,255','150,110,230'].forEach((f,i)=>{x.strokeStyle='rgba('+f+',.16)';x.lineWidth=2.2;x.beginPath();x.arc(rx+rr*.6,H+rr*.75,rr-i*2.2,Math.PI*1.08,Math.PI*1.5);x.stroke()});
/* ferne Huegel */
x.fillStyle='#2f6a34';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-9-3*S(i*.008+1)-2*S(i*.023));x.lineTo(W,H);x.fill();
x.fillStyle='#3f8a3a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4-1.5*S(i*.017+2));x.lineTo(W,H);x.fill();
/* Sonnenstrahlen als Sprite */
const L=Math.min(W*.3,200);[ray,x]=mk(L*2,L*2);x.translate(L,L);for(let i=0;i<16;i++){x.rotate(PI2/16);g=x.createLinearGradient(0,0,L,0);g.addColorStop(0,'rgba(255,245,190,.26)');g.addColorStop(1,'rgba(255,245,190,0)');x.fillStyle=g;x.beginPath();x.moveTo(0,0);x.lineTo(L,-L*.06);x.lineTo(L,L*.06);x.fill()}ray.sx=sx;
/* Schleier hinter dem Text: dunkles Gruen, haelt weiss > 7:1 */
[veil,x]=mk(W,H);x.shadowColor='rgba(8,30,22,.95)';x.shadowBlur=10*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-1,e[2]+16,e[3]+2);x.fill()});
/* Zweige: links oben immer, rechts oben auf Desktop; Bueschel in Luecken */
const Z=[zweig(Math.min(mob?120:230,W*.35),0)];if(!mob)Z.push(zweig(Math.min(200,W*.2),1));bg.z=Z;
/* grosses Bueschel in der breitesten Textluecke: haengt bis fast zum Boden */
bg.h=null;if(!mob){let gb=null;zx.forEach(z=>{if(z[0]>40&&z[1]<W-40&&(!gb||z[1]-z[0]>gb[1]-gb[0]))gb=z});if(gb&&gb[1]-gb[0]>120){const L=Math.min(150,gb[1]-gb[0]-50),hh=H-8,[o,y]=mk(L,hh);
 y.lineCap='round';y.strokeStyle='#4a2c22';y.lineWidth=2.6;y.beginPath();y.moveTo(L*.5,-2);y.bezierCurveTo(L*.42,hh*.3,L*.62,hh*.55,L*.5,hh*.8);y.moveTo(L*.47,hh*.25);y.quadraticCurveTo(L*.2,hh*.35,L*.08,hh*.6);y.moveTo(L*.55,hh*.4);y.quadraticCurveTo(L*.8,hh*.45,L*.94,hh*.7);y.stroke();
 const pp=[];for(let i=0;i<34;i++){const u=R();const a=i%3;pp.push(a==0?[L*(.5+(R()-.5)*.25),hh*(.1+u*.72)]:a==1?[L*(.47-.4*u),hh*(.25+.35*u)]:[L*(.55+.39*u),hh*(.4+.3*u)])}
 pp.forEach((p,i)=>{if(i%4==0){y.fillStyle='#6fae4a';y.beginPath();y.ellipse(p[0]+3,p[1]+2,3.2,1.4,.8,0,PI2);y.fill()}});pp.forEach((p,i)=>bluete(y,p[0]+(R()-.5)*5,p[1]+(R()-.5)*4,4+R()*2.4,i%4?'#ffd3df':'#fbe9ee','#e35d85'));bg.h=[o,(gb[0]+gb[1])/2,L,hh]}}
/* Bluetenblatt-Sprites */
pet=['#ffc7d6','#ffe3ea','#f7a3bc','#ffffff'].map(f=>{const[o,y]=mk(8,6);y.fillStyle=f;y.beginPath();y.moveTo(1,3);y.bezierCurveTo(2,-.5,6.5,0,7,2.6);y.lineTo(6,3.2);y.lineTo(7,3.8);y.bezierCurveTo(6.5,6,2,6.5,1,3);y.fill();return o});
const BL=[0,1,2,3,4].map(blume);fl=[];const nf=mob?Math.min(W/9,44):Math.min(W/7.5,190);for(let i=0;i<nf;i++){const k=R()<.18?4:(R()*4)|0;fl.push([R()*W,BL[k],Math.min((mob?.62:.78)+R()*.3,(H-b1-1)/20),R()*9,k])}fl.sort((a,b)=>a[2]-b[2]);
const N=mob?44:112,nb=mob?2:4,ne=mob?2:3;P.length=Math.min(P.length,N);while(P.length<N)P.push({});P.forEach(p=>neu(p,1));
const BF=[['#ffb020','#7a3b00'],['#ffffff','#5a6a7a'],['#7fc6ff','#1f4f88'],['#ff7fb0','#7a1f4a']];Bf=[];for(let i=0;i<nb;i++)Bf.push({x:W*(i+.3)/nb,y:0,p:R()*9,v:(14+R()*10)*(i%2?-1:1),c:BF[i%4],z:i%2?1:0,s:mob?.85:1});
Be=[];for(let i=0;i<ne;i++)Be.push({x:R()*W,p:R()*9,v:18+R()*10});
Bi=[{x:R()*W,y:4,v:42,p:0},{x:R()*W,y:7,v:36,p:2}].slice(0,mob?1:2);
draw(0)}
function falter(b,T,dt){b.x+=b.v*dt;if(b.x>W+16)b.x=-16;if(b.x<-16)b.x=W+16;
  const top=b.z==0,y=top?Math.min(b0-7,8)+S(T*1.3+b.p)*3:H-10+S(T*1.1+b.p)*3,x=b.x+S(T*.8+b.p)*8,f=.25+.75*Math.abs(S(T*11+b.p)),s=b.s,dir=b.v<0?-1:1;
  c.save();c.translate(x,y);c.scale(dir*s,s);c.rotate(.15*S(T*2+b.p));c.fillStyle=b.c[0];
  c.beginPath();c.ellipse(-3.4*f,-2.5,4.6*f,3.6,-.5,0,PI2);c.ellipse(3.4*f,-2.5,4.6*f,3.6,.5,0,PI2);c.fill();
  c.beginPath();c.ellipse(-2.4*f,2.2,3*f,2.3,.5,0,PI2);c.ellipse(2.4*f,2.2,3*f,2.3,-.5,0,PI2);c.fill();
  c.fillStyle=b.c[1];c.beginPath();c.arc(-4*f,-3,1.1*f,0,PI2);c.arc(4*f,-3,1.1*f,0,PI2);c.fill();c.fillRect(-.6,-3.5,1.2,7);
  c.strokeStyle=b.c[1];c.lineWidth=.5;c.beginPath();c.moveTo(-.3,-3.5);c.lineTo(-1.8,-6.5);c.moveTo(.3,-3.5);c.lineTo(1.8,-6.5);c.stroke();c.restore()}
function biene(e,T,dt){e.x+=e.v*dt;if(e.x>W+10)e.x=-10;const x=e.x+S(T*2.1+e.p)*10,y=H-13+S(T*3.3+e.p)*3+S(T*7+e.p)*1;
  c.save();c.translate(x,y);c.fillStyle='rgba(255,255,255,.75)';const f=Math.abs(S(T*40+e.p));c.beginPath();c.ellipse(-1,-2.6,1.6,2.6*f+.4,-.4,0,PI2);c.ellipse(1.2,-2.6,1.6,2.6*f+.4,.4,0,PI2);c.fill();
  c.fillStyle='#ffc21a';c.beginPath();c.ellipse(0,0,3.6,2.4,0,0,PI2);c.fill();c.fillStyle='#1d1a17';c.fillRect(-1.6,-2.3,1.1,4.6);c.fillRect(.6,-2.3,1.1,4.6);c.beginPath();c.arc(3.4,0,1.2,0,PI2);c.fill();c.restore()}
function draw(dt){t+=dt;const T=t;c.globalAlpha=1;c.globalCompositeOperation='source-over';c.drawImage(bg,0,0,W,H);
c.globalCompositeOperation='lighter';c.globalAlpha=.7+.2*S(T*.5);c.save();c.translate(ray.sx,-6);c.rotate(T*.04);const rw=ray.width/d;c.drawImage(ray,-rw/2,-rw/2,rw,rw);c.restore();
c.globalCompositeOperation='source-over';c.globalAlpha=1;let g=c.createRadialGradient(ray.sx,-4,1,ray.sx,-4,13);g.addColorStop(0,'#fffbe6');g.addColorStop(.6,'#ffe68a');g.addColorStop(1,'rgba(255,214,90,0)');c.fillStyle=g;c.beginPath();c.arc(ray.sx,-4,13,0,PI2);c.fill();
/* Schwalben im oberen Band */
c.strokeStyle='rgba(20,30,40,.85)';c.lineWidth=1;c.beginPath();Bi.forEach((b,i)=>{b.x+=b.v*dt;if(b.x>W+30)b.x=-30;const x=b.x,y=b.y+S(T*.9+b.p)*1.5,a=S(T*8+b.p);c.moveTo(x-5,y-2*a);c.quadraticCurveTo(x-2,y-.5,x,y);c.quadraticCurveTo(x+2,y-.5,x+5,y-2*a);c.moveTo(x,y);c.lineTo(x-3,y+1.5)});c.stroke();
c.drawImage(veil,0,0,W,H);
/* Zweige wiegen sich leicht */
const Z=bg.z;Z.forEach((z,i)=>{c.save();const px=i?W:0;c.translate(px,0);c.rotate((i?-1:1)*.018*S(T*.7+i));c.drawImage(z[0],i?-z[1]:0,0,z[1],z[2]);c.restore()});
if(bg.h){const h=bg.h;c.save();c.translate(h[1],0);c.rotate(.03*S(T*.8));c.drawImage(h[0],-h[2]/2,0,h[2],h[3]);c.restore()}
/* Wiese: Blumen wiegen im Wind (Windboee laeuft durch) */
fl.forEach(f=>{const w=.12*S(T*1.5-f[0]*.01+f[3]*.2)+.05*S(T*.6+f[0]*.03),s=f[2];c.setTransform(d*C(w)*s,d*S(w)*s,-d*S(w)*s,d*C(w)*s,f[0]*d,H*d);c.drawImage(f[1],-6,-22,12,22)});c.setTransform(d,0,0,d,0,0);
Be.forEach(e=>biene(e,T,dt));Bf.forEach(b=>falter(b,T,dt));
/* Bluetenblaetter wirbeln quer, kippen im Fall */
P.forEach(p=>{p.x+=(p.v+12*S(T*.5+p.a))*dt;p.y+=(p.f*.5+p.w*4*S(T*1.7+p.a))*dt;if(p.x>W+8||p.y>H+6)neu(p,0);
  const r=T*p.w+p.a,k=C(r*1.3);c.globalAlpha=band(p.y)*.95;c.setTransform(d*C(r)*p.s,d*S(r)*p.s,-d*S(r)*p.s*k,d*C(r)*p.s*k,p.x*d,p.y*d);c.drawImage(pet[p.k],-4,-3,8,6)});
c.setTransform(d,0,0,d,0,0);c.globalAlpha=1}
function loop(n){raf=0;const dt=Math.min(.05,(n-(last||n))/1e3);last=n;draw(dt);if(sicht&&!document.hidden&&!RM.matches)raf=requestAnimationFrame(loop)}
function go(){if(!raf&&sicht&&!document.hidden&&!RM.matches){last=0;raf=requestAnimationFrame(loop)}}
size();go();
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(size,120)});
document.addEventListener('visibilitychange',go);RM.addEventListener&&RM.addEventListener('change',go);
'IntersectionObserver'in window&&new IntersectionObserver(e=>{sicht=e[0].isIntersecting;go()}).observe(bar)})();
