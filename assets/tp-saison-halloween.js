(()=>{
const bar=document.querySelector('.tp-tb--halloween'),host=bar&&bar.querySelector('.tp-tb__saison'),cv=host&&(host.querySelector('canvas')||host.appendChild(document.createElement('canvas'))),mq=s=>matchMedia(s).matches;
if(!cv||mq('(prefers-reduced-data: reduce)'))return;
const RM=mq('(prefers-reduced-motion: reduce)');
const cx=cv.getContext('2d'),M=Math,R=M.random,P2=M.PI*2,S=window.__tpHa={n:0,ms:0};
const BAT='#07030c',BATF='#3a2352',GLD='255,214,110',FOG='200,170,240',RIM='rgba(255,170,90,.55)';
let W,H,dpr,mob,sky,gnd,pkc,veil,fogS,tr=[],gp=[],pk=[],bats=[],em=[],fog=[],on=0,loopOn=0,vis=1,last=0,fl=0,nf=3,bolt=[],bx=0,tb=0,tt=99,wi={x:0,v:0,on:0,nx:.6},sp={x:0,y0:0};
const mk=(w,h)=>{const c=document.createElement('canvas');c.width=w*dpr;c.height=h*dpr;const g=c.getContext('2d');g.scale(dpr,dpr);return[c,g]};
const rg=(g,x,y,r,a)=>{const q=g.createRadialGradient(x,y,0,x,y,r);a.forEach((c,i)=>q.addColorStop(i/(a.length-1),c));return q};
const inT=x=>tr.some(r=>x>r[0]-6&&x<r[2]+6);
// liegt ein Punkt (mit Rand) auf einer Textzeile? dann wird das Motiv abgeblendet
const onT=(x,y,m)=>tr.some(r=>x>r[0]-m&&x<r[2]+m&&y>r[1]-m&&y<r[3]+m);
function setup(){
W=bar.clientWidth;H=bar.clientHeight;if(!W||!H)return;dpr=M.min(2,devicePixelRatio||1);
cv.width=W*dpr;cv.height=H*dpr;cx.setTransform(dpr,0,0,dpr,0,0);
const b=bar.getBoundingClientRect();tr=[];
bar.querySelectorAll('.tp-tb__item,.tp-tb__tel,.tp-tb__badge').forEach(e=>{const q=e.getBoundingClientRect();if(q.width)tr.push([q.left-b.left,q.top-b.top,q.right-b.left,q.bottom-b.top])});
tr.sort((a,c)=>a[0]-c[0]);gp=[];let x=0;tb=0;tt=99;
tr.forEach(r=>{if(r[0]-x>8)gp.push([x,r[0]]);x=M.max(x,r[2]);tb=M.max(tb,r[3]);tt=M.min(tt,r[1])});gp.push([x,W]);
mob=W<768;const gh=M.min(14,H-tb-3);
let g;[sky,g]=mk(W,H);
let q=g.createLinearGradient(0,0,0,H);q.addColorStop(0,'#0c0516');q.addColorStop(.5,'#1f0d33');q.addColorStop(.78,'#3d1640');q.addColorStop(1,'#b04a22');g.fillStyle=q;g.fillRect(0,0,W,H);
g.fillStyle=rg(g,W*.5,H*1.6,W*.45,['rgba(230,110,30,.5)','rgba(150,50,60,.15)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
g.fillStyle=rg(g,W*.06,H*1.4,W*.25,['rgba(141,107,196,.35)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
for(let i=0;i<W/180+2;i++){const x=R()*W,w=80+R()*160;g.fillStyle=rg(g,x,H*.12,w,['rgba(120,70,170,.22)','rgba(0,0,0,0)']);g.fillRect(x-w,0,w*2,H*.5)}
for(let i=0;i<W/14;i++){g.fillStyle=`rgba(255,240,220,${.15+R()*.5})`;g.fillRect(R()*W,R()*H*.6,R()<.15?1.5:1,R()<.15?1.5:1)}
const mg=gp.reduce((a,c)=>c[1]-c[0]>a[1]-a[0]?c:a),mr=M.max(9,M.min(H*.38,(mg[1]-mg[0]-28)/2)),mx=(mg[0]+mg[1])/2+(mg[1]-mg[0]>200?(mg[1]-mg[0])*.18:0),my=H*.44;
g.fillStyle=rg(g,mx,my,mr*3.4,['rgba(255,200,120,.5)','rgba(240,130,60,.16)','rgba(0,0,0,0)']);g.fillRect(0,0,W,H);
g.fillStyle=rg(g,mx-mr*.3,my-mr*.3,mr*1.3,['#fff4d6','#f6d79a','#e0a55c']);g.beginPath();g.arc(mx,my,mr,0,P2);g.fill();
g.fillStyle='rgba(150,90,50,.22)';[[.3,-.2,.22],[-.35,.25,.16],[.1,.42,.12],[-.2,-.4,.1]].forEach(c=>{g.beginPath();g.arc(mx+c[0]*mr,my+c[1]*mr,c[2]*mr,0,P2);g.fill()});
// Spinnennetz oben links in der Ecke (ausserhalb der Textzeile)
const x0=tr.length?tr[0][0]:W,wr=M.max(16,M.min(mob?30:34,M.hypot(x0,tt)-6));
g.strokeStyle='rgba(235,225,255,.62)';g.lineWidth=.8;g.beginPath();
const sp_=[0,.18,.36,.56,.76,1].map(f=>f*M.PI/2);
sp_.forEach(a=>{g.moveTo(0,0);g.lineTo(M.cos(a)*wr,M.sin(a)*wr)});
for(let k=1;k<=5;k++){const rr=wr*k/5.4;g.moveTo(rr,0);for(let i=1;i<sp_.length;i++){const a0=sp_[i-1],a1=sp_[i],am=(a0+a1)/2,r2=rr*.86;g.quadraticCurveTo(M.cos(am)*r2,M.sin(am)*r2,M.cos(a1)*rr,M.sin(a1)*rr)}}
g.stroke();sp.x=wr*.42;sp.y0=wr*.42;
[gnd,g]=mk(W,H);
g.fillStyle='#2a1538';g.beginPath();g.moveTo(0,H);for(let x=0;x<=W;x+=8)g.lineTo(x,H-gh*.55-M.sin(x/90)*2.5-M.sin(x/37)*1.2);g.lineTo(W,H);g.fill();
g.fillStyle=BAT;g.strokeStyle=BAT;g.beginPath();g.moveTo(0,H);for(let x=0;x<=W;x+=6)g.lineTo(x,H-3-M.sin(x/60)*1.5);g.lineTo(W,H);g.fill();
for(let x=10;x<W;x+=14+R()*26){if(inT(x)&&R()<.3)continue;const k=R(),h=gh*(.4+R()*.35),w=3+R()*3,y=H-3;
if(k<.45){g.beginPath();g.moveTo(x,y);g.lineTo(x,y-h+w/2);g.arc(x+w/2,y-h+w/2,w/2,M.PI,0);g.lineTo(x+w,y);g.fill()}
else if(k<.65){g.fillRect(x+1.2,y-h,1.4,h);g.fillRect(x,y-h*.72,3.8,1.3)}
else if(k<.8){for(let i=0;i<5;i++)g.fillRect(x+i*3,y-h*.6,1,h*.6);g.fillRect(x,y-h*.45,14,.9)}
else if(k<.88){g.lineWidth=1.3;g.beginPath();g.moveTo(x,y);g.lineTo(x+1,y-gh);g.moveTo(x+.5,y-gh*.5);g.lineTo(x-4,y-gh*.85);g.moveTo(x+.8,y-gh*.7);g.lineTo(x+5,y-gh*.95);g.moveTo(x+1,y-gh*.85);g.lineTo(x+3,y-gh);g.stroke()}}
// Kuerbisse: groesser, unten unter der Textzeile; Gesicht wird spaeter leuchtend gezeichnet
[pkc,g]=mk(W,H);pk=[];const s=M.max(6,M.min(mob?8.5:11,(H-tb)/1.75)),pf=mob?[.07,.93]:[.035,.2,.45,.62,.8,.965];
pf.forEach(f=>{const x=M.max(s*1.4,M.min(W-s*1.4,f*W)),y=H-s*.82-1;pk.push([x,y,s,R()*9]);
g.fillStyle='rgba(0,0,0,.5)';g.beginPath();g.ellipse(x,H-1,s*1.4,2,0,0,P2);g.fill();
[[-.55,.8],[.55,.8],[0,1]].forEach(c=>{g.fillStyle=rg(g,x+c[0]*s-s*.3,y-s*.4,s*1.4,['#ffb24f','#e8700f','#7a2e05']);g.beginPath();g.ellipse(x+c[0]*s,y,s*c[1]*.78,s*.82,0,0,P2);g.fill()});
g.strokeStyle='rgba(90,30,0,.7)';g.lineWidth=.8;g.beginPath();g.ellipse(x-s*.3,y,s*.32,s*.8,0,0,P2);g.ellipse(x+s*.3,y,s*.32,s*.8,0,0,P2);g.stroke();
g.fillStyle='#3c5a1c';g.beginPath();g.moveTo(x-1.2,y-s*.75);g.lineTo(x-.6,y-s-2.5);g.lineTo(x+1.6,y-s-3);g.lineTo(x+1.2,y-s*.75);g.fill()});
[veil,g]=mk(W,H);g.shadowColor='rgba(8,3,14,.75)';g.shadowBlur=14*dpr;g.shadowOffsetX=4e3*dpr;g.fillStyle='#000';
tr.forEach(r=>{g.beginPath();g.roundRect?g.roundRect(r[0]-4e3-10,r[1]-3,r[2]-r[0]+20,r[3]-r[1]+6,9):g.rect(r[0]-4e3-10,r[1]-3,r[2]-r[0]+20,r[3]-r[1]+6);g.fill()});
[fogS,g]=mk(160,40);g.scale(1,.25);g.fillStyle=rg(g,80,80,80,[`rgba(${FOG},.95)`,`rgba(${FOG},.45)`,`rgba(${FOG},0)`]);g.fillRect(0,0,160,160);
const nb=mob?5:11,ne=mob?24:60,nfg=mob?7:14;
bats=[];for(let i=0;i<nb;i++)bats.push(newBat({},1));
em=[];for(let i=0;i<ne;i++)em.push({l:0,m:0});
fog=[];for(let i=0;i<nfg;i++){const w=W*(mob?.6:.26)*(.7+R()*.6);fog.push({x:R()*W,y:H-2-R()*(H-tb-4)*.7,w,v:-(5+R()*9),a:.45+R()*.3})}
wi.on=0;wi.nx=RM?0:.6}
function newBat(b,init){const z=R();b.z=z;b.s=(mob?1:1.15)+z*(mob?.7:.9);b.v=(22+z*34)*(R()<.5?1:-1);b.x=init?R()*W:(b.v>0?-30:W+30);
const top=R()<.65;b.y0=top?8+R()*M.max(1,tt-19):M.min(H-8,tb+6+R()*4);b.a=1.5+R()*2;b.f=14+R()*8;b.p=R()*9;return b}
function bat(b,t){const s=b.s,u=M.sin(t*b.f+b.p)*4,y=b.y0+M.sin(t*1.3+b.p)*b.a;
cx.save();cx.globalAlpha=onT(b.x,y,9*s)?.3:1;cx.translate(b.x,y);cx.scale(b.v<0?-s:s,s);cx.fillStyle=b.z<.35?BATF:BAT;cx.beginPath();
[1,-1].forEach(d=>{cx.moveTo(0,-1);cx.lineTo(4*d,-2-u*.6);cx.lineTo(9*d,-u);cx.lineTo(7.5*d,.6-u*.3);cx.lineTo(6*d,.2);cx.lineTo(4.5*d,1.6);cx.lineTo(3*d,.8);cx.lineTo(1*d,2.2)});
cx.fill();cx.strokeStyle='rgba(220,180,255,.45)';cx.lineWidth=.6;cx.stroke();cx.beginPath();cx.ellipse(0,.4,1.5,2.4,0,0,P2);cx.moveTo(-1.2,-1.4);cx.lineTo(-.9,-3);cx.lineTo(0,-1.8);cx.lineTo(.9,-3);cx.lineTo(1.2,-1.4);cx.fill();
cx.fillStyle='rgba(255,90,40,.9)';cx.fillRect(-.9,-.6,.6,.6);cx.fillRect(.3,-.6,.6,.6);cx.restore()}
// Hexe auf dem Besen, fliegt oben ueber der Textzeile von links nach rechts
function witch(t){const k=mob?.88:1.05,y=M.min(tt-5,17.5*k)+M.sin(t*2.2)*1,x=wi.x;
cx.save();cx.translate(x,y);cx.rotate(-.06+M.sin(t*2.2)*.04);cx.scale(k,k);cx.fillStyle=BAT;cx.strokeStyle=RIM;cx.lineWidth=.7;
cx.beginPath();cx.moveTo(-13,3.2);cx.lineTo(12,1.2);cx.lineTo(12,2.4);cx.lineTo(-13,4.4);cx.closePath();
cx.moveTo(-12,3.6);cx.lineTo(-20,-.5-M.sin(t*14)*.8);cx.lineTo(-21,3.8);cx.lineTo(-20,8+M.sin(t*14)*.8);cx.closePath();
cx.moveTo(-5,3.2);cx.lineTo(4,2.6);cx.lineTo(2,-4);cx.lineTo(-1,-5);cx.quadraticCurveTo(-7,-3,-11-M.sin(t*9)*1.2,1+M.sin(t*9));cx.closePath();
cx.moveTo(2,2.8);cx.lineTo(4.5,6);cx.lineTo(6,6);cx.lineTo(3.5,2.6);
cx.moveTo(1,-5.6);cx.arc(.2,-6.6,2,0,P2);cx.moveTo(2.2,-6.6);cx.lineTo(3.8,-5.8);cx.lineTo(2.1,-5.5);
cx.moveTo(-4.4,-8);cx.lineTo(4.4,-8.6);cx.lineTo(4.2,-7.6);cx.lineTo(-4.2,-7);cx.closePath();
cx.moveTo(-2.4,-8.2);cx.lineTo(2.4,-8.5);cx.lineTo(-3.5-M.sin(t*3),-15.5);cx.closePath();
cx.moveTo(.5,-.5);cx.lineTo(6,1.8);cx.lineTo(6,2.6);cx.lineTo(0,.6);
cx.fill();cx.stroke();cx.restore()}
function spider(t){const x=sp.x,yb=sp.y0,y=yb+6+(M.sin(t*.9)*.5+.5)*(mob?6:9);
cx.strokeStyle='rgba(235,225,255,.55)';cx.lineWidth=.6;cx.beginPath();cx.moveTo(x,yb-6);cx.lineTo(x,y);cx.stroke();
cx.save();cx.translate(x,y);cx.strokeStyle=BAT;cx.lineWidth=.9;cx.beginPath();
for(let i=0;i<4;i++){const a=.35+i*.32,w=M.sin(t*6+i)*.4;[1,-1].forEach(d=>{cx.moveTo(0,1);cx.lineTo(d*4.2,1-3*M.cos(a)+w);cx.lineTo(d*5.6,3.5-i*.4+w)})}
cx.stroke();cx.fillStyle=BAT;cx.beginPath();cx.arc(0,2.6,2.8,0,P2);cx.arc(0,-.4,1.6,0,P2);cx.fill();
cx.strokeStyle='rgba(220,180,255,.5)';cx.lineWidth=.5;cx.beginPath();cx.arc(0,2.6,2.8,0,P2);cx.stroke();
cx.fillStyle='rgba(255,60,40,.95)';cx.fillRect(-.9,-.8,.6,.6);cx.fillRect(.3,-.8,.6,.6);cx.restore()}
function face(x,y,s,I){
cx.fillStyle=`rgba(${GLD},${I})`;cx.beginPath();
cx.moveTo(x-s*.62,y-s*.02);cx.lineTo(x-s*.36,y-s*.5);cx.lineTo(x-s*.12,y-s*.02);
cx.moveTo(x+s*.62,y-s*.02);cx.lineTo(x+s*.36,y-s*.5);cx.lineTo(x+s*.12,y-s*.02);
cx.moveTo(x-s*.1,y+s*.2);cx.lineTo(x,y+s*.04);cx.lineTo(x+s*.1,y+s*.2);
cx.moveTo(x-s*.7,y+s*.28);cx.quadraticCurveTo(x,y+s*.42,x+s*.7,y+s*.28);cx.quadraticCurveTo(x,y+s*.95,x-s*.7,y+s*.28);cx.fill();
cx.fillStyle='#8a3a08';cx.beginPath();cx.moveTo(x-s*.36,y+s*.33);cx.lineTo(x-s*.22,y+s*.5);cx.lineTo(x-s*.08,y+s*.35);cx.moveTo(x+s*.08,y+s*.35);cx.lineTo(x+s*.22,y+s*.5);cx.lineTo(x+s*.36,y+s*.33);cx.fill()}
function step(t,dt){
cx.clearRect(0,0,W,H);cx.drawImage(sky,0,0,W,H);
nf-=dt;if(nf<0&&!RM){nf=4+R()*6;fl=1;const g=gp.filter(g=>g[1]-g[0]>40);bolt=[];
if(g.length){const k=g[(R()*g.length)|0];bx=k[0]+20+R()*(k[1]-k[0]-40);let x=bx,y=0;bolt.push([x,y]);while(y<H*.5){y+=3+R()*4;x+=(R()-.5)*7;bolt.push([x,y])}}else bx=R()*W}
if(fl>0){fl=M.max(0,fl-dt*2.6);const I=fl*(.55+.45*M.abs(M.sin(t*40)));cx.globalCompositeOperation='lighter';
cx.fillStyle=rg(cx,bx,0,H*2.4,[`rgba(170,150,255,${.32*I})`,'rgba(0,0,0,0)']);cx.fillRect(0,0,W,H);
if(bolt.length&&fl>.45){cx.strokeStyle=`rgba(235,225,255,${I})`;cx.lineWidth=1.1;cx.beginPath();bolt.forEach((p,i)=>i?cx.lineTo(p[0],p[1]):cx.moveTo(p[0],p[1]));cx.stroke()}
cx.globalCompositeOperation='source-over'}
bats.forEach(b=>{b.x+=b.v*dt;if(b.x<-40||b.x>W+40)newBat(b);if(b.z<.35)bat(b,t)});
if(!wi.on){wi.nx-=dt;if(wi.nx<=0){wi.on=1;wi.v=mob?55:120;wi.x=RM?W*.18:-30}}
if(wi.on){wi.x+=wi.v*dt;witch(t);if(wi.x>W+30){wi.on=0;wi.nx=7+R()*6}}
spider(t);
cx.drawImage(gnd,0,0,W,H);
fog.forEach(f=>{f.x+=f.v*dt;if(f.x<-f.w)f.x=W;const h=M.min(22,f.w*.09);cx.globalAlpha=f.a*(.75+.25*M.sin(t*.5+f.y));cx.drawImage(fogS,f.x,f.y-h/2,f.w,h)});cx.globalAlpha=1;cx.drawImage(pkc,0,0,W,H);
cx.globalCompositeOperation='lighter';
pk.forEach(p=>{const I=.75+.25*M.sin(t*9+p[3])*M.sin(t*3.7+p[3]),x=p[0],y=p[1],s=p[2];
cx.fillStyle=rg(cx,x,y,s*3.2,[`rgba(255,140,40,${.4*I})`,'rgba(0,0,0,0)']);cx.fillRect(x-s*3.2,y-s*3.2,s*6.4,s*6.4);
if(R()<dt*(mob?5:9)){const e=em.find(e=>e.l<=0);if(e){e.x=x+(R()-.5)*s;e.y=y-s;e.vx=(R()-.5)*8;e.vy=-(8+R()*12);e.m=e.l=1+R()*1.4;e.r=.4+R()*.6}}});
em.forEach(e=>{if(e.l<=0)return;e.l-=dt;e.x+=(e.vx+M.sin(t*3+e.y)*6)*dt;e.y+=e.vy*dt;
let a=M.min(1,e.l/e.m*1.6);if(inT(e.x))a*=M.max(0,M.min(1,(e.y-tb-2)/8));if(a<=0)return;
cx.fillStyle=`rgba(${GLD},${a})`;cx.beginPath();cx.arc(e.x,e.y,e.r,0,P2);cx.fill();cx.fillStyle=`rgba(255,110,30,${a*.22})`;cx.beginPath();cx.arc(e.x,e.y,e.r*3,0,P2);cx.fill()});
cx.globalCompositeOperation='source-over';
pk.forEach(p=>face(p[0],p[1],p[2],.8+.2*M.sin(t*9+p[3])*M.sin(t*3.7+p[3])));
bats.forEach(b=>{if(b.z>=.35)bat(b,t)});
cx.drawImage(veil,0,0,W,H)}
function still(){if(!W)return;wi.on=1;wi.x=W*.2;step(3,0)}
function loop(ts){if(!on){loopOn=0;return}requestAnimationFrame(loop);const t=ts/1e3,dt=M.min(.05,last?t-last:.016);last=t;const p=performance.now();step(t,dt);S.n++;S.ms+=performance.now()-p}
function upd(){on=vis&&!document.hidden&&W>0;if(on&&!loopOn){loopOn=1;last=0;requestAnimationFrame(loop)}}
new ResizeObserver(()=>{setup();RM?still():upd()}).observe(bar);
if(RM)return;
new IntersectionObserver(e=>{vis=e[0].isIntersecting;upd()}).observe(bar);
document.addEventListener('visibilitychange',upd);})();
