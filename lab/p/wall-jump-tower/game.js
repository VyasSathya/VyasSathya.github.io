'use strict';
/* Screens, animation, sound, input and the loop. The simulation is sim.js; drawing of the world is draw.js. */
/* a page from before race.js existed can still be in a cache with this file new: load the page again, once */
if(typeof recNew=='undefined'||typeof PAR=='undefined'){if(!/[?&]fresh=/.test(location.search))location.replace(location.pathname+'?fresh='+Date.now()+location.search.replace(/^\?/,'&'));throw new Error('reloading')}
const Q=new URLSearchParams(location.search),PUB='https://play.thumbyard.com/wall-jump-tower/';
let SV={done:{},ch:'gecko',mute:0};try{Object.assign(SV,JSON.parse(localStorage.getItem('wjt2')||'{}'))}catch(e){}if(SV.mute&&SV.nomus===undefined)SV.nomus=1;
const save=()=>{try{localStorage.setItem('wjt2',JSON.stringify(SV))}catch(e){}};
/* Thumbyard analytics (C:/Dev/toybox/app-kit/analytics, PostHog free tier): app open, session, a level cleared (core
   action level_finished, level_result win with its tries), the whole keep climbed (run_finished), a level left from the
   pause screen (level_result quit) and where the climber fell (spot death, 60 px cells). Nothing else. In the iPhone app
   the page hands every call to the app (tya handler), which sends app_open and session_start itself. The key comes from
   analytics-config.js, written at publish time by inject.py and never in git; with no key nothing is sent. The Settings
   switch "Share anonymous usage" is on the pause screen. */
const TYA=(()=>{try{return window.ThumbyardAnalytics?ThumbyardAnalytics.web({app:'wall-jump-tower',appVersion:'0.3',actions:['level_finished','run_finished'],design:true}):null}catch(e){return null}})();
let TYON=true;const ty=(f,...a)=>{try{if(TYA&&TYON)TYA[f](...a)}catch(e){}};
try{if(TYA)TYA.isEnabled().then(v=>{TYON=v;if(v)TYA.start()},()=>{})}catch(e){}
function tyToggle(){TYON=!TYON;try{if(TYA)TYA.setEnabled(TYON).then(()=>{if(TYON&&!TYA.native)TYA.start()},()=>{})}catch(e){}}
const tyLv=()=>'level-'+G.L.id;
let CH=CHARS.includes(Q.get('c'))?Q.get('c'):CHARS.includes(SV.ch)?SV.ch:'gecko';
let scr='title',LV=0,tab=0,btns=[],hold=false,press=false,release=false,frz=0,deadT=0,winT=0,intro=0,acc=0,lastSi=0,gone=false;
/* REC = this run's taps. GH = the ghost beside the player: a friend's run from a link (VS) or the player's own best.
   WIN = the run that just ended. pend = a button that must fire on release (the share sheet needs that). */
let REC=recNew(),GH=null,VS=null,WIN=null,pend=null,copied=0;
const an={clip:'idle',t:0,fr:0,sx:1,sy:1,face:1,tilt:0,dist:0,dustT:0};

/* ---------- sound ---------- */
const AU={c:null,g:null,m:null,buf:{},loops:{},duck:0,soft:null,lv:{},ls:{},id:0},VAR={jump:3,land:3},VOL=1.3;
const FILES=['jump','jump_2','jump_3','air_jump','wall_kick','land','land_2','land_3','wall_slide','spring','crumble','pickup','gem','freeze','checkpoint','door','death','win','ui_tap','cling','best','lava_loop','music','menu'];
/* music files carry .1 s of their own end before the loop and of its start after it: [start, length] in seconds, on the beat */
const LP={music:[.1,34.905],menu:[.1,40.42]},LOOPS=['music','menu','lava_loop','wall_slide'],MUS=['music','menu'];
/* In the iPhone app the app itself plays the sounds (ios/WallJumpTower/Sound.swift) and this page only sends it the cues:
   a web view's own sound is either quiet in silent mode or stops the player's music, never neither. window.__snd lists
   the files the app holds; if one is missing (a newer page in an older app) the page plays everything itself. */
const NS=(()=>{try{const h=window.webkit.messageHandlers.snd,l=window.__snd;return h&&l&&FILES.every(f=>l.includes(f))?h:null}catch(e){return null}})();
const nat=m=>{try{NS.postMessage(m)}catch(e){}},anow=()=>NS?performance.now()/1000:AU.c.currentTime;
/* a page's own sound on an iPhone follows the ring switch unless the page says it is playback, and playback stops the phone's own music; both switches off hands it back */
function sessType(){try{if(!NS&&navigator.audioSession)navigator.audioSession.type=SV.mute&&SV.nomus?'ambient':'playback'}catch(e){}}
/* the Sound and Music switches */
function gains(){const s=SV.mute?0:VOL,m=SV.nomus?0:VOL;sessType();if(NS)nat({t:'g',s,m});else if(AU.g){AU.g.gain.value=s;AU.m.gain.value=m}}
function loopS(n,vol){const b=AU.buf[n],s=AU.c.createBufferSource(),g=AU.c.createGain(),l=LP[n]||[.03,b.duration-.06];s.buffer=b;s.loop=true;s.loopStart=l[0];s.loopEnd=l[0]+l[1];g.gain.value=vol;s.connect(g);g.connect(MUS.includes(n)?AU.m:AU.g);s.start(0,l[0]);AU.loops[n]=g}
function grab(f,ok){const x=new XMLHttpRequest();x.open('GET','sfx/'+f+'.m4a?v=4');x.responseType='arraybuffer';x.onload=()=>{if(x.response)AU.c.decodeAudioData(x.response,ok,()=>{})};x.onerror=()=>{};x.send()}
function auInit(){if(NS){if(!AU.n){AU.n=1;nat({t:'init',lp:LP,loops:LOOPS,mus:MUS});gains()}return}
 if(AU.c){if(AU.c.state!='running')AU.c.resume();return}const A=window.AudioContext||window.webkitAudioContext;if(!A)return;sessType();AU.c=new A();AU.g=AU.c.createGain();AU.m=AU.c.createGain();gains();
 /* everything goes through one limiter, so a landing on top of the music cannot clip */
 const lim=AU.c.createDynamicsCompressor();lim.threshold.value=-6;lim.knee.value=6;lim.ratio.value=12;lim.attack.value=.002;lim.release.value=.12;AU.g.connect(lim);AU.m.connect(lim);lim.connect(AU.c.destination);
 for(const f of FILES)grab(f,d=>{AU.buf[f]=d;if(LOOPS.includes(f))loopS(f,0)})}
function sfx(n,vol,rate,late){const k=VAR[n]?(i=>i?n+'_'+(i+1):n)(Math.floor(Math.random()*VAR[n])):n;
 if(NS){const id=++AU.id;nat({t:'p',n:k,v:vol===undefined?1:vol,r:rate||1,d:late||0,id});return{stop(){nat({t:'x',id})}}}
 if(!AU.c)return;const b=AU.buf[k];if(!b)return;const s=AU.c.createBufferSource(),g=AU.c.createGain();s.buffer=b;s.playbackRate.value=rate||1;g.gain.value=vol===undefined?1:vol;s.connect(g);g.connect(AU.g);s.start(late?AU.c.currentTime+late:0);return s}
/* a soft landing or a wall grab starts 30 ms late; if the jump, the kick, a checkpoint or the flag comes inside that time it is dropped, so one moment makes one sound */
function soft(n,vol,rate,keep){const s=sfx(n,vol,rate,.03);AU.soft=s&&!keep?[s,anow()+.03]:null}
function unsoft(){const q=AU.soft;AU.soft=null;if(q&&anow()<q[1])try{q[0].stop()}catch(e){}}
/* a loop's level moves a part of the way each frame; the app is told only when it has moved enough to hear */
const lvol=(n,v,k)=>{if(AU.hush)v=AU.hush[n]||0;if(NS){const c=AU.lv[n]||0;let x=c+(v-c)*(k||.15);if(Math.abs(x-v)<.003)x=v;AU.lv[n]=x;const o=AU.ls[n];if(o===undefined||Math.abs(x-o)>.004||(x==v&&o!=x)){AU.ls[n]=x;nat({t:'l',n,v:x})}return}
 const g=AU.loops[n];if(g)g.gain.value+=(v-g.gain.value)*(k||.15)};
/* music: one loop under play (and pause), another on every other screen; both step back for the win and the death */
function mus(){const pl=scr=='play'||scr=='pause',d=AU.duck>T?.35:1;lvol('music',pl?.42*d:0,.05);lvol('menu',pl?0:.65*d,.05)}

/* ---------- animation: clip from what the body is doing, squash and stretch from what just happened ---------- */
function setClip(c){if(an.clip!=c){an.clip=c;an.t=0}}
const DUST='#cbb9d6';
function dust(x,y,n,ax,ay){for(let i=0;i<n;i++)fx.push({x:x+FR(-4,4),y:y+FR(-2,1),vx:(ax||0)*FR(.3,1)+FR(-26,26),vy:(ay||0)*FR(.3,1)+FR(-14,4),life:FR(.3,.5),col:DUST,r:FR(1.6,2.8),dust:1})}
function events(){const p=S.p;for(const[k,x,y,v]of S.ev){
  if(k=='jump'){unsoft();an.clip='';setClip('jump');an.sx=.6;an.sy=1.4;dust(x,y,4,0,-30);sfx('jump',.7,FR(.95,1.06))}
  else if(k=='kick'){unsoft();an.clip='';setClip('kick');an.sx=.6;an.sy=1.4;dust(x+v*9,y-10,4,-v*70,-26);sfx('wall_kick',.8,FR(.95,1.05))}
  else if(k=='air'||k=='ring'){an.clip='';setClip('air');an.sx=.6;an.sy=1.4;const c=k=='ring'?C.accent:'#bfeeff';for(let i=0;i<8;i++){const a=i/8*6.28;fx.push({x:x+Math.cos(a)*9,y:y-4+Math.sin(a)*4,vx:Math.cos(a)*60,vy:20+Math.sin(a)*24,life:.32,col:c,r:2.2})}sfx('air_jump',.7,k=='ring'?1.3:FR(.97,1.04))}
  else if(k=='land'){const f=Math.min(1,v/1350);an.sx=1+.6*f;an.sy=1-.6*f;if(v>260){setClip('land');soft('land',.25+.7*f,FR(.94,1.05),v>=880)}if(v>=450)dust(x,y,8,0,-8);if(v>=880)cam.sh=3}
  else if(k=='turn'){setClip('turn');an.sx=.8;an.sy=1.2;dust(x-v*8,y,2,-v*40,-10)}
  else if(k=='cling'){an.clip='';setClip('cling');an.sx=.8;an.sy=1.18;dust(x,y+4,3,-v*30,10);soft('cling',.4,FR(.92,1.1))}
  else if(k=='spring'){unsoft();an.clip='';setClip('jump');an.sx=.58;an.sy=1.5;puff(x,y,10,C.accent,0,-90);sfx('spring',.8);cam.sh=2}
  else if(k=='bop'){unsoft();an.clip='';setClip('jump');an.sx=.65;an.sy=1.4;puff(x,y,10,'#b9a2ff',0,40);sfx('spring',.6,1.35);frz=.05}
  else if(k=='crumble'){dust(x,y+4,10,0,60);sfx('crumble',.7)}
  else if(k=='pickup'){puff(x,y,16,v=='freeze'?'#8fe3ff':C.accent,0,0,150);sfx(v=='freeze'?'freeze':'pickup',.8)}
  else if(k=='gem'){let n=0;for(let i=0;i<G.gems.length;i++)n+=S.gems>>i&1;puff(x,y,14,C.gem,0,0,140);sfx('gem',.8,.9+.1*n)}
  else if(k=='cp'){unsoft();puff(x-150,y-6,8,'#ff8a2a',0,-60);puff(x+150,y-6,8,'#ff8a2a',0,-60);sfx('checkpoint',.6)}
  else if(k=='dead'){ty('spot',tyLv(),'death',x/60,y/60);setClip('die');puff(x,y,26,C.warn,0,-40,190);puff(x,y,10,'#ffe36a',0,-60,120);cam.sh=7;frz=.07;deadT=.62;AU.duck=T+.9;sfx('death',.8)}
  else if(k=='win'){unsoft();winT=1.25;puff(x,y-20,30,C.accent,0,-80,200);AU.duck=T+2;sfx('win',.8);const L=G.L,o=SV.done[L.id]||{g:0,t:1e9},t=REC.n/120,pk=recPack(REC),hv=lvHash(L),d={...o,g:o.g|S.gems,t:Math.min(o.t,t),n:G.gems.length};
   WIN={n:REC.n,t,prev:o.t<1e8?o.t:0,nb:t<o.t-1e-4,pk,ch:CH};ty('coreAction','level_finished');ty('levelResult',tyLv(),'win',t,S.deaths+1);if(LV>=LEVELS.length-1)ty('coreAction','run_finished');if(!o.r||o.v!=hv||REC.n<o.rk){d.r=pk;d.rk=REC.n;d.rc=CH;d.v=hv}const first=!Object.keys(SV.done).length;SV.done[L.id]=d;save();if(first&&window.Doors)setTimeout(()=>{try{Doors.rateAfterFirstWin()}catch(e){}},1500)}}
 S.ev.length=0}
function anim(dt){const p=S.p;an.t+=dt;let k=an.clip,c=CLIPS[k]||CLIPS.run,done=c[1]&&an.t*c[1]>=c[0];
 if(S.dead)setClip('die');else if(S.win&&p.g)setClip('win');
 else if(p.g){if(k!='run'&&k!='turn'&&k!='land'||done)setClip('run')}
 else if(p.wall){if(k!='cling'&&k!='slide')setClip('cling');else if(k=='cling'&&done)setClip('slide')}
 else if(k=='jump'||k=='kick'){if(p.vy>-90)setClip('apex')}
 else if(k=='air'){if(done&&p.vy>-90)setClip(p.vy>=90?'fall':'apex')}
 else if(k=='apex'){if(p.vy>=90)setClip('fall');else if(p.vy<-260)setClip('jump')}
 else if(k=='fall'){if(p.vy<-200)setClip('jump')}
 else setClip(p.vy<0?'jump':'fall');
 k=an.clip;c=CLIPS[k];if(k=='run'){an.dist+=RUN*dt;an.fr=Math.floor(an.dist/46*c[0])%c[0];an.dustT-=dt;if(an.dustT<0){an.dustT=.267;dust(p.x-p.dir*6,p.y+10,1,-p.dir*20,-6)}}
 else if(k=='apex')an.fr=cl(Math.floor((p.vy+90)/180*c[0]),0,c[0]-1);
 else an.fr=c[2]?Math.floor(an.t*c[1])%c[0]:Math.min(c[0]-1,Math.floor(an.t*c[1]));
 const ap=(v,t,r)=>v<t?Math.min(t,v+r):Math.max(t,v-r);an.sx=ap(an.sx,1,1.75*dt);an.sy=ap(an.sy,1,1.75*dt);
 if(!S.dead)an.face=p.wall||p.dir;const tt=p.g||p.wall||k=='air'?0:cl(p.vy/900,-1,1)*.16*an.face;an.tilt+=(tt-an.tilt)*Math.min(1,14*dt);
 if(p.wall&&p.vy>30&&!S.dead&&Math.random()<dt*24){fx.push({x:p.x+p.wall*10,y:p.y+8,vx:-p.wall*FR(10,50),vy:FR(-60,-10),life:.3,col:'#ffb347',r:2});if(Math.random()<.4)dust(p.x+p.wall*9,p.y+4,1,-p.wall*14,-20)}
 lvol('wall_slide',p.wall&&p.vy>30&&!S.dead?Math.min(.5,p.vy/140):0);lvol('lava_loop',cl(1-(S.lava-p.y)/520,0,1)*.6)}
/* tail, plume, scarf: a short chain that trails the body every screen frame */
function trail(dt){const p={x:RP.x,y:RP.y},w=S.p.wall,f=w||S.p.dir;let ax,ay,rx_=-f,ry=.25;
 if(CH=='gecko'){if(w){ax=p.x+w*4;ay=p.y+9;rx_=-w*.3;ry=1}else{ax=p.x-f*9;ay=p.y+3.5;ry=.1}}else if(CH=='knight'){ax=p.x-f*3-(w?w*1.5:0);ay=p.y-12}else{ax=p.x-f*5;ay=p.y-1}
 if(!rope.length||Math.abs(rope[0].x-ax)>90||Math.abs(rope[0].y-ay)>200)rope=Array.from({length:6},()=>({x:ax,y:ay}));
 rope[0].x=ax;rope[0].y=ay;for(let i=1;i<rope.length;i++){const a=rope[i-1],b=rope[i],k=Math.min(1,22*dt),wv=Math.sin(T*11-i*1.1)*3.2;b.x+=(a.x+rx_*3.5+ry*wv*.5-b.x)*k;b.y+=(a.y+ry*3.5+(1-Math.abs(ry))*wv-b.y)*k;
  const dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);if(l>4.2){b.x=a.x+dx/l*4.2;b.y=a.y+dy/l*4.2}}}
function hero(){if(gone)return;const p=S.p,rc=CH=='gecko'?['#2fd1b8',6.2,.95,6]:CH=='knight'?['#2cc7b5',5.6,1,4]:['#2cc7b5',4.6,.6,5];
 if(rope.length&&an.clip!='air'&&an.clip!='die')for(let pass=0;pass<2;pass++)for(let i=1;i<rc[3];i++){ctx.strokeStyle=pass?rc[0]:'#150c1d';ctx.lineWidth=rc[1]-i*rc[2]+(pass?0:2.4);seg(rope[i-1].x,rope[i-1].y,rope[i].x,rope[i].y)}
 ctx.save();ctx.translate(RP.x,RP.y+10);if(an.tilt){ctx.translate(0,-10);ctx.rotate(an.tilt);ctx.translate(0,10)}
 const w=an.clip=='cling'||an.clip=='slide';ctx.scale(an.face*(w&&CH=='gecko'?an.sy:an.sx),w&&CH=='gecko'?an.sx:an.sy);sprite(ctx,CH,an.clip,an.fr);ctx.restore()}

/* ---------- play ---------- */
/* RP = where the body is drawn: between the last two physics steps, so 60 and 120 Hz screens both move evenly */
const RP={x:0,y:0,ox:0,oy:0};
function camX(){const p=S.p,q=G.segs[S.si];return q.dir=='across'?cl(RP.x-VW/2+p.dir*50,q.x0,q.x0+q.len-VW):Math.floor(p.x/VW)*VW}
const ease=(r,dt)=>1-Math.exp(-r*dt);
function ghostFor(i){const L=LEVELS[i];if(VS&&VS.lv==i)return VS.run?{run:VS.run,ch:VS.ch}:null;const d=SV.done[L.id];
 if(d&&d.r&&d.v==lvHash(L)){const run=ghostRun(G,recUnpack(d.r),d.rk);if(run)return{run,ch:CHARS.includes(d.rc)?d.rc:CH}}return null}
/* the ghost is where that run was after as many steps as the player has played, so a death costs both the same wait */
function ghost(){const gh=GH&&GH.run;if(!gh)return;const k=Math.min(REC.n,gh.n)-1;let x=G.start.x,y=G.start.y,b=5;
 if(k>=0){b=gh.st[k];if(b&16)return;x=gh.xs[k];y=gh.ys[k];if(k>0&&REC.n<gh.n&&!S.dead&&!S.win){const a=cl(acc*120,0,1),ox=gh.xs[k-1],oy=gh.ys[k-1];if(Math.abs(x-ox)<30&&Math.abs(y-oy)<30){x=ox+(x-ox)*a;y=oy+(y-oy)*a}}}
 const clip=REC.n>=gh.n?'win':b&1?'run':b&2?'slide':b&8?'jump':'fall',c=CLIPS[clip],fr=clip=='run'?Math.floor(k*RUN/120/46*c[0])%c[0]:clip=='jump'?2:Math.floor(T*(c[1]||10))%c[0];
 ctx.save();ctx.globalAlpha=.42;ctx.translate(x,y+10);ctx.scale(b&4?1:-1,1);sprite(ctx,GH.ch,clip,fr);ctx.restore()}
/* one step of play: the tap goes into the run, then into the simulation */
function simTick(inp){if(!S.dead&&!S.win)recTick(REC,inp);RP.ox=S.p.x;RP.oy=S.p.y;step(G,S,1/120,inp);if(S.ev.length)events()}
function startLevel(i){LV=i;G=build(LEVELS[i]);S=newState(G);REC=recNew();WIN=null;GH=ghostFor(i);fx=[];rope=[];scr='play';intro=1.8;deadT=winT=frz=acc=0;gone=false;lastSi=S.si;an.clip='run';an.t=0;an.sx=an.sy=1;an.tilt=0;RP.x=RP.ox=S.p.x;RP.y=RP.oy=S.p.y;cam.x=camX();cam.y=S.p.y-H*.7;press=release=false}
function tick(dt){anim(dt);trail(dt);const p=S.p;
 if(S.si!=lastSi){if(S.si>lastSi)sfx('door',.5);lastSi=S.si}
 if(deadT>0){deadT-=dt;if(an.clip=='die'&&an.t>.3)gone=true;if(deadT<=0){S=respawn(S);RP.x=RP.ox=S.p.x;RP.y=RP.oy=S.p.y;gone=false;rope=[];an.clip='';setClip(S.p.g?'run':'fall');an.sx=.7;an.sy=1.3;lastSi=S.si;puff(S.p.x,S.p.y,12,'#bfeeff',0,-30)}}
 if(winT>0){winT-=dt;if(winT<=0){scr='clear';const nb=WIN&&WIN.nb&&WIN.prev;sfx(nb?'best':'checkpoint',nb?.7:.5,nb?1:1.2)}}
 if(intro>0)intro-=dt;
 const ac=G.segs[S.si].dir=='across',tx=camX();cam.x+=(tx-cam.x)*ease(ac?7:9,dt);if(!ac&&Math.abs(tx-cam.x)<.5)cam.x=tx;
 const dn=G.segs[S.si].dir=='down',hi=RP.y-H*(dn?.3:.55),lo=RP.y-H*(dn?.34:.78);
 if(cam.y>hi)cam.y+=(hi-cam.y)*ease(dn?6:14,dt);else if(cam.y<lo)cam.y+=(lo-cam.y)*ease(12,dt)}
const p2=n=>String(n).padStart(2,'0'),tm=t=>{const d=Math.floor(t*10);return Math.floor(d/600)+':'+p2(Math.floor(d/10)%60)+'.'+d%10},
 tm2=t=>{const c=Math.round(t*100);return Math.floor(c/6000)+':'+p2(Math.floor(c/100)%60)+'.'+p2(c%100)};
function pips(x,y,n,mask,k,right){for(let i=0;i<n;i++)gemAt(right?x-(n-1-i)*13*k:x+i*13*k,y,k*.72,mask>>i&1)}
function hud(){const g=G,s=S,p=s.p,y=TOP+26;
 ctx.fillStyle=C.text;rr(16,y-8,4,16,1.5);ctx.fill();rr(24,y-8,4,16,1.5);ctx.fill();
 txt(g.L.name,VW/2,y,13,C.dim,'center');pips(VW-22,y,g.gems.length,s.gems,1,1);
 ctx.fillStyle=C.line;rr(16,y+15,VW-32,4,2);ctx.fill();const f=cl(s.best/g.total,0,1);if(f>0){ctx.fillStyle=C.accent;rr(16,y+15,Math.max(4,(VW-32)*f),4,2);ctx.fill()}
 for(let i=0;i<p.airMax;i++){ctx.beginPath();ctx.arc(22+i*13,y+33,4,0,6.3);if(i<p.air){ctx.fillStyle='#bfeeff';ctx.fill()}else{ctx.lineWidth=1.5;ctx.strokeStyle=C.line;ctx.stroke()}}
 if(GH||VS&&VS.lv==LV)txt(tm(REC.n/120),VW/2,y+34,12,C.dim,'center');
 if(s.key)icon('key',26+p.airMax*13,y+33,C.accent);if(s.frz>0){ctx.fillStyle='#8fe3ff';rr(16,y+44,60*s.frz/7,3,1.5);ctx.fill()}
 if(g.segs.length>1){let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const q of g.segs){x0=Math.min(x0,q.c*VW);x1=Math.max(x1,q.c1*VW+VW);y0=Math.min(y0,q.y0+(q.dir=='across'?0:DH+30));y1=Math.max(y1,q.y1)}
  const k=Math.min(64/(x1-x0),90/(y1-y0)),mx=VW-16-(x1-x0)*k,my=y+30;ctx.lineWidth=1;ctx.globalAlpha=.85;
  for(let i=0;i<g.segs.length;i++){const q=g.segs[i],a=q.y0+(q.dir=='across'?0:DH+30),w=(q.c1-q.c+1)*VW*k;ctx.fillStyle=i==s.si?C.line:C.panel;ctx.strokeStyle=C.dim;ctx.fillRect(mx+(q.c*VW-x0)*k,my+(a-y0)*k,w,(q.y1-a)*k);ctx.strokeRect(mx+(q.c*VW-x0)*k+.5,my+(a-y0)*k+.5,w-1,(q.y1-a)*k-1)}
  const lv=my+(s.lava-y0)*k;if(lv<my+(y1-y0)*k){ctx.globalAlpha=.5;ctx.fillStyle=s.frz>0?C.dim:C.warn;ctx.fillRect(mx,Math.max(my,lv),(x1-x0)*k,my+(y1-y0)*k-Math.max(my,lv))}ctx.globalAlpha=1;
  ctx.fillStyle=C.accent;ctx.fillRect(mx+(g.goalX-x0)*k-2,my+(g.goalY-y0)*k-1,4,2);ctx.fillStyle=C.text;ctx.beginPath();ctx.arc(mx+(cl(p.x,x0,x1)-x0)*k,my+(cl(p.y,y0,y1)-y0)*k,2.2,0,6.3);ctx.fill()}
 if(intro>0){ctx.globalAlpha=cl(intro*1.6,0,1);txt(CHAPTERS[Math.floor(LV/5)],VW/2,H*.3-28,13,C.dim,'center');txt(g.L.name,VW/2,H*.3,30,C.text,'center',600);ctx.globalAlpha=1}}

/* ---------- screens ---------- */
function btn(label,x,y,w,h,kind,fn,up){btns.push({l:label,x,y,w,h,fn,up});if(kind==1){ctx.fillStyle=C.accent;rr(x,y,w,h,h/2);ctx.fill();txt(label,x+w/2,y+h/2+.5,17,'#1d1206','center',600)}
 else if(kind==2){ctx.fillStyle='rgba(22,13,30,.82)';rr(x,y,w,h,h/2);ctx.fill();ctx.strokeStyle=C.line;ctx.lineWidth=1;rr(x+.5,y+.5,w-1,h-1,h/2);ctx.stroke();txt(label,x+w/2,y+h/2+.5,15,C.text,'center',500)}else txt(label,x+w/2,y+h/2,kind==3?13:15,C.dim,'center',500)}
function shade(a){ctx.fillStyle='rgba(16,9,22,'+a+')';ctx.fillRect(0,0,VW,H)}
function backdrop(){back(0,-H-200);lava({lava:H-70+cam.y,frz:0});let gr=ctx.createRadialGradient(VW/2,H*.45,H*.2,VW/2,H*.45,H*.8);gr.addColorStop(0,'rgba(8,4,12,0)');gr.addColorStop(1,'rgba(8,4,12,.6)');ctx.fillStyle=gr;ctx.fillRect(0,0,VW,H)}
function stand(ch,cy){glow(VW/2,cy-30,150,'255,150,60',.22);ctx.fillStyle='rgba(0,0,0,.3)';rr(VW/2-67,cy+7,140,12,4);ctx.fill();ctx.fillStyle='#6a5874';rr(VW/2-70,cy,140,12,4);ctx.fill();ctx.fillStyle='#9a87a5';rr(VW/2-69,cy,138,4,2);ctx.fill();
 const c=CLIPS.idle;ctx.save();ctx.translate(VW/2,cy);ctx.scale(3.4,3.4);ctx.imageSmoothingEnabled=true;sprite(ctx,ch,'idle',Math.floor(T*c[1])%c[0]);ctx.restore()}
function title(){cam.y=-H-200;backdrop();const cy=H*.5;txt('Wall Jump Tower',VW/2,TOP+H*.17,31,C.text,'center',600);stand(CH,cy);
 ctx.strokeStyle=C.dim;ctx.lineWidth=2.5;ctx.lineCap='round';ctx.lineJoin='round';for(const s of[-1,1]){const x=VW/2+s*112;ctx.beginPath();ctx.moveTo(x-s*5,cy-52);ctx.lineTo(x+s*5,cy-42);ctx.lineTo(x-s*5,cy-32);ctx.stroke()}ctx.lineCap='butt';
 const sw=d=>()=>{CH=CHARS[(CHARS.indexOf(CH)+d+CHARS.length)%CHARS.length];SV.ch=CH;save();rope=[]};btns.push({x:0,y:cy-110,w:VW/2,h:130,fn:sw(-1)},{x:VW/2,y:cy-110,w:VW/2,h:130,fn:sw(1)});
 let nx=LEVELS.findIndex(l=>!SV.done[l.id]);if(nx<0)nx=0;
 btn('Play',VW/2-100,H-BOT-250,200,54,1,()=>startLevel(nx));btn('Levels',VW/2-70,H-BOT-186,140,44,0,()=>{tab=Math.floor(nx/5);scr='levels'});switches(H-BOT-140,3);more(H-BOT-96,2,38);legal(H-BOT-50)}
function chev(x,y,fn){ctx.strokeStyle=C.text;ctx.lineWidth=2.5;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(x+5,y-9);ctx.lineTo(x-4,y);ctx.lineTo(x+5,y+9);ctx.stroke();ctx.lineCap='butt';btns.push({x:x-20,y:y-24,w:52,h:48,fn})}
function levels(){cam.y=-H-200;backdrop();shade(.55);chev(24,TOP+30,()=>{scr='title'});
 let x=24;const ty=TOP+84;for(let i=0;i<CHAPTERS.length;i++){ctx.font='600 13.5px Inter,system-ui,sans-serif';const w=ctx.measureText(CHAPTERS[i]).width;txt(CHAPTERS[i],x,ty,13.5,i==tab?C.text:C.dim,'left',600);if(i==tab){ctx.fillStyle=C.accent;rr(x,ty+13,w,2.5,1.2);ctx.fill()}const k=i;btns.push({x:x-7,y:ty-22,w:w+14,h:44,fn:()=>{tab=k}});x+=w+16}
 for(let i=0;i<5;i++){const n=tab*5+i,L=LEVELS[n],y=TOP+124+i*62,d=SV.done[L.id];ctx.fillStyle=C.line;ctx.fillRect(24,y+61.5,VW-48,1);
  txt(L.name,24,y+31,18,C.text,'left',500);if(d){if(d.t<1e8)txt(tm2(d.t),VW-40-(d.n||1)*16.25,y+31,13,C.dim,'right');pips(VW-30,y+31,d.n||1,d.g,1.25,1);ctx.fillStyle=C.accent;ctx.beginPath();ctx.arc(14,y+31,2.5,0,6.3);ctx.fill()}btns.push({x:0,y,w:VW,h:62,fn:()=>startLevel(n)})}more(H-BOT-124)}
/* More from Thumbyard (C:/Dev/toybox/app-kit/more-from-thumbyard): one row on the pause screen and the level list; the
   panel opens only from a tap on it. In the app the row shows only when the build has the "mft" handler (builds up
   to 0.2 (5) do not, and a Get tap would do nothing there). tools/mft.py refreshes web/mft. */
let MFTOK=false;try{if(window.MFT&&(!window.__app||window.webkit.messageHandlers.mft))MFT.load('mft/products.json',{from:'wall-jump-tower',base:'mft/',theme:'dark'}).then(()=>{MFTOK=!!MFT.available()},()=>{})}catch(e){}
/* the tap that opens the panel can still send its click after the panel is up (iPhone web view: seen in the simulator run
   cf3baa8, where the panel was gone again 1.2 s after the tap); that one click must not reach the scrim and close it */
function mftOpen(){if(!MFT.show())return;const sw=e=>{const c=e.target&&e.target.className;if(typeof c=='string'&&c.includes('mft-scrim')){e.stopPropagation();e.preventDefault()}};
 addEventListener('click',sw,true);setTimeout(()=>removeEventListener('click',sw,true),500)}
/* Doors (C:/Dev/toybox/app-kit/doors): the ask (Discord today) and "More Thumbyard games", from a tap only. In the app the
   link row shows only when the build has the "mft" handler; a page window.open would take the game away. */
let DR=false;try{if(window.Doors)Doors.load('wall-jump-tower',{base:'doors/'}).then(ok=>{DR=ok},()=>{})}catch(e){}
const moreOK=()=>MFTOK||(DR&&Doors.moreGamesAvailable()&&(!window.__app||!!(window.webkit&&webkit.messageHandlers.mft)));
const hasAsk=()=>DR&&!!Doors.askLabel();
function more(y,k,h){if(moreOK())btn('More Thumbyard games',VW/2-102,y,204,h||44,k||3,()=>{MFTOK?mftOpen():Doors.moreGames()},1)}  /* 204 wide: Enter picks the 200 wide button */
function askBtn(y,k,h){if(hasAsk())btn(Doors.askLabel(),VW/2-(k==1?100:102),y,k==1?200:204,k==1?54:(h||44),k,()=>Doors.ask(),1)}
/* Privacy and Support, on the first screen and the pause screen. The addresses are the Toybox registry's (tools/links_check.py
   holds them to it). In the app the shell opens them in Safari; a build with no "link" handler shows neither, since a tap
   there would do nothing. They fire on release (a new window needs the tap's release). */
const LEGAL={Privacy:'https://thumbyard.com/wall-jump-tower/privacy/',Support:'https://thumbyard.com/wall-jump-tower/support/'};
const LINKH=(()=>{try{return window.webkit.messageHandlers.link||null}catch(e){return null}})();
function openLink(u){if(LINKH)LINKH.postMessage(u);else window.open(u,'_blank','noopener')}
/* a dark backing: on the first screen the pair sits on the lava, where thin dim text alone could not be read */
function legal(y){if(window.__app&&!LINKH)return;ctx.fillStyle='rgba(22,13,30,.82)';rr(VW/2-86,y+8,172,28,14);ctx.fill();
 let x=VW/2-90;for(const[n,u]of Object.entries(LEGAL)){btn(n,x,y,86,44,3,()=>openLink(u),1);x+=94}}
function pauseS(){shade(.72);const y=H*.34;btn('Resume',VW/2-100,y,200,54,1,()=>{scr='play'});btn('Restart',VW/2-100,y+70,200,48,2,()=>{tyQuit();startLevel(LV)});btn('Levels',VW/2-100,y+128,200,48,2,()=>{tyQuit();toLevels()});
 switches(y+190);more(y+240);askBtn(y+284,3);legal(y+334);btn(TYON?'Share anonymous usage: on':'Share anonymous usage: off',VW/2-120,y+384,240,40,3,tyToggle)}
function tyQuit(){if(S&&!S.win)ty('levelResult',tyLv(),'quit',REC.n/120,S.deaths+1)}
/* Sound and Music, each its own switch, kept between launches (SV.mute, SV.nomus) */
function switches(y,k){btn(SV.mute?'Sound off':'Sound on',VW/2-98,y,94,44,k||0,()=>{SV.mute=SV.mute?0:1;save();gains()});btn(SV.nomus?'Music off':'Music on',VW/2+4,y,94,44,k||0,()=>{SV.nomus=SV.nomus?0:1;save();gains()})}
const toLevels=()=>{VS=null;tab=Math.floor(LV/5);scr='levels'};
/* a run as a link: the level, the time and the taps, so whoever opens it races that run */
const canShare=()=>!!(navigator.share||(navigator.clipboard&&navigator.clipboard.writeText));
function share(lv,w){const L=LEVELS[lv],url=PUB+'?r='+linkPack(L,w.n,CHARS.indexOf(w.ch),w.pk),text='Beat my '+tm2(w.t)+' on '+L.name;
 if(navigator.share)navigator.share({text,url}).catch(()=>{});else navigator.clipboard.writeText(text+' '+url).then(()=>{copied=T+2.5},()=>{})}
function clearS(){shade(.86);const g=G,w=WIN,y=Math.max(TOP+64,H*.22),X=VW/2-100,vs=VS&&VS.lv==LV?VS:null,last=LV>=LEVELS.length-1,again=()=>startLevel(LV);
 txt(g.L.name,VW/2,y,15,C.dim,'center');
 if(vs){const d=(vs.n-w.n)/120,row=(a,b,yy,on)=>{txt(a,VW/2-64,yy,15,C.dim,'left');txt(b,VW/2+64,yy,15,on?C.text:C.dim,'right',600)};
  txt(d>0?'Won by '+d.toFixed(2):d<0?'Lost by '+(-d).toFixed(2):'Dead heat',VW/2,y+40,32,C.text,'center',600);row('You',tm2(w.t),y+92,d>=0);row('Them',tm2(vs.n/120),y+120,d<=0);
  if(d>0&&canShare()){btn(copied>T?'Link copied':'Send it back',X,y+162,200,54,1,()=>share(LV,w),1);btn('Again',X,y+230,200,48,2,again);btn('Levels',X,y+286,200,44,0,toLevels)}
  else{btn('Again',X,y+162,200,54,1,again);btn('Levels',X,y+226,200,44,0,toLevels)}return}
 txt('Clear',VW/2,y+38,34,C.text,'center',600);if(g.gems.length)pips(VW/2-(g.gems.length-1)*13,y+84,g.gems.length,S.gems,2,0);
 txt(tm2(w.t),VW/2,y+126,24,C.text,'center',600);let ly=y+154;const par=PAR[g.L.id];
 if(w.prev){txt(w.nb?'New best, '+(w.prev-w.t).toFixed(2)+' faster':'Best '+tm2(w.prev),VW/2,ly,13,w.nb?C.accent:C.dim,'center');ly+=20}
 if(par){txt('Par '+tm2(par/120),VW/2,ly,13,w.n<=par?C.gem:C.dim,'center');ly+=20}
 btn(last?'Continue':'Next',X,ly+8,200,54,1,()=>last?(scr='end'):startLevel(LV+1));
 if(canShare()){btn('Again',X,ly+74,96,48,2,again);btn(copied>T?'Copied':'Challenge',VW/2+4,ly+74,96,48,2,()=>share(LV,w),1)}else btn('Again',X,ly+74,200,48,2,again);
 if(!last){btn('Levels',X,ly+130,200,44,0,toLevels);if(ly+130+44+44<H-BOT)more(ly+178)}else if(ly+130<H-BOT-44)btn('Levels',X,ly+130,200,44,0,toLevels)}
/* after The Crown: the end card and the ask */
function endS(){cam.y=-H-200;backdrop();shade(.5);stand(CH,H*.5);txt('The Crown',VW/2,TOP+H*.14,13,C.dim,'center');txt('You climbed the keep',VW/2,TOP+H*.14+36,29,C.text,'center',600);
 const ask=hasAsk();if(ask)askBtn(H-BOT-250,1);btn('Levels',VW/2-100,H-BOT-(ask?186:250),200,ask?44:54,ask?2:1,()=>{tab=2;scr='levels'});more(H-BOT-132,2,38);
 chev(24,TOP+30,()=>{scr='clear'})}
/* what a challenge link opens on: the level, whose run it is, the time to beat */
function vsS(){cam.y=-H-200;backdrop();shade(.45);const L=LEVELS[VS.lv],cy=H*.5,ty=TOP+H*.13;chev(24,TOP+30,()=>{VS=null;scr='title'});
 txt(CHAPTERS[Math.floor(VS.lv/5)],VW/2,ty,13,C.dim,'center');txt(L.name,VW/2,ty+34,30,C.text,'center',600);stand(VS.ch,cy);
 txt(tm2(VS.n/120),VW/2,cy+62,34,C.text,'center',600);txt('to beat',VW/2,cy+92,13,C.dim,'center');btn('Race',VW/2-100,H-BOT-150,200,54,1,()=>startLevel(VS.lv))}

/* ---------- loop and input ---------- */
function resize(){const r=cv.getBoundingClientRect(),d=Math.min(3,window.devicePixelRatio||1);cv.width=Math.round(r.width*d);cv.height=Math.round(r.height*d);SC=r.width/VW;H=r.height/SC;ctx.setTransform(d*SC,0,0,d*SC,0,0);
 const sa=document.getElementById('sa');if(sa){const s=getComputedStyle(sa);TOP=(parseFloat(s.paddingTop)||0)/SC;BOT=(parseFloat(s.paddingBottom)||0)/SC}
 /* the iPhone app reports 0 for the page's own insets, so its shell hands over the screen's (ios/.../GameView.swift) */
 const sf=window.__safe;if(sf){TOP=Math.max(TOP,(+sf.top||0)/SC);BOT=Math.max(BOT,(+sf.bottom||0)/SC)}}
function down(x,y){auInit();if(scr=='play'){if(x<56&&y<TOP+52&&!S.win&&!S.dead){scr='pause';sfx('ui_tap',.6);return}press=true;hold=true;return}
 for(let i=btns.length-1;i>=0;i--){const b=btns[i];if(x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h){sfx('ui_tap',.6);if(b.up)pend=b.fn;else b.fn();return}}}
function up(){if(AU.c&&AU.c.state!='running')AU.c.resume();hold=false;release=true;if(pend){const f=pend;pend=null;f()}}
cv.addEventListener('pointerdown',e=>{e.preventDefault();const r=cv.getBoundingClientRect();down((e.clientX-r.left)/SC,(e.clientY-r.top)/SC)});addEventListener('pointerup',up);addEventListener('pointercancel',up);
addEventListener('keydown',e=>{if(e.repeat||document.querySelector('.mft-root'))return;if(e.key==' '||e.key=='Enter'){e.preventDefault();if(scr=='play')down(180,400);else if(btns.length){auInit();(btns.find(b=>b.w==200)||btns[0]).fn()}}else if(e.key=='Escape'&&scr=='play')scr='pause'});
addEventListener('keyup',e=>{if(e.key==' ')up()});addEventListener('resize',resize);
/* the system Back button of the Android app (android/.../MainActivity.java): one step out of where the player is; false = nothing left, leave the app */
window.__back=()=>{if(document.querySelector('.mft-root')){MFT.hide();return true}
 if(scr=='play'){if(!S.win&&!S.dead)scr='pause';return true}if(scr=='pause'){scr='play';return true}if(scr=='end'){scr='clear';return true}if(scr=='clear'){toLevels();return true}
 if(scr=='levels'||scr=='vs'){VS=null;scr='title';return true}return false};
/* the simulator check (app launched with -taplog): what the page gets of each touch, and what screen it is on after */
if(window.__taplog){const tl=m=>{try{webkit.messageHandlers.qa.postMessage(m)}catch(e){}};tl('QA_PAGE '+location.protocol+' scr '+scr);
 addEventListener('pointerdown',e=>{tl('QA_TAP '+Math.round(e.clientX)+' '+Math.round(e.clientY)+' scr '+scr+' btns '+btns.length+' target '+(e.target&&e.target.tagName));setTimeout(()=>{const g=document.querySelector('.mft-get'),q=g&&g.getBoundingClientRect();tl('QA_AFTER scr '+scr+(q?' mft open get '+Math.round(q.left+q.width/2)+' '+Math.round(q.top+q.height/2):''))},1200)},true);
 addEventListener('touchstart',e=>tl('QA_TOUCHSTART '+e.touches.length),true);addEventListener('pointerup',()=>tl('QA_UP scr '+scr+' mft '+(document.querySelector('.mft-root')?1:0)),true);addEventListener('click',e=>tl('QA_CLICK '+(e.target&&(e.target.className||e.target.tagName))),true);addEventListener('resize',()=>tl('QA_RESIZE '+innerWidth+'x'+innerHeight));
 document.addEventListener('visibilitychange',()=>tl('QA_VIS '+document.visibilityState));addEventListener('pageshow',()=>tl('QA_PAGESHOW'))}
auInit();
document.addEventListener('visibilitychange',()=>{if(NS)nat({t:'on',v:document.hidden?0:1});if(document.hidden){if(scr=='play')scr='pause';if(AU.c)AU.c.suspend()}else if(AU.c)AU.c.resume()});
let last=0,autoN=0;function loop(t){if(!window.__t1)window.__t1=Math.round(performance.now());const dt=Math.min(.05,(t-last)/1000||0);last=t;T+=dt;btns=[];mus();
 if(scr=='play'){if(frz>0)frz-=dt;else{acc+=dt;while(acc>=1/120){if(window.__auto&&!S.dead&&!S.win&&autoN++%6==0&&think(G,S,{n:4,d:60}))press=true;simTick({press,release,hold});press=release=false;acc-=1/120}
   const p=S.p,a=acc*120,jx=Math.abs(p.x-RP.ox)>30||Math.abs(p.y-RP.oy)>30||S.dead;RP.x=jx?p.x:RP.ox+(p.x-RP.ox)*a;RP.y=jx?p.y:RP.oy+(p.y-RP.oy)*a;tick(dt)}}
 else{lvol('wall_slide',0);lvol('lava_loop',scr=='title'?.25:0)}
 for(const f of fx){f.x+=f.vx*dt;f.y+=f.vy*dt;if(!f.dust)f.vy+=260*dt;f.life-=dt}fx=fx.filter(f=>f.life>0);cam.sh=Math.max(0,cam.sh-22*dt);
 ctx.clearRect(0,0,VW,H);
 if(scr=='title')title();else if(scr=='levels')levels();else if(scr=='vs')vsS();else if(scr=='end')endS();else{world(()=>{ghost();hero()});hud();if(scr=='pause')pauseS();else if(scr=='clear')clearS()}
 requestAnimationFrame(loop)}
resize();loadSheets();try{document.fonts.load('500 16px Inter');document.fonts.load('600 16px Inter')}catch(e){}G=build(LEVELS[0]);S=newState(G);
if(+Q.get('l')>0&&LEVELS[+Q.get('l')-1])startLevel(+Q.get('l')-1);
/* a challenge link: ?r=<run>. Its taps are replayed here first; if they no longer win, only the time is raced */
{const v=linkUnpack(Q.get('r'),LEVELS);if(v){VS={lv:v.lv,n:v.n,ch:CHARS[v.ch]||'gecko',run:v.same?ghostRun(build(LEVELS[v.lv]),recUnpack(v.taps),v.n):null};scr='vs'}}
requestAnimationFrame(loop);
/* checks only: the test player drives the real game. __auto plays live; __run(sec) plays ahead without waiting for frames */
window.__dbg=()=>({G,S,cam,H,an,scr,R:REC,GH,VS,WIN,SV,btns});window.__go=startLevel;window.__link=()=>WIN?PUB+'?r='+linkPack(LEVELS[LV],WIN.n,CHARS.indexOf(WIN.ch),WIN.pk):null;
window.__run=sec=>{for(let i=0;i<sec*120&&scr=='play';i++){if(!S.dead&&!S.win&&i%6==0&&think(G,S,{n:4,d:60}))press=true;simTick({press,release,hold:true});press=release=false;
  if(i%2){RP.x=S.p.x;RP.y=S.p.y;T+=1/60;tick(1/60);for(const f of fx){f.x+=f.vx/60;f.y+=f.vy/60;f.life-=1/60}fx=fx.filter(f=>f.life>0)}}return{scr,x:Math.round(S.p.x),y:Math.round(S.p.y),si:S.si,deaths:S.deaths,gems:S.gems,clip:an.clip}};
/* the iPhone app's own check (launched with -qa on the simulator): where the page came from, whether the sheets and the
   sounds loaded, and the test player through three levels. Lines go to the app's log (ci/mac_run.py reads them). */
/* the cue walk in the app: everything quiet, then each file once, and the app logs how loud each came out (SND_CUE) */
async function parade(){const w=ms=>new Promise(r=>setTimeout(r,ms)),quiet=async ms=>{nat({t:'hush'});await w(ms);nat({t:'meter',n:''})};scr='title';AU.hush={};await quiet(2500);await w(700);nat({t:'meter',n:'quiet'});
 for(const f of FILES){if(LOOPS.includes(f)){AU.hush={[f]:.5};await w(1500);nat({t:'meter',n:f});AU.hush={};await quiet(1800)}else{nat({t:'p',n:f,v:.8,r:1,d:0,id:0});await w(700);nat({t:'meter',n:f});await quiet(350)}}AU.hush=null}
if(window.__qa){const say=m=>{try{webkit.messageHandlers.qa.postMessage(m)}catch(e){console.log(m)}};
 addEventListener('error',e=>say('QA_ERROR '+e.message+' '+(e.filename||'').split('/').pop()+':'+e.lineno));
 setTimeout(()=>{auInit();setTimeout(()=>{say('QA_INFO '+JSON.stringify({from:location.origin,sheets:CHARS.map(c=>sheets[c]?sheets[c].tagName:'none').join(','),sounds:(NS?FILES.filter(f=>__snd.includes(f)):Object.keys(AU.buf)).length+'/'+FILES.length,audio:NS?'app':AU.c?AU.c.state:'none',sess:NS?'app':(navigator.audioSession||{}).type||'none',w:innerWidth,h:innerHeight,top:Math.round(TOP*SC),bottom:Math.round(BOT*SC),firstFrameMs:window.__t1,share:typeof navigator.share,clip:typeof(navigator.clipboard&&navigator.clipboard.writeText),inter:document.fonts.check('500 16px Inter')}));
  const lv=[0,7,14];let k=0;(function next(){if(k>=lv.length){(NS?parade():Promise.resolve()).then(()=>{if(NS)nat({t:'recstop'});say('QA_DONE')});return}startLevel(lv[k]);let n=0;const t=setInterval(()=>{__run(3);if(scr=='clear'||++n>90){clearInterval(t);say('QA_LEVEL '+(lv[k]+1)+' '+(scr=='clear'?'won':'NOT won')+', deaths '+S.deaths);k++;setTimeout(next,2500)}},350)})()},5000)},1500)}
