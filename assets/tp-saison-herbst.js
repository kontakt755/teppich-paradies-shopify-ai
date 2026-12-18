/* Saison-Banner Herbst: Canvas-2D, goldener Oktobernachmittag mit Wind.
   Echte Blattformen (Ahorn, Eiche, Birke) in 4 Herbstfarben, 3 Tiefen, kippen und drehen sich im Wind;
   Windboeen-Schlieren, Baumreihe mit bunten Kronen, grosse Baeume/Kuerbisse/Pilze nur in den textfreien Luecken,
   tiefe Sonne, Vogelschwarm, Laub am Boden, warmer Dunst. Ein rAF, Pause bei verdeckter Seite/Leiste. */
(function(){
var bar=document.querySelector('.tp-tb--herbst'),host=bar&&bar.querySelector('.tp-tb__saison');if(!host)return;
var cv=document.createElement('canvas'),c=cv.getContext('2d');if(!c)return;host.appendChild(cv);
var RM=matchMedia('(prefers-reduced-motion: reduce)'),M=Math,PI2=M.PI*2,sin=M.sin,cos=M.cos;
var W=0,H=0,D=1,mob=0,t0=18,t1=42,gy=51,bg,fg,sc,glow,LS=[],P=[],Z=[],B=[],TX=[],GP=[],T=0,last=0,raf=0,vis=1,gust=0,gn=2.5,gl=0,fl={x:-99,n:4};
var COL=[['#d8401f','#8f2410'],['#ee8a22','#a4500f'],['#f2c23a','#a87a14'],['#a8642c','#5e3313']];
function off(w,h){var o=document.createElement('canvas');o.width=w;o.height=h;return o}
function R(a,b){return a+M.random()*(b-a)}
function rnd(s){return function(){s=(s*16807)%2147483647;return s/2147483647}}
/* Blatt-Sprites: 0 Ahorn, 1 Eiche, 2 Birke; je 4 Farben */
var MAP=[[0,-1],[.13,-.62],[.42,-.8],[.36,-.42],[.88,-.5],[.66,-.22],[.95,.02],[.48,.12],[.56,.4],[.14,.28],[.06,.5]];
function leafPath(g,k){var i,u,w,s=26;g.beginPath();
 if(k==0){g.moveTo(0,-s);for(i=1;i<MAP.length;i++)g.lineTo(MAP[i][0]*s,MAP[i][1]*s);for(i=MAP.length-1;i>0;i--)g.lineTo(-MAP[i][0]*s,MAP[i][1]*s)}
 else{var hw=k==1?.46:.56;var pts=[];for(i=0;i<=24;i++){u=i/24;w=hw*M.pow(sin(M.PI*u),k==1?.7:.85)*(k==2?(1-.25*u):1);
  if(k==1)w*=.62+.38*M.abs(sin(u*M.PI*4.5));else w*=1-.05*(i%2);pts.push([w*s,(-1+u*1.7)*s])}
  g.moveTo(0,-s);for(i=0;i<pts.length;i++)g.lineTo(pts[i][0],pts[i][1]);for(i=pts.length-1;i>=0;i--)g.lineTo(-pts[i][0],pts[i][1])}
 g.closePath()}
(function(){for(var k=0;k<3;k++)for(var f=0;f<4;f++){var o=off(64,64),g=o.getContext('2d');g.translate(32,30);
 leafPath(g,k);var l=g.createLinearGradient(-20,-24,20,20);l.addColorStop(0,COL[f][0]);l.addColorStop(1,COL[f][1]);g.fillStyle=l;g.fill();
 g.strokeStyle='rgba(60,25,5,.55)';g.lineWidth=1.6;g.stroke();
 g.strokeStyle='rgba(70,30,8,.6)';g.lineWidth=1.4;g.beginPath();g.moveTo(0,-20);g.lineTo(0,30);
 if(k==0){g.moveTo(0,4);g.lineTo(18,-12);g.moveTo(0,4);g.lineTo(-18,-12);g.moveTo(0,8);g.lineTo(14,6);g.moveTo(0,8);g.lineTo(-14,6)}
 else{for(var y=-14;y<10;y+=7){g.moveTo(0,y+4);g.lineTo(8,y-2);g.moveTo(0,y+4);g.lineTo(-8,y-2)}}g.stroke();LS.push(o)}})();
glow=off(64,64);(function(g){var r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(255,214,140,.9)');r.addColorStop(.4,'rgba(255,170,70,.35)');r.addColorStop(1,'rgba(255,140,40,0)');g.fillStyle=r;g.fillRect(0,0,64,64)})(glow.getContext('2d'));
/* Textflaechen messen: grosse Motive nur in den Luecken */
function measure(){var b=bar.getBoundingClientRect(),e=bar.querySelectorAll('.tp-tb__item,.tp-tb__tel'),i,r;TX=[];
 for(i=0;i<e.length;i++){r=e[i].getBoundingClientRect();if(r.width&&r.left-b.left<W)TX.push([M.max(0,r.left-b.left-8),M.min(W,r.right-b.left+8)])}
 TX.sort(function(a,b){return a[0]-b[0]});GP=[];var x=0;for(i=0;i<TX.length;i++){if(TX[i][0]-x>40)GP.push([x,TX[i][0]]);x=M.max(x,TX[i][1])}if(W-x>40)GP.push([x,W])}
function inText(x){for(var i=0;i<TX.length;i++)if(x>TX[i][0]&&x<TX[i][1])return 1;return 0}
function pumpkin(g,x,y,r){var i,l;g.fillStyle='rgba(40,15,0,.35)';g.beginPath();g.ellipse(x,y+.5,r*1.3,r*.3,0,0,PI2);g.fill();
 for(i=-2;i<=2;i++){l=g.createLinearGradient(x,y-r*1.6,x,y);l.addColorStop(0,'#f49a2c');l.addColorStop(1,'#b8560f');g.fillStyle=l;g.beginPath();g.ellipse(x+i*r*.36,y-r*.78,r*(.58-.08*M.abs(i)),r*.8,0,0,PI2);g.fill();
  g.strokeStyle='rgba(110,45,5,.7)';g.lineWidth=.6;g.stroke()}
 g.fillStyle='rgba(255,225,150,.45)';g.beginPath();g.ellipse(x-r*.35,y-r*1.15,r*.18,r*.35,-.3,0,PI2);g.fill();
 g.strokeStyle='#4d5a1e';g.lineWidth=M.max(1.2,r*.22);g.lineCap='round';g.beginPath();g.moveTo(x,y-r*1.5);g.quadraticCurveTo(x+r*.1,y-r*1.95,x+r*.4,y-r*2.05);g.stroke()}
function mushroom(g,x,y,s){g.fillStyle='#efe6d2';g.fillRect(x-s*.18,y-s*.75,s*.36,s*.75);g.fillStyle='#c8281a';g.beginPath();g.ellipse(x,y-s*.75,s*.6,s*.45,0,M.PI,0);g.fill();
 g.fillStyle='#fff6e6';[[-.3,-.92],[.12,-1.02],[.33,-.82],[-.05,-.85]].forEach(function(d){g.beginPath();g.arc(x+d[0]*s,y+d[1]*s,s*.08+.3,0,PI2);g.fill()})}
function crown(g,x,y,rr,r,k){var i,a,d,cs=['#c4361a','#e0741c','#eeb232','#9e4f1d','#d85a1a'];
 g.fillStyle='rgba(70,25,6,.8)';g.beginPath();g.ellipse(x,y+rr*.12,rr*1.05,rr*.78,0,0,PI2);g.fill();for(i=0;i<(k||14)*2;i++){a=r()*PI2;d=M.sqrt(r())*rr*.8;g.fillStyle=cs[(r()*cs.length)|0];g.globalAlpha=.9;g.beginPath();g.arc(x+cos(a)*d*1.15,y+sin(a)*d*.75-rr*.08,rr*(.16+r()*.16),0,PI2);g.fill()}
 g.globalAlpha=.35;g.fillStyle='#ffd27a';for(i=0;i<6;i++){g.beginPath();g.arc(x-rr*.3+r()*rr*.5,y-rr*.4+r()*rr*.3,rr*.15,0,PI2);g.fill()}g.globalAlpha=1}
function branch(g,x,y,a,l,w,n,r){var x2=x+cos(a)*l,y2=y+sin(a)*l;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
 if(n>0){branch(g,x2,y2,a-.35-r()*.3,l*.72,w*.65,n-1,r);branch(g,x2,y2,a+.3+r()*.3,l*.7,w*.65,n-1,r)}}
function bigTree(g,x,h,r,bare){g.strokeStyle='#3a1f0e';g.lineCap='round';var ty=gy-h*.45;g.lineWidth=h*.09;g.beginPath();g.moveTo(x,gy);g.lineTo(x,ty);g.stroke();
 if(bare){branch(g,x,ty+4,-M.PI/2-.5,h*.3,h*.05,3,r);branch(g,x,ty+2,-M.PI/2+.5,h*.3,h*.05,3,r);branch(g,x,ty,-M.PI/2,h*.28,h*.05,3,r);
  g.fillStyle='#e9a22b';for(var i=0;i<5;i++){g.beginPath();g.ellipse(x+R(-h*.3,h*.3),ty-R(0,h*.35),1.6,1,r()*3,0,PI2);g.fill()}}
 else{branch(g,x,ty,-M.PI/2-.6,h*.22,h*.04,2,r);branch(g,x,ty,-M.PI/2+.6,h*.22,h*.04,2,r);crown(g,x,gy-h*.68,h*.36,r,22)}}
function build(){
 var g,x,i,r=rnd(11),gs;
 bg=off(W*D,H*D);g=bg.getContext('2d');g.scale(D,D);
 var l=g.createLinearGradient(0,0,0,H);l.addColorStop(0,'#2a1408');l.addColorStop(.45,'#3c1e0c');l.addColorStop(.78,'#6a3512');l.addColorStop(1,'#a65a1c');g.fillStyle=l;g.fillRect(0,0,W,H);
 /* tiefe Sonne in der breitesten Luecke rechts (sonst am Rand) */
 gs=GP.filter(function(q){return q[1]>W*.5}).sort(function(a,b){return (b[1]-b[0])-(a[1]-a[0])})[0];
 var sx=mob?W-30:(gs&&gs[1]-gs[0]>110?gs[0]+(gs[1]-gs[0])*.52:W-60),sy=mob?7:gy-13,sr=mob?5.5:12;
 g.globalCompositeOperation='lighter';g.drawImage(glow,sx-(mob?30:80),sy-(mob?30:80),mob?60:160,mob?60:160);g.globalCompositeOperation='source-over';
 l=g.createRadialGradient(sx,sy,0,sx,sy,sr);l.addColorStop(0,'#fff1c4');l.addColorStop(.7,'#ffc65a');l.addColorStop(1,'#f39a2a');g.fillStyle=l;g.beginPath();g.arc(sx,sy,sr,0,PI2);g.fill();
 /* warmer Dunst am Horizont */
 l=g.createLinearGradient(0,gy-16,0,gy);l.addColorStop(0,'rgba(255,170,80,0)');l.addColorStop(1,'rgba(255,170,80,.25)');g.fillStyle=l;g.fillRect(0,gy-16,W,16);
 /* Baumreihe: bunte Kronen + kahle Aeste, klein */
 for(x=R(2,12);x<W;x+=R(mob?10:12,mob?22:28)){var h=(mob?8:11)+r()*(mob?5:7);
  if(r()<.22){g.strokeStyle='rgba(40,20,8,.9)';g.lineCap='round';branch(g,x,gy,-M.PI/2,h*.45,1.2,3,r)}
  else{g.fillStyle='#2e170a';g.fillRect(x-.6,gy-h*.5,1.2,h*.5);g.globalAlpha=.75;crown(g,x,gy-h*.62,h*.38,r,7);g.globalAlpha=1}}
 fg=off(W*D,H*D);g=fg.getContext('2d');g.scale(D,D);
 /* Boden mit Laub */
 l=g.createLinearGradient(0,gy-2,0,H);l.addColorStop(0,'#5a2c10');l.addColorStop(1,'#3a1c0a');g.fillStyle=l;g.beginPath();g.moveTo(0,H);for(x=0;x<=W+6;x+=6)g.lineTo(x,gy+1.2*sin(x*.03)+.8*sin(x*.11));g.lineTo(W,H);g.fill();
 var cs=['#d8401f','#ee8a22','#f2c23a','#a8642c','#c4361a'];for(i=0;i<W*(mob?.6:.55);i++){x=r()*W;g.fillStyle=cs[(r()*5)|0];g.globalAlpha=.4+r()*.4;g.beginPath();g.ellipse(x,gy+1.5+r()*(H-gy),1.2+r()*1.3,.7+r()*.5,r()*3,0,PI2);g.fill()}g.globalAlpha=1;
 /* grosse Motive in den Luecken */
 for(i=0;i<GP.length;i++){var a=GP[i][0],b=GP[i][1],w=b-a;
  if(!mob&&w>=70){var sg=GP[i]==gs;x=a+(sg?26:M.min(45,w*.25));bigTree(g,x,gy-2,r,0);pumpkin(g,x+(sg?22:26),gy+1,sg?6:9);if(!sg)pumpkin(g,x+44,gy+1,6);mushroom(g,x-16,gy+1,8);
   if(w>=150){bigTree(g,b-(sg?18:34),gy-6,r,1);if(!sg)pumpkin(g,b-66,gy+1,7.5);mushroom(g,b-(sg?34:12),gy+1,6.5);mushroom(g,b-(sg?28:6),gy+1.5,4.5)}}}
 /* kleine Kuerbisse/Pilze unter der Textzeile */
 for(x=mob?40:120;x<W-10;x+=mob?R(70,110):R(150,230)){if(!mob&&!inText(x))continue;r()<.6?pumpkin(g,x,gy+1.5,mob?4:5):mushroom(g,x,gy+1.5,mob?5:6)}
 sc=c.createLinearGradient(0,t0-8,0,t1+8);sc.addColorStop(0,'rgba(20,8,2,0)');sc.addColorStop(.3,'rgba(20,8,2,.5)');sc.addColorStop(.7,'rgba(20,8,2,.5)');sc.addColorStop(1,'rgba(20,8,2,0)');
}
function seed(p,edge){p.x=edge?R(-40,-8):R(0,W);p.y=R(-6,H-4)}
function init(){
 var n=mob?[18,14,9]:[42,34,22],k=0,z,i,p;
 for(z=0;z<3;z++)for(i=0;i<n[z];i++){p=P[k]||(P[k]={});k++;p.z=z;seed(p,0);p.k=M.random()<.45?0:M.random()<.5?1:2;p.f=p.k==2?(M.random()<.7?2:1):(M.random()*4)|0;
  p.s=[4,6.5,(mob?9.5:12.5)][z]*R(.85,1.2);p.v=[5,9,14][z]*R(.7,1.3);p.a=R(0,6.3);p.va=R(-3,3);p.fp=R(0,6.3);p.fv=R(2,5);p.w=R(.5,1.5);p.al=[.5,.8,1][z]}
 P.length=k;for(i=0;i<(mob?6:10);i++){p=Z[i]||(Z[i]={});p.l=0}Z.length=mob?6:10;
 for(i=0;i<(mob?5:7);i++){B[i]=B[i]||{};B[i].dx=-i*(mob?6:8)+(i%2)*3;B[i].dy=(i%2?-1:1)*(i>>1)*(mob?1.6:2.2);B[i].p=R(0,6)}B.length=mob?5:7}
function size(){
 var w=bar.clientWidth,h=bar.clientHeight;if(!w||!h||(w==W&&h==H))return;W=w;H=h;D=M.min(2,devicePixelRatio||1);mob=W<768;
 t0=mob?15:18;t1=mob?35:42;gy=H-(mob?6:9);cv.width=W*D;cv.height=H*D;measure();build();init();if(!raf)draw(0)}
function draw(dt){
 T+=dt;c.setTransform(D,0,0,D,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.drawImage(bg,0,0,W,H);
 var i,p,a,x,y,s,q,f;
 /* Windboeen: Grundwind + Stoss alle 4-7 s */
 if(T>gn){gn=T+R(4,7);gl=1.6}gl=M.max(0,gl-dt);gust=gl>0?sin(M.PI*gl/1.6):0;var wind=(mob?22:30)+(mob?55:85)*gust+6*sin(T*.4);
 /* Vogelschwarm oben */
 if(T>fl.n&&fl.x<-60){fl.x=-10;fl.y=mob?R(4,9):R(5,11)}
 if(fl.x>-60){fl.x+=(mob?26:38)*dt;c.strokeStyle='rgba(30,14,5,.85)';c.lineWidth=1.1;c.lineCap='round';c.beginPath();
  for(i=0;i<B.length;i++){x=fl.x+B[i].dx;y=fl.y+B[i].dy;a=(mob?2.2:2.8)*(.4+.6*M.abs(sin(T*7+B[i].p)));q=mob?2.6:3.4;c.moveTo(x-q,y-a);c.quadraticCurveTo(x-q*.4,y-a*.2,x,y);c.quadraticCurveTo(x+q*.4,y-a*.2,x+q,y-a)}c.stroke();
  if(fl.x-40>W){fl.x=-99;fl.n=T+R(5,9)}}
 c.fillStyle=sc;for(i=0;i<TX.length;i++){c.globalAlpha=.5;c.fillRect(TX[i][0]-22,t0-8,TX[i][1]-TX[i][0]+44,t1-t0+16);c.fillRect(TX[i][0]-8,t0-8,TX[i][1]-TX[i][0]+16,t1-t0+16)}c.globalAlpha=1;
 /* Windschlieren */
 c.lineCap='round';for(i=0;i<Z.length;i++){p=Z[i];
  if(p.l<=0&&gust>.3&&M.random()<dt*6){p.l=1;p.x=R(-60,W*.8);p.y=M.random()<.5?R(3,t0-4):R(t1+2,H-6);p.len=R(40,110)*(mob?.6:1);p.v=R(160,240)}
  if(p.l>0){p.l-=dt*.9;p.x+=p.v*dt;a=sin(M.PI*p.l)*.32*(inText(p.x)?.4:1);c.strokeStyle='rgba(255,226,170,'+a.toFixed(3)+')';c.lineWidth=1;
   c.beginPath();c.moveTo(p.x,p.y);c.bezierCurveTo(p.x+p.len*.3,p.y-3,p.x+p.len*.6,p.y+3,p.x+p.len,p.y-1);c.stroke()}}
 /* Blaetter in 3 Tiefen; vor Tiefe 2 der Vordergrund */
 for(i=0;i<P.length;i++){p=P[i];if(p.z==2&&P[i-1].z<2){c.setTransform(D,0,0,D,0,0);c.globalAlpha=1;c.drawImage(fg,0,0,W,H)}
  p.x+=(wind*(.55+.3*p.z)*p.w+sin(T*1.3+p.fp)*8)*dt;p.y+=(p.v*(1-.5*gust)+sin(T*p.fv*.5+p.fp)*10-gust*6)*dt;
  p.a+=(p.va+gust*4*(p.va<0?-1:1))*dt;
  if(p.x>W+14){p.x=R(-30,-10);p.y=R(-6,H-6)}if(p.y>gy+4){p.y=R(-12,-4);p.x=R(-20,W)}else if(p.y<-14)p.y=H*.5;
  f=cos(T*p.fv+p.fp);s=p.s;
  a=p.al*((p.y>t0-4&&p.y<t1+3&&inText(p.x))?(p.z==2?.28:.4):1);c.globalAlpha=a;
  q=(.25+.75*M.abs(f))*(f<0?-1:1);x=cos(p.a);y=sin(p.a);
  c.setTransform(D*x*q,D*y*q,-D*y,D*x,D*p.x,D*p.y);c.drawImage(LS[p.k*4+p.f],-s,-s,s*2,s*2)}
 c.setTransform(D,0,0,D,0,0);c.globalAlpha=1}
function loop(n){raf=requestAnimationFrame(loop);var dt=last?M.min(.05,(n-last)/1e3):0;last=n;draw(dt)}
function run(){var on=vis&&!document.hidden&&!RM.matches;if(on&&!raf){last=0;raf=requestAnimationFrame(loop)}else if(!on&&raf){cancelAnimationFrame(raf);raf=0}}
if(window.ResizeObserver)new ResizeObserver(size).observe(bar);else addEventListener('resize',size);
if(window.IntersectionObserver)new IntersectionObserver(function(e){vis=e[e.length-1].isIntersecting;run()}).observe(bar);
document.addEventListener('visibilitychange',run);RM.addEventListener&&RM.addEventListener('change',function(){run();if(!raf)draw(0)});
size();run();
})();
