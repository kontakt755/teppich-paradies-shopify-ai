/* Saison-Banner Winter: Canvas-2D. Grosse Flocken und Eiskristalle, Polarlicht-Schleier, Mond, Sterne,
   Raureif am Rand, Schneehuegel mit verschneiten Tannen (bis 22 px) und Schneemann - grosse Motive nur neben dem Text */
(function(){
var bar=document.querySelector('.tp-tb--winter'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI2=M.PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,bg,fg,spr,kri,P=[],S=[],G=[],T=0,last=0,raf=0,vis=1,sh={l:0,n:3},sc,TX=[];
var st=window.__tpWi={n:0,ms:0};
var AU=[[95,240,180,8,3.5,.010,.35,0],[70,210,230,11,3,.015,-.28,2],[170,120,240,5,2.5,.007,.22,4]];
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
/* weicher Flocken-Sprite */
spr=off(32,32);(function(g){var r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.4,'rgba(245,250,255,.85)');r.addColorStop(1,'rgba(220,235,255,0)');g.fillStyle=r;g.fillRect(0,0,32,32)})(spr.getContext('2d'));
/* Eiskristall-Sprite: sechs Arme mit Seitenaesten */
kri=off(64,64);(function(g){g.translate(32,32);g.strokeStyle='#f4faff';g.lineCap='round';g.shadowColor='rgba(190,230,255,.9)';g.shadowBlur=4;
 for(var i=0;i<6;i++){g.save();g.rotate(i*M.PI/3);g.lineWidth=3;g.beginPath();g.moveTo(0,0);g.lineTo(0,-27);g.stroke();g.lineWidth=2.4;
  [[-11,7],[-19,5]].forEach(function(q){g.beginPath();g.moveTo(-q[1],q[0]-q[1]);g.lineTo(0,q[0]);g.lineTo(q[1],q[0]-q[1]);g.stroke()});g.restore()}
 g.fillStyle='#fff';g.beginPath();g.arc(0,0,3.5,0,PI2);g.fill()})(kri.getContext('2d'));
var TB=0;function textZones(){TX=[];TB=0;var b=bar.getBoundingClientRect();bar.querySelectorAll('.tp-tb__item,.tp-tb__tel').forEach(function(e){var q=e.getBoundingClientRect();if(q.width){TX.push([q.left-b.left-10,q.right-b.left+10]);TB=M.max(TB,q.bottom-b.top)}})}
function frei(x,w){if(x-w<2||x+w>W-2)return false;for(var i=0;i<TX.length;i++)if(x+w>TX[i][0]&&x-w<TX[i][1])return false;return true}
function gy(x,hb){return hb+2.5*sin(x*.009+1)+1.25*sin(x*.0207+2)}
function tanne(g,x,b,h){var w=h*.82,i,ty,tw,y2;g.fillStyle='#3a2618';g.fillRect(x-h*.05,b-h*.12,h*.1,h*.14);
 for(i=0;i<3;i++){ty=b-h+i*h*.27;tw=w*(.5+i*.25);y2=ty+h*.42;
  g.fillStyle=['#14402f','#0f3526','#0b2b1f'][i];g.beginPath();g.moveTo(x,ty);g.lineTo(x+tw/2,y2);g.lineTo(x-tw/2,y2);g.fill();
  /* Schneelast: Kappe oben plus Wulst an der Kante */
  g.fillStyle='#f2f8ff';g.beginPath();g.moveTo(x,ty-.3);var k=.48,cx=tw/2*k,cy=ty+h*.42*k;g.lineTo(x+cx,cy);
  g.quadraticCurveTo(x+cx*.5,cy-h*.03,x+cx*.2,cy+h*.04);g.quadraticCurveTo(x,cy-h*.04,x-cx*.3,cy+h*.035);g.quadraticCurveTo(x-cx*.7,cy+h*.01,x-cx,cy);g.closePath();g.fill();
  g.strokeStyle='rgba(242,248,255,.95)';g.lineWidth=M.max(1,h*.06);g.lineCap='round';g.beginPath();g.moveTo(x-tw/2+.6,y2-.5);g.quadraticCurveTo(x,y2+.6,x+tw/2-.6,y2-.5);g.stroke()}}
function schneemann(g,x,b,s){var r1=5*s,r2=3.7*s,r3=2.7*s,y1=b-r1+1,y2=y1-r1-r2+1.4*s,y3=y2-r2-r3+1*s;
 g.lineCap='round';g.strokeStyle='#5a3a22';g.lineWidth=.9*s;g.beginPath();g.moveTo(x-r2*.8,y2);g.lineTo(x-r2*2,y2-3*s);g.moveTo(x-r2*1.6,y2-2.2*s);g.lineTo(x-r2*1.8,y2-3.8*s);g.moveTo(x+r2*.8,y2);g.lineTo(x+r2*2,y2-2.4*s);g.stroke();
 [[y1,r1],[y2,r2],[y3,r3]].forEach(function(q){var l=g.createRadialGradient(x-q[1]*.35,q[0]-q[1]*.4,q[1]*.1,x,q[0],q[1]);l.addColorStop(0,'#ffffff');l.addColorStop(1,'#bcd0e6');g.fillStyle=l;g.beginPath();g.arc(x,q[0],q[1],0,PI2);g.fill()});
 g.fillStyle='#c23b22';g.fillRect(x-r3*1.05,y3+r3*.55,r3*2.1,1.3*s);g.fillRect(x+r3*.3,y3+r3*.55,1.2*s,3*s);
 g.fillStyle='#14171c';g.fillRect(x-r3*1.15,y3-r3*.75,r3*2.3,.9*s);g.fillRect(x-r3*.75,y3-r3*.75-3.2*s,r3*1.5,3.3*s);
 g.beginPath();g.arc(x-r3*.38,y3-r3*.15,.45*s,0,PI2);g.arc(x+r3*.38,y3-r3*.15,.45*s,0,PI2);g.fill();
 g.beginPath();g.arc(x,y2-r2*.3,.45*s,0,PI2);g.arc(x,y2+r2*.25,.45*s,0,PI2);g.fill();
 g.fillStyle='#e8731f';g.beginPath();g.moveTo(x,y3+r3*.05);g.lineTo(x+3.4*s,y3+r3*.25);g.lineTo(x,y3+r3*.42);g.fill()}
function raureif(g,r){/* Eisnadeln am oberen Rand und dichter in den Ecken */
 g.strokeStyle='rgba(225,242,255,.55)';g.lineCap='round';
 function ast(x,y,a,l,d){if(d>3||l<1)return;var x2=x+cos(a)*l,y2=y+sin(a)*l;g.lineWidth=M.max(.4,1.1-d*.25);g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
  ast(x2,y2,a+1.05,l*.45,d+1);ast(x2,y2,a-1.05,l*.45,d+1);if(d<1)ast(x2,y2,a+(r()-.5)*.3,l*.7,d+1)}
 for(var x=2;x<W;x+=R(7,16)){var ek=M.min(x,W-x)<(mob?40:110),l=ek?R(4,8)*(1-M.min(x,W-x)/(mob?60:160)):R(1.5,3);ast(x,0,M.PI/2+(r()-.5)*.9,l,ek?0:2)}
 [[0,1],[W,-1]].forEach(function(q){for(var y=4;y<H*.8;y+=R(5,9))ast(q[0],y,(q[1]>0?0:M.PI)+(r()-.5)*.8,R(3,6.5)*(1-y/H),0)});
 var l=g.createLinearGradient(0,0,0,7);l.addColorStop(0,'rgba(220,240,255,.28)');l.addColorStop(1,'rgba(220,240,255,0)');g.fillStyle=l;g.fillRect(0,0,W,7)}
function build(){
 textZones();
 bg=off(W*D,H*D);var g=bg.getContext('2d'),x,y,i,r=rnd(11);g.scale(D,D);
 var l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#050d1c');l.addColorStop(.5,'#0b1a31');l.addColorStop(.75,'#16304f');l.addColorStop(1,'#3a628c');g.fillStyle=l;g.fillRect(0,0,W,H);
 /* Mond in freier Zone */
 var mx=mob?W-22:W*.9;for(i=0;i<40&&!frei(mx,14);i++)mx-=15;y=12;
 l=g.createRadialGradient(mx,y,3,mx,y,30);l.addColorStop(0,'rgba(243,234,210,.45)');l.addColorStop(1,'rgba(243,234,210,0)');g.fillStyle=l;g.fillRect(mx-30,0,60,44);
 g.fillStyle='#f6eed8';g.beginPath();g.arc(mx,y,7.5,0,PI2);g.fill();g.fillStyle='rgba(11,26,49,.9)';g.beginPath();g.arc(mx+3.6,y-2,6.4,0,PI2);g.fill();
 raureif(g,r);
 /* Vordergrund: Huegel, Tannen, Schneemann */
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);var hb=H-8;r=rnd(7);
 function hill(b,a,k,ph,c1,c2){g.beginPath();g.moveTo(0,H);for(x=0;x<=W+8;x+=8)g.lineTo(x,b+a*sin(x*k+ph)+a*.5*sin(x*k*2.3+ph*2));g.lineTo(W,H);var q=g.createLinearGradient(0,b-a,0,H);q.addColorStop(0,c1);q.addColorStop(1,c2);g.fillStyle=q;g.fill()}
 hill(hb,2.5,.009,1,'#8fb0d4','#4a6c92');
 var hmax=mob?18:22,small=M.max(4,hb+2-(TB||t1)-1),sm=[];
 /* Schneemann: erste freie Stelle von links bzw. rechts */
 var sx=-1,ss=mob?.8:1.3;for(x=W*(mob?.75:.06);x<W-10;x+=6)if(frei(x,12*ss)){sx=x;break}
 if(sx<0)for(x=W-14;x>10;x-=6)if(frei(x,12*ss)){sx=x;break}
 for(x=R(3,12);x<W;){var x0=x,b=gy(x,hb)+2,big=frei(x,hmax*.45),h;x+=big?(r()<.45?R(8,12):R(16,30)):(r()<.4?R(7,11):R(20,60));
  if(sx>0&&M.abs(x0-sx)<14*ss)continue;
  h=big?hmax*(.6+r()*.4):small*(.75+r()*.25);if(h<(mob?5:9))continue;tanne(g,x0,b,h)}
 hill(H-4,1.8,.013,3,'#f0f7ff','#b4cbe3');
 if(sx>0)schneemann(g,sx,gy(sx,H-4)+1,ss);
 G.length=0;for(i=0;i<(mob?8:22);i++){x=R(0,W);G.push({x:x,y:H-R(1,3.5),p:R(0,6.3),s:R(1.2,3)})}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(4,10,22,0)');sc.addColorStop(.3,'rgba(4,10,22,.5)');sc.addColorStop(.7,'rgba(4,10,22,.5)');sc.addColorStop(1,'rgba(4,10,22,0)');
}
function init(){
 /* Partikel: 3 Schneetiefen + Eiskristalle; Desktop 140, Handy 60 (inkl. Sterne/Glitzer nicht mitgezaehlt) */
 var n=mob?[18,16,10,4]:[44,38,24,10],k=0,z,i,p,ns=mob?12:28;
 for(z=0;z<4;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;p.x=R(0,W);p.y=R(-6,H);
  p.r=[1.1,1.8,2.9,0][z]+R(0,.8);p.v=[8,14,24,11][z]*R(.8,1.25);p.f=R(.6,1.6);p.p=R(0,6.3);p.a=[.55,.8,1,.95][z];
  if(z==3){p.r=R(mob?4.5:5.5,mob?6.5:8);p.w=R(-.8,.8)}}
 P.length=k;for(i=0;i<ns;i++){p=S[i]||(S[i]={});p.x=R(0,W);p.y=R(1.5,mob?12:15);p.r=R(.5,1.2);p.p=R(0,6.3);p.s=R(.8,2.6)}S.length=ns;
}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=W<768;
 t0=mob?15:18;t1=mob?35:42;cv.width=W*D;cv.height=H*D;build();init();if(!raf)draw(0)}
function imText(x,y,r){if(y+r<t0-2||y-r>t1+2)return false;for(var i=0;i<TX.length;i++)if(x+r>TX[i][0]&&x-r<TX[i][1])return true;return false}
function draw(dt){
 var s0=performance.now();T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,j,p,a,x,y,g;c.globalCompositeOperation='lighter';c.lineCap='round';c.lineJoin='round';
 /* Polarlicht: heller, breiter Schleier mit Vorhangfalten */
 for(i=0;i<3;i++){var A=AU[i];c.beginPath();for(x=-20;x<=W+20;x+=mob?12:20){y=A[3]+A[4]*sin(x*A[5]+T*A[6]+A[7])+2*sin(x*A[5]*2.7-T*.21+i);x<-19?c.moveTo(x,y):c.lineTo(x,y)}
  g=c.createLinearGradient(0,0,W,0);for(j=0;j<7;j++){a=.5+.5*sin(T*.35+j*1.7+i*2.1+A[7]);g.addColorStop(j/6,'rgba('+A[0]+','+A[1]+','+A[2]+','+(.15+a*a*.85).toFixed(3)+')')}
  c.strokeStyle=g;c.globalAlpha=.14;c.lineWidth=28;c.stroke();c.globalAlpha=.22;c.lineWidth=14;c.stroke();c.globalAlpha=.42;c.lineWidth=5;c.stroke();c.globalAlpha=.6;c.lineWidth=1.6;c.stroke()}
 for(i=0;i<S.length;i++){p=S[i];a=.5+.5*sin(T*p.s+p.p);c.globalAlpha=.25+.75*a*a*a;
  if(p.r>1){x=p.r*5;c.drawImage(spr,p.x-x/2,p.y-x/2,x,x)}else{c.fillStyle='#dbe8ff';c.fillRect(p.x,p.y,p.r,p.r)}}
 if(T>sh.n){sh.n=T+R(6,11);sh.l=1;sh.x=R(W*.1,W*.7);sh.y=R(1.5,4);sh.vx=R(240,320)*(mob?.6:1);sh.vy=R(8,12)}
 if(sh.l>0){sh.l-=dt/.9;sh.x+=sh.vx*dt;sh.y+=sh.vy*dt;a=M.min(1,sh.l*2.5);x=sh.vx*.14;y=sh.vy*.14;
  g=c.createLinearGradient(sh.x,sh.y,sh.x-x,sh.y-y);g.addColorStop(0,'rgba(255,255,255,'+a+')');g.addColorStop(1,'rgba(180,220,255,0)');
  c.globalAlpha=1;c.strokeStyle=g;c.lineWidth=1.2;c.beginPath();c.moveTo(sh.x,sh.y);c.lineTo(sh.x-x,sh.y-y);c.stroke();c.globalAlpha=a;c.drawImage(spr,sh.x-3,sh.y-3,6,6)}
 c.globalCompositeOperation='source-over';c.globalAlpha=1;c.fillStyle=sc;c.fillRect(0,t0-8,W,t1-t0+16);
 var wd=7*sin(T*.23)+5*sin(T*.071+1),fgd=0;
 for(i=0;i<P.length;i++){p=P[i];if(!fgd&&p.z>=2){fgd=1;c.globalAlpha=1;c.drawImage(fg,0,0,W,H);
   for(j=0;j<G.length;j++){var q=G[j];a=.5+.5*sin(T*q.s+q.p);a=a*a*a*a;if(a>.05){c.globalAlpha=a;x=4+a*4;c.drawImage(spr,q.x-x/2,q.y-x/2,x,x)}}}
  p.y+=p.v*dt;p.x+=(wd*(.5+.4*p.z)+sin(T*p.f+p.p)*(3+3*p.z))*dt;
  if(p.y>H+p.r+2){p.y=-p.r-2;p.x=R(0,W)}if(p.x>W+8)p.x-=W+16;else if(p.x<-8)p.x+=W+16;
  a=p.a*(imText(p.x,p.y,p.r)?(p.z==3?.22:.3):1);c.globalAlpha=a;
  if(p.z==3){x=p.r*2;var ro=T*p.w+p.p,co=cos(ro)*D,si=sin(ro)*D;c.setTransform(co,si,-si,co,p.x*D,p.y*D);c.drawImage(kri,-x/2,-x/2,x,x);c.setTransform(D,0,0,D,0,0)}
  else{x=p.r*2.6;c.drawImage(spr,p.x-x/2,p.y-x/2,x,x)}}
 c.globalAlpha=1;st.n++;st.ms+=performance.now()-s0}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(function(){W=0;size()}).observe(bar);else addEventListener('resize',function(){W=0;size()});
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){W=0;size()});
size();run();
})();
