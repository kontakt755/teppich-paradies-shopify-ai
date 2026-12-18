/* Sommertag-Leiste: Canvas 2D, ein rAF, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Grosse Motive (Sonne, Palme, Sonnenblumen) nur in den Luecken neben dem Text, Meer/Strand im unteren Rand,
   Moewen und Libellen oben; was durch die Textzeile zieht, wird dort abgeblendet. */
(()=>{const bar=document.querySelector('.tp-tb--sommer'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,C=Math.cos,PI2=Math.PI*2;
let W=0,H=0,d=1,mob=0,hy=45,b0=14,b1=46,bg,ray,sun,glint,veil,P=[],M=[],L=[],X=[],sunX=0,sunY=0,sunR=12,palmX=0,flw=[],eis=[],schirm=[],boot=0,t=3,last=0,raf=0,sicht=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=Math.max(1,w*d|0);o.height=Math.max(1,h*d|0);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
const band=y=>y<b0-4||y>b1+4?1:y<b0?1-.75*(y-b0+4)/4:y>b1?.25+.75*(y-b1)/4:.25;
function neu(p,init){p.k=R()<.75?1:0;p.x=R()*W;if(p.k){p.y=hy+1.5+R()*(H-hy-7);p.v=0}else{p.y=init?R()*b0:b0;p.v=1+R()*2}p.r=p.k?.5+R()*.7:.4+R()*.4;p.p=R()*9;p.w=1+R()*2.5;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=Math.min(2,devicePixelRatio||1);mob=W<768;
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]).sort((a,b)=>a[0]-b[0]);
b0=q.length?Math.min(...q.map(e=>e[1])):H*.3;b1=q.length?Math.max(...q.map(e=>e[1]+e[3])):H*.7;hy=Math.round(Math.min(H-11,b1+3));
/* Luecken zwischen den Textteilen */
const gap=[];let x0=0;q.forEach(e=>{if(e[0]-x0>4)gap.push([x0,e[0]]);x0=Math.max(x0,e[0]+e[2])});gap.push([x0,W]);
const li=gap[0]||[0,40],re=gap[gap.length-1]||[W-40,W],mid=gap.slice(1,-1).sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]))[0];
const sg=!mob&&mid&&mid[1]-mid[0]>re[1]-re[0]?mid:re;sunR=mob?10:14;sunX=(sg[0]+sg[1])/2;sunY=mob?H*.34:H*.36;
palmX=li[0]+Math.min(22,(li[1]-li[0])*.42);
flw=[];const fg=sg===re?(mid||li):re;if(fg&&fg!==li){const n=fg[1]-fg[0]>60?3:2;for(let i=0;i<n;i++)flw.push([fg[0]+(fg[1]-fg[0])*(i+.6)/(n+.2),hy+4-(i%2?H*.4:H*.55),R()*9])}
if(mob)flw.push([li[1]-12,hy+4-H*.42,1]);
/* Himmel: tiefes Sommerblau hinter der Schrift (weiss > 7:1), heller zum Horizont */
let x;[bg,x]=mk(W,H);let g=x.createLinearGradient(0,0,0,hy);g.addColorStop(0,'#2b7fc4');g.addColorStop(Math.max(.05,(b0-6)/hy),'#0f4f86');g.addColorStop(Math.min(.6,(b0+2)/hy),'#093a68');g.addColorStop(.55,'#0d4877');g.addColorStop(.82,'#14598c');g.addColorStop(1,'#3b8fc0');x.fillStyle=g;x.fillRect(0,0,W,hy);
g=x.createRadialGradient(sunX,sunY,0,sunX,sunY,Math.min(W*.3,170));g.addColorStop(0,'rgba(255,214,110,.55)');g.addColorStop(.35,'rgba(255,190,90,.18)');g.addColorStop(1,'rgba(255,190,90,0)');x.fillStyle=g;x.fillRect(0,0,W,hy);
/* Wolken in den Randstreifen */
x.fillStyle='rgba(255,255,255,.75)';for(let i=0,n=mob?2:6;i<n;i++){const cx=W*(i+.3+R()*.4)/n,cy=4+R()*4;if(Math.abs(cx-sunX)<40)continue;[[0,0,6],[6,1,4.5],[-6,1.5,4],[11,2.5,3]].forEach(o=>{x.beginPath();x.ellipse(cx+o[0],cy+o[1],o[2]*1.4,o[2]*.55,0,0,PI2);x.fill()})}
/* Meer */
g=x.createLinearGradient(0,hy,0,H);g.addColorStop(0,'#1a7fa6');g.addColorStop(.5,'#12a3b5');g.addColorStop(1,'#3fc7c0');x.fillStyle=g;x.fillRect(0,hy,W,H-hy);
g=x.createRadialGradient(sunX,hy+2,0,sunX,hy+2,90);g.addColorStop(0,'rgba(255,230,150,.6)');g.addColorStop(1,'rgba(255,230,150,0)');x.fillStyle=g;x.fillRect(0,hy,W,H-hy);
x.fillStyle='rgba(255,255,255,.55)';x.fillRect(0,hy,W,.8);
/* Strand */
x.fillStyle='#f1d49a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4.2-1.4*S(i*.013)-.8*S(i*.041+2));x.lineTo(W,H);x.fill();
x.fillStyle='rgba(190,140,80,.35)';for(let i=0;i<W/6;i++){x.fillRect(R()*W,H-1-R()*3,.8,.8)}
/* Sonnenstrahlen und Sonne als Vorlage */
const LL=Math.max(28,Math.min(70,(sg[1]-sg[0])*.5));[ray,x]=mk(LL*2,LL*2);x.translate(LL,LL);for(let i=0;i<16;i++){x.rotate(PI2/16);g=x.createLinearGradient(sunR,0,LL,0);g.addColorStop(0,'rgba(255,225,120,.75)');g.addColorStop(1,'rgba(255,225,120,0)');x.fillStyle=g;x.beginPath();x.moveTo(sunR-1,-(i%2?1.4:2.4));x.lineTo(i%2?LL*.75:LL,0);x.lineTo(sunR-1,i%2?1.4:2.4);x.fill()}
const sR=sunR*2.2;[sun,x]=mk(sR*2,sR*2);g=x.createRadialGradient(sR,sR,sunR*.9,sR,sR,sR);g.addColorStop(0,'rgba(255,220,100,.75)');g.addColorStop(1,'rgba(255,200,80,0)');x.fillStyle=g;x.fillRect(0,0,sR*2,sR*2);
g=x.createRadialGradient(sR-sunR*.3,sR-sunR*.3,1,sR,sR,sunR);g.addColorStop(0,'#fffbe6');g.addColorStop(.55,'#ffe36a');g.addColorStop(1,'#ffb92e');x.fillStyle=g;x.beginPath();x.arc(sR,sR,sunR,0,PI2);x.fill();
[glint,x]=mk(16,16);g=x.createRadialGradient(8,8,0,8,8,8);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.3,'rgba(255,250,210,.7)');g.addColorStop(1,'rgba(255,240,180,0)');x.fillStyle=g;x.fillRect(0,0,16,16);
/* Dunkler Schleier direkt hinter dem Text */
[veil,x]=mk(W,H);x.shadowColor='rgba(4,14,34,.7)';x.shadowBlur=12*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4);x.fill()});
/* Strandsachen im unteren Rand */
eis=[];schirm=[];const frei=v=>Math.abs(v-palmX)>30&&Math.abs(v-sunX)>24&&flw.every(f=>Math.abs(v-f[0])>14);
for(let i=0,n=mob?2:5;i<n;i++){let v=W*(i+.25+R()*.5)/n;if(frei(v))(i%2?schirm:eis).push([v,R()<.5?0:1])}
const N=mob?54:132;P.length=Math.min(P.length,N);while(P.length<N)P.push({});P.forEach(p=>neu(p,1));
M=[];for(let i=0,n=mob?2:4;i<n;i++)M.push({x:R()*W,y:3+R()*(b0-9),v:14+R()*10,p:R()*9,s:mob?.85:1});
L=[];for(let i=0,n=mob?1:2;i<n;i++)L.push({p:R()*99,y:i?hy-3:b0*.45,c:['#29c4d9','#7be05a'][i]});
boot=R()*W;draw(0)}
function moewe(m,T){const a=S(T*5+m.p),s=6.5*m.s,y=m.y+S(T*.8+m.p)*1.5,al=band(y);c.globalAlpha=al;c.beginPath();c.moveTo(m.x-s,y-1.5-a*2);c.quadraticCurveTo(m.x-s*.45,y-3-a*1.5,m.x,y);c.quadraticCurveTo(m.x+s*.45,y-3-a*1.5,m.x+s,y-1.5-a*2);c.stroke()}
function palme(T){const bx=palmX+5,by=H-3,tx=palmX-3+S(T*.9)*1,ty=Math.max(8,H*.2);
c.strokeStyle='#7a5532';c.lineWidth=3.2;c.lineCap='round';c.beginPath();c.moveTo(bx,by);c.quadraticCurveTo(bx+5,(by+ty)/2,tx,ty);c.stroke();
c.strokeStyle='rgba(60,38,20,.7)';c.lineWidth=.6;c.beginPath();for(let i=1;i<8;i++){const u=i/8,px=(1-u)*(1-u)*bx+2*u*(1-u)*(bx+5)+u*u*tx,py=(1-u)*(1-u)*by+2*u*(1-u)*((by+ty)/2)+u*u*ty;c.moveTo(px-1.6,py);c.lineTo(px+1.6,py-1)}c.stroke();
const sw=S(T*1.3)*.07;[[-3.05,17],[-2.55,19],[-2.05,15],[-1.55,12],[-1.05,15],[-.55,19],[-.08,17],[2.6,13],[.55,13]].forEach(([a,l],i)=>{a+=sw*(i%2?1:-1)+S(T*2.1+i)*.035;l*=mob?.85:1;const ex=tx+C(a)*l,ey=ty+S(a)*l*.45+l*.42,mx=tx+C(a)*l*.55,my=ty+S(a)*l*.75-1,n=-S(a)*2.6,m=C(a)*1.2;
c.fillStyle=i%2?'#1c7f36':'#2fae4e';c.beginPath();c.moveTo(tx,ty);c.quadraticCurveTo(mx+n*.4,my-2.8,ex,ey);c.quadraticCurveTo(mx-n*.2,my+2.2+m*.3,tx,ty+1);c.fill();
c.strokeStyle='rgba(10,60,25,.6)';c.lineWidth=.5;c.beginPath();c.moveTo(tx,ty);c.quadraticCurveTo(mx,my,ex,ey);c.stroke()});
c.fillStyle='#5a3a1c';c.beginPath();c.arc(tx-1.5,ty+2,1.6,0,PI2);c.arc(tx+1.6,ty+2.3,1.6,0,PI2);c.fill()}
function blume(f,T){const bx=f[0],by=H-3,hx=bx+S(T*1.1+f[2])*1.2,hy2=f[1];c.strokeStyle='#2f7d32';c.lineWidth=1.3;c.beginPath();c.moveTo(bx,by);c.quadraticCurveTo(bx-2,(by+hy2)/2,hx,hy2);c.stroke();
c.fillStyle='#3a9a3d';c.beginPath();c.ellipse(bx-2.5,(by+hy2)/2+3,3,1.3,-.5,0,PI2);c.ellipse(bx+2,(by+hy2)/2+6,3,1.3,.5,0,PI2);c.fill();
const rr=mob?4.4:5.2;c.fillStyle='#ffc61a';c.beginPath();for(let i=0;i<12;i++){const a=i*PI2/12+T*.15;c.ellipse(hx+C(a)*rr,hy2+S(a)*rr,rr*.55,rr*.24,a,0,PI2)}c.fill();
c.fillStyle='#6b3a12';c.beginPath();c.arc(hx,hy2,rr*.55,0,PI2);c.fill();c.fillStyle='rgba(30,15,5,.5)';c.beginPath();c.arc(hx+.5,hy2+.5,rr*.3,0,PI2);c.fill()}
function lolly(e){const x=e[0],y=H-3;c.fillStyle='#e8cfa0';c.fillRect(x-.6,y-4,1.2,4);c.fillStyle=e[1]?'#ff5a7a':'#ff8a2a';c.beginPath();c.roundRect?c.roundRect(x-3,y-13,6,9,[3,3,1,1]):c.rect(x-3,y-13,6,9);c.fill();
c.fillStyle=e[1]?'#ffd2dc':'#ffe14d';c.fillRect(x-3,y-13+(e[1]?0:5),6,e[1]?3:4);c.fillStyle='rgba(255,255,255,.55)';c.fillRect(x-2,y-11,1,5)}
function schirmZ(e){const x=e[0],y=H-3,top=Math.max(b1+2,H-17);c.strokeStyle='#f5f0e6';c.lineWidth=.9;c.beginPath();c.moveTo(x,y);c.lineTo(x+1.5,top);c.stroke();
const r=mob?7:9,cols=e[1]?['#e23b3b','#fff']:['#1f6fd1','#fff'];for(let i=0;i<4;i++){c.fillStyle=cols[i%2];c.beginPath();c.moveTo(x+1.5,top);c.arc(x+1.5,top+3,r,Math.PI+i*Math.PI/4,Math.PI+(i+1)*Math.PI/4);c.fill()}}
function libelle(l,T){const u=T*.23+l.p,x=(u*W*.45)%(W+60)-30+S(T*1.7+l.p)*14,y=l.y+S(T*2.3+l.p)*2.5,a=C(T*1.7+l.p)>0?0:Math.PI,fl=.4+.6*Math.abs(S(T*40));c.globalAlpha=band(y);
c.save();c.translate(x,y);if(a)c.scale(-1,1);c.fillStyle=`rgba(225,245,255,${.55*fl})`;c.beginPath();c.ellipse(-.5,-2,1.3,4.2,-.35,0,PI2);c.ellipse(1.5,-2,1.1,3.6,.35,0,PI2);c.ellipse(-.5,2,1.3,4.2,.35,0,PI2);c.ellipse(1.5,2,1.1,3.6,-.35,0,PI2);c.fill();
c.strokeStyle=l.c;c.lineWidth=1.3;c.beginPath();c.moveTo(-6,0);c.lineTo(3,0);c.stroke();c.fillStyle=l.c;c.beginPath();c.arc(3.8,0,1.4,0,PI2);c.fill();c.restore()}
function draw(dt){t+=dt;const T=t;c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
/* Sonne mit drehenden Strahlen */
c.globalCompositeOperation='lighter';c.globalAlpha=.55+.2*S(T*.8);c.save();c.beginPath();c.rect(0,0,W,hy+1);c.clip();c.translate(sunX,sunY);c.rotate(T*.12);c.drawImage(ray,-ray.width/d/2,-ray.height/d/2,ray.width/d,ray.height/d);c.restore();
c.globalCompositeOperation='source-over';c.globalAlpha=1;const sR=sun.width/d,pu=1+.04*S(T*1.6);c.drawImage(sun,sunX-sR/2*pu,sunY-sR/2*pu,sR*pu,sR*pu);
/* Segelboot am Horizont */
boot+=dt*6;if(boot>W+20)boot=-20;const by=hy+.5+S(T*1.5)*.4;c.globalAlpha=band(by-4);c.fillStyle='#fff';c.beginPath();c.moveTo(boot,by-1);c.lineTo(boot,by-8);c.lineTo(boot+4.5,by-1);c.fill();c.fillStyle='#e85a3a';c.beginPath();c.moveTo(boot-.6,by-1);c.lineTo(boot-.6,by-6);c.lineTo(boot-3.2,by-1);c.fill();c.fillStyle='#24323f';c.fillRect(boot-4,by-1,9,1.4);c.globalAlpha=1;
/* Wellen */
c.strokeStyle='rgba(255,255,255,.6)';c.lineWidth=.8;c.beginPath();for(let k=0;k<3;k++){const yy=hy+3+k*((H-hy-6)/3),sp=(k+1)*.9,f=.07-k*.012;for(let i=-6;i<W;i+=7){const v=S(i*f-T*sp+k*2);if(v>.55){const o=S(T*1.3+i*.02)*1.2;c.moveTo(i,yy+o);c.quadraticCurveTo(i+2.5,yy+o-1.3,i+5,yy+o)}}}c.stroke();
c.fillStyle='rgba(255,255,255,.75)';c.beginPath();for(let i=0;i<=W;i+=6){const yy=H-4.6-1.4*S(i*.013)-.8*S(i*.041+2)-.9*Math.max(0,S(T*1.2+i*.006));i?c.lineTo(i,yy):c.moveTo(i,yy)}for(let i=W;i>=0;i-=6)c.lineTo(i,H-4.2-1.4*S(i*.013)-.8*S(i*.041+2));c.fill();
c.drawImage(veil,0,0,W,H);
/* Glitzern auf dem Wasser, Sonnenstaub oben */
c.globalCompositeOperation='lighter';P.forEach(p=>{let a,s;if(p.k){p.x+=dt*4;if(p.x>W+4)p.x=-4;const near=Math.max(0,1-Math.abs(p.x-sunX)/220);a=Math.max(0,S(T*p.w*2+p.p))**3*(.35+.65*near);s=p.r*(2+2*near)}else{p.y-=p.v*dt;p.x+=(S(T*p.w*.5+p.p)*3+2)*dt;if(p.y<-3||p.x>W+3)neu(p,0);a=band(p.y)*.5;s=p.r*2.4}
if(a>.02){c.globalAlpha=a;c.drawImage(glint,p.x-s,p.y-s,s*2,s*2)}});c.globalCompositeOperation='source-over';c.globalAlpha=1;
schirm.forEach(schirmZ);eis.forEach(lolly);flw.forEach(f=>blume(f,T));palme(T);
c.strokeStyle='#f7f5ef';c.lineWidth=1.5;c.lineCap='round';M.forEach(m=>{m.x-=m.v*dt;if(m.x<-12)m.x=W+12;moewe(m,T)});c.globalAlpha=1;
L.forEach(l=>libelle(l,T));c.globalAlpha=1}
function loop(n){raf=0;const dt=Math.min(.05,(n-(last||n))/1e3);last=n;draw(dt);if(sicht&&!document.hidden&&!RM.matches)raf=requestAnimationFrame(loop)}
function go(){if(!raf&&sicht&&!document.hidden&&!RM.matches){last=0;raf=requestAnimationFrame(loop)}}
size();go();
let rt;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{size();go()},120)});
document.addEventListener('visibilitychange',go);RM.addEventListener&&RM.addEventListener('change',()=>{size();go()});
'IntersectionObserver'in window&&new IntersectionObserver(e=>{sicht=e[0].isIntersecting;go()}).observe(bar)})();
