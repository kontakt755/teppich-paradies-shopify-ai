/* Saison-Banner Valentin: Canvas-2D, Herzgirlande mit pendelnden Herzen, aufsteigende Herzen in 3 Tiefen,
   Bokeh, Funkeln, Rosenstrauss und grosses Herz mit Pfeil in den freien Seiten, Amor-Pfeil quer */
(function(){
var bar=document.querySelector('.tp-tb--valentin'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI=M.PI,PI2=PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,L=0,Rr=0,bg,fg,HS=[],spr,ros,P=[],B=[],S=[],G=[],pins=[],T=0,last=0,raf=0,vis=1,ar={l:0,n:2.5},sc,bh=null;
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
function hp(g,x,y,s){/* Herz, Breite s, Mitte x, oben y */g.beginPath();g.moveTo(x,y+s*.28);g.bezierCurveTo(x,y,x-s*.5,y,x-s*.5,y+s*.3);g.bezierCurveTo(x-s*.5,y+s*.58,x-s*.1,y+s*.72,x,y+s*.92);g.bezierCurveTo(x+s*.1,y+s*.72,x+s*.5,y+s*.58,x+s*.5,y+s*.3);g.bezierCurveTo(x+s*.5,y,x,y,x,y+s*.28);g.closePath()}
/* Herz-Sprites: rot, rose, hellrosa, gold */
[['#ff4d6d','#b3123a'],['#ff8fab','#d6336c'],['#ffd1dc','#f48fb1'],['#ffe08a','#d99a1f']].forEach(function(k){var o=off(64,64),g=o.getContext('2d'),r=g.createRadialGradient(24,20,2,32,32,34);r.addColorStop(0,k[0]);r.addColorStop(1,k[1]);hp(g,32,4,58);g.fillStyle=r;g.fill();
 g.fillStyle='rgba(255,255,255,.55)';g.beginPath();g.ellipse(19,17,6,3.5,-.6,0,PI2);g.fill();HS.push(o)});
spr=off(32,32);(function(g){var r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'rgba(255,240,245,1)');r.addColorStop(.35,'rgba(255,190,210,.75)');r.addColorStop(1,'rgba(255,150,190,0)');g.fillStyle=r;g.fillRect(0,0,32,32)})(spr.getContext('2d'));
/* Rose von oben: Bluetenkopf mit gewundenen Blaettern */
ros=off(64,64);(function(g){var r=g.createRadialGradient(30,28,2,32,32,30);r.addColorStop(0,'#ff3b5c');r.addColorStop(.6,'#c3112f');r.addColorStop(1,'#7a0820');
 for(var k=0;k<5;k++){var a=k*PI2/5+.3;g.fillStyle=r;g.beginPath();g.ellipse(32+cos(a)*13,32+sin(a)*13,15,12,a,0,PI2);g.fill()}
 g.fillStyle=r;g.beginPath();g.arc(32,32,19,0,PI2);g.fill();g.lineCap='round';
 for(k=0;k<7;k++){var rr=17-k*2.3,s=k*1.7;g.strokeStyle='rgba(80,0,18,.85)';g.lineWidth=2.2;g.beginPath();g.arc(32+k*.3,32-k*.2,rr,s,s+PI*1.25);g.stroke();
  g.strokeStyle='rgba(255,140,160,.55)';g.lineWidth=1;g.beginPath();g.arc(32+k*.3,31-k*.2,rr-1.2,s+.2,s+PI*.8);g.stroke()}})(ros.getContext('2d'));
function leaf(g,x,y,l,a){g.save();g.translate(x,y);g.rotate(a);var q=g.createLinearGradient(0,0,l,0);q.addColorStop(0,'#1f6b3a');q.addColorStop(1,'#3f9a55');g.fillStyle=q;g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(l*.5,-l*.42,l,0);g.quadraticCurveTo(l*.5,l*.42,0,0);g.fill();g.strokeStyle='rgba(10,50,25,.7)';g.lineWidth=.7;g.beginPath();g.moveTo(1,0);g.lineTo(l*.85,0);g.stroke();g.restore()}
function rose(g,x,y,s){g.drawImage(ros,x-s/2,y-s/2,s,s)}
function zones(){var b=bar.getBoundingClientRect(),l=1e9,r=-1e9;[].forEach.call(bar.querySelectorAll('.tp-tb__item,.tp-tb__tel'),function(e){var q=e.getBoundingClientRect();if(q.width&&q.right-b.left<W+1){l=M.min(l,q.left-b.left);r=M.max(r,q.right-b.left)}});L=l>W?0:l;Rr=r<0?W:M.min(W,r)}
function build(){
 bg=off(W*D,H*D);var g=bg.getContext('2d'),x,y,i,l;g.scale(D,D);
 l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#2a0a17');l.addColorStop(.55,'#4a1025');l.addColorStop(1,'#7a1d3c');g.fillStyle=l;g.fillRect(0,0,W,H);
 [[.5,1.15,.55,'rgba(255,90,130,.35)'],[.08,.5,.25,'rgba(255,120,150,.28)'],[.92,.5,.25,'rgba(255,120,150,.28)']].forEach(function(q){var cx=W*q[0],cy=H*q[1],rr=M.max(W*q[2],60);l=g.createRadialGradient(cx,cy,0,cx,cy,rr);l.addColorStop(0,q[3]);l.addColorStop(1,'rgba(255,90,130,0)');g.fillStyle=l;g.fillRect(0,0,W,H)});
 /* Herzmuster als feine Tapete im Hintergrund */
 var r=rnd(11);g.globalAlpha=.07;for(i=0;i<(mob?14:40);i++){x=r()*W;y=r()*H;var s=6+r()*8;g.save();g.translate(x,y);g.rotate((r()-.5)*.8);hp(g,0,-s/2,s);g.fillStyle='#ffc2d4';g.fill();g.restore()}g.globalAlpha=1;
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);
 var lz=L-10,rz=W-Rr-10;bh=null;
 if(!mob&&lz>70){/* Rosenstrauss links */var cx=M.min(lz*.5,90),by=H;
  leaf(g,cx-30,by-9,22,PI+.35);leaf(g,cx+30,by-10,22,-.4);leaf(g,cx-12,by-24,18,-2.3);leaf(g,cx+14,by-25,17,-.9);leaf(g,cx-38,by-22,16,-2.7);leaf(g,cx+40,by-24,16,-.3);
  rose(g,cx-22,by-14,30);rose(g,cx+22,by-15,30);rose(g,cx,by-30,34);rose(g,cx-40,by-32,22);rose(g,cx+42,by-34,22);
  g.globalAlpha=.9;for(i=0;i<3;i++){hp(g,cx-60+i*58,by-50+(i%2)*4,7);g.fillStyle='#ffd1dc';g.fill()}g.globalAlpha=1}
 if(!mob&&rz>70){bh={x:W-M.min(rz*.5,90),y:H*.5,s:M.min(44,rz*.5)};if(rz>130){leaf(g,bh.x-58,H-6,16,PI+.4);leaf(g,bh.x-36,H-8,15,-.5);rose(g,bh.x-48,H-9,22);rose(g,bh.x-30,H-3,15)}}
 if(mob){/* Handy: kleine Rosen in den unteren Ecken unter der Textzeile */
  leaf(g,4,H-5,15,-.4);leaf(g,W-4,H-5,15,PI+.4);leaf(g,40,H-3,12,-.2);leaf(g,W-40,H-3,12,PI+.2);rose(g,14,H-5,19);rose(g,W-14,H-5,19);rose(g,31,H-2,14);rose(g,W-31,H-2,14)}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(30,4,14,0)');sc.addColorStop(.3,'rgba(30,4,14,.45)');sc.addColorStop(.7,'rgba(30,4,14,.45)');sc.addColorStop(1,'rgba(30,4,14,0)');
}
function init(){
 var n=mob?[10,8,6]:[26,20,12],k=0,z,i,p,nb=mob?6:14,ns=mob?10:22,gap=mob?120:200,sz;
 for(z=0;z<3;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;p.x=R(0,W);p.y=R(0,H+10);p.s=[4,6.5,mob?8:10][z]*R(.85,1.2);p.v=[6,11,17][z]*R(.8,1.25);p.f=R(.6,1.4);p.p=R(0,6.3);p.a=[.45,.75,1][z];p.c=z==0?2:(M.random()<.6?0:1)}
 P.length=k;
 for(i=0;i<nb;i++){p=B[i]||(B[i]={});p.x=R(0,W);p.y=R(0,H);p.r=R(5,mob?11:17);p.vx=R(-4,4);p.p=R(0,6.3);p.a=R(.1,.22)}B.length=nb;
 for(i=0;i<ns;i++){p=S[i]||(S[i]={});p.x=R(0,W);p.y=M.random()<.5?R(2,t0-2):R(t1+2,H-2);p.r=R(2,mob?3.5:4.5);p.p=R(0,6.3);p.s=R(1,3)}S.length=ns;
 /* Girlande: Aufhaengepunkte, je Bogen pendelnde Herzen */
 pins.length=0;var nP=M.max(2,M.round(W/gap)+1);for(i=0;i<nP;i++)pins.push(i*W/(nP-1));
 k=0;for(i=0;i<nP-1;i++){var cnt=mob?2:3;for(z=0;z<cnt;z++){p=G[k]||(G[k]={});k++;p.i=i;p.u=(z+1)/(cnt+1);p.c=(i+z)%3==2?3:(z%2);var xm=pins[i]+(pins[i+1]-pins[i])*p.u,side=!mob&&(xm<L-8||xm>Rr+8),hide=bh&&M.abs(xm-bh.x)<bh.s*1.2;
  sz=mob?9.5:(side?15:10);p.hid=hide;p.s=sz*R(.92,1.08);p.th=mob?2:(side?4:3);p.f=R(1.2,1.8);p.p=R(0,6.3)}}G.length=k;
}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=W<768;
 t0=mob?15:18;t1=mob?35:42;cv.width=W*D;cv.height=H*D;zones();build();init();if(!raf)draw(0)}
function band(y){return y>t0-2&&y<t1+2?.28:1}
function sag(i,u,wv){var a=pins[i],b=pins[i+1];return [a+(b-a)*u,1.5+(mob?4:6)*4*u*(1-u)+wv*4*u*(1-u)]}
function heart(x,y,s,c2,rot){if(rot){c.save();c.translate(x,y);c.rotate(rot);c.drawImage(HS[c2],-s/2,-s/2,s,s);c.restore()}else c.drawImage(HS[c2],x-s/2,y-s/2,s,s)}
function arrow(x,y,len,ang,a){c.save();c.translate(x,y);c.rotate(ang);c.globalAlpha=a;c.lineCap='round';
 c.strokeStyle='#f6e2b8';c.lineWidth=mob?1.4:1.8;c.beginPath();c.moveTo(-len,0);c.lineTo(-2,0);c.stroke();
 c.fillStyle="#ffd27a";c.beginPath();c.moveTo(4,0);c.lineTo(-4,-3.4);c.lineTo(-2.5,0);c.lineTo(-4,3.4);c.closePath();c.fill();
 c.fillStyle='#ff8fab';for(var k=0;k<3;k++){var fx=-len+k*3;c.beginPath();c.moveTo(fx+4,0);c.lineTo(fx,-4);c.lineTo(fx-2,-4);c.lineTo(fx+1.5,0);c.lineTo(fx-2,4);c.lineTo(fx,4);c.closePath();c.fill()}
 c.restore()}
function draw(dt){
 T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,p,a,x,y,s,q;
 /* Bokeh */
 c.globalCompositeOperation='lighter';
 for(i=0;i<B.length;i++){p=B[i];p.x+=p.vx*dt;if(p.x>W+20)p.x=-20;else if(p.x<-20)p.x=W+20;a=p.a*(.6+.4*sin(T*.7+p.p));c.globalAlpha=a*band(p.y);s=p.r*2;c.drawImage(spr,p.x-s/2,p.y-s/2,s,s)}
 /* Funkeln: Vierstrahl-Sterne */
 c.fillStyle='#fff3f7';
 for(i=0;i<S.length;i++){p=S[i];a=.5+.5*sin(T*p.s+p.p);a=a*a*a;if(a<.05)continue;c.globalAlpha=a;s=p.r*(.6+.4*a);
  c.beginPath();c.moveTo(p.x,p.y-s);c.quadraticCurveTo(p.x,p.y,p.x+s,p.y);c.quadraticCurveTo(p.x,p.y,p.x,p.y+s);c.quadraticCurveTo(p.x,p.y,p.x-s,p.y);c.quadraticCurveTo(p.x,p.y,p.x,p.y-s);c.fill()}
 c.globalCompositeOperation='source-over';
 /* hintere Herzen */
 var wd=4*sin(T*.3);
 for(i=0;i<P.length;i++){p=P[i];if(p.z==2)break;step(p,dt,wd);c.globalAlpha=p.a*band(p.y);heart(p.x,p.y,p.s,p.c,.3*sin(T*p.f+p.p))}
 c.globalAlpha=1;c.fillStyle=sc;c.fillRect(0,t0-8,W,t1-t0+16);
 c.drawImage(fg,0,0,W,H);
 /* grosses Herz mit Pfeil rechts, schlaegt */
 if(bh){var bt=(T*1.1)%1,beat=1+.09*M.max(0,sin(bt*PI2*2))*(bt<.5?1:0);s=bh.s*beat;
  q=c.createRadialGradient(bh.x,bh.y,0,bh.x,bh.y,s*1.1);q.addColorStop(0,'rgba(255,110,150,.45)');q.addColorStop(1,'rgba(255,110,150,0)');c.fillStyle=q;c.fillRect(bh.x-s*1.1,bh.y-s*1.1,s*2.2,s*2.2);
  var ax=cos(PI+.25),ay=sin(PI+.25),tx=bh.x+ax*s*.95,ty=bh.y+s*.3+ay*s*.95;
  arrow(tx,ty,s*1.7,PI+.25,1);heart(bh.x,bh.y+s*.05,s,0,0);
  c.save();c.translate(tx,ty);c.rotate(PI+.25);c.strokeStyle='#f6e2b8';c.lineWidth=1.8;c.lineCap='round';c.beginPath();c.moveTo(-2,0);c.lineTo(-s*.42,0);c.stroke();c.fillStyle='#ffd27a';c.beginPath();c.moveTo(5,0);c.lineTo(-5,-4.5);c.lineTo(-3,0);c.lineTo(-5,4.5);c.closePath();c.fill();c.restore()}
 /* Girlande */
 var wv=.8*sin(T*.9);c.globalAlpha=1;c.strokeStyle='rgba(255,215,140,.85)';c.lineWidth=1;c.beginPath();
 for(i=0;i<pins.length-1;i++){q=sag(i,.5,wv);c.moveTo(pins[i],1.5);c.quadraticCurveTo(q[0],2*q[1]-1.5,pins[i+1],1.5)}c.stroke();
 c.fillStyle='#ffd27a';for(i=0;i<pins.length;i++){c.beginPath();c.arc(pins[i],1.8,1.6,0,PI2);c.fill()}
 for(i=0;i<G.length;i++){p=G[i];if(p.hid)continue;q=sag(p.i,p.u,wv);a=.28*sin(T*p.f+p.p);c.save();c.translate(q[0],q[1]);c.rotate(a);
  c.strokeStyle='rgba(255,215,140,.8)';c.lineWidth=.8;c.beginPath();c.moveTo(0,0);c.lineTo(0,p.th);c.stroke();c.drawImage(HS[p.c],-p.s/2,p.th-1,p.s,p.s);c.restore()}
 /* vordere Herzen */
 for(i=0;i<P.length;i++){p=P[i];if(p.z<2)continue;step(p,dt,wd);c.globalAlpha=p.a*band(p.y);heart(p.x,p.y,p.s,p.c,.3*sin(T*p.f+p.p))}
 /* Amor-Pfeil quer unter der Textzeile */
 if(T>ar.n){ar.n=T+R(5,8);ar.l=1;ar.d=M.random()<.5?1:-1;ar.x=ar.d>0?-40:W+40;ar.y=mob?H-6:H-8;ar.v=(mob?230:420)*ar.d}
 if(ar.l>0){ar.x+=ar.v*dt;y=ar.y+1.5*sin(ar.x*.02);if(ar.x>W+60||ar.x<-60)ar.l=0;
  c.globalCompositeOperation='lighter';for(i=1;i<6;i++){c.globalAlpha=.35-i*.06;c.drawImage(spr,ar.x-ar.d*i*9-3,y-3,6,6)}c.globalCompositeOperation='source-over';
  arrow(ar.x,y,mob?28:54,ar.d>0?0:PI,1)}
 c.globalAlpha=1}
function step(p,dt,wd){p.y-=p.v*dt;p.x+=(wd*(.4+.3*p.z)+sin(T*p.f+p.p)*(3+2*p.z))*dt;if(p.y<-p.s){p.y=H+p.s;p.x=R(0,W)}if(p.x>W+8)p.x-=W+16;else if(p.x<-8)p.x+=W+16}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(size).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
size();if(RM.matches){T=3;draw(0)}run();
})();
