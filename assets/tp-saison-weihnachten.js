/* Saison-Leiste Weihnachten: Canvas-Ebene hinter dem Text.
   Oben: Lichterkette, Sterne, Rentierschlitten. Unten: verschneites Dorf (Kirche, Haeuser, Tannen mit Lichtern),
   Geschenke, Zuckerstangen, Lebkuchenmaenner, Schneemann. Dazwischen nur Schnee (Textzeile bleibt frei). */
(()=>{const S=document.querySelector('.tp-tb__saison--weihnachten'),c=S&&(S.querySelector('canvas')||S.appendChild(document.createElement('canvas')));if(!c||!c.getContext)return;
const R=matchMedia('(prefers-reduced-motion: reduce)'),x=c.getContext('2d'),A=Math.random,PI=Math.PI,sin=Math.sin,cos=Math.cos,
oc=(w,h)=>{const o=document.createElement('canvas');o.width=w;o.height=h;return o},
spr=(r,col)=>{const o=oc(r*2,r*2),g=o.getContext('2d'),q=g.createRadialGradient(r,r,0,r,r,r);q.addColorStop(0,col+'1)');q.addColorStop(.22,col+'.5)');q.addColorStop(1,col+'0)');g.fillStyle=q;g.fillRect(0,0,r*2,r*2);return o},
COL=['rgba(255,86,64,','rgba(255,196,84,','rgba(96,226,128,','rgba(255,236,200,'],CORE=['#ffb3a6','#ffe6a8','#c8ffd2','#fff'],
G=COL.map(k=>spr(32,k)),SN=spr(16,'rgba(255,255,255,'),BK=spr(48,'rgba(255,190,110,'),WG=spr(16,'rgba(255,170,70,'),RN=spr(16,'rgba(255,60,40,');
let W=0,H=0,D=1,m=0,bg,vl,F=[],K=[],ST=[],Z=[],T=[],L=[],Wn=[],sx=-200,sw=2,t=0,lt=0,raf=0,vis=1,ty=0,ss=1,sb=15;
const fill=(a,n,f)=>{a.length=0;for(let i=0;i<n;i++)a.push(f(i))},
snow=(o,top)=>{const d=A();o.x=A()*W;o.y=top?-4:A()*H;o.r=.6+d*1.5;o.v=8+d*18;o.w=A()*6;o.p=A()*6;o.a=.45+d*.5;o.k=d>.86;return o},
spark=o=>{o.x=A()*W;o.y=2+A()*(m?9:12);o.l=0;o.d=1.5+A()*2.5;o.s=1.5+A()*2.5;return o},
star=(g,X,Y,r,rot)=>{g.beginPath();for(let i=0;i<10;i++){const a=rot+i*PI/5-PI/2,q=i%2?r*.42:r;g.lineTo(X+q*cos(a),Y+q*sin(a))}g.closePath();g.fill()};
/* Dorf-Bausteine (einmal in die Hintergrund-Kachel gemalt) */
const SNOW='#f1ece6',WALL=['#5a2a1c','#4a2418','#63321f','#3f2a2a'];
function win(X,Y,w,h){Wn.push({x:X,y:Y,w,h,p:A()*9,f:.3+A()*1.4,c:'#ffc76a'})}
function house(g,X,B,hm){const w=13+A()*12,h=6+A()*(hm-11),r=Math.min(w*.5,3.5+A()*3),y=B-h,k=A();g.fillStyle=WALL[A()*4|0];g.fillRect(X,y,w,h);
 if(A()<.45){g.fillStyle='#1a0a09';g.fillRect(X+w*.7,y-r-1,2.5,r+1)}
 g.fillStyle=SNOW;g.beginPath();if(k<.6){g.moveTo(X-1.5,y+.6);g.lineTo(X+w/2,y-r);g.lineTo(X+w+1.5,y+.6)}else{g.moveTo(X-1.5,y+.6);g.lineTo(X+2,y-r);g.lineTo(X+w-2,y-r);g.lineTo(X+w+1.5,y+.6)}g.fill();
 g.fillStyle='rgba(60,30,20,.8)';g.fillRect(X-1,y+.2,w+2,.8);g.fillStyle='rgba(30,12,8,.5)';g.fillRect(X+w*.5-1,B-3,2,3);
 for(let wx=X+2.5;wx<X+w-3;wx+=5+A()*2)if(A()<.85)win(wx,y+2+A()*Math.max(0,h-6),2.4,2.4);
 if(A()<.35){g.fillStyle='#14612f';g.beginPath();g.arc(X+w/2,y+h-3.5,1.6,0,7);g.lineWidth=1;g.strokeStyle='#1f7a3c';g.stroke()}
 return w}
function church(g,X,B,hm){const w=24,h=8,y=B-h,tx=X+w-8,tw=7,th=hm*.6;g.fillStyle='#6a3322';g.fillRect(X,y,w-6,h);g.fillStyle=SNOW;g.beginPath();g.moveTo(X-1.2,y+.6);g.lineTo(X+(w-6)/2,y-4.5);g.lineTo(X+w-5,y+.6);g.fill();
 g.fillStyle='#5a2a1c';g.fillRect(tx,B-th,tw,th);g.fillStyle='#2f5a3a';g.beginPath();g.moveTo(tx-.8,B-th+.4);g.lineTo(tx+tw/2,B-hm+1);g.lineTo(tx+tw+.8,B-th+.4);g.fill();
 g.fillStyle=SNOW;g.fillRect(tx-.8,B-th-.2,tw+1.6,1);g.fillStyle='#e6b13c';g.fillRect(tx+tw/2-.45,B-hm-2.2,.9,3.6);g.fillRect(tx+tw/2-1.4,B-hm-1.3,2.8,.9);
 Wn.push({x:tx+tw/2-1,y:B-th+2,w:2,h:3.4,p:A()*9,f:.2,c:'#ffd27a'});Wn.push({x:X+(w-6)/2-1.3,y:y+1.6,w:2.6,h:2.6,p:A()*9,f:.6,c:'#ff9a6a'});win(X+3,y+2.5,2,4);win(X+w-12,y+2.5,2,4);return w}
function tree(g,X,B,hm){const h=hm-1-A()*3,w=h*.7,cx=X+w/2;g.fillStyle='#3a1a0e';g.fillRect(cx-.8,B-2,1.6,2);
 for(let i=0;i<3;i++){const ty0=B-2-h*(i/3)*.85,tw=w*(1-i*.26),th=h*.48;g.fillStyle='#123d22';g.beginPath();g.moveTo(cx-tw/2,ty0);g.lineTo(cx,ty0-th);g.lineTo(cx+tw/2,ty0);g.fill();
  g.fillStyle='rgba(241,236,230,.85)';g.beginPath();g.moveTo(cx-tw/2,ty0);g.lineTo(cx-tw/4,ty0-1.2);g.lineTo(cx,ty0-.4);g.lineTo(cx+tw/4,ty0-1.2);g.lineTo(cx+tw/2,ty0);g.fill()}
 const cs=['#ff5a46','#ffd060','#7cf09a','#fff1d0'];for(let i=0;i<5;i++){const f=.15+A()*.75,yy=B-2-f*h*.9,hw=w*.4*(1-f*.9);Wn.push({x:cx+(A()*2-1)*hw-.8,y:yy-.8,w:1.6,h:1.6,p:A()*9,f:1+A()*2,c:cs[A()*4|0]})}
 Wn.push({x:cx-1,y:B-2-h-1.2,w:2,h:2,p:0,f:.5,c:'#ffe08a'});return w}
function gift(g,X,B){const w=4+A()*3,h=3.5+A()*3,c=['#d23a2a','#2f9a4f','#e6b13c','#3a6fd0'][A()*4|0];g.fillStyle=c;g.fillRect(X,B-h,w,h);g.fillStyle=c=='#e6b13c'?'#c23b22':'#ffe08a';g.fillRect(X+w/2-.5,B-h,1,h);g.fillRect(X,B-h*.55,w,.9);
 g.beginPath();g.ellipse(X+w/2-1.2,B-h-.8,1.3,.8,.4,0,7);g.ellipse(X+w/2+1.2,B-h-.8,1.3,.8,-.4,0,7);g.fill();return w}
function cane(g,X,B,hm){const h=Math.min(10,hm-4);g.lineWidth=1.8;g.lineCap='butt';g.strokeStyle='#fff';g.beginPath();g.moveTo(X+1,B);g.lineTo(X+1,B-h);g.arc(X+2.8,B-h,1.8,PI,0);g.stroke();
 g.strokeStyle='#d8262a';g.lineWidth=1.9;for(let yy=B-1;yy>B-h;yy-=2.4){g.beginPath();g.moveTo(X,yy);g.lineTo(X+2,yy-1);g.stroke()}g.beginPath();g.arc(X+2.8,B-h,1.8,PI*1.25,PI*1.55);g.stroke();return 6}
function ginger(g,X,B){const s=.9+A()*.3;g.save();g.translate(X+4*s,B);g.scale(s,s);g.fillStyle='#b8692c';g.beginPath();g.arc(0,-8.5,2,0,7);g.fill();
 g.beginPath();g.moveTo(-1.6,-6.8);g.lineTo(-4.2,-5.4);g.lineTo(-3.6,-4.2);g.lineTo(-1.6,-5.2);g.lineTo(-2.6,0);g.lineTo(-.8,0);g.lineTo(0,-2.6);g.lineTo(.8,0);g.lineTo(2.6,0);g.lineTo(1.6,-5.2);g.lineTo(3.6,-4.2);g.lineTo(4.2,-5.4);g.lineTo(1.6,-6.8);g.fill();
 g.fillStyle='#fff';g.fillRect(-.9,-9.2,.6,.6);g.fillRect(.3,-9.2,.6,.6);g.fillRect(-.3,-5.6,.6,.6);g.fillRect(-.3,-4,.6,.6);g.strokeStyle='#fff';g.lineWidth=.45;g.beginPath();g.arc(0,-8.4,1,.3,PI-.3);g.stroke();g.restore();return 8*s}
function snowman(g,X,B){g.fillStyle=SNOW;g.beginPath();g.arc(X+4,B-3,3.4,0,7);g.arc(X+4,B-8,2.4,0,7);g.fill();g.fillStyle='#1a0a09';g.fillRect(X+2.3,B-11.4,3.4,2.4);g.fillRect(X+1.6,B-9.3,4.8,.7);
 g.fillStyle='#ff8a2a';g.beginPath();g.moveTo(X+4,B-8.2);g.lineTo(X+6.6,B-7.7);g.lineTo(X+4,B-7.4);g.fill();g.fillStyle='#c23b22';g.fillRect(X+1.8,B-6.2,4.4,1);return 9}
function lay(){const b=S.getBoundingClientRect();W=Math.round(b.width);H=Math.round(b.height);if(!W||!H)return;m=W<768;D=Math.min(m?1.5:2,devicePixelRatio||1);
c.width=W*D;c.height=H*D;bg=oc(W*D,H*D);vl=oc(W*D,H*D);const g=bg.getContext('2d'),v=vl.getContext('2d');g.scale(D,D);v.scale(D,D);
let q=g.createLinearGradient(0,0,0,H);q.addColorStop(0,'#1f080a');q.addColorStop(.55,'#3a1316');q.addColorStop(1,'#4a1c16');g.fillStyle=q;g.fillRect(0,0,W,H);
q=g.createRadialGradient(W*.5,H*1.2,0,W*.5,H*1.2,W*.6);q.addColorStop(0,'rgba(255,150,70,.22)');q.addColorStop(1,'rgba(255,150,70,0)');g.fillStyle=q;g.fillRect(0,0,W,H);
g.fillStyle='rgba(255,235,210,.55)';for(let i=0;i<W/18;i++)g.fillRect(A()*W,A()*H*.3,.8,.8);
/* Textzeile ermitteln */
const ws=[...S.parentNode.querySelectorAll('.tp-tb__item,.tp-tb__tel')].filter(e=>e.offsetWidth);let y0=H,y1=0;const rs=[];
for(const e of ws){const r=e.getBoundingClientRect(),ry=r.top-b.top;y0=Math.min(y0,ry);y1=Math.max(y1,ry+r.height);rs.push([r.left-b.left,ry,r.width,r.height])}
if(y1<=y0){y0=H*.36;y1=H*.66}ty=(y0+y1)/2;
/* Lichterkette */
const seg=m?96:132,sag=m?4:6,sp=m?17:19;L.length=0;g.strokeStyle='rgba(20,8,6,.9)';g.lineWidth=1;g.beginPath();
for(let X=0;X<=W;X+=2){const u=(X%seg)/seg,Y=1.2+sag*4*u*(1-u);X?g.lineTo(X,Y):g.moveTo(X,Y)}g.stroke();
for(let X=sp/2,i=0;X<W;X+=sp,i++){const u=(X%seg)/seg,Y=1.2+sag*4*u*(1-u);L.push({x:X,y:Y+3,k:i%4,i});g.fillStyle='#1a0a08';g.fillRect(X-1,Y,2,2.5)}
/* Dorf im unteren Rand: hoechstens bis 3 px unter die Textzeile */
const B=H-2.5,hm=Math.max(10,Math.min(m?15:17,B-y1-3));Wn.length=0;
g.fillStyle='#2a0f0f';g.beginPath();g.moveTo(0,H);for(let X=0;X<=W;X+=8)g.lineTo(X,B-hm*.35-1.5*sin(X/70)-1*sin(X/23));g.lineTo(W,H);g.fill();
let X=2+A()*8,n=0,ch=m?W*.55:120+A()*80;
while(X<W-6){let w;if(X>ch&&X<W-30){w=church(g,X,B,hm);ch=X+(m?9999:420+A()*260)}else{const k=A();
 w=k<.42?house(g,X,B,hm):k<.66?tree(g,X,B,hm):k<.76?gift(g,X,B)+(A()<.6?gift(g,X+5.5,B)+1.5:0):k<.84?cane(g,X,B,hm):k<.93?ginger(g,X,B):snowman(g,X,B)}
 X+=w+2+A()*(m?6:9);n++}
/* Schneedecke */
g.fillStyle=SNOW;g.beginPath();g.moveTo(0,H);for(let X=0;X<=W;X+=6)g.lineTo(X,B-.6-.8*sin(X/31)-.5*sin(X/9));g.lineTo(W,H);g.fill();
g.fillStyle='rgba(200,215,240,.35)';g.fillRect(0,H-1,W,1);
/* Schleier hinter dem Text */
v.fillStyle='rgba(14,4,5,.3)';v.shadowColor='rgba(14,4,5,.8)';v.shadowBlur=26;
for(const r of rs){v.beginPath();v.roundRect(r[0]-14,r[1]-1,r[2]+28,r[3]+2,12);v.fill()}
v.shadowBlur=0;q=v.createLinearGradient(0,y0-8,0,y1+8);q.addColorStop(0,'rgba(14,4,5,0)');q.addColorStop(.5,'rgba(14,4,5,.5)');q.addColorStop(1,'rgba(14,4,5,0)');v.fillStyle=q;v.fillRect(0,y0-8,W,y1-y0+16);
/* Teilchen: Desktop 84+8+8+10+24=134, Handy 36+4+3+4+10=57 */
fill(F,m?36:84,()=>snow({}));fill(K,m?4:8,()=>{const o=spark({});o.l=A()*o.d;return o});
fill(ST,m?3:8,i=>({x:(i+.3+A()*.4)*W/(m?3:8),y:4+A()*(Math.max(4,y0-12)),r:2.8+A()*1.8,p:A()*6,f:.8+A()*1.2}));
fill(Z,m?4:10,()=>({x:A()*W,y:A()*H*.4,r:8+A()*(m?10:16),v:(A()-.5)*6,p:A()*6,a:.06+A()*.1}));fill(T,m?10:24,()=>({l:0}));
ss=m?1.12:1.54;sb=Math.min(y0-1,13.6*ss);sx=R.matches?W*(m?.62:.7):W+81;sw=.4}
/* Schlitten (40 % groesser): roter Schlitten mit Geschenken, zwei Rentiere, Rudolph mit roter Nase */
function sleigh(px,py,s){x.save();x.translate(px,py);x.scale(s,s);x.lineCap='round';x.lineJoin='round';
x.fillStyle='#e6b13c';x.fillRect(2,-12,3.6,4);x.fillStyle='#2f9a4f';x.fillRect(5.8,-11,4,3);x.fillStyle='#3a6fd0';x.fillRect(9.8,-10.5,3.2,2.5);x.fillStyle='#fff3c8';x.fillRect(3.5,-12,.7,4);x.fillRect(7.5,-11,.7,3);
x.fillStyle='#d8302a';x.beginPath();x.moveTo(-.5,-9);x.lineTo(2.5,-9);x.lineTo(4.5,-8);x.lineTo(13,-8);x.lineTo(15,-6.8);x.lineTo(16.8,-7);x.lineTo(15.2,-1.6);x.lineTo(1.8,-1.6);x.quadraticCurveTo(-.6,-3,-.5,-9);x.fill();
x.strokeStyle='#f7d08a';x.lineWidth=.8;x.stroke();x.lineWidth=1;
x.beginPath();x.moveTo(-1.5,1);x.lineTo(15,1);x.quadraticCurveTo(19,1,18.4,-2.2);x.moveTo(3,-1.6);x.lineTo(3,1);x.moveTo(13,-1.6);x.lineTo(13,1);x.moveTo(15,-4.5);x.lineTo(23,-6.4);x.moveTo(29,-6.4);x.lineTo(36,-6.4);x.stroke();
for(const o of[20,33]){const k=sin(t*16+o)*1.6;x.fillStyle='#c98d55';x.strokeStyle='#c98d55';x.lineWidth=1;x.beginPath();x.ellipse(o+5,-6,4.2,2,0,0,7);x.ellipse(o+10.2,-9.4,1.8,1.15,-.3,0,7);x.fill();x.beginPath();
x.moveTo(o+8,-7);x.lineTo(o+9.6,-9);x.moveTo(o+2,-5);x.lineTo(o+1-k,-.3);x.moveTo(o+3,-5);x.lineTo(o+3+k,-.3);x.moveTo(o+7,-5);x.lineTo(o+8+k,-.3);x.moveTo(o+8,-5);x.lineTo(o+7-k,-.3);x.stroke();
x.strokeStyle='#f7d08a';x.lineWidth=.8;x.beginPath();x.moveTo(o+9.6,-10.2);x.lineTo(o+8,-13.6);x.moveTo(o+9,-12);x.lineTo(o+6.8,-12.8);x.moveTo(o+10.4,-10.4);x.lineTo(o+11,-13.6);x.moveTo(o+10.8,-12.3);x.lineTo(o+12.4,-12.9);x.stroke();
x.fillStyle='#d8302a';x.fillRect(o+3,-7.6,4,1)}
x.fillStyle='#ff3b2a';x.beginPath();x.arc(44.6,-8.8,.9,0,7);x.fill();x.globalCompositeOperation='lighter';x.globalAlpha=.7+.3*sin(t*5);x.drawImage(RN,40.6,-12.8,8,8);x.restore()}
function draw(dt){x.setTransform(D,0,0,D,0,0);x.globalCompositeOperation='source-over';x.globalAlpha=1;x.drawImage(bg,0,0,W,H);
x.globalCompositeOperation='lighter';
for(const o of Z){o.x+=o.v*dt;if(o.x<-40)o.x=W+30;if(o.x>W+40)o.x=-30;x.globalAlpha=o.a*(.7+.3*sin(t*.8+o.p));x.drawImage(BK,o.x-o.r,o.y-o.r,o.r*2,o.r*2)}
for(const o of Wn){const a=Math.min(1,.62+.22*sin(t*o.f+o.p)+.12*sin(t*7.3*o.f+o.p*3));x.globalAlpha=a*.4;x.drawImage(WG,o.x-3,o.y-3,o.w+6,o.h+6);x.globalAlpha=a;x.fillStyle=o.c;x.fillRect(o.x,o.y,o.w,o.h)}
x.globalCompositeOperation='source-over';x.fillStyle='#fff';x.strokeStyle='rgba(255,255,255,.95)';x.lineWidth=.7;
for(const o of F){o.y+=o.v*dt;o.x+=sin(t*.9+o.p)*o.w*dt;if(o.y>H+4)snow(o,1);x.globalAlpha=o.a;
 if(o.k&&(o.y<ty-9||o.y>ty+9)){const r=2.6,a=t*.6+o.p;x.beginPath();for(let i=0;i<3;i++){const ca=cos(a+i*PI/3)*r,sa=sin(a+i*PI/3)*r;x.moveTo(o.x-ca,o.y-sa);x.lineTo(o.x+ca,o.y+sa)}x.stroke()}
 else{const r=o.r*2.4;x.drawImage(SN,o.x-r,o.y-r,r*2,r*2)}}
x.globalAlpha=1;x.drawImage(vl,0,0,W,H);
/* Sterne */
for(const o of ST){const a=.55+.45*sin(t*o.f+o.p),r=o.r*(.85+.25*a);x.globalCompositeOperation='lighter';x.globalAlpha=a*.6;x.drawImage(G[1],o.x-r*2.4,o.y-r*2.4,r*4.8,r*4.8);
 x.globalCompositeOperation='source-over';x.globalAlpha=.75+.25*a;x.fillStyle='#ffe08a';star(x,o.x,o.y,r,sin(t*.3+o.p)*.25)}
x.globalCompositeOperation='lighter';
for(const o of K){o.l+=dt;if(o.l>o.d)spark(o);const a=sin(PI*o.l/o.d),s=o.s*a;x.globalAlpha=a*.9;x.fillStyle='#ffd889';x.fillRect(o.x-s,o.y-.4,s*2,.8);x.fillRect(o.x-.4,o.y-s,.8,s*2)}
for(const o of L){const w=.5+.5*sin(o.i*.62-t*4.2),b=.22+.78*w*w*w,g=(m?9:11)*(.6+.5*b);x.globalAlpha=b*.85;x.drawImage(G[o.k],o.x-g,o.y-g,g*2,g*2);x.globalAlpha=.55+.45*b;x.fillStyle=CORE[o.k];x.beginPath();x.ellipse(o.x,o.y,1.4,2,0,0,7);x.fill()}
/* Schlitten mit Glitzerspur */
const sp=m?66:104,len=52*ss;if(sx>W+len){sw-=dt;if(sw<0){sx=-len;sw=m?2.5:5}}else if(!R.matches)sx+=sp*dt;
const sy=sb-1.2-1.2*(1+sin(sx/90))/2;
if(sx>-len&&sx<W+len){for(const o of T)if(o.l<=0&&A()<dt*(m?20:34)){o.x=sx+A()*4;o.y=sy-3+A()*3;o.vx=-18+A()*14;o.vy=-4+A()*8;o.l=o.m=.8+A()*1.1;break}
x.globalAlpha=.55;x.drawImage(BK,sx-14,sy-32*ss/1.54,len+20,40*ss/1.54);x.globalAlpha=1;x.globalCompositeOperation='source-over';sleigh(sx,sy,ss);x.globalCompositeOperation='lighter'}
for(const o of T)if(o.l>0){o.l-=dt;o.vy+=14*dt;o.x+=o.vx*dt;o.y+=o.vy*dt;const a=o.l/o.m,s=1+a*1.5;if(o.y>ty-12)continue;x.globalAlpha=a;x.drawImage(G[(o.m*10|0)%2?1:3],o.x-s*2,o.y-s*2,s*4,s*4)}
x.globalAlpha=1;x.globalCompositeOperation='source-over'}
function loop(n){raf=0;if(!vis||document.hidden||R.matches)return;
/* hoechstens 30 Bilder je Sekunde: halbiert die Last am Handy */
if(lt&&n-lt<32){raf=requestAnimationFrame(loop);return}const dt=Math.min(.05,lt?(n-lt)/1e3:0);lt=n;t+=dt;draw(dt);raf=requestAnimationFrame(loop)}
function go(){if(!raf&&vis&&!document.hidden&&!R.matches&&W){lt=0;raf=requestAnimationFrame(loop)}}
new ResizeObserver(()=>{lay();if(W)draw(0);go()}).observe(S);
new IntersectionObserver(e=>{vis=e[0].isIntersecting;go()}).observe(S);document.addEventListener('visibilitychange',go);R.addEventListener('change',()=>{lay();if(W)draw(0);go()})})();
