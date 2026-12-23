// LUMRA booth walk-through. Every stop is a 360 render plus its depth, so walking between stops has real parallax. Units are metres, Z up, same as the Blender file.
import * as THREE from './three.module.min.js';
const $=s=>document.querySelector(s), D=await (await fetch('stops.json')).json(), S=D.stops, byId=Object.fromEntries(S.map(s=>[s.id,s]));
const phone=matchMedia('(max-width:760px),(pointer:coarse)').matches, calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const R=new THREE.WebGLRenderer({canvas:$('#view'),antialias:true,powerPreference:'high-performance'}); R.setPixelRatio(Math.min(devicePixelRatio,2)); R.autoClear=false; R.outputColorSpace=THREE.LinearSRGBColorSpace;
const big=!phone&&R.capabilities.maxTextureSize>=8192?'l':'m';
const cam=new THREE.PerspectiveCamera(75,1,.03,120); cam.up.set(0,0,1);
const V=(x,y,z)=>new THREE.Vector3(x,y,z), DW=D.depth[0], DH=D.depth[1];
const tall=()=>innerWidth<innerHeight, F0=()=>tall()?84:75;
let yaw=0,pitch=0,fov=F0(),tyaw=0,tpitch=0,tfov=F0(),cur=null,move=null,auto=false,dirty=true,autoT=0;

const vs='varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}';
const fs='precision highp float;varying vec3 p;uniform vec3 c;uniform sampler2D m;uniform float a,n;void main(){if(distance(p,cameraPosition)<n)discard;vec3 d=normalize(p-c);vec2 u=vec2(.5+atan(d.x,d.y)/6.28318530718,.5+asin(clamp(d.z,-1.,1.))/3.14159265359);gl_FragColor=vec4(texture2D(m,u).rgb,a);}';
// surfaces only: triangles that would stretch between a near edge and the wall behind it are left out, the sky pass fills those gaps
const faces=d=>{const a=new Uint32Array(DW*(DH-1)*6);let k=0;for(let j=0;j<DH-1;j++)for(let i=0;i<DW;i++){const n=(i+1)%DW,p=d[j*DW+i],q=d[j*DW+n],r=d[(j+1)*DW+i],s=d[(j+1)*DW+n],lo=Math.min(p,q,r,s),hi=Math.max(p,q,r,s);if(hi>lo*1.13)continue;const v=j*(DW+1)+i,w=v+DW+1;a[k++]=v;a[k++]=w;a[k++]=v+1;a[k++]=w;a[k++]=w+1;a[k++]=v+1}return new THREE.BufferAttribute(a.slice(0,k),1)};
const skyMat=new THREE.ShaderMaterial({vertexShader:vs,fragmentShader:fs,uniforms:{c:{value:V(0,0,0)},m:{value:null},a:{value:1},n:{value:0}},side:THREE.DoubleSide,transparent:true,depthTest:false,depthWrite:false}), skyBox=new THREE.Mesh(new THREE.BoxGeometry(20,20,20),skyMat), skyScene=new THREE.Scene(); skyScene.add(skyBox);
function sky(s,a){skyBox.position.copy(cam.position);skyMat.uniforms.c.value.copy(cam.position);skyMat.uniforms.m.value=s.mat.uniforms.m.value;skyMat.uniforms.a.value=a;R.render(skyScene,cam)}
const dirOf=(u,v)=>{const f=(u-.5)*2*Math.PI,e=(.5-v)*Math.PI,c=Math.cos(e);return V(Math.sin(f)*c,Math.cos(f)*c,Math.sin(e))};
const tex=url=>new Promise((ok,no)=>new THREE.TextureLoader().load(url,t=>{t.minFilter=t.magFilter=THREE.LinearFilter;t.generateMipmaps=false;t.wrapS=THREE.RepeatWrapping;t.colorSpace=THREE.NoColorSpace;R.initTexture(t);ok(t)},undefined,no));

function load(s){ // small picture and depth first
  return s.ready??=(async()=>{
    const [t,b]=await Promise.all([tex(`pano/${s.id}_s.webp`),fetch(`depth/${s.id}.bin`).then(r=>{if(!r.ok)throw Error(s.id);return r.arrayBuffer()})]);
    s.d=new Uint16Array(b); const pos=new Float32Array((DW+1)*DH*3); let k=0;
    for(let j=0;j<DH;j++)for(let i=0;i<=DW;i++){const e=j===0?0:j===DH-1?1:(j+.5)/DH,v=dirOf((i+.5)/DW,e).multiplyScalar(s.d[j*DW+i%DW]/1000);pos[k++]=v.x+s.pos[0];pos[k++]=v.y+s.pos[1];pos[k++]=v.z+s.pos[2]}
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3)); g.setIndex(faces(s.d));
    s.mat=new THREE.ShaderMaterial({vertexShader:vs,fragmentShader:fs,uniforms:{c:{value:V(...s.pos)},m:{value:t},a:{value:1},n:{value:.95}},side:THREE.DoubleSide,transparent:true});
    s.scene=new THREE.Scene(); const m=new THREE.Mesh(g,s.mat); m.frustumCulled=false; s.scene.add(m); return s})().catch(e=>{s.ready=null;throw e});
}
const sharp=[]; async function sharpen(s){ // full picture, only the last few stay in memory
  if(s.hi) return; s.hi=true;
  try{const t=await tex(`pano/${s.id}_${big}.webp`); s.lo=s.mat.uniforms.m.value; s.mat.uniforms.m.value=t; dirty=true; sharp.push(s);
    while(sharp.length>(phone?2:4)){const o=sharp.findIndex(x=>x!==cur&&x!==move?.b); if(o<0)break; const x=sharp.splice(o,1)[0]; x.mat.uniforms.m.value.dispose(); x.mat.uniforms.m.value=x.lo; x.hi=false}}catch{s.hi=false}
}
const look=(y,p)=>V(Math.sin(y)*Math.cos(p),Math.cos(y)*Math.cos(p),Math.sin(p));
const near=(a,b)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a)); // shortest turn
const aim=(s,at)=>{const d=V(...at).sub(V(...s.pos));return [Math.atan2(d.x,d.y),Math.atan2(d.z,Math.hypot(d.x,d.y))]};
function depthAt(s,d){const u=.5+Math.atan2(d.x,d.y)/(2*Math.PI),v=.5-Math.asin(d.z)/Math.PI;return s.d[Math.min(DH-1,Math.floor(v*DH))*DW+Math.floor(u*DW)%DW]/1000}
function sees(s,pt,slack=.35){const d=V(...pt).sub(V(...s.pos)),l=d.length();return depthAt(s,d.normalize())>l-slack}

// floor rings
const ringScene=new THREE.Scene(), ringG=new THREE.RingGeometry(.15,.2,48), dotG=new THREE.CircleGeometry(.09,40);
for(const s of S){const m=new THREE.MeshBasicMaterial({color:0xF4F2E9,transparent:true,opacity:0,depthTest:false,side:THREE.DoubleSide}); s.ring=new THREE.Group(); s.ring.add(new THREE.Mesh(ringG,m),new THREE.Mesh(dotG,m)); s.ring.position.set(s.pos[0],s.pos[1],s.floor+.02); s.rm=m; ringScene.add(s.ring)}
// details
const pins=$('#pins'); for(const h of D.details){const b=document.createElement('button'); b.className='pin'; b.setAttribute('aria-label','Look closer: '+h.name); b.innerHTML=`<i></i><span>${h.name}</span>`; b.onclick=()=>openDetail(h); pins.append(b); h.el=b}
function links(s){ // what can be seen from here
  for(const o of S) o.vis=o!==s&&Math.hypot(o.pos[0]-s.pos[0],o.pos[1]-s.pos[1])<9&&sees(s,[o.pos[0],o.pos[1],o.floor+.05],.5);
  for(const h of D.details) h.vis=h.from.includes(s.id)}

let want=null; // the last place asked for wins, also while walking or loading
async function go(s,opt={}){
  if(!s) return; if(move){want=[s,opt];return} if(s===cur&&!opt.first){want=null;$('#wait').hidden=true;return} const ask=want=[s,opt]; stopHint(); $('#wait').hidden=false;
  try{await load(s)}catch{if(want!==ask) return;want=null;$('#wait').hidden=true;toast('This view did not load. Check the connection and try again.');return}
  if(want!==ask||move) return; want=null; $('#wait').hidden=true;
  if(!cur||calm&&!opt.first||opt.first){cur=s;[yaw,pitch]=aim(s,s.look);if(opt.intro){if(cam.aspect>1.2)yaw-=.3;else{pitch-=.26;yaw+=.03;fov=tfov=92}}tyaw=yaw;tpitch=pitch;arrive();return}
  const dist=V(...cur.pos).distanceTo(V(...s.pos)); move={a:cur,b:s,t:0,len:Math.min(2.6,Math.max(1,.65+dist*.28))*(auto?1.35:1),y0:yaw,p0:pitch};
  // long or blocked walks: move a short way out of one stop and a short way into the next, so the camera never passes through furniture
  move.far=dist>2.9||!s.vis?Math.min(.3,1.1/dist):0; const direct=opt.keep; [move.y1,move.p1]=direct?[yaw,pitch*.6]:aim(s,s.look); move.y1=near(yaw,move.y1); tfov=F0(); dirty=true;
}
function arrive(){links(cur); $('#name').textContent=cur.name; document.querySelectorAll('#stops button').forEach(b=>b.setAttribute('aria-current',b.dataset.id===cur.id)); const c=$('#stops [aria-current=true]'); c?.scrollIntoView({block:'nearest',inline:'center',behavior:calm?'auto':'smooth'});
  document.querySelectorAll('#map button').forEach(b=>b.classList.toggle('on',b.dataset.id===cur.id)); history.replaceState(null,'','#'+cur.id); sharpen(cur); autoT=0; dirty=true;
  S.filter(o=>o.vis).sort((a,b)=>V(...a.pos).distanceTo(V(...cur.pos))-V(...b.pos).distanceTo(V(...cur.pos))).slice(0,phone?2:4).forEach(o=>load(o).catch(()=>{}))}

function step(y){ // walk in a direction: nearest visible stop inside a 55 degree cone
  const f=V(Math.sin(y),Math.cos(y),0); let best=null,bs=1e9;
  for(const o of S) if(o.vis){const d=V(o.pos[0]-cur.pos[0],o.pos[1]-cur.pos[1],0),l=d.length(),c=d.dot(f)/l; const w=l*(1+4*(1-c)); if(c>.57&&w<bs){bs=w;best=o}}
  if(best) go(best,{keep:true})}

// input
const el=$('#view'), P=new Map(); let moved=0,pinch=0,vx=0,vy=0;
const ray=e=>{const r=el.getBoundingClientRect();return V((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2,.5).unproject(cam).sub(cam.position).normalize()};
el.addEventListener('pointerdown',e=>{el.setPointerCapture(e.pointerId);P.set(e.pointerId,[e.clientX,e.clientY]);if(P.size===1)moved=0;vx=vy=0;setAuto(false)});
el.addEventListener('pointermove',e=>{const q=P.get(e.pointerId); if(!q) return; const dx=e.clientX-q[0],dy=e.clientY-q[1]; P.set(e.pointerId,[e.clientX,e.clientY]);
  if(P.size===2){const [a,b]=[...P.values()],l=Math.hypot(a[0]-b[0],a[1]-b[1]); if(pinch) tfov=clampF(tfov*pinch/l); pinch=l; moved=99; dirty=true; return}
  moved+=Math.abs(dx)+Math.abs(dy); const k=cam.fov*Math.PI/180/el.clientHeight; vx=-dx*k; vy=dy*k; tyaw+=vx; tpitch=clampP(tpitch+vy); dirty=true; if(moved>30) stopHint()});
const up=e=>{const had=P.delete(e.pointerId); if(P.size<2) pinch=0; if(!had||P.size||e.type==='pointercancel') return;
  if(moved<8&&cur&&!move){const d=ray(e),pt=d.clone().multiplyScalar(depthAt(cur,d)).add(cam.position); let b=null,bd=2.4; for(const o of S) if(o.vis){const l=Math.hypot(o.pos[0]-pt.x,o.pos[1]-pt.y); if(l<bd){bd=l;b=o}} if(b) go(b,{keep:true}); else step(Math.atan2(d.x,d.y))}
  else if(!calm){tyaw+=vx*7;tpitch=clampP(tpitch+vy*7);dirty=true}};
el.addEventListener('pointerup',up); el.addEventListener('pointercancel',up);
el.addEventListener('wheel',e=>{e.preventDefault();tfov=clampF(tfov*Math.exp(e.deltaY*.0011));setAuto(false);dirty=true},{passive:false});
const clampP=p=>Math.max(-1.25,Math.min(1.25,p)), clampF=f=>Math.max(28,Math.min(phone?92:88,f));
addEventListener('keydown',e=>{ if($('#detail').open||e.ctrlKey||e.metaKey||e.altKey) return; const k=e.key.toLowerCase(),t={w:0,arrowup:0,s:Math.PI,arrowdown:Math.PI,a:-Math.PI/2,d:Math.PI/2}[k];
  if(t!==undefined&&cur&&!move){e.preventDefault();setAuto(false);step(yaw+t)} else if(k==='arrowleft'||k==='q'){tyaw-=.45;dirty=true;setAuto(false)} else if(k==='arrowright'||k==='e'){tyaw+=.45;dirty=true;setAuto(false)}});

// interface
for(const s of S){const b=document.createElement('button');b.textContent=s.name;b.dataset.id=s.id;b.onclick=()=>{setAuto(false);go(s)};$('#stops').append(b);
  const m=document.createElement('button');m.dataset.id=s.id;m.title=s.name;m.setAttribute('aria-label','Go to '+s.name);const [x0,y0,x1,y1]=D.map.box;m.style.left=(s.pos[0]-x0)/(x1-x0)*100+'%';m.style.top=(y1-s.pos[1])/(y1-y0)*100+'%';m.onclick=b.onclick;$('#map div').append(m)}
const cone=$('#cone');
function setAuto(v){if(auto===v)return;auto=v;autoT=0;$('#play').setAttribute('aria-pressed',v);$('#play').textContent=v?'Stop tour':'Play tour';dirty=true}
$('#play').onclick=()=>setAuto(!auto);
$('#mapbtn').onclick=()=>{const o=$('#map').hidden;$('#map').hidden=!o;$('#mapbtn').setAttribute('aria-expanded',o)};
$('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.(); if(!document.documentElement.requestFullscreen) $('#full').hidden=true;
const dl=$('#detail'); function openDetail(h){setAuto(false);$('#dimg').src=`detail/${h.img}.webp`;$('#dimg').alt=h.name+', close view in the booth';$('#dname').textContent=h.name;$('#dshot').classList.remove('zoom');dl.showModal()}
$('#dclose').onclick=()=>dl.close(); dl.onclick=e=>{if(e.target===dl)dl.close()};
$('#dshot').onclick=e=>{const b=$('#dshot'),r=b.getBoundingClientRect();b.style.setProperty('--x',(e.clientX-r.left)/r.width*100+'%');b.style.setProperty('--y',(e.clientY-r.top)/r.height*100+'%');b.classList.toggle('zoom')};
let tt;function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,4500)}
const stopHint=()=>$('#hint').classList.add('off');
$('#enter').onclick=()=>{document.body.classList.add('in');$('#intro').inert=true;$('#ui').inert=false;go(byId[D.enter]);setTimeout(stopHint,9000)};

const ease=t=>t*t*t*(t*(t*6-15)+10); let last=0; const tmp=V(0,0,0);
function size(){const w=innerWidth,h=innerHeight;R.setSize(w,h,false);cam.aspect=w/h;dirty=true} addEventListener('resize',size);size();
function frame(now){requestAnimationFrame(frame); const dt=Math.min(.12,(now-last)/1000);last=now; if(!cur) return;
  if(move){move.t+=dt/move.len;const e=ease(Math.min(1,move.t));cam.position.lerpVectors(V(...move.a.pos),V(...move.b.pos),e);yaw=tyaw=move.y0+(move.y1-move.y0)*e;pitch=tpitch=move.p0+(move.p1-move.p0)*e;move.e=e;dirty=true;if(move.t>=1){cur=move.b;move=null;arrive();if(want){const n=want;want=null;go(...n)}}}
  else cam.position.set(...cur.pos);
  if(auto&&!move){autoT+=dt;tyaw+=dt*.11;dirty=true;if(autoT>5.5){const n=D.route[(D.route.indexOf(cur.id)+1)%D.route.length];autoT=0;go(byId[n])}}
  const k=1-Math.exp(-dt*13);yaw+=(tyaw-yaw)*k;pitch+=(tpitch-pitch)*k;fov+=(tfov-fov)*k;if(Math.abs(tyaw-yaw)+Math.abs(tpitch-pitch)+Math.abs(tfov-fov)*.01>1e-4)dirty=true;
  for(const s of S){const o=!move&&s.vis&&document.body.classList.contains('in')?.82:0;if(Math.abs(s.rm.opacity-o)>.01){s.rm.opacity+=(o-s.rm.opacity)*Math.min(1,dt*7);dirty=true}}
  if(!dirty) return; dirty=false;
  cam.fov=cam.aspect<1?Math.min(106,fov*1.12):fov; cam.updateProjectionMatrix(); cam.lookAt(tmp.copy(cam.position).add(look(yaw,pitch))); cam.updateMatrixWorld();
  R.clear(); if(!move) sky(cur,1); else {const st=THREE.MathUtils.smoothstep,A=V(...move.a.pos),B=V(...move.b.pos),at=f=>{cam.position.lerpVectors(A,B,f);cam.updateMatrixWorld()},e=move.e;
    if(move.far) at(e*move.far); sky(move.a,1); move.a.mat.uniforms.a.value=1; R.render(move.a.scene,cam); R.clearDepth();
    if(move.far){at(1-(1-e)*move.far);const f=st(e,.22,.72);sky(move.b,f);move.b.mat.uniforms.a.value=f;R.render(move.b.scene,cam);at(e)}
    else {sky(move.b,st(e,.4,.92)); move.b.mat.uniforms.a.value=st(e,.15,.6); R.render(move.b.scene,cam)}} R.clearDepth(); R.render(ringScene,cam);
  const w=innerWidth,h=innerHeight; for(const d of D.details){let on=!move&&d.vis&&document.body.classList.contains('in');if(on){tmp.set(...d.at).project(cam);on=tmp.z<1&&Math.abs(tmp.x)<.96&&Math.abs(tmp.y)<.86;if(on)d.el.style.transform=`translate(${(tmp.x+1)/2*w}px,${(1-tmp.y)/2*h}px)`}d.el.classList.toggle('on',on);d.el.tabIndex=on?0:-1}
  const [x0,y0,x1,y1]=D.map.box;cone.style.left=(cam.position.x-x0)/(x1-x0)*100+'%';cone.style.top=(y1-cam.position.y)/(y1-y0)*100+'%';cone.style.transform=`rotate(${yaw}rad)`;
}
$('#ui').inert=true; const start=byId[location.hash.slice(1)];
await go(byId[D.first],{first:true,intro:!start}); document.body.classList.add('ready'); load(byId[D.enter]).catch(()=>{});
if(matchMedia('(max-width:760px)').matches){$('#map').hidden=true;$('#mapbtn').setAttribute('aria-expanded',false)}
if(start){document.body.classList.add('in');$('#intro').inert=true;$('#ui').inert=false;go(start,{first:true})}
window.tour={go:id=>go(byId[id]),state:()=>({cur:cur?.id,moving:!!move,yaw,pitch,fov,hi:cur?.hi}),stops:S.map(s=>s.id)};
requestAnimationFrame(frame);
