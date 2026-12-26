/* 3D flight along the planned route over satellite imagery. Uses the app's globals: DEM, TileDB, CFG, routeTurns, inverse, interp, ... */
import {WebGLRenderer,Scene,PerspectiveCamera,Mesh,BufferGeometry,BufferAttribute,MeshBasicMaterial,Texture,Fog,Color,Frustum,Matrix4,Sphere,Vector3,SphereGeometry,CylinderGeometry,Line,LineBasicMaterial,BackSide,SRGBColorSpace,LinearMipmapLinearFilter,LinearFilter} from 'three';
const RAD=Math.PI/180, C=40075016.686, MAXZ=17, ROOTZ=9, DEMZ=12;
const QUAL={low:{k:1.5,dpr:.8,far:45000},mid:{k:2.2,dpr:1,far:70000},high:{k:3.2,dpr:1.5,far:100000}};
const DEFS={q:'mid',mode:'agl',h:600,v:null,bright:1.12,labels:true,src:'esri',mult:1};
const KN={city:['город','city'],town:['город','town'],village:['посёлок','village'],peak:['вершина','peak'],station:['станция','station'],aerodrome:['аэродром','aerodrome'],water:['водоём','lake'],river:['река','river'],canal:['канал','canal'],rail:['железная дорога','railway'],road:['автодорога','road'],power:['ЛЭП','power line'],mast:['мачта','mast'],chimney:['труба','chimney'],tower:['башня','tower'],wpt:['ППМ','waypoint']};

const S2='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg', fill=(u,z,x,y)=>u.replace('{z}',z).replace('{x}',x).replace('{y}',y).replace('{s}','a');
/* flown line with running distance */
function trackOf(route){ const pts=routePts(route), RT=routeTurns(route), track=[]; let s=0; const Ln=RT.line&&RT.line.length>1?RT.line:pts.map(p=>[p.lat,p.lon]); Ln.forEach((p,i)=>{ if(i){ const d=inverse(Ln[i-1][0],Ln[i-1][1],p[0],p[1]).dist; if(d<1) return; s+=d; } track.push([p[0],p[1],s]); });
  const LEN=track[track.length-1][2];
  const at=s=>{ s=clamp(s,0,LEN); let a=0,b=track.length-1; while(b-a>1){ const m=(a+b)>>1; if(track[m][2]<=s) a=m; else b=m; } const p=track[a],q=track[b],f=(s-p[2])/Math.max(1e-6,q[2]-p[2]); return [p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f]; };
  return {track,LEN,at}; }
/* landmarks are asked in parts of 80 km, each part is kept for the next time */
function lmParts(at,LEN){ const step=[], N=20, parts=[]; for(let s=0;s<LEN;s+=4000) step.push(at(s)); step.push(at(LEN)); for(let i=0;i<step.length-1;i+=N){ const P=step.slice(i,i+N+1).map(q=>q[0].toFixed(3)+','+q[1].toFixed(3)).join(','); parts.push([P,'osm1/'+P]); } return parts; }
async function lmPart([P,key]){ const c=await TileDB.get(key); if(c) try{ return JSON.parse(await c.text()); }catch(e){} if(navigator.onLine===false) return null; const r=x=>`(around:${x},${P})`;
  const j=await ovp(`[out:json][timeout:50];(node${r(12000)}[place~"^(city|town|village)$"];node${r(9000)}[natural=peak][name];node${r(6000)}[railway=station];nwr${r(4000)}[man_made~"^(chimney|mast|communications_tower|water_tower)$"];wr${r(7000)}[natural=water][name];);out tags center qt 3000;(way${r(400)}[waterway~"^(river|canal)$"];way${r(400)}[railway=rail][!service];way${r(400)}[highway~"^(motorway|trunk|primary|secondary)$"];way${r(400)}[power=line];);out tags geom qt 3000;`); if(!j) return null; TileDB.put(key,new Blob([JSON.stringify(j.elements)])); return j.elements; }
async function ovp(q){ const U=['https://overpass-api.de/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.private.coffee/api/interpreter']; const ac=new AbortController(), one=async(u,w)=>{ await new Promise(r=>setTimeout(r,w)); if(ac.signal.aborted) throw 0; const r=await fetch(u,{method:'POST',body:new URLSearchParams({data:q}),signal:ac.signal}); if(!r.ok) throw r.status; const j=await r.json(); if(!j.elements||/timed out|error/i.test(j.remark||'')) throw 1; return j; };
  const T=setTimeout(()=>ac.abort(),65000); try{ return await Promise.any(U.map((u,i)=>one(u,i*2500))); }catch(e){ return null; }finally{ clearTimeout(T); ac.abort(); } }
/* everything the 3D flight along the route needs: names in TileDB; what is missing is downloaded */
const ESRI=(z,x,y)=>`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`;
/* w = half-width of the strip, km. w>0: detailed imagery: zoom 17 within 5 km of the route, 16 within 10 km, 15 up to the edge of the strip; w=0: 10 m imagery only.
   A tile of zoom z is drawn while the eye is nearer than 3.2 sizes of its parent, so that much is added to the strip. */
function need(route,w){ const {at,LEN}=trackOf(route), add=new Set(), put=(pre,z,la,lo,r)=>{ const d=r/111195, e=d/Math.cos(la*RAD), a=DEM.xy(la+d,lo-e,z), b=DEM.xy(la-d,lo+e,z); for(let y=Math.floor(a[1]);y<=Math.floor(b[1]);y++) for(let x=Math.floor(a[0]);x<=Math.floor(b[0]);x++) add.add(pre+'/'+z+'/'+x+'/'+y); };
  const W=w*1000, step=w?1000:3000; for(let s=0,i=0;s<=LEN+step-1;s+=step,i++){ const p=at(s); if(!w||i%3===0||s>=LEN){ put('dem',12,p[0],p[1],w?25000+W:14000); for(const [z,r] of [[9,70000],[10,40000],[11,25000]]){ put('dem',z,p[0],p[1],r+W); put(w?'esri':'s2',z,p[0],p[1],r+W); } }
    if(!w){ put('s2',12,p[0],p[1],16000); put('s2',13,p[0],p[1],10000); put('s2',14,p[0],p[1],6000); } else for(let z=12;z<=MAXZ;z++) if(z>14||i%3===0||s>=LEN) put('esri',z,p[0],p[1],Math.min(W,z===17?5000:z===16?10000:W)+Math.min(26000,C*Math.cos(p[0]*RAD)/2**(z-1)*3.2)); }
  return {at,LEN,A:[...add].sort((a,b)=>+a.split('/')[1]-+b.split('/')[1])}; }
const estimate=(route,w)=>{ const {A}=need(route,w); let b=0; for(const k of A) b+=k[0]==='d'?42e3:k[0]==='s'?19e3:/^esri\/1[67]/.test(k)?ESZ[1]:ESZ[0]; return {n:A.length,b}; }, ESZ=[21e3,15e3];
async function files(route,prog,stop,w=0){ const {at,LEN,A}=need(route,w); if(A.length>250000) throw new Error(TR('Маршрут слишком длинный для такой подробности. Выберите полосу уже.','The route is too long for this detail.'));
  const keys=[], P=lmParts(at,LEN), none=new Set(), NO=k=>'osm1/none/'+k; let i=0, done=0, miss=0, bytes=0, bad=null;
  const lm=(async()=>{ for(const p of P){ if(stop()) return; if(await lmPart(p)) keys.push(p[1]); } })();
  const run=async()=>{ while(i<A.length&&!stop()&&!bad){ const k=A[i++], [p,z,x,y]=k.split('/'), up=p+'/'+(z-1)+'/'+(x>>1)+'/'+(y>>1); let ok=0;
      if(none.has(up)){ none.add(k); prog(++done/A.length,bytes); continue; } /* no larger picture of this place exists */
      if(await TileDB.countK(k)) ok=1; else if(p==='esri'&&await TileDB.countK(NO(k))) ok=2;
      if(!ok&&navigator.onLine!==false) for(let t=0;t<3&&!ok&&!stop();t++){ const c=new AbortController(), t0=Date.now(), iv=setInterval(()=>{ if(stop()||Date.now()-t0>60000) c.abort(); },300); try{ const r=await fetch(p==='dem'?DEM.url(z,x,y):p==='esri'?ESRI(z,x,y):fill(S2,z,x,y),{signal:c.signal}); if(p==='esri'&&r.status===404) ok=2; else if(r.ok){ const b=await r.blob(); if(!b.size||(p!=='dem'&&!/image/.test(b.type))) throw 0; try{ await TileDB.putAll([[k,b]]); }catch(e){ bad=new Error('quota'); break; } bytes+=b.size; ok=1; } else await new Promise(q=>setTimeout(q,700*(t+1))); }catch(e){ if(!stop()) await new Promise(q=>setTimeout(q,400*(t+1))); }finally{ clearInterval(iv); } }
      if(ok===2){ none.add(k); if(!(await TileDB.countK(NO(k)))) await TileDB.putAll([[NO(k),new Blob(['0'])]]); keys.push(NO(k)); } else if(ok) keys.push(k); else miss++; prog(++done/A.length,bytes); } };
  await Promise.all([1,2,3,4,5,6,7,8].map(run)); if(bad) throw bad; let go=true; lm.finally(()=>{ go=false; }); while(go&&!stop()) await new Promise(r=>setTimeout(r,150)); return {keys,miss}; }

/* live: undefined = training flight with its own controls, 'sim' = the app's simulation, 'gps' = the real flight */
window.FMN3D=function(route,live){
  const opt=Object.assign({},DEFS,lsGet('fmn.fly3.v1')||{}), saveOpt=()=>lsSet('fmn.fly3.v1',opt);
  const pts=routePts(route), legs0=routeLegs(route), calc=ishCalc(route); if(pts.length<2) return;
  const {track,LEN,at}=trackOf(route), lat0=(Math.min(...track.map(p=>p[0]))+Math.max(...track.map(p=>p[0])))/2, lon0=track[0][1], K0=C*Math.cos(lat0*RAD);
  const my=la=>(1-Math.log(Math.tan(la*RAD)+1/Math.cos(la*RAD))/Math.PI)/2, my0=my(lat0), WX=lo=>(lo-lon0)/360*K0, WZ=la=>(my(la)-my0)*K0;
  const nearest=(la,lo)=>{ const cx=Math.cos(la*RAD)*111195, cy=111195; let best=1e12,bs=0,side=0; for(let i=1;i<track.length;i++){ const p=track[i-1],q=track[i], ax=(p[1]-lo)*cx, ay=(p[0]-la)*cy, dx=(q[1]-p[1])*cx, dy=(q[0]-p[0])*cy, f=clamp(-(ax*dx+ay*dy)/(dx*dx+dy*dy||1),0,1), ex=ax+f*dx, ey=ay+f*dy, d=ex*ex+ey*ey; if(d<best){ best=d; bs=p[2]+(q[2]-p[2])*f; side=dx*-ay-dy*-ax>0?-1:1; } } return {d:Math.sqrt(best),s:bs,side}; };
  const wps=pts.map((p,i)=>{ if(i===0) return {n:p.name,p,s:0}; if(i===pts.length-1) return {n:p.name,p,s:LEN}; return {n:p.name,p,s:nearest(p.lat,p.lon).s}; }); for(let i=1;i<wps.length;i++) if(wps[i].s<wps[i-1].s) wps[i].s=wps[i-1].s;
  if(opt.v==null) opt.v=0;

  /* ---------- page ---------- */
  const el=document.createElement('div'); el.className='f3'; el.innerHTML=`<canvas class="f3c"></canvas><div class="f3l"></div><svg class="f3h" viewBox="-100 -60 200 120" aria-hidden="true"><path d="M-14 0H-5L0 5 5 0H14" /></svg>
  <div class="f3t"><button data-f="x" aria-label="${TR('Закрыть','Close')}">✕</button><div class="f3d" id="f3d"></div><button data-f="set" aria-label="${TR('Настройки','Settings')}">☰</button></div>
  <div class="f3w" hidden></div><canvas class="f3m" width="190" height="190"></canvas><div class="f3n"></div>
  <div class="f3b"><div class="f3s"><input type="range" min="0" max="1000" value="0" aria-label="${TR('Место на маршруте','Position on route')}"><div class="f3k">${wps.map(w=>`<i style="left:${w.s/LEN*100}%"></i>`).join('')}</div></div>
   <div class="f3r"><button data-f="prev" title="${TR('Предыдущий ППМ','Previous waypoint')}">⏮</button><button data-f="play" class="on"></button><button data-f="next" title="${TR('Следующий ППМ','Next waypoint')}">⏭</button><button data-f="mult">×1</button><span class="f3g"></span><button data-f="L">◀ ${TR('Влево','Left')}</button><button data-f="F">▲ ${TR('Вперёд','Ahead')}</button><button data-f="R">${TR('Вправо','Right')} ▶</button><button data-f="D">▼ ${TR('Вниз','Down')}</button><span class="f3g"></span><button data-f="man">${TR('Ручное','Manual')}</button></div>
   <div class="f3p" hidden><button data-h="l">◀</button><button data-h="u">▲</button><button data-h="d">▼</button><button data-h="r">▶</button></div></div>
  <aside class="f3a" hidden></aside><div class="f3at"></div>`; el.classList.toggle('f3gps',live==='gps'); document.body.appendChild(el);
  const $e=s=>el.querySelector(s), cv=$e('.f3c'), side=$e('.f3a');

  /* ---------- scene ---------- */
  let ren; try{ ren=new WebGLRenderer({canvas:cv,antialias:opt.q!=='low',powerPreference:'high-performance'}); }catch(e){ el.remove(); toast(TR('Это устройство не поддерживает 3D (WebGL).','3D (WebGL) is not available on this device.'),true); return; }
  const scene=new Scene(), cam=new PerspectiveCamera(60,1,8,160000), HZ=new Color('#bfd6ea'); scene.fog=new Fog(HZ,20000,70000); scene.background=HZ; cam.rotation.order='YXZ';
  const sky=new Mesh(new SphereGeometry(90000,24,16),new MeshBasicMaterial({side:BackSide,fog:false,vertexColors:true,depthWrite:false})); { const p=sky.geometry.attributes.position, c=new Float32Array(p.count*3), a=new Color('#bfd6ea'), b=new Color('#3f7fc4'); for(let i=0;i<p.count;i++){ const u=clamp(p.getY(i)/90000*1.7,0,1), q=a.clone().lerp(b,Math.pow(u,.7)); c.set([q.r,q.g,q.b],i*3); } sky.geometry.setAttribute('color',new BufferAttribute(c,3)); } sky.renderOrder=-1; scene.add(sky);
  let Q=QUAL[opt.q], scale=1; const size=()=>{ const w=el.clientWidth,h=el.clientHeight; ren.setPixelRatio(Math.min(devicePixelRatio||1,Q.dpr)*scale); ren.setSize(w,h,false); cam.aspect=w/h; cam.updateProjectionMatrix(); scene.fog.near=Q.far*.25; scene.fog.far=Q.far; };
  const RO=new ResizeObserver(size); RO.observe(el); size();
  const bright={value:opt.bright}, maxAni=Math.min(8,ren.capabilities.getMaxAnisotropy());

  /* ---------- imagery ---------- */
  const locals=Object.keys(LAYERS).filter(k=>k.startsWith('local:')); const SRC=[['esri',TR('Спутник Esri (подробно)','Esri imagery (detailed)')],['s2','Sentinel-2 (10 м)']].concat(LAYERS.custom&&CFG.customUrl?[['custom',TR('Свой сервер','Own server')]]:[],locals.map(k=>[k,LAYERS[k].name])); if(!SRC.some(q=>q[0]===opt.src)) opt.src='esri';
  const maxOf=k=>k==='esri'?MAXZ:k==='s2'?14:Math.min(18,LAYERS[k].max||16);
  async function blobOf(z,x,y,sig){ const k=opt.src, key=`/${z}/${x}/${y}`; let b=await TileDB.get(k+key); if(b) return b;
    const net=async u=>{ const r=await fetch(u,{signal:sig}); if(!r.ok) return r.status===404?false:null; const q=await r.blob(); return /image/.test(q.type)?q:null; };
    if(k.startsWith('local:')||navigator.onLine!==false) try{ b=await net(k==='esri'?ESRI(z,x,y):k==='s2'?fill(S2,z,x,y):k==='custom'?fill(CFG.customUrl,z,x,y):fill(LAYERS[k].url,z,x,y)); if(b||b===false) return b; }catch(e){ if(e.name==='AbortError') throw e; }
    if(k==='esri'&&z<=14) return await TileDB.get('s2'+key); return null; }

  /* ---------- quadtree of ground tiles ---------- */
  const nodes=new Map(), groups=new Map(); let active=0, frameNo=0, want=[]; const IDX={};
  function index(n){ if(IDX[n]) return IDX[n]; const a=[],w=n+1; for(let j=0;j<n;j++) for(let i=0;i<n;i++){ const p=j*w+i; a.push(p,p+w,p+1,p+1,p+w,p+w+1); }
    const ring=[]; for(let i=0;i<n;i++) ring.push(i); for(let j=0;j<n;j++) ring.push(j*w+n); for(let i=n;i>0;i--) ring.push(n*w+i); for(let j=n;j>0;j--) ring.push(j*w); const b=w*w; ring.forEach((p,i)=>{ const q=ring[(i+1)%ring.length], P=b+i, R=b+(i+1)%ring.length; a.push(p,q,P,q,R,P); }); return IDX[n]={ix:new BufferAttribute(new Uint16Array(a),1),ring}; }
  const node=(z,x,y)=>{ const k=z+'/'+x+'/'+y; let n=nodes.get(k); if(!n){ const X=(x/2**z-(lon0+180)/360)*K0, Z=(y/2**z-my0)*K0, S=K0/2**z; n={k,z,x,y,X,Z,S,st:0,mesh:null,lo:0,hi:1500,seen:0}; nodes.set(k,n); } n.seen=frameNo; return n; };
  async function load(n){ active++; n.st=1; n.ac=new AbortController(); try{
      const dz=Math.min(DEMZ,n.z), f=2**(n.z-dz), dx=Math.floor(n.x/f), dy=Math.floor(n.y/f);
      const [b,dem]=await Promise.all([blobOf(n.z,n.x,n.y,n.ac.signal),DEM.get(dz,dx,dy)]); if(dead) return;
      if(!b){ n.st=b===false?3:4; n.fail=performance.now(); return; }
      const im=await createImageBitmap(b,{imageOrientation:'flipY'}); if(dead){ im.close(); return; }
      const T=new Texture(im); T.flipY=false; T.colorSpace=SRGBColorSpace; T.minFilter=LinearMipmapLinearFilter; T.magFilter=LinearFilter; T.anisotropy=maxAni; T.needsUpdate=true;
      const N=n.z>=16?8:16, {ix,ring}=index(N), w=N+1, V=w*w+ring.length, P=new Float32Array(V*3), U=new Float32Array(V*2), L=new Float32Array(V*3), step=n.S/N, g=(u,v)=>{ if(!dem) return 0; const a=clamp(u*256-.5,0,255),c=clamp(v*256-.5,0,255),i=Math.min(254,a|0),j=Math.min(254,c|0),s=a-i,t=c-j; return (dem[j*256+i]*(1-s)+dem[j*256+i+1]*s)*(1-t)+(dem[j*256+256+i]*(1-s)+dem[j*256+257+i]*s)*t; };
      const u0=n.x/f-dx, v0=n.y/f-dy, du=1/f/N; let lo=1e9,hi=-1e9; const e=Math.max(du,1/256), em=e*K0/2**dz*2;
      for(let j=0;j<w;j++) for(let i=0;i<w;i++){ const p=j*w+i, a=u0+i*du, c=v0+j*du, h=g(a,c); P[p*3]=i*step; P[p*3+1]=h; P[p*3+2]=j*step; U[p*2]=i/N; U[p*2+1]=1-j/N; if(h<lo) lo=h; if(h>hi) hi=h;
        const nx=(g(a-e,c)-g(a+e,c))/em, nz=(g(a,c-e)-g(a,c+e))/em, sh=clamp(1+(-nx*.5-nz*.35)*.55,.72,1.22); L[p*3]=L[p*3+1]=L[p*3+2]=sh; }
      const sk=n.S*.04+15; ring.forEach((p,i)=>{ const q=w*w+i; P[q*3]=P[p*3]; P[q*3+1]=P[p*3+1]-sk; P[q*3+2]=P[p*3+2]; U[q*2]=U[p*2]; U[q*2+1]=U[p*2+1]; L[q*3]=L[q*3+1]=L[q*3+2]=L[p*3]; });
      const G=new BufferGeometry(); G.setIndex(ix); G.setAttribute('position',new BufferAttribute(P,3)); G.setAttribute('uv',new BufferAttribute(U,2)); G.setAttribute('color',new BufferAttribute(L,3)); G.boundingSphere=new Sphere(new Vector3(n.S/2,(lo+hi)/2,n.S/2),Math.hypot(n.S*.71,(hi-lo)/2+sk));
      const M=new MeshBasicMaterial({map:T,vertexColors:true}); M.onBeforeCompile=s=>{ s.uniforms.uB=bright; s.fragmentShader='uniform float uB;\n'+s.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nvec3 c0=diffuseColor.rgb; float l0=dot(c0,vec3(.3,.59,.11)); c0=mix(vec3(l0),c0,1.22); c0=pow(max(c0,0.),vec3(.94))*uB*1.08; diffuseColor.rgb=c0;'); }; M.customProgramCacheKey=()=>'g';
      const m=new Mesh(G,M); m.position.set(n.X,0,n.Z); m.visible=false; m.matrixAutoUpdate=false; m.updateMatrix(); scene.add(m); n.mesh=m; n.lo=lo; n.hi=hi; n.st=dem?2:2; n.noDem=!dem;
    }catch(e){ n.st=n.st===1?0:n.st; if(e.name!=='AbortError'){ n.st=4; n.fail=performance.now(); } }finally{ active--; } }
  function drop(n){ if(n.ac&&n.st===1) n.ac.abort(); if(n.mesh){ scene.remove(n.mesh); n.mesh.geometry.dispose(); n.mesh.material.map.image.close&&n.mesh.material.map.image.close(); n.mesh.material.map.dispose(); n.mesh.material.dispose(); } nodes.delete(n.k); }
  const fr=new Frustum(), pm=new Matrix4(), sp=new Sphere(); let shown=[];
  const distTo=n=>{ const p=cam.position, dx=Math.max(n.X-p.x,0,p.x-n.X-n.S), dz=Math.max(n.Z-p.z,0,p.z-n.Z-n.S), dy=Math.max(0,p.y-n.hi); return Math.hypot(dx,dy,dz); };
  const vis=n=>{ sp.center.set(n.X+n.S/2,(n.lo+n.hi)/2,n.Z+n.S/2); sp.radius=Math.hypot(n.S*.71,(n.hi-n.lo)/2+100); return fr.intersectsSphere(sp); };
  function ask(n,d,v){ if(n.st===0||(n.st===4&&performance.now()-n.fail>8000)) want.push([(v?0:1e6)+d/n.S*3-(20-n.z)*2,n]); }
  function walk(n){ const d=distTo(n); if(d>Q.far) return true; const v=vis(n); n.seen=frameNo; n.vis=v; ask(n,d,v);
    if(n.z<maxOf(opt.src)&&d<n.S*Q.k&&(v||d<n.S)){ const ch=[0,1,2,3].map(i=>node(n.z+1,n.x*2+(i&1),n.y*2+(i>>1))); ch.forEach(c=>{ c.lo=Math.min(c.lo,n.lo); if(!c.mesh) c.hi=n.hi; });
      if(ch.every(c=>c.st===2||!vis(c))){ ch.forEach(walk); return true; } if(!ch.some(c=>c.st===3)) ch.forEach(c=>{ c.seen=frameNo; ask(c,distTo(c),vis(c)); }); }
    if(n.mesh&&v) shown.push(n); return !!n.mesh; }
  function ground(){ frameNo++; want=[]; const old=shown; shown=[]; cam.updateMatrixWorld(); pm.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse); fr.setFromProjectionMatrix(pm);
    const s=K0/2**ROOTZ, cx=(lon0+180)/360*2**ROOTZ+cam.position.x/s, cy=my0*2**ROOTZ+cam.position.z/s, r=Math.ceil(Q.far/s); for(let y=Math.floor(cy)-r;y<=Math.floor(cy)+r;y++) for(let x=Math.floor(cx)-r;x<=Math.floor(cx)+r;x++) walk(node(ROOTZ,x,y));
    old.forEach(n=>{ if(n.mesh) n.mesh.visible=false; }); shown.forEach(n=>{ n.mesh.visible=true; }); want.sort((a,b)=>a[0]-b[0]); for(const [,n] of want){ if(active>=10) break; load(n); }
    if(nodes.size>420||frameNo%60===0) for(const n of [...nodes.values()]) if(frameNo-n.seen>(nodes.size>420?20:240)) drop(n); }
  const hAt=(la,lo)=>{ for(const z of [DEMZ,11,10,ROOTZ]){ const h=DEM.at(la,lo,z); if(h!=null) return h; } return null; };

  /* ---------- landmarks ---------- */
  let LM=[], lmState='load'; const base=()=>wps.map(w=>({k:'wpt',n:w.n,la:w.p.lat,lo:w.p.lon,s:w.s,off:0,side:0})).concat(LIB.ads.filter(a=>Math.abs(a.lat-lat0)<6).map(a=>{ const q=nearest(a.lat,a.lon); return {k:'aerodrome',n:a.icao&&a.name!==a.icao?a.name+' '+a.icao:a.name,la:a.lat,lo:a.lon,s:q.s,off:q.d,side:q.side}; }).filter(a=>a.off<15000&&!wps.some(w=>inverse(w.p.lat,w.p.lon,a.la,a.lo).dist<1500)));
  let lmRun=0;
  async function landmarks(){ const run=++lmRun, parts=lmParts(at,LEN), got=new Array(parts.length).fill(null); LM=base();
    /* busy servers are asked again */
    for(let turn=0;turn<3;turn++){ for(let i=0;i<parts.length;i++){ if(got[i]) continue; got[i]=await lmPart(parts[i]);
        if(dead||run!==lmRun) return; if(got[i]){ parse(got.filter(Boolean).flat()); listHtml(); } }
      if(got.every(Boolean)||navigator.onLine===false) break; await new Promise(r=>setTimeout(r,5000)); if(dead||run!==lmRun) return; }
    lmState=got.every(Boolean)?'ok':got.some(Boolean)?'part':'none'; listHtml(); }
  function parse(E){
    const out=[], seen=new Set(), nm=t=>t['name:'+(CFG.lang==='ru'?'ru':'en')]||t.name||t['name:en']||'';
    const cross=(g)=>{ const r=[]; for(let i=1;i<g.length;i++){ const a=g[i-1],b=g[i]; const na=nearest(a.lat,a.lon); if(na.d>30000) continue; for(let k=1;k<track.length;k++){ const p=track[k-1],q=track[k]; if(q[2]<na.s-9000||p[2]>na.s+9000) continue; const x1=p[1],y1=p[0],x2=q[1],y2=q[0],x3=a.lon,y3=a.lat,x4=b.lon,y4=b.lat, D=(x1-x2)*(y3-y4)-(y1-y2)*(x3-x4); if(!D) continue; const u=((x1-x3)*(y3-y4)-(y1-y3)*(x3-x4))/D, v=((x1-x3)*(y1-y2)-(y1-y3)*(x1-x2))/D; if(u>=0&&u<=1&&v>=0&&v<=1) r.push([y1+(y2-y1)*u,x1+(x2-x1)*u,p[2]+(q[2]-p[2])*u]); } } return r; };
    for(const e of E){ const t=e.tags||{}, id=e.type+e.id; if(seen.has(id)) continue; seen.add(id);
      if(e.geometry){ const k=t.waterway==='river'?'river':t.waterway==='canal'?'canal':t.railway?'rail':t.power?'power':'road'; if(t.tunnel&&t.tunnel!=='no') continue; for(const [la,lo,s] of cross(e.geometry)){ const n=k==='road'?(t.ref||nm(t)):nm(t)||(t.ref||''); if(out.some(o=>o.x&&o.k===k&&Math.abs(o.s-s)<(k==='canal'?900:500))) continue; out.push({k,n,la,lo,s,off:0,side:0,x:1}); } continue; }
      const la=e.lat??(e.center&&e.center.lat), lo=e.lon??(e.center&&e.center.lon); if(la==null) continue; const k=t.place||(t.natural==='peak'?'peak':t.natural==='water'?'water':t.railway?'station':t.man_made==='chimney'?'chimney':t.man_made==='water_tower'?'tower':'mast'), q=nearest(la,lo), n=nm(t); if((!n&&!['chimney','mast','tower'].includes(k))||(k==='village'&&q.d>7000)) continue; out.push({k,n,la,lo,s:q.s,off:q.d,side:q.side,pop:+t.population||0}); }
    LM=base().concat(out.filter(o=>o.k==='city'||o.off<6000||(o.s>1&&o.s<LEN-1))).sort((a,b)=>a.s-b.s); }
  const kn=k=>TR(...(KN[k]||[k,k])), lmName=o=>o.x?(o.k==='road'||o.k==='rail'||o.k==='power'?kn(o.k)+(o.n?' '+o.n:''):(o.n?kn(o.k)+' '+o.n:kn(o.k))):(o.n||kn(o.k)), km=m=>(m/1000).toFixed(1).replace('.',',')+' '+TR('км','km');
  const where=o=>o.k==='wpt'?'':o.x||o.off<250?TR('на линии пути','on track'):(o.side<0?TR('слева','left'):TR('справа','right'))+' '+km(o.off);
  const big=o=>o.k==='city'?0:o.k==='wpt'?0:o.k==='town'||o.k==='aerodrome'||o.k==='river'?1:o.k==='peak'||o.k==='water'||o.k==='rail'||o.k==='station'?2:3;

  /* labels in the picture */
  const lab=$e('.f3l'); let labs=[], labT=0; const v3=new Vector3();
  function pickLabels(){ if(!opt.labels){ labs=[]; lab.innerHTML=''; return; } const p=cam.position, c=[]; for(const o of LM){ const x=WX(o.lo), z=WZ(o.la), d=Math.hypot(x-p.x,z-p.z); if(d>(o.k==='city'||o.k==='peak'||o.k==='wpt'?32000:o.k==='town'||o.k==='aerodrome'?22000:o.x?9000:12000)) continue; const h=hAt(o.la,o.lo)??0, y=h+(o.k==='wpt'?450:o.x?20:60); v3.set(x,y,z).project(cam); if(v3.z>1||Math.abs(v3.x)>1.15||Math.abs(v3.y)>1.15) continue;
      let hid=false; for(let i=1;i<14&&!hid;i++){ const f=i/14, la=S.la+(o.la-S.la)*f, lo=S.lo+(o.lo-S.lo)*f, g=hAt(la,lo); if(g!=null&&g>p.y+(y-p.y)*f+25) hid=true; } if(!hid) c.push({o,x,y,z,d,r:d*(1+big(o)*.45)}); }
    c.sort((a,b)=>a.r-b.r); const put=[]; labs=[]; for(const q of c){ v3.set(q.x,q.y,q.z).project(cam); const X=v3.x*el.clientWidth/2,Y=v3.y*el.clientHeight/2,hw=lmName(q.o).length*4+14; if(put.some(r=>Math.abs(r[0]-X)<r[2]+hw&&Math.abs(r[1]-Y)<42)) continue; put.push([X,Y,hw]); labs.push(q); if(labs.length>=16) break; }
    lab.innerHTML=labs.map(q=>`<div class="k-${q.o.k}"><b>${esc(lmName(q.o))}</b><small>${km(q.d)}</small></div>`).join(''); moveLabels(); }
  function moveLabels(){ const w=el.clientWidth,h=el.clientHeight, ch=lab.children; labs.forEach((q,i)=>{ v3.set(q.x,q.y,q.z).project(cam); const e=ch[i]; if(!e) return; if(v3.z>1) e.style.display='none'; else{ e.style.display=''; e.style.transform=`translate(${(v3.x+1)/2*w}px,${(1-v3.y)/2*h}px) translate(-50%,-100%)`; } }); }

  /* waypoint poles and the course line near the aircraft */
  const pm1=new MeshBasicMaterial({color:'#ff2fb0',transparent:true,opacity:.75}), poles=wps.map(w=>{ const m=new Mesh(new CylinderGeometry(14,14,500,8),pm1); m.position.set(WX(w.p.lon),250,WZ(w.p.lat)); scene.add(m); return m; });
  const lg=new BufferGeometry(); lg.setAttribute('position',new BufferAttribute(new Float32Array(300*3),3)); const line=new Line(lg,new LineBasicMaterial({color:'#ff2fb0',transparent:true,opacity:.9})); line.frustumCulled=false; scene.add(line);
  function courseLine(){ const a=lg.attributes.position; let n=0; for(let s=Math.max(0,S.s-3000);s<=Math.min(LEN,S.s+26000)&&n<300;s+=100+Math.max(0,s-S.s)*.02){ const p=at(s), h=hAt(p[0],p[1]); if(h==null) continue; a.setXYZ(n++,WX(p[1]),h+12,WZ(p[0])); } a.needsUpdate=true; lg.setDrawRange(0,n); wps.forEach((w,i)=>{ const h=hAt(w.p.lat,w.p.lon); if(h!=null) poles[i].position.y=h+250; }); }
  /* a pole stays thin when it is close and disappears right next to the aircraft */
  const poleSize=()=>poles.forEach(m=>{ const d=Math.hypot(m.position.x-cam.position.x,m.position.z-cam.position.z), k=clamp(d/7000,.12,1.6); m.scale.set(k,1,k); m.visible=d>350; });

  /* ---------- flight ---------- */
  const S={s:0,la:track[0][0],lo:track[0][1],h:null,hd:0,bank:0,play:false,man:false,vz:0,cb:0,gnd:null,v:0}; const look={y:0,p:-9,ty:0,tp:-9}; const key={};
  const plan=s=>{ const x=s/LEN*calc.S, P=calc.prof||[]; for(let i=1;i<P.length;i++) if(x<=P[i][0]) return P[i-1][1]+(P[i][1]-P[i-1][1])*(x-P[i-1][0])/Math.max(1,P[i][0]-P[i-1][0]); return P.length?P[P.length-1][1]:600; };
  const legAt=s=>{ let i=0; while(i<wps.length-2&&s>=wps[i+1].s) i++; return i; }, spd=()=>opt.v>0?opt.v/3.6:((calc.legs[legAt(S.s)]||{}).tas||125), gsNow=()=>opt.v>0?opt.v/3.6:((calc.legs[legAt(S.s)]||{}).gs||spd());
  function smoothGround(s){ let m=0,n=0,mx=-1e9; for(let d=-600;d<=2400;d+=300){ const p=at(s+d), h=hAt(p[0],p[1]); if(h==null) continue; const w=d<0?.6:1; m+=h*w; n+=w; if(d<=900) mx=Math.max(mx,h); } return n?[m/n,mx]:null; }
  const target=()=>{ if(opt.mode==='msl') return opt.h; const g=smoothGround(S.s); if(opt.mode==='plan') return Math.max(plan(S.s),g?g[1]+25:0); return g?Math.max(g[0],g[1]-opt.h*.35)+opt.h:null; };
  const course=s=>{ const a=at(Math.max(0,s-60)), b=at(Math.min(LEN,s+(s>LEN-200?0:220))); return inverse(a[0],a[1],b[0],b[1]).az1; };
  const wrap=a=>((a+540)%360)-180;
  /* the app's simulation moves once a second; the picture runs smoothly between two of its steps */
  const L={t:0,at:0,inc:0,a1:0,on:false,trk:null,rate:0,mult:FLY.simMult||1}, mul=()=>live==='sim'?FLY.simMult:opt.mult;
  const pause=p=>{ if(live==='gps') return; if(live==='sim'){ if(FLY.simMult) L.mult=FLY.simMult; FLY.simMult=p?0:L.mult||1; } S.play=!p; };
  function goTo(s){ if(live==='gps') return; if(live==='sim'){ const st=FLY.simState; if(!st||!st.path) return; s=clamp(s,0,LEN-1); st.along=s/LEN*st.path.tot; L.a1=st.along; L.inc=0; FLY.leg=legAt(s)+1; } jump(s); }
  function simPos(){ const st=FLY.simState,p=FLY.pos; if(!FLY.sim||!st||!st.path||!p) return; if(p.t!==L.t){ L.t=p.t; L.at=performance.now(); L.inc=(p.spd||0)*FLY.simMult; L.a1=st.along; }
    const s=clamp((L.a1-L.inc*(1-Math.min(1,(performance.now()-L.at)/1000)))/st.path.tot*LEN,0,LEN); if(!L.on||s<S.s-300||s>S.s+(p.spd||100)*Math.max(1,FLY.simMult)*2.5+300) jump(s); L.on=true; S.s=s; S.play=FLY.simMult>0; }
  /* real flight: the last fix is carried forward along the track for at most 2.5 s, then the picture waits for the next fix */
  function gpsPos(dt){ const p=FLY.pos; if(!FLY.gps||!p||p.sim||!FLY.lastFix) return; const now=performance.now(), gs=FLY.gs||0, trk=FLY.trk;
    if(p.t!==L.t){ const w=(p.t-L.t)/1000; if(L.t&&w<6&&trk!=null&&L.trk!=null&&gs>30) L.rate+=(wrap(trk-L.trk)/Math.max(.5,w)-L.rate)*.6; else L.rate=0; L.t=p.t; L.trk=trk; L.at=now-Math.min(2000,L.on?0:Math.max(0,Date.now()-FLY.lastFix)); }
    const age=Math.min(2.5,(now-L.at)/1000), run=gs>2&&trk!=null&&!FLY.gpsLost, q=run?direct(p.lat,p.lon,trk,gs*age):FLY.gpsLost&&L.on?{lat:S.la,lon:S.lo}:p, hd=gs>=3&&trk!=null?trk:FLY.hdgDev!=null&&Date.now()-FLY.hdgDevT<3000?FLY.hdgDev:trk;
    if(!L.on||inverse(S.la,S.lo,q.lat,q.lon).dist>1500){ S.la=q.lat; S.lo=q.lon; if(hd!=null) S.hd=hd; S.h=p.alt; L.on=true; }
    else { if(run&&age<2.5){ const a=direct(S.la,S.lo,trk,gs*dt); S.la=a.lat; S.lo=a.lon; } const k=Math.min(1,dt*2); S.la+=(q.lat-S.la)*k; S.lo+=(q.lon-S.lo)*k; if(hd!=null) S.hd=n360(S.hd+wrap(hd-S.hd)*Math.min(1,dt*2)); if(p.alt!=null) S.h=S.h==null?p.alt:S.h+(p.alt-S.h)*Math.min(1,dt*1.5); else S.h=null; }
    const bk=run&&gs>30?clamp(Math.atan(gs*L.rate*RAD/9.81)/RAD,-60,60):0; S.bank+=(bk-S.bank)*Math.min(1,dt*1.5); S.v=gs; S.s=nearest(S.la,S.lo).s; }
  function jump(s){ S.s=clamp(s,0,LEN); const p=at(S.s); S.la=p[0]; S.lo=p[1]; S.hd=course(S.s>LEN-300?LEN-300:S.s); S.bank=S.cb=S.vz=0; S.h=null; }
  function step(dt){ if(live==='sim') simPos(); const v=live==='sim'&&FLY.pos?FLY.pos.spd||0:S.man?spd():gsNow(); if(live!=='gps') S.v=v; const m=S.play?mul():0;
    if(live==='gps') gpsPos(dt);
    else if(S.man){ S.cb=clamp(S.cb+(key.r?1:key.l?-1:-Math.sign(S.cb)*Math.min(1,Math.abs(S.cb)))*dt*40,-50,50); S.bank=S.cb; if(S.play){ S.hd=n360(S.hd+9.81*Math.tan(S.bank*RAD)/Math.max(40,v)/RAD*dt*m); S.vz+=((key.u?15:key.d?-15:0)-S.vz)*Math.min(1,dt*2); S.h+=S.vz*dt*m; const q=direct(S.la,S.lo,S.hd,v*dt*m); S.la=q.lat; S.lo=q.lon; S.s=nearest(S.la,S.lo).s; } }
    else { if(S.play&&!live){ S.s+=v*dt*m; if(S.s>=LEN){ S.s=LEN; S.play=false; ui(); } } const p=at(S.s); S.la=p[0]; S.lo=p[1]; const c=course(Math.min(S.s,LEN-250)), dh=wrap(c-S.hd); S.hd=n360(S.hd+dh*Math.min(1,dt*2.5*Math.max(1,m*.7))); const rt=wrap(course(Math.min(LEN,S.s+400))-c)/400*v, bk=S.play?clamp(Math.atan(rt*RAD*v/9.81)/RAD,-45,45):0; S.bank+=(bk-S.bank)*Math.min(1,dt*2); const t=target(); if(t!=null) S.h=S.h==null?t:S.h+(t-S.h)*Math.min(1,dt*.7*Math.max(1,m*.6)); }
    S.gnd=hAt(S.la,S.lo); let low=false; if(live!=='gps'&&S.gnd!=null&&S.h!=null&&S.h<S.gnd+30){ S.h=S.gnd+30; low=true; } S.low=low||(S.gnd!=null&&S.h!=null&&S.h-S.gnd<90&&(live!=='gps'||S.v>40));
    look.y+=(look.ty-look.y)*Math.min(1,dt*7); look.p+=(look.tp-look.p)*Math.min(1,dt*7);
    cam.position.set(WX(S.lo),live==='gps'&&S.h!=null?Math.max(S.h,(S.gnd??-500)+15):S.h??((S.gnd||400)+opt.h),WZ(S.la)); const f=1-Math.min(1,Math.abs(look.y)/70); cam.rotation.set(look.p*RAD,-(S.hd+look.y)*RAD,-S.bank*.7*f*RAD); sky.position.copy(cam.position); }

  /* ---------- instruments ---------- */
  const D=$e('#f3d'), W=$e('.f3w'), nx=$e('.f3n'), rng=$e('.f3s input'); let drag=false;
  const tm=s=>s==null||!isFinite(s)?'—':Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  function hud(){ const gps=live==='gps', own=S.man||gps, i=legAt(S.s), tg=gps&&FLY.routeId===route.id&&FLY.target, w=tg?{n:tg.name,p:tg}:wps[i+1], d=own?inverse(S.la,S.lo,w.p.lat,w.p.lon).dist:w.s-S.s, xt=own?nearest(S.la,S.lo):null, c=(a,b,u='')=>`<div><span>${a}</span><b>${b}<small>${u}</small></b></div>`;
    D.innerHTML=c(TR('Высота над землёй','Above ground'),S.gnd!=null&&S.h!=null?Math.round((S.h-S.gnd)/10)*10:'—',TR('м','m'))+c(TR('Над морем','MSL'),S.h!=null?Math.round(S.h/10)*10:'—',TR('м','m'))+c(TR('Скорость','Speed'),Math.round(S.v*3.6),TR('км/ч','km/h'))+c(gps?TR('МПУ факт.','Mag trk'):TR('МК','Mag hdg'),String(Math.round(n360(S.hd-routeVar(route)))%360).padStart(3,'0')+'°')+c(TR('До ','To ')+esc(w.n),(d/1000).toFixed(1).replace('.',','),TR('км','km'))+c(TR('Через','In'),tm(d/S.v))+(xt?c('ЛБУ',(xt.d/1000).toFixed(1).replace('.',','),(xt.side>0?TR('км правее','km R'):TR('км левее','km L'))):c(TR('Пройдено','Flown'),(S.s/1000).toFixed(0),'/ '+Math.round(LEN/1000)+' '+TR('км','km')));
    if(live==='sim'&&L.shown!==S.play){ L.shown=S.play; ui(); } const f=shown.length; const msg=gps&&!FLY.gps?TR('GPS выключен.','GPS is off.'):gps&&!L.on?TR('Жду сигнал GPS…','Waiting for GPS…'):gps&&FLY.gpsLost?TR('GPS потерян! Место на экране старое.','GPS lost! The position is old.'):live==='sim'&&!FLY.sim?TR('Имитация остановлена.','The simulation has stopped.'):S.low?(gps?TR('Земля близко!','Terrain!'):TR('Земля близко! Увеличьте высоту.','Terrain! Climb.')):gps&&S.h==null?TR('GPS не даёт высоту: вид условный.','No GPS altitude: the view height is assumed.'):S.gnd==null?(navigator.onLine===false?TR('Нет интернета и нет сохранённых данных этого района.','Offline and no saved data here.'):TR('Загружаю местность…','Loading terrain…')):!f?TR('Загружаю снимки…','Loading imagery…'):''; W.hidden=!msg; W.textContent=msg; W.classList.toggle('red',S.low||(gps&&!!FLY.gpsLost));
    const up=LM.filter(o=>o.s>S.s+100&&o.s<S.s+25000&&(big(o)<3||o.x||o.off<3000)).slice(0,3); nx.innerHTML=up.map(o=>`<button data-lm="${LM.indexOf(o)}"><b>${esc(lmName(o))}</b><small>${tm((o.s-S.s)/S.v)} · ${where(o)||km(o.s-S.s)}</small></button>`).join(''); if(!drag) rng.value=S.s/LEN*1000; if(!side.hidden) markList(); mini(); }
  const mc=$e('.f3m'), mg=mc.getContext('2d'); function mini(){ const w=190,R=S.mr||14000,k=w/2/R, cx=WX(S.lo), cz=WZ(S.la), X=lo=>w/2+(WX(lo)-cx)*k, Y=la=>w/2+(WZ(la)-cz)*k; mg.clearRect(0,0,w,w); mg.save(); mg.beginPath(); mg.arc(95,95,94,0,7); mg.clip(); mg.fillStyle='rgba(5,14,28,.72)'; mg.fillRect(0,0,w,w); mg.strokeStyle='#ff4fc3'; mg.lineWidth=3; mg.beginPath(); track.forEach((p,i)=>i?mg.lineTo(X(p[1]),Y(p[0])):mg.moveTo(X(p[1]),Y(p[0]))); mg.stroke(); mg.font='600 12px system-ui'; mg.textAlign='center';
    LM.forEach(o=>{ const b=big(o); if(o.x||b>1&&o.k!=='station') return; const x=X(o.lo),y=Y(o.la); if(x<4||y<4||x>186||y>186) return; mg.fillStyle=o.k==='wpt'?'#ff9ade':o.k==='aerodrome'?'#7fe0ff':'#ffe08a'; mg.beginPath(); mg.arc(x,y,o.k==='city'?4:3,0,7); mg.fill(); if(b<=1) mg.fillText(o.n.slice(0,14),x,y-6); });
    mg.translate(95,95); mg.rotate((S.hd+look.y)*RAD); mg.fillStyle='rgba(120,200,255,.22)'; mg.beginPath(); mg.moveTo(0,0); mg.arc(0,0,80,-Math.PI/2-.55,-Math.PI/2+.55); mg.fill(); mg.rotate(-look.y*RAD); mg.fillStyle='#fff'; mg.beginPath(); mg.moveTo(0,-11); mg.lineTo(8,9); mg.lineTo(0,4); mg.lineTo(-8,9); mg.fill(); mg.restore(); }
  const ui=()=>{ $e('[data-f=play]').textContent=S.play?'❚❚ '+TR('Пауза','Pause'):'▶ '+TR('Лететь','Fly'); $e('[data-f=mult]').textContent='×'+(mul()||L.mult); ['prev','play','next','mult'].forEach(k=>{ $e(`[data-f=${k}]`).hidden=live==='gps'; }); $e('[data-f=man]').hidden=!!live; rng.disabled=live==='gps'; $e('[data-f=man]').classList.toggle('on',S.man); $e('.f3p').hidden=!S.man; $e('.f3at').textContent=(opt.src==='esri'?'© Esri, Maxar, Earthstar Geographics · Sentinel-2 © EOX':opt.src==='s2'?'Sentinel-2 cloudless 2021 © EOX':'')+' · © OpenStreetMap · Terrain Tiles'; };

  /* ---------- side panel: settings and list of landmarks ---------- */
  let page='set', touched=0;
  function openSide(){ side.hidden=!side.hidden; if(!side.hidden) drawSide(); }
  function drawSide(){ const s=(k,a)=>`<select data-o="${k}">${a.map(([v,l])=>`<option value="${esc(v)}"${String(opt[k])===String(v)?' selected':''}>${esc(l)}</option>`).join('')}</select>`, gps=live==='gps', tab=(k,l)=>`<button data-f="${k}" aria-pressed="${page===k.slice(1)}">${l}</button>`;
    side.innerHTML=`<div class="f3x"><b>${esc(route.name)}</b><button data-f="set" aria-label="${TR('Закрыть','Close')}">✕</button></div>
    <div class="f3tb">${tab('pset',TR('Настройки','Settings'))}${tab('plm',TR('Ориентиры','Landmarks'))}</div>`+(page==='set'?`<div class="f3sc">
    ${gps?`<p class="note">${TR('Место, высота, скорость и путевой угол берутся от GPS.','Position, height, speed and track come from GPS.')}</p>`:`<div class="f"><span>${TR('Высота, м','Height, m')}</span><div class="f3hh"><button class="btn" data-f="hm">−100</button><input class="num" inputmode="numeric" data-o="h" value="${opt.h}" aria-label="${TR('Высота, м','Height, m')}"><button class="btn" data-f="hp">+100</button></div></div>`}
    <div class="grid2">${gps?'':`<label class="f"><span>${TR('Высоту считать','Reference')}</span>${s('mode',[['agl',TR('над землёй','above ground')],['msl',TR('над морем','above sea')],['plan',TR('по профилю ИШР','from the plan')]])}</label>`}${live?'':`<label class="f"><span>${TR('Скорость, км/ч','Speed, km/h')}</span><input class="num" inputmode="numeric" data-o="v" value="${opt.v||''}" placeholder="${TR('из маршрута','from route')}"></label>`}<label class="f"><span>${TR('Снимки','Imagery')}</span>${s('src',SRC)}</label>
    <label class="f"><span>${TR('Качество','Quality')}</span>${s('q',[['low',TR('быстро (слабый ПК)','fast')],['mid',TR('среднее','medium')],['high',TR('высокое','high')]])}</label></div><label class="f"><span>${TR('Яркость','Brightness')}</span><input type="range" min=".8" max="1.6" step=".05" data-o="bright" value="${opt.bright}"></label>
    <label class="toggle"><input type="checkbox" data-o="labels" ${opt.labels?'checked':''}> ${TR('Подписи ориентиров','Landmark labels')}</label>
    <div class="actions"><button class="btn" data-f="offl">${TR('Скачать местность для полёта без интернета','Store this area for offline')}</button><span class="note" id="f3off" style="margin:0"></span></div><div class="actions"><button class="btn" data-f="file">${TR('Сохранить 3D в файл (для флешки)','Save 3D to a file (USB stick)')}</button></div></div>`:`<div class="f3sc f3ls"></div>`); listHtml(); if(page==='lm'){ touched=0; const b=side.querySelector('.f3ls'), t=()=>{ touched=performance.now(); }; ['pointerdown','touchmove','wheel'].forEach(k=>b.addEventListener(k,t,{passive:true})); markList(true); } }
  function listHtml(){ const b=side.querySelector('.f3ls'); if(!b) return; const v=gsNow(); b.innerHTML=(lmState==='load'?`<p class="note">${TR('Загружаю названия…','Loading names…')}</p>`:lmState==='none'?`<p class="note st-warn">${TR('Названия сейчас не загрузились (нужен интернет).','Names could not be loaded.')} <button class="btn sm" data-f="relm">${TR('Повторить','Retry')}</button></p>`:lmState==='part'?`<p class="note st-warn">${TR('Часть названий не загрузилась.','Some names are missing.')} <button class="btn sm" data-f="relm">${TR('Повторить','Retry')}</button></p>`:'')+LM.map((o,i)=>`<button data-lm="${i}" class="k-${o.k}"><i>${(o.s/1000).toFixed(1).replace('.',',')}</i><span><b>${esc(lmName(o))}</b><small>${[o.x||!o.n?'':kn(o.k),where(o),tm(o.s/v)].filter(Boolean).join(' · ')}</small></span></button>`).join(''); markT=-1; }
  let markT=-1; function markList(now){ const b=side.querySelector('.f3ls'); if(!b) return; let i=LM.findIndex(o=>o.s>=S.s); if(i<0) i=LM.length-1; if(i===markT) return; markT=i; const c=b.querySelectorAll('[data-lm]'); c.forEach((e,j)=>e.classList.toggle('on',j===i)); /* only the list itself is moved, and not while the user is reading it */ const e=c[i]; if(e&&(now||(S.play||live==='gps')&&performance.now()-touched>15000)) b.scrollTop=e.offsetTop-b.offsetTop-b.clientHeight/3; }
  function lookAt(o){ if(live!=='gps'){ const before=Math.max(0,o.s-Math.max(2500,Math.min(5000,o.off*1.2))); if(o.s<S.s-200||o.s>S.s+9000) goTo(before); pause(true); S.man=false; const t=target(); if(t!=null) S.h=t; } const b=inverse(S.la,S.lo,o.la,o.lo), d=Math.max(50,b.dist), h=(S.h??1000)-(hAt(o.la,o.lo)??0); look.ty=wrap(b.az1-S.hd); look.tp=clamp(-Math.atan2(h,d)/RAD+4,-85,20); ui(); }
  const offline=()=>{ S.play=false; fp3D(route,false); };

  /* ---------- controls ---------- */
  const setH=d=>{ opt.h=clamp(opt.h+d,50,12000); saveOpt(); const i=side.querySelector('[data-o=h]'); if(i) i.value=opt.h; };
  const act={x:()=>close(),set:openSide,pset:()=>{ page='set'; drawSide(); },plm:()=>{ page='lm'; drawSide(); },hm:()=>setH(-100),hp:()=>setH(100),play:()=>{ if(live){ pause(S.play); return; } if(S.s>=LEN-1&&!S.man) jump(0); S.play=!S.play; },mult:()=>{ if(live==='sim'){ const a=[1,5,20], n=a[(a.indexOf(FLY.simMult||L.mult)+1)%3]; L.mult=n; if(FLY.simMult) FLY.simMult=n; return; } const a=[1,2,5,10]; opt.mult=a[(a.indexOf(opt.mult)+1)%4]; saveOpt(); },prev:()=>{ const w=[...wps].reverse().find(q=>q.s<S.s-400); goTo(w?w.s:0); S.man=false; },next:()=>{ const w=wps.find(q=>q.s>S.s+50); if(w) goTo(w.s); S.man=false; },
    L:()=>{ look.ty=look.ty<=-90?-150:-90; look.tp=-14; },R:()=>{ look.ty=look.ty>=90?150:90; look.tp=-14; },F:()=>{ look.ty=0; look.tp=-9; cam.fov=60; cam.updateProjectionMatrix(); },D:()=>{ look.ty=0; look.tp=-78; },man:()=>{ if(live) return; S.man=!S.man; S.cb=0; S.vz=0; if(!S.man) jump(S.s); else S.play=true; },offl:offline,file:()=>{ S.play=false; fp3D(route,true); },relm:()=>{ lmState='load'; listHtml(); landmarks(); } };
  el.addEventListener('click',e=>{ const b=e.target.closest('[data-f]'), l=e.target.closest('[data-lm]'); if(b){ act[b.dataset.f](); if(!dead) ui(); } else if(l){ lookAt(LM[+l.dataset.lm]); if(innerWidth<900) side.hidden=true; } });
  side.addEventListener('change',e=>{ const k=e.target.dataset.o; if(!k) return; let v=e.target.type==='checkbox'?e.target.checked:e.target.value; if(k==='h') v=clamp(num(v)||600,50,12000); if(k==='v') v=num(v)?clamp(num(v),100,2000):0; if(k==='h'||k==='v') e.target.value=v||''; if(k==='bright') v=+v; opt[k]=v; saveOpt(); if(k==='src'){ [...nodes.values()].forEach(drop); shown=[]; } if(k==='q'){ Q=QUAL[v]; scale=1; size(); } if(k==='v') listHtml(); ui(); });
  side.addEventListener('input',e=>{ if(e.target.dataset.o==='bright') bright.value=+e.target.value; });
  rng.addEventListener('input',()=>{ drag=true; S.man=false; goTo(rng.value/1000*LEN); }); rng.addEventListener('change',()=>{ drag=false; });
  const ptr=new Map(); let pd=0; cv.addEventListener('pointerdown',e=>{ cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId,[e.clientX,e.clientY]); pd=0; }); const zoom=f=>{ cam.fov=clamp(cam.fov*f,12,75); cam.updateProjectionMatrix(); };
  cv.addEventListener('pointermove',e=>{ const p=ptr.get(e.pointerId); if(!p) return; if(ptr.size===2){ ptr.set(e.pointerId,[e.clientX,e.clientY]); const [a,b]=[...ptr.values()], d=Math.hypot(a[0]-b[0],a[1]-b[1]); if(pd) zoom(pd/d); pd=d; return; } const k=cam.fov/el.clientHeight; look.ty=clamp(look.ty-(e.clientX-p[0])*k,-175,175); look.tp=clamp(look.tp+(e.clientY-p[1])*k,-89,40); look.y=look.ty; look.p=look.tp; ptr.set(e.pointerId,[e.clientX,e.clientY]); });
  ['pointerup','pointercancel'].forEach(t=>cv.addEventListener(t,e=>{ ptr.delete(e.pointerId); pd=0; })); cv.addEventListener('wheel',e=>{ e.preventDefault(); zoom(e.deltaY>0?1.1:.91); },{passive:false}); cv.addEventListener('dblclick',()=>{ act.F(); });
  mc.addEventListener('click',()=>{ S.mr=S.mr===14000||!S.mr?35000:S.mr===35000?90000:14000; mini(); });
  el.querySelectorAll('[data-h]').forEach(b=>{ const k=b.dataset.h; b.addEventListener('pointerdown',e=>{ e.preventDefault(); key[k]=true; }); ['pointerup','pointerleave','pointercancel'].forEach(t=>b.addEventListener(t,()=>{ key[k]=false; })); });
  const KM={ArrowLeft:'l',ArrowRight:'r',ArrowUp:'u',ArrowDown:'d',KeyA:'l',KeyD:'r',KeyW:'u',KeyS:'d'}, kd=e=>{ if(/INPUT|SELECT/.test(e.target.tagName)&&e.target.type!=='range') return; e.stopPropagation(); if(e.code==='Escape'){ close(); return; } if(e.code==='Space'){ e.preventDefault(); act.play(); ui(); return; } const k=KM[e.code]; if(!k) return; e.preventDefault(); if(S.man) key[k]=true; else ({l:act.L,r:act.R,u:act.F,d:act.D})[k](); }, ku=e=>{ const k=KM[e.code]; if(k) key[k]=false; }; addEventListener('keydown',kd,true); addEventListener('keyup',ku,true);
  let dead=false; function close(){ if(dead) return; dead=true; cancelAnimationFrame(raf); RO.disconnect(); removeEventListener('keydown',kd,true); removeEventListener('keyup',ku,true); [...nodes.values()].forEach(drop); ren.dispose(); ren.forceContextLoss(); el.remove(); window.FMN3D.cur=null; if(live==='sim'&&!FLY.simMult) FLY.simMult=L.mult||1; if(live) renderPanel(); try{ wl&&wl.release(); }catch(e){} }
  cv.addEventListener('webglcontextlost',e=>{ e.preventDefault(); if(!dead){ close(); toast(TR('Не хватило видеопамяти. Выберите качество «быстро».','Graphics memory ran out. Choose the fast quality.'),true); opt.q='low'; saveOpt(); } });
  let wl=null; try{ navigator.wakeLock&&navigator.wakeLock.request('screen').then(w=>{ wl=w; if(dead) w.release(); }).catch(()=>{}); }catch(e){}
  /* terrain tiles of a wide zone around the aircraft for height, labels and hidden-line checks */
  function demAhead(){ const f=(z,r)=>{ const [x,y]=DEM.xy(S.la,S.lo,z); for(let j=-r;j<=r;j++) for(let i=-r;i<=r;i++) DEM.get(z,Math.floor(x)+i,Math.floor(y)+j); }; f(ROOTZ,1); f(DEMZ,1); const a=live==='gps'?(q=>[q.lat,q.lon])(direct(S.la,S.lo,S.hd,9000)):at(S.s+9000),[x,y]=DEM.xy(a[0],a[1],DEMZ); DEM.get(DEMZ,Math.floor(x),Math.floor(y)); }
  let raf=0,last=performance.now(),tH=0,tL=0,tD=0,fps=30,tF=0; function loop(now){ if(dead) return; raf=requestAnimationFrame(loop); const dt=Math.min(.1,(now-last)/1000); fps+=(1/Math.max(.001,(now-last)/1000)-fps)*.04; last=now; if(now>tD){ tD=now+1500; demAhead(); courseLine(); } step(dt); poleSize(); ground(); ren.render(scene,cam); moveLabels(); if(now>tH){ tH=now+250; hud(); } if(now>tL){ tL=now+600; pickLabels(); }
    if(now>tF){ if(tF&&fps<17&&scale>.6){ scale-=.15; size(); } tF=now+5000; } }
  jump(0); ui(); landmarks(); raf=requestAnimationFrame(loop);
  window.FMN3D.cur={live,S,look,opt,wps,LEN,jump,act,close,stat:()=>({fps:Math.round(fps),scale,shown:shown.length,nodes:nodes.size,active,wait:want.length,z:shown.reduce((o,n)=>(o[n.z]=(o[n.z]||0)+1,o),{}),lm:LM.length,lmState,pos:[S.la,S.lo,S.h,S.gnd],info:ren.info.memory}),LM:()=>LM,lookAt};
};
window.FMN3D.estimate=estimate; window.FMN3D.files=files;
