/* Oster-Leiste: Canvas 2D, ein rAF, Pause bei verdeckter Seite/Leiste, Standbild bei reduzierter Bewegung.
   Motive: Girlande mit pendelnden Ostereiern (oben), Wiese mit Eiern, Tulpen, Kueken (unten), huepfender Osterhase,
   Schmetterlinge und Bluetenblaetter. Hinter der Textzeile dunkelt ein weicher Schleier ab. */
(()=>{const bar=document.querySelector('.tp-tb--ostern'),box=bar&&bar.querySelector('.tp-tb__saison');if(!box)return;
const cv=document.createElement('canvas'),c=cv.getContext('2d');box.appendChild(cv);
const RM=matchMedia('(prefers-reduced-motion: reduce)'),R=Math.random,S=Math.sin,PI2=Math.PI*2,M=Math;
const EI=[['#f7a8c4','#fff3a8'],['#a8d8ff','#ffffff'],['#fff09a','#f49ac0'],['#b9f0b4','#8ec8ff'],['#d4b8ff','#fff3a8'],['#ffc69a','#b9f0b4']];
const BL=['#ffd1e3','#fff6c2','#e6d6ff','#ffffff','#d6f5d0'];
let W=0,H=0,d=1,mob=0,b0=14,b1=46,bg,veil,glow,eier=[],hase,P=[],F=[],L=[],G=[],K=[],HS={x:0},t=3,last=0,raf=0,vis=1;
const mk=(w,h)=>{const o=document.createElement('canvas');o.width=M.ceil(w*d);o.height=M.ceil(h*d);const x=o.getContext('2d');x.scale(d,d);return[o,x]};
const band=y=>y<b0-5||y>b1+5?1:y<b0?1-.7*(y-b0+5)/5:y>b1?.3+.7*(y-b1)/5:.3;
/* Osterei-Sprite 10x13 mit Muster (Streifen, Zickzack, Punkte) */
function ei(f,m){const[o,x]=mk(10,13);x.save();x.beginPath();x.moveTo(5,.4);x.bezierCurveTo(9.4,.4,9.8,8,9.6,9);x.bezierCurveTo(9.2,12,7,12.6,5,12.6);x.bezierCurveTo(3,12.6,.8,12,.4,9);x.bezierCurveTo(.2,8,.6,.4,5,.4);x.closePath();
 x.fillStyle=f[0];x.fill();x.clip();x.fillStyle=f[1];x.strokeStyle=f[1];x.lineWidth=1.3;
 if(m==0){x.fillRect(0,4.2,10,1.6);x.fillRect(0,8,10,1.6)}
 else if(m==1){x.beginPath();x.moveTo(0,7);for(let i=0;i<=10;i+=2)x.lineTo(i+1,i%4?5:8.4);x.stroke();x.fillRect(0,2.6,10,.9);x.fillRect(0,10.4,10,.9)}
 else{[[3,3.5],[7,4.5],[5,7.5],[2.5,9.5],[7.5,10]].forEach(p=>{x.beginPath();x.arc(p[0],p[1],1.05,0,PI2);x.fill()})}
 const g=x.createRadialGradient(3.4,3.4,0,5,6.5,8);g.addColorStop(0,'rgba(255,255,255,.55)');g.addColorStop(.5,'rgba(255,255,255,0)');g.addColorStop(1,'rgba(40,20,60,.35)');x.fillStyle=g;x.fillRect(0,0,10,13);x.restore();return o}
/* Hase als Sprite (Blick nach rechts), 30x24, Fussbasis unten */
function hasenbild(){const[o,x]=mk(30,24);x.fillStyle='#fbf4e6';x.strokeStyle='rgba(70,50,80,.55)';x.lineWidth=.7;
 const ohr=(a,dx)=>{x.save();x.translate(20+dx,9);x.rotate(a);x.beginPath();x.ellipse(0,-5,1.9,5.6,0,0,PI2);x.fill();x.stroke();x.fillStyle='#f6b3c8';x.beginPath();x.ellipse(0,-5,.8,4.2,0,0,PI2);x.fill();x.restore();x.fillStyle='#fbf4e6'};
 ohr(-.35,-1.6);x.beginPath();x.ellipse(12,16,9.5,6.6,-.15,0,PI2);x.fill();x.stroke();x.beginPath();x.ellipse(5.6,22,4.6,1.8,0,0,PI2);x.fill();x.stroke();
 x.beginPath();x.ellipse(20.5,12.5,5.2,4.6,.1,0,PI2);x.fill();x.stroke();ohr(-.08,.6);
 x.beginPath();x.ellipse(16,21.6,2.4,1.4,0,0,PI2);x.fill();x.stroke();
 x.fillStyle='#fff';x.beginPath();x.arc(2.6,14.5,2.6,0,PI2);x.fill();
 x.fillStyle='#2b2140';x.beginPath();x.arc(22.6,11.6,.9,0,PI2);x.fill();x.fillStyle='#f28bab';x.beginPath();x.arc(25.4,13,.8,0,PI2);x.fill();
 x.fillStyle='rgba(246,150,180,.5)';x.beginPath();x.arc(21.6,14.4,1.3,0,PI2);x.fill();return o}
function blume(x,X,Y,h,f){x.strokeStyle='#4f9a5e';x.lineWidth=.9;x.beginPath();x.moveTo(X,Y);x.quadraticCurveTo(X+1,Y-h*.5,X,Y-h);x.stroke();
 x.fillStyle='#5fae6c';x.beginPath();x.ellipse(X+1.6,Y-h*.35,1,2.6,.5,0,PI2);x.fill();
 if(f<2){x.fillStyle=f?'#ff9ec0':'#ffd86a';x.beginPath();x.moveTo(X-2.4,Y-h-3.6);x.lineTo(X-1.2,Y-h-1.6);x.lineTo(X,Y-h-3.8);x.lineTo(X+1.2,Y-h-1.6);x.lineTo(X+2.4,Y-h-3.6);x.quadraticCurveTo(X+2.6,Y-h+.8,X,Y-h+.8);x.quadraticCurveTo(X-2.6,Y-h+.8,X-2.4,Y-h-3.6);x.fill()}
 else{x.fillStyle='#fff';for(let i=0;i<6;i++){const a=i*PI2/6;x.beginPath();x.ellipse(X+M.cos(a)*1.8,Y-h-1.5+M.sin(a)*1.8,1.3,.8,a,0,PI2);x.fill()}x.fillStyle='#ffc93c';x.beginPath();x.arc(X,Y-h-1.5,1,0,PI2);x.fill()}}
function kueken(x,X,Y){x.fillStyle='#ffe066';x.beginPath();x.ellipse(X,Y-4,4.2,3.8,0,0,PI2);x.fill();x.beginPath();x.arc(X+2.6,Y-8.4,2.8,0,PI2);x.fill();
 x.fillStyle='#f39a2b';x.beginPath();x.moveTo(X+5.2,Y-8.8);x.lineTo(X+7,Y-8.2);x.lineTo(X+5.2,Y-7.5);x.fill();x.fillStyle='#2b2140';x.beginPath();x.arc(X+3.4,Y-9,.6,0,PI2);x.fill();
 x.fillStyle='#f6d04a';x.beginPath();x.ellipse(X-1,Y-4.2,2,1.4,-.5,0,PI2);x.fill();
 x.fillStyle='#fbf4e6';x.beginPath();x.moveTo(X-5,Y-3);x.lineTo(X-3.5,Y-1.4);x.lineTo(X-2,Y-3);x.lineTo(X-.5,Y-1.4);x.lineTo(X+1,Y-3);x.lineTo(X+2.5,Y-1.4);x.lineTo(X+4,Y-3);x.lineTo(X+5,Y-1.6);x.lineTo(X+4.6,Y);x.lineTo(X-4.6,Y);x.closePath();x.fill()}
function neu(p,init){p.x=R()*W;p.y=init?R()*H:-4;p.v=5+R()*9;p.r=.8+R()*1.2;p.p=R()*9;p.w=.6+R()*1.2;p.c=BL[R()*BL.length|0];p.s=R()<.35;return p}
function size(){const r=box.getBoundingClientRect();if(!r.width)return;W=r.width;H=r.height;d=M.min(2,devicePixelRatio||1);mob=W<768;
cv.width=W*d|0;cv.height=H*d|0;c.setTransform(d,0,0,d,0,0);
const q=[...bar.querySelectorAll('.tp-tb__item,.tp-tb__tel')].map(e=>e.getBoundingClientRect()).filter(e=>e.width).map(e=>[e.left-r.left,e.top-r.top,e.width,e.height]);
b0=q.length?M.min(...q.map(e=>e[1])):H*.3;b1=q.length?M.max(...q.map(e=>e[1]+e[3])):H*.7;
{const o=q.slice().sort((a,b)=>a[0]-b[0]);let x0=0,best=-1;HS.g0=0;HS.g1=W;o.forEach(e=>{if(e[0]-x0>best){best=e[0]-x0;HS.g0=x0;HS.g1=e[0]}x0=M.max(x0,e[0]+e[2])});if(W-x0>best){HS.g0=x0;HS.g1=W}HS.g0+=22;HS.g1-=22;if(HS.g1<HS.g0+20){HS.g0=0;HS.g1=W}}
eier=[];for(let f=0;f<EI.length;f++)eier.push(ei(EI[f],f%3));hase=hasenbild();
let x,g;[bg,x]=mk(W,H);g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#2c2754');g.addColorStop(.5,'#2b2a4c');g.addColorStop(.8,'#3a3a62');g.addColorStop(1,'#5a6f8e');x.fillStyle=g;x.fillRect(0,0,W,H);
/* Pastell-Leuchten am Horizont (rosa, gelb, hellblau) */
for(let i=0,n=mob?2:5;i<n;i++){const cx=W*(i+.5)/n,col=['255,190,215','255,236,160','190,225,255','220,200,255','255,210,180'][i%5];g=x.createRadialGradient(cx,H,0,cx,H,M.min(W/n,220));g.addColorStop(0,'rgba('+col+',.55)');g.addColorStop(1,'rgba('+col+',0)');x.fillStyle=g;x.fillRect(0,0,W,H)}
/* Huegel und Wiese */
x.fillStyle='#4f8f6a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-8-3*S(i*.013)-1.5*S(i*.041+2));x.lineTo(W,H);x.fill();
x.fillStyle='#78c48a';x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=6)x.lineTo(i,H-4-1.5*S(i*.02+1));x.lineTo(W,H);x.fill();
/* Eier im Gras, Tulpen, Gaensebluemchen, Kueken aus der Schale */
const nE=mob?4:M.round(W/95);for(let i=0;i<nE;i++){const X=W*(i+.2+R()*.6)/nE,e=eier[(i*2+1)%eier.length];x.save();x.translate(X,H-3);x.rotate((R()-.5)*.7);x.drawImage(e,-5.5,-13.5,11,14.3);x.restore()}
const nB=mob?10:M.round(W/26);for(let i=0;i<nB;i++)blume(x,R()*W,H-2,4+R()*5,i%3);
K=[];const nK=mob?1:3;for(let i=0;i<nK;i++)K.push([W*(i+.5)/nK+30,H-2,R()*9]);
[veil,x]=mk(W,H);x.shadowColor='rgba(18,14,40,.7)';x.shadowBlur=12*d;x.shadowOffsetX=W*2*d;x.fillStyle='#000';q.forEach(e=>{x.beginPath();x.roundRect?x.roundRect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4,8):x.rect(e[0]-8-W*2,e[1]-2,e[2]+16,e[3]+4);x.fill()});
[glow,x]=mk(12,12);g=x.createRadialGradient(6,6,0,6,6,6);g.addColorStop(0,'rgba(255,255,240,1)');g.addColorStop(.35,'rgba(255,240,200,.6)');g.addColorStop(1,'rgba(255,220,240,0)');x.fillStyle=g;x.fillRect(0,0,12,12);
/* Girlande: Boegen am oberen Rand, an jedem Tiefpunkt haengt ein Ei */
const sp=mob?78:104;L=[];for(let i=0,n=M.ceil(W/sp);i<n;i++)L.push({x:i*sp+sp/2,e:(i*5+2)%eier.length,p:R()*9,t:1.6+R()*.9,s:(mob?1:1.25)*(i%2?.95:1.1)});
G=[];for(let i=0,n=M.min(W/2.2,600);i<n;i++)G.push([R()*W,3+R()*6,i%2]);
const N=mob?60:140,nF=mob?2:5;P.length=0;for(let i=0;i<M.max(10,N-nF-L.length-12);i++)P.push(neu({},1));
F=[];for(let i=0;i<nF;i++)F.push({x:R()*W,p:R()*9,c:['#ffb3d1','#fff07a','#b3dcff','#d7c2ff','#ffd0a8'][i%5],s:(i%2?1:-1)*(10+R()*8),y:i%2?H-16:9});
HS.x=(HS.g0+HS.g1)/2;draw(0)}
function hasenzug(dt,T){const v=mob?34:52,per=.62;HS.k=HS.k||1;HS.x+=v*dt*HS.k;if(HS.x>HS.g1){HS.x=HS.g1;HS.k=-1}if(HS.x<HS.g0){HS.x=HS.g0;HS.k=1}const ph=(T/per)%1,sp=M.sin(ph*M.PI),sc=mob?1.05:1.4;
 const y=H-2-sp*(mob?5:7),sq=1+(ph<.08||ph>.92?-.12:.05*sp);c.save();c.translate(HS.x,y);c.scale(HS.k*sc/sq,sc*sq);c.rotate((ph-.5)*-.25);c.globalAlpha=1;c.drawImage(hase,-15,-24,30,24);c.restore();
 c.globalAlpha=.25*(1-sp);c.fillStyle='#1c2a22';c.beginPath();c.ellipse(HS.x,H-2,10*sc,1.4,0,0,PI2);c.fill();c.globalAlpha=1}
function draw(dt){t+=dt;const T=t;c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
/* Kueken nicken */
K.forEach(k=>{const b=S(T*3+k[2]);c.save();c.translate(k[0],k[1]);c.rotate(b*.08);kueken(c,0,0);c.restore()});
/* Wehende Grashalme vor Hase und Eiern */
const wind=i=>S(T*1.5-i*.013)*1.3+S(T*.7+i*.05)*.4;[['#5aa86e',1],['#8fd69c',0]].forEach(([f,l])=>{c.lineWidth=.8;c.strokeStyle=f;c.beginPath();G.forEach(k=>{if(k[2]!=l)return;const w=wind(k[0]);c.moveTo(k[0],H);c.quadraticCurveTo(k[0]+w*.3,H-k[1]*.5,k[0]+w,H-k[1])});c.stroke()});
c.drawImage(veil,0,0,W,H);
hasenzug(dt,T);
/* Girlande und pendelnde Eier */
c.strokeStyle='rgba(255,240,250,.8)';c.lineWidth=.9;c.beginPath();const sp=L.length>1?L[1].x-L[0].x:W;c.moveTo(-sp/2,0);L.forEach(l=>{c.quadraticCurveTo(l.x,8,l.x+sp/2,0)});c.stroke();
L.forEach((l,i)=>{const pe=l.x-sp/2+sp*.25;c.fillStyle=BL[i%BL.length];c.beginPath();c.arc(pe,2.6,1.3,0,PI2);c.fill()});
L.forEach(l=>{const a=S(T*PI2/l.t/2+l.p)*.32,ln=5;c.save();c.translate(l.x,4.6);c.rotate(a);c.strokeStyle='rgba(255,255,255,.7)';c.lineWidth=.7;c.beginPath();c.moveTo(0,0);c.lineTo(0,ln);c.stroke();c.drawImage(eier[l.e],-5*l.s,ln-.5,10*l.s,13*l.s);c.restore()});
/* Bluetenblaetter und Glitzer */
c.globalCompositeOperation='source-over';P.forEach(p=>{p.y+=p.v*dt;p.x+=(S(T*p.w+p.p)*8+4)*dt;if(p.y>H+4||p.x>W+4)neu(p,0);const a=band(p.y);
 if(p.s){c.globalCompositeOperation='lighter';c.globalAlpha=a*(.4+.6*M.max(0,S(T*2*p.w+p.p)));const s=p.r*2.4;c.drawImage(glow,p.x-s,p.y-s,s*2,s*2);c.globalCompositeOperation='source-over'}
 else{c.globalAlpha=a*.85;c.fillStyle=p.c;c.beginPath();c.ellipse(p.x,p.y,p.r*1.4,p.r*.8,T*p.w+p.p,0,PI2);c.fill()}});
/* Schmetterlinge: oben und unten, nie durch die Textmitte */
F.forEach(f=>{f.x+=dt*f.s;if(f.x>W+12)f.x=-12;if(f.x<-12)f.x=W+12;const y=f.y+S(T*1.3+f.p)*3,x=f.x+S(T*.9+f.p)*5,fl=.25+.75*M.abs(S(T*13+f.p)),k=f.s<0?-1:1;c.globalAlpha=.95;c.fillStyle=f.c;
 c.beginPath();c.ellipse(x-2*fl,y-1.2,3.6*fl+.3,2.6,-.5,0,PI2);c.ellipse(x+2*fl,y-1.2,3.6*fl+.3,2.6,.5,0,PI2);c.ellipse(x-1.4*fl,y+1.6,2.2*fl+.2,1.6,.4,0,PI2);c.ellipse(x+1.4*fl,y+1.6,2.2*fl+.2,1.6,-.4,0,PI2);c.fill();c.fillStyle='#3a2c4a';c.fillRect(x-.4,y-2.4,.8,4.6)});
c.globalAlpha=1}
function loop(n){raf=requestAnimationFrame(loop);const dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){const on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
let rt;if(window.ResizeObserver)new ResizeObserver(()=>{clearTimeout(rt);rt=setTimeout(size,80)}).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(e=>{vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',()=>{run();if(!raf)draw(0)});
size();run()})();
