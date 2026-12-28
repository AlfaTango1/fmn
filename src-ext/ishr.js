/* ====================================================================================
   ИШР — инженерно-штурманский расчёт полёта + рельеф из открытых тайлов высот (DEM)
   Все величины внутри: метры, секунды, м/с, кг. Таблицы самолёта — как в РЛЭ: м, мин, км, кг.
   ==================================================================================== */
const TR=(ru,en)=>CFG.lang==='ru'?ru:(en||ru);
TAB_T.ishr='ИШР'; RU['ИШР']='ИШР';

/* ---------- terrain tiles: Terrarium PNG (open data: SRTM, ALOS and others; AWS Open Data) ---------- */
const DEM={mem:new Map(),wait:new Map(),
  url:(z,x,y)=>`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  xy:(la,lo,z)=>{ const n=2**z,r=la*Math.PI/180; return [(lo+180)/360*n,(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n]; },
  ll:(x,y,z)=>{ const n=2**z; return [Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI,x/n*360-180]; },
  peek(z,x,y){ return this.mem.get(z+'/'+x+'/'+y)||null; },
  get(z,x,y){ const k=z+'/'+x+'/'+y, m=this.mem.get(k); if(m){ this.mem.delete(k); this.mem.set(k,m); return Promise.resolve(m); }
    if(this.wait.has(k)) return this.wait.get(k);
    const p=this.load(z,x,y,k).catch(()=>null).then(a=>{ this.wait.delete(k); if(a){ this.mem.set(k,a); if(this.mem.size>110) this.mem.delete(this.mem.keys().next().value); } return a; });
    this.wait.set(k,p); return p; },
  async load(z,x,y,k){ let b=await TileDB.get('dem/'+k);
    if(!b){ if(navigator.onLine===false) return null; const r=await fetch(this.url(z,x,y)); if(!r.ok) return null; b=await r.blob(); TileDB.put('dem/'+k,b); }
    const im=await createImageBitmap(b,{colorSpaceConversion:'none',premultiplyAlpha:'none'}); const c=document.createElement('canvas'); c.width=c.height=256;
    const g=c.getContext('2d',{willReadFrequently:true}); g.drawImage(im,0,0); im.close&&im.close(); const d=g.getImageData(0,0,256,256).data, o=new Int16Array(65536);
    for(let i=0,j=0;i<65536;i++,j+=4) o[i]=Math.round(d[j]*256+d[j+1]+d[j+2]/256-32768); return o; },
  /* bilinear height from tiles already in memory; null when not loaded */
  at(la,lo,z){ const [fx_,fy_]=this.xy(la,lo,z), x=Math.floor(fx_), y=Math.floor(fy_), t=this.peek(z,x,y); if(!t) return null;
    const u=clamp((fx_-x)*256-.5,0,255), v=clamp((fy_-y)*256-.5,0,255), i=Math.min(254,u|0), j=Math.min(254,v|0), a=u-i, b=v-j;
    return (t[j*256+i]*(1-a)+t[j*256+i+1]*a)*(1-b)+(t[j*256+256+i]*(1-a)+t[j*256+257+i]*a)*b; }
};
/* highest ground inside the strip ±half around the leg, with rounded ends at the waypoints */
async function demCorridor(a,b,half,z=11){
  const c0=Math.cos((a.lat+b.lat)/2*Math.PI/180), ky=111195, kx=111195*c0, bx=(b.lon-a.lon)*kx, by=(b.lat-a.lat)*ky, L2=bx*bx+by*by||1;
  const pd=half/ky, pl=half/kx, p=DEM.xy(Math.max(a.lat,b.lat)+pd,Math.min(a.lon,b.lon)-pl,z), q=DEM.xy(Math.min(a.lat,b.lat)-pd,Math.max(a.lon,b.lon)+pl,z);
  const dist=(la,lo)=>{ const x=(lo-a.lon)*kx, y=(la-a.lat)*ky, f=clamp((x*bx+y*by)/L2,0,1); return Math.hypot(x-f*bx,y-f*by); };
  const todo=[]; for(let y=Math.floor(p[1]);y<=Math.floor(q[1]);y++) for(let x=Math.floor(p[0]);x<=Math.floor(q[0]);x++){
    const [n,w]=DEM.ll(x,y,z),[s,e]=DEM.ll(x+1,y+1,z), diag=Math.hypot((e-w)*kx,(n-s)*ky)/2; if(dist((n+s)/2,(e+w)/2)<=half+diag) todo.push([x,y,n,w,s,e]); }
  let max=null, mla=0, mlo=0, ok=0, i=0;
  const work=async()=>{ while(i<todo.length){ const [x,y,n,w,s,e]=todo[i++], t=await DEM.get(z,x,y); if(!t) continue; ok++;
    const dx=(e-w)*kx/256, dy=(n-s)*ky/256, x0=(w-a.lon)*kx, y0=(n-a.lat)*ky, h2=half*half;
    for(let j=0;j<256;j++){ const Y=y0-(j+.5)*dy; for(let k=0;k<256;k++){ const v=t[j*256+k]; if(max!=null&&v<=max) continue; const X=x0+(k+.5)*dx; let f=(X*bx+Y*by)/L2; f=f<0?0:f>1?1:f; const ex=X-f*bx, ey=Y-f*by; if(ex*ex+ey*ey<=h2){ max=v; mla=n-(j+.5)*(n-s)/256; mlo=w+(k+.5)*(e-w)/256; } } } } };
  await Promise.all([0,1,2,3,4,5].map(work));
  return {max,lat:mla,lon:mlo,cover:todo.length?ok/todo.length:0};
}

/* ---------- aircraft library ---------- */
const AC_KEY='fmn.aircraft.v1';
/* Л-39: таблицы 4 (горизонтальный полёт), 6 (взлёт и набор на номинальном режиме), 7 (снижение на малом газе до 500 м) и п. 445–446 РЛЭ.
   rle = built-in flight manual data. In table 4 the hourly flow at 10000 m is misprinted in the source ("S4.3"); 0,535 kg/km at 640 km/h gives 342. */
const AC_L39=()=>({id:'ac-l39',name:'Л-39',ok:true,rle:1,fuelMax:975,unus:0,gStart:70,gTest:0,gTaxi:0,appQ:50,appT:7,
  climb:[[500,1,0,20],[2000,3,10,45],[4000,5,30,75],[6000,8,55,105],[8000,12,90,145],[10000,20,155,200]],
  desc:[[500,0,0,0],[1000,1,5,3],[2000,2,15,5],[3000,3,25,10],[4000,4,35,15],[5000,5,45,20],[6000,6,60,25],[7000,8,70,30],[8000,9,85,35],[9000,10,95,45],[10000,12,115,50]],
  cruise:[[500,445,1.08,480,null,420],[1000,445,1.03,455,null,410],[2000,455,.925,420,null,400],[3000,465,.85,395,null,390],[4000,490,.795,390,null,390],[5000,510,.75,385,null,390],[6000,540,.705,380,null,390],[7000,555,.67,370,null,380],[8000,585,.625,365,null,380],[9000,605,.58,350,null,370],[10000,640,.535,342,null,370]]});
let ACS=lsGet(AC_KEY); if(!Array.isArray(ACS)) ACS=[];
/* the old example gives way to the flight manual data; an aircraft the user has edited stays under its own name */
{ const k=ACS.findIndex(a=>a.id==='ac-l39'), o=ACS[k]; if(!o||!o.rle){ if(o){ ACS.splice(k,1); const sample=/пример/.test(o.name)&&JSON.stringify(o.climb)==='[[1000,1,7,20],[2000,2,14,37],[3000,3.1,22,54],[4000,4.3,31,71],[5000,5.7,42,88],[6000,7.3,55,106],[7000,9.2,71,125],[8000,11.6,91,147]]'; if(!sample) ACS.push(Object.assign(o,{id:'ac-l39-own',name:o.name+' '+TR('(свои данные)','(own data)')})); } ACS.unshift(AC_L39()); lsSet(AC_KEY,ACS); } }
const saveAcs=()=>lsSet(AC_KEY,ACS), acOf=I=>ACS.find(a=>a.id===I.ac)||ACS[0];
/* the route keeps a copy of the aircraft it was calculated with, so a mission package opens the same on another device */
const srt=t=>(t||[]).filter(q=>q[0]!=null&&isFinite(q[0])).slice().sort((a,b)=>a[0]-b[0]);
function tabAt(t,h,c){ const a=srt(t).filter(q=>q[c]!=null&&isFinite(q[c])); if(!a.length) return null; if(h<=a[0][0]) return a[0][c]; for(let i=1;i<a.length;i++) if(h<=a[i][0]){ const p=a[i-1],q=a[i]; return p[c]+(q[c]-p[c])*(h-p[0])/(q[0]-p[0]); } return a[a.length-1][c]; }
/* cumulative tables start from zero height */
function cumAt(t,h,c){ const a=srt(t); if(!a.length) return 0; const z=a[0][0]>0?[[0,0,0,0]].concat(a):a; if(h<=0) return 0; const m=z[z.length-1]; if(h>m[0]&&z.length>1){ const p=z[z.length-2]; return (m[c]||0)+((m[c]||0)-(p[c]||0))*(h-m[0])/(m[0]-p[0]); } return tabAt(z.map(q=>q.map(v=>v==null?0:v)),h,c); }
function cruiseAt(ac,h){ let v=tabAt(ac.cruise,h,1), q=tabAt(ac.cruise,h,2), Q=tabAt(ac.cruise,h,3); if(q==null&&Q!=null&&v) q=Q/v; if(Q==null&&q!=null&&v) Q=q*v; return {v,q,Q}; }

/* ---------- inputs kept with the route ---------- */
const ISH_DEF={ac:null,fuel:null,mode:'q',hIst:600,corr:25,hObs:0,t0:15,pmin:760,lvl:'m',anzT:'pct',anz:10,tech:5,navz:7,lit:null,dens:.78,o:[],terr:null,board:'',crew:''};
function ishOf(r){ if(!r.ish) r.ish={}; for(const k in ISH_DEF) if(r.ish[k]===undefined) r.ish[k]=Array.isArray(ISH_DEF[k])?[]:ISH_DEF[k]; if(!r.ish.ac||!ACS.some(a=>a.id===r.ish.ac)) r.ish.ac=ACS[0].id; if(r.ish.fuel==null&&r.fuel0!=null) r.ish.fuel=Math.round(r.fuel0); const I=r.ish; if(acOf(I).rle&&!I.rle){ I.rle=1; if(I.anzT==='pct'&&+I.anz===10){ I.anzT='kg'; I.anz=150; } if(I.fuel==null||I.fuel===1200) I.fuel=r.fuel0=825; } if(!I.vm) I.vm=acOf(I).rle?'tab':'rt'; return I; }
const ishKey=(r,I)=>'2|'+I.corr+'|'+routePts(r).map(p=>p.lat.toFixed(4)+','+p.lon.toFixed(4)).join(';');
const ISHUI={rid:null,busy:false,open:null,ed:null};

/* flight levels, semicircular rule by magnetic track */
function lvlSeries(kind,mc){ const E=mc<180, o=[];
  if(kind==='m'){ for(let h=E?900:1200;h<=8100;h+=600) o.push(h); (E?[9100,10100,11100,12100]:[8600,9600,10600,11600]).forEach(h=>o.push(h)); }
  else if(kind==='ft'){ for(let f=E?30:40;f<=400;f+=20) o.push(f*100*M_FT); }
  else for(let h=300;h<=12000;h+=kind==='100'?100:300) o.push(h);
  return o; }
const safeLvl=(h,kind,mc)=>h==null?null:(lvlSeries(kind,mc).find(x=>x>=h-.5)??null);
const lvlTxt=(h,kind)=>h==null?'—':kind==='ft'?'FL'+String(Math.round(h/M_FT/100)).padStart(3,'0'):String(Math.round(h));

async function ishTerrain(r,force){
  const I=ishOf(r), pts=routePts(r); if(pts.length<2||ISHUI.busy) return; const key=ishKey(r,I); if(!force&&I.terr&&I.terr.key===key&&I.terr.legs.every(q=>q.cover>.98)) return;
  if(!force&&ISHUI.fail===key&&Date.now()-ISHUI.failAt<60000) return;
  ISHUI.busy=true; const half=I.corr*1000, legs=[];
  try{ let D=null; if(window.desk&&typeof ELEV!=='undefined'&&ELEV.count) try{ D=await desk.elev.corridor(pts.slice(1).map((b,i)=>[pts[i].lat,pts[i].lon,b.lat,b.lon]),half,250); }catch(e){}
    for(let i=1;i<pts.length;i++){ const s=D&&D[i-1]; legs.push(s&&s.cover>.98&&s.max!=null?s:await demCorridor(pts[i-1],pts[i],half)); }
  /* ground right under the track, for the profile picture */
    for(let i=1;i<pts.length&&i<=legs.length;i++){ const a=pts[i-1],b=pts[i],q=legs[i-1]; if(!q) continue; const N=40; q.line=[]; for(let j=0;j<=N;j++){ const p=interp(a.lat,a.lon,b.lat,b.lon,j/N), [x,y]=DEM.xy(p.lat,p.lon,11); await DEM.get(11,Math.floor(x),Math.floor(y)); const h=DEM.at(p.lat,p.lon,11); q.line.push(h==null?null:Math.round(h)); } if(q.line.some(h=>h==null)) q.line=null; }
  }catch(e){} ISHUI.busy=false;
  if(legs.some(q=>q&&q.max!=null)&&legs.length===pts.length-1){ I.terr={key,legs}; save(); } if(legs.some(q=>!q||q.cover<=.98)){ ISHUI.fail=key; ISHUI.failAt=Date.now(); }
  if(VIEW.tab==='ishr'){ if(ishKey(r,I)!==key) return ishTerrain(r); ishRefresh(); }
}

/* ---------- the calculation ---------- */
function ishCalc(r){
  const I=ishOf(r), ac=acOf(I), L=routeLegs(r), pts=routePts(r), n=L.length, W=[], out={I,ac,legs:[],warn:W}; if(!n) return out;
  const T=I.terr&&I.terr.key===ishKey(r,I)?I.terr.legs:[], elA=pts[0].elev||0, elB=pts[n].elev||0;
  /* the take-off itself is inside the climb table of the L-39, so from the aerodrome the figure is taken whole */
  const C=(h,c)=>ac.rle&&h<=elA+1?0:cumAt(ac.climb,h,c), D=(h,c)=>cumAt(ac.desc,h,c);
  /* 1. safe height and level, 2. height and speed of every leg */
  const legs=L.map((l,i)=>{ const o=I.o[i]||{}, t=T[i]||null, rel=t&&t.max!=null?t.max:null, obs=o.obs!=null?o.obs:I.hObs||0;
    let hb=null,dT=0,dP=0; if(rel!=null){ const base=I.hIst+rel+obs; dT=Math.min(0,(I.t0-15)*base/300); dP=Math.max(0,(760-I.pmin)*11); hb=base-dT+dP; }
    const lv=safeLvl(hb,I.lvl,l.mc), H=l.alt!=null?l.alt:lv!=null?lv:ac.cruise[0]?ac.cruise[0][0]:0, cr=cruiseAt(ac,H), tas=I.vm==='tab'&&cr.v&&!((r.lo||[])[i]||{}).tas?cr.v/3.6:l.tas||(cr.v?cr.v/3.6:null);
    const w=tas?windTri(l.tc,tas,l.wd,l.ws):{wca:0,th:null,gs:null};
    return {i,a:l.a,b:l.b,mc:l.mc,S:l.dist,rel,obs,peak:t,dT,dP,hb,lv,H,auto:l.alt==null,tas,wd:l.wd,ws:l.ws,wca:w.wca,mh:w.th!=null?n360(w.th-routeVar(r)):null,gs:w.gs,cr,q:o.q!=null?o.q:cr.q,Qh:o.Qh!=null?o.Qh:cr.Q}; });
  /* 3. vertical profile. Table distances are for still air; over the ground they change as W/V */
  const k=g=>g.gs&&g.tas?g.gs/g.tas:1, SC=(a,b,g)=>Math.max(0,C(b,2)-C(a,2))*1000*k(g), SD=(a,b,g)=>Math.max(0,D(a,2)-D(b,2))*1000*k(g);
  const solve=(f,lo,hi,S)=>{ for(let j=0;j<40;j++){ const m=(lo+hi)/2; if(f(m)<=S) lo=m; else hi=m; } return lo; };
  let hEnd=elB; const endH=new Array(n).fill(null);                       /* backwards: where the descent for landing starts */
  for(let i=n-1;i>=0;i--){ const g=legs[i]; endH[i]=hEnd; if(SD(g.H,hEnd,g)<=g.S) break; hEnd=solve(h=>SD(h,endH[i],g),endH[i],g.H,g.S); }
  let h=elA, cumS=0, cumT=0; const used0=(ac.gStart||0)+(ac.gTest||0)+(ac.gTaxi||0); let rest=I.fuel!=null?I.fuel-used0:null; const prof=[[0,h]];
  legs.forEach((g,i)=>{ const he=endH[i]; let H=g.H; const up=x=>x>h?SC(h,x,g):SD(h,x,g), dn=x=>he!=null&&x>he?SD(x,he,g):0;
    if(up(H)+dn(H)>g.S+1){ g.short=true; if(H>h) H=solve(x=>up(x)+dn(x),Math.max(h,he??h),H,g.S); else H=he!=null&&he<=H?H:h-(solve(x=>SD(h,h-x,g),0,h-H,g.S)); }
    const cl=H>h, a=Math.min(g.S,up(H)), z=Math.min(g.S-a,dn(H)), X=cl?C:D, sg=cl?1:-1;
    g.h0=h; g.top=H; g.sUp=cl?a:0; g.sDn=(cl?0:a)+z; g.sCr=Math.max(0,g.S-a-z);
    const t1=sg*(X(H,1)-X(h,1))*60, q1=sg*(X(H,3)-X(h,3)), t2=he!=null&&H>he?(D(H,1)-D(he,1))*60:0, q2=he!=null&&H>he?D(H,3)-D(he,3):0;
    g.tUp=cl?t1:0; g.qUp=cl?q1:0; g.tDn=(cl?0:t1)+t2; g.qDn=(cl?0:q1)+q2;
    g.tCr=g.sCr<1?0:g.gs?g.sCr/g.gs:null;
    g.qCr=g.tCr==null?null:I.mode==='q'?(g.q==null?null:g.q*g.sCr/1000/k(g)):(g.Qh==null?null:g.Qh*g.tCr/3600);
    g.st1={up:cl,S:a,t:t1,Q:q1}; g.st2={S:z,t:t2,Q:q2};
    g.t=g.tCr==null?null:g.tUp+g.tDn+g.tCr; g.Q=g.qCr==null?null:g.qUp+g.qDn+g.qCr;
    if(z>0) g.tod=z; prof.push([cumS+a,H]); if(z>0) prof.push([cumS+g.S-z,H]); h=he!=null?Math.min(H,he):H; g.h1=h; prof.push([cumS+g.S,h]);
    cumS+=g.S; cumT=g.t==null||cumT==null?null:cumT+g.t; rest=rest==null||g.Q==null?null:rest-g.Q; g.cumS=cumS; g.cumT=cumT; g.rest=rest; });
  /* 4. fuel balance */
  const sum=c=>legs.reduce((s,g)=>s==null||g[c]==null?null:s+g[c],0), trip=sum('Q'), app=ac.appQ||0, unus=ac.unus||0, lastQ=legs[n-1].Qh, /* both reserves are shares of the fuel burnt after take-off */ kT=(I.tech||0)/100, kN=(I.navz||0)/100, qT=trip==null?null:(trip+app)*kT, qN=trip==null?null:(trip+app)*kN;
  const anz=trip==null?null:I.anzT==='pct'?(trip+app)*(I.anz||0)/100:I.anzT==='min'?(lastQ==null?null:lastQ*(I.anz||0)/60):(I.anz||0);
  const need=trip==null||anz==null?null:used0+trip+app+anz+unus+qT+qN, land=I.fuel==null||trip==null?null:I.fuel-used0-trip-app;
  Object.assign(out,{legs,prof,S:cumS,T:cumT==null?null:cumT+(ac.appT||0)*60,ground:used0,trip,qUp:sum('qUp'),qDn:sum('qDn'),qCr:sum('qCr'),tUp:sum('tUp'),tDn:sum('tDn'),tCr:sum('tCr'),app,anz,unus,kT,kN,qT,qN,need,land,landU:land==null?null:land-qT-qN,spare:need==null||I.fuel==null?null:I.fuel-need,tod:legs.reduceRight((s,g)=>s.done?s:g.tod?{v:s.v+g.tod,done:g.tod<g.S-1}:{v:s.v,done:true},{v:0}).v});
  /* 5. limit of return to the departure aerodrome */
  if(I.fuel!=null&&need!=null){ const k12=1+kT+kN, av=(I.fuel-used0-anz-unus)/k12-app; let u=0,d=0,lim=null;
    for(const g of legs){ const N=Math.max(2,Math.ceil(g.S/3000)); for(let j=1;j<=N;j++){ const f=j/N, p=interp(g.a.lat,g.a.lon,g.b.lat,g.b.lon,f), iv=inverse(p.lat,p.lon,pts[0].lat,pts[0].lon), bw=g.tas?windTri(iv.az1,g.tas,g.wd,g.ws):{gs:null}; if(!bw.gs) { lim=null; break; }
        const back=I.mode==='q'?g.q*iv.dist/1000*g.tas/bw.gs:g.Qh*iv.dist/bw.gs/3600; if(u+g.Q*f+back<=av) lim=d+g.S*f; } u+=g.Q; d+=g.S; }
    out.ret=lim; out.retAll=lim!=null&&lim>=cumS-10; }
  /* 6. warnings */
  const nm=g=>g.a.name+' – '+g.b.name, e=(c,x)=>W.push([c,x]);
  if(!ac.ok) e('warn',TR(`Характеристики «${ac.name}» не сверены. Впишите данные из РЛЭ своего самолёта и отметьте «Сверено с РЛЭ».`,`"${ac.name}" data is not checked. Enter the figures from your flight manual and tick "Checked".`));
  legs.forEach(g=>{
    if(g.hb!=null&&g.top<g.hb-.5&&!g.short&&g.H<g.hb-.5) e('danger',TR(`${nm(g)}: высота ${fi(g.H)} м ниже безопасной ${fi(g.hb)} м на ${fi(g.hb-g.H)} м.`,`${nm(g)}: ${fi(g.H)} m is below the safe height ${fi(g.hb)} m.`));
    if(g.rel==null) e('warn',TR(`${nm(g)}: нет данных рельефа — безопасная высота не рассчитана.`,`${nm(g)}: no terrain data, safe height not calculated.`)); else if(g.peak.cover<=.98) e('danger',TR(`${nm(g)}: рельеф загружен не полностью (${Math.round(g.peak.cover*100)} %) — безопасной высоте доверять нельзя.`,`${nm(g)}: terrain is incomplete.`));
    if(g.short) e('warn',TR(`${nm(g)}: участок короткий, высота ${fi(g.H)} м не достигается (до ${fi(g.top)} м).`,`${nm(g)}: the leg is too short to reach ${fi(g.H)} m.`));
    if(!g.gs) e('danger',TR(`${nm(g)}: ветер сильнее скорости или скорость не задана.`,`${nm(g)}: no ground speed.`));
    if(g.tas&&g.cr.v&&Math.abs(g.tas*3.6-g.cr.v)>g.cr.v*.1) e('warn',TR(`${nm(g)}: скорость ${fi(g.tas*3.6)} км/ч, а расход в таблице дан для ${fi(g.cr.v)} км/ч.`,`${nm(g)}: the fuel table is for ${fi(g.cr.v)} km/h.`)); });
  const mh=Math.max(...srt(ac.climb).map(q=>q[0]),0); if(legs.some(g=>g.H>mh+1)) e('warn',TR(`Высота выше последней строки таблицы набора (${fi(mh)} м): расход посчитан продолжением таблицы.`,'Height is above the climb table: fuel is extrapolated.'));
  if(I.fuel==null) e('warn',TR('Не указана заправка — остаток топлива не рассчитан.','Fuel on board is not set.')); else if(out.spare!=null&&out.spare<0) e('danger',TR(`Топлива не хватает: ${fi(-out.spare)} кг.`,`Fuel shortage: ${fi(-out.spare)} kg.`));
  if(I.fuel!=null&&ac.fuelMax&&I.fuel>ac.fuelMax) e('danger',TR(`Заправка больше ёмкости баков (${fi(ac.fuelMax)} кг).`,`More fuel than the tanks hold (${fi(ac.fuelMax)} kg).`));
  return out;
}
const fi=v=>(v==null||!isFinite(v))?'—':String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g,'\u202f'), f1=v=>(v==null||!isFinite(v))?'—':(+v).toFixed(1).replace('.',',');
const fT=s=>{ if(s==null||!isFinite(s)) return '—'; s=Math.round(s); return Math.floor(s/3600)+':'+String(Math.floor(s%3600/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0'); };
const f3=v=>v==null||!isFinite(v)?'—':String(Math.round(n360(v))%360).padStart(3,'0')+'°';

const litOf=(c,q)=>q==null?null:q/(c.I.dens||.78), pcT=I=>String((I.tech||0)+(I.navz||0)).replace('.',',')+' %';

/* ---------- screens ---------- */
const inp=(on,k,v,lbl,ex='')=>`<label class="f"><span>${lbl}</span><input class="num" inputmode="decimal" data-on="${on}" data-k="${k}" value="${v==null?'':v}" ${ex}></label>`;
function vIshr(){
  if(VIEW.sub==='ac') return vAircraft();
  if(!MS.routes.length) return `<div class="ph"><h2>ИШР</h2></div><p class="empty">${TR('Сначала создайте маршрут.','Create a route first.')}</p><div class="actions"><button class="btn primary big" data-act="homeGo" data-k="routes">${TR('К маршрутам','Routes')}</button></div>`;
  let r=Rt(ISHUI.rid)||Rt(FLY.routeId)||MS.routes[0]; ISHUI.rid=r.id; const I=ishOf(r), ac=acOf(I), sel=(on,k,v,a)=>`<select data-on="${on}" data-k="${k}">${a.map(([x,l])=>`<option value="${x}"${String(x)===String(v)?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="ph"><h2>${TR('Инженерно-штурманский расчёт','Flight fuel & navigation plan')}</h2></div>
  <div class="form"><label class="f"><span>${TR('Маршрут','Route')}</span>${sel('ishRt','',r.id,MS.routes.map(q=>[q.id,q.name]))}</label></div>
  <div class="actions" style="margin-top:8px"><button class="btn" data-act="ishRoute">${TR('Править маршрут','Edit route')}</button><button class="btn primary" data-act="fly3" data-id="${r.id}">${svgI('fly3')} ${TR('Полёт 3D','3D flight')}</button></div>
  <h3>${TR('1. Самолёт','1. Aircraft')}</h3>
  <div class="grid2" style="align-items:end"><label class="f"><span>${TR('Тип','Type')}</span>${sel('ish','ac',ac.id,ACS.map(a=>[a.id,a.name]))}</label><button class="btn" data-act="acEdit">${ac.rle?TR('Таблицы РЛЭ','Manual tables'):TR('Характеристики…','Performance…')}</button></div>
  <div class="actions" style="margin-top:8px"><button class="btn" data-act="acNew">+ ${TR('Другой самолёт (вписать вручную)','Another aircraft (enter by hand)')}</button></div>
  ${ac.rle?`<p class="note">${TR('Л-39: набор — таблица 6, горизонтальный полёт — таблица 4, снижение — таблица 7. Земля 70 кг, круг и посадка 50 кг за 7 мин, гарантийный запас 150 кг. Полная заправка 825 кг, с концевыми баками 975 кг.','L-39: climb from table 6, cruise from table 4, descent from table 7.')}</p>`:''}
  <h3>${TR('Топливо','Fuel')}</h3><div class="grid3">${inp('ish','lit',I.lit!=null?I.lit:I.fuel!=null?Math.round(I.fuel/I.dens):'',TR('Заправка, литры','Fuel, litres'))}${inp('ish','dens',I.dens,TR('Плотность, кг/л','Density, kg/l'))}${inp('ish','fuel',I.fuel,TR('Заправка, кг','Fuel on board, kg'),`placeholder="${ac.fuelMax||''}"`)}</div><p class="note">${TR('Впишите литры и плотность — килограммы посчитаются сами. Можно вписать сразу килограммы.','Enter litres and density, or kilograms.')}</p>
  <div class="grid2">${inp('ish','tech',I.tech,TR('Технический запас, %','Technical reserve, %'))}${inp('ish','navz',I.navz,TR('Навигационный запас, %','Navigation reserve, %'))}</div>
  <div class="grid2" style="margin-top:10px"><label class="f"><span>${TR('Расход в ГП','Cruise fuel by')}</span>${sel('ish','mode',I.mode,[['q',TR('по километровому, q','per km')],['h',TR('по часовому, Q','per hour')]])}</label><label class="f"><span>${TR('Скорость в ГП','Cruise speed')}</span>${sel('ish','vm',I.vm,[['tab',TR('по таблице самолёта','from the aircraft table')],['rt',TR('из маршрута','from the route')]])}</label></div>
  <h3>${TR('2. Условия и безопасная высота','2. Conditions & safe height')}</h3>
  <div class="grid3">${inp('ish','hIst',I.hIst,TR('Hист.без, м','Clearance, m'))}${inp('ish','corr',I.corr,TR('Полоса ±, км','Strip ±, km'))}${inp('ish','hObs',I.hObs,TR('Hискусств., м','Obstacles, m'))}
  ${inp('ish','t0',I.t0,TR('t у земли, °C','Ground t, °C'))}${inp('ish','pmin',I.pmin,TR('Pмин, мм рт. ст.','Min P, mm Hg'))}<label class="f"><span>${TR('Эшелоны','Levels')}</span>${sel('ish','lvl',I.lvl,[['m',TR('метры, 600','metric')],['ft','FL'],['300',TR('через 300 м','300 m')],['100',TR('через 100 м','100 m')]])}</label></div>
  <div class="grid2" style="margin-top:10px">${inp('ish','anz',I.anz,TR('АНЗ (гарантийный)','Final reserve'))}<label class="f"><span>&nbsp;</span>${sel('ish','anzT',I.anzT,[['pct',TR('% от расхода','% of burn')],['kg',TR('кг','kg')],['min',TR('минут полёта','minutes')]])}</label></div>
  <div id="ishOut">${ishOutHtml(r)}</div>`;
}
function ishOutHtml(r){
  const c=ishCalc(r), I=c.I; if(!c.legs.length) return `<p class="empty">${TR('В маршруте меньше двух точек.','The route needs two points.')}</p>`;
  const dep=depDate(r), ln=(a,b,cls='')=>`<div><span>${a}</span><b class="${cls}">${b}</b></div>`;
  return `${ISHUI.busy?`<p class="note">${TR('Загружаю рельеф в полосе маршрута…','Loading terrain along the route…')}</p>`:''}
  ${c.warn.length?`<ul class="ishw">${c.warn.map(([k,x])=>`<li class="${k}">${esc(x)}</li>`).join('')}</ul>`:''}
  <h3>${TR('3. Итог','3. Result')}</h3>
  <div class="sum">${ln(TR('Расстояние','Distance'),f1(c.S/1000)+'<small>'+TR('км','km')+'</small>')}${ln(TR('Время полёта','Flight time'),fT(c.T))}${ln(TR('Посадка','Landing'),dep&&c.T!=null?fmtClock(new Date(+dep+c.T*1000)):'—')}
  ${ln(TR('Q потребное','Fuel needed'),fi(c.need)+'<small>'+TR('кг','kg')+'</small>')}${ln(TR('Запас сверх','Spare'),fi(c.spare)+'<small>'+TR('кг','kg')+'</small>',c.spare!=null&&c.spare<0?'st-danger':'')}${ln(TR('Остаток на посадке','At landing')+' ('+TR('с','with')+' '+pcT(I)+')',fi(c.landU)+'<small>'+TR('кг','kg')+' · '+fi(litOf(c,c.landU))+' '+TR('л','l')+'</small>',c.landU!=null&&c.landU<0?'st-danger':'')}
  ${ln(TR('Запасы','Reserves')+` ${pcT(I)}`,fi(c.trip==null?null:c.qT+c.qN)+'<small>'+TR('кг','kg')+' · '+fi(c.trip==null?null:litOf(c,c.qT+c.qN))+' '+TR('л','l')+'</small>')}
  ${ln(TR('Снижение, до КПМ','Descent, to go'),f1(c.tod/1000)+'<small>'+TR('км','km')+'</small>')}${ln(TR('Рубеж возврата','Return limit'),c.retAll?TR('весь путь','whole route'):c.ret==null?'—':f1(c.ret/1000)+'<small>'+TR('км','km')+'</small>')}${ln(TR('Самолёт','Aircraft'),`<small style="font-size:.75em">${esc(c.ac.name)}</small>`)}</div>
  <h3>${TR('4. Лист расчёта','4. Calculation sheet')}</h3><p class="note">${TR('Нажмите на участок, чтобы задать ему свою высоту, скорость, ветер или расход.','Tap a leg to set its own height, speed, wind or fuel flow.')}</p>
  ${(k=>`<div class="ishp" style="--lw:${k.lw}px">${k.left}<div class="ishs">${k.body}</div></div>`)(ishSheet(r,c,{app:true,sel:ISHUI.open,lw:innerWidth<500?122:150,f:innerWidth<500?14:15}))}
  ${ISHUI.open!=null&&c.legs[ISHUI.open]?ishLegHtml(r,c.legs[ISHUI.open],I):''}
  <div class="actions" style="margin-top:10px"><button class="btn primary big" data-act="ishPrint">${TR('Бланк для печати','Printable form')}</button><button class="btn big" data-act="ishSafe">${TR('Везде безопасный эшелон','Use safe levels')}</button></div>
  <h3>${TR('5. Топливо, ветер, рубежи','5. Fuel, wind, limits')}</h3>${ishBoxes(r,c)}
  <details class="ishh"><summary>${TR('Как это посчитано','How it is calculated')}</summary><p class="note">${TR('Hбез = Hист.без + Hрел + Hискусств. − ΔHt + ΔHp. Hрел — наивысшая точка в полосе по обе стороны от линии пути, включая развороты у ППМ. ΔHt = (t₀ − 15)·H/300 учитывается только в мороз, ΔHp = (760 − Pмин)·11. Безопасный эшелон — ближайший не ниже Hбез по правилу полукругов от МПУ.','')}</p><p class="note">${TR('Набор и снижение берутся из таблиц РЛЭ между двумя высотами; путь пересчитан на ветер. В ГП: Q = q·S штилевой или Q = Qч·t. Рубеж возврата — самое дальнее место, откуда хватает топлива вернуться по прямой на аэродром вылета с сохранением АНЗ и запасов. После взлёта к расходу каждого этапа прибавляются 5 % технического и 7 % навигационного запаса: 100 кг превращаются в 112 кг. Эта сумма и вычитается из топлива, поэтому «Q ост» — остаток с учётом 12 %. Расход на земле берётся без надбавки. Проценты можно изменить. Литры = килограммы : плотность.','')}</p><p class="note">${TR('Рельеф: открытые данные Terrain Tiles (SRTM и др.), шаг около 60 м. Искусственные препятствия в них не входят — впишите Hискусств. Расчёт вспомогательный: перед полётом сверьте его с картой и документами.','')}</p></details>`;
}
function ishLegHtml(r,g,I){ const o=(r.lo&&r.lo[g.i])||{}, u=I.o[g.i]||{}, wn=o.wd!=null?o.wd:r.wd;
  return `<div class="card"><b>${esc(g.a.name)} – ${esc(g.b.name)}</b><div class="grid3">
  ${inp('ishLo','alt',o.alt!=null?Math.round(o.alt):'',TR('Высота, м','Height, m'),`data-i="${g.i}" placeholder="${Math.round(g.H)}"`)}${inp('ishLo','tas',o.tas!=null?Math.round(o.tas*3.6):'',TR('V, км/ч','TAS, km/h'),`data-i="${g.i}" placeholder="${g.tas?Math.round(g.tas*3.6):''}"`)}${inp('ishLo','obs',u.obs,TR('Hискусств., м','Obstacle, m'),`data-i="${g.i}" placeholder="${I.hObs||0}"`)}
  ${inp('ishLo','wd',o.wd!=null?Math.round(o.wd):'',TR('Ветер откуда, °','Wind from, °'),`data-i="${g.i}" placeholder="${wn!=null?Math.round(wn):''}"`)}${inp('ishLo','ws',o.ws!=null?Math.round(o.ws*3.6):'',TR('Ветер, км/ч','Wind, km/h'),`data-i="${g.i}" placeholder="${r.ws?Math.round(r.ws*3.6):0}"`)}${I.mode==='q'?inp('ishLo','q',u.q,'q, '+TR('кг/км','kg/km'),`data-i="${g.i}" placeholder="${g.cr.q!=null?(+g.cr.q).toFixed(2):''}"`):inp('ishLo','Qh',u.Qh,'Qч, '+TR('кг/ч','kg/h'),`data-i="${g.i}" placeholder="${g.cr.Q!=null?Math.round(g.cr.Q):''}"`)}</div>
  <p class="note" style="margin:0">${g.rel!=null?`Hбез = ${fi(I.hIst)} + ${fi(g.rel)} + ${fi(g.obs)} + ${fi(-g.dT)} + ${fi(g.dP)} = <b>${fi(g.hb)} ${TR('м','m')}</b>. `:''}${TR('Набор','Climb')}: ${f1(g.sUp/1000)} ${TR('км','km')}, ${fT(g.tUp)}, ${fi(g.qUp)} ${TR('кг','kg')}. ${TR('ГП','Cruise')}: ${f1(g.sCr/1000)} ${TR('км','km')}, ${fT(g.tCr)}, ${fi(g.qCr)} ${TR('кг','kg')}. ${TR('Снижение','Descent')}: ${f1(g.sDn/1000)} ${TR('км','km')}, ${fT(g.tDn)}, ${fi(g.qDn)} ${TR('кг','kg')}.</p>
  ${g.peak&&g.rel!=null?`<div class="actions" style="margin:0"><button class="btn sm" data-act="ishPeak" data-la="${g.peak.lat}" data-lo="${g.peak.lon}">${TR('Высшая точка на карте','Highest point on map')}</button></div>`:''}</div>`; }
function vAircraft(){ const a=ACS.find(x=>x.id===ISHUI.ed)||ACS[0]; ISHUI.ed=a.id;
  const tb=(k,ttl,cols)=>`<h3>${ttl}</h3><div class="ishs"><table class="dt ishe"><thead><tr>${cols.map(c=>`<th>${c}</th>`).join('')}<th></th></tr></thead><tbody>${(a[k]||[]).map((q,i)=>`<tr>${cols.map((c,j)=>`<td><input inputmode="decimal" aria-label="${c}" data-on="acT" data-t="${k}" data-i="${i}" data-j="${j}" value="${q[j]==null?'':String(q[j]).replace('.',',')}"></td>`).join('')}<td><button class="ib" data-act="acRowDel" data-t="${k}" data-i="${i}" aria-label="${TR('Удалить строку','Delete row')}">✕</button></td></tr>`).join('')}</tbody></table></div><div class="actions" style="margin-top:6px"><button class="btn sm" data-act="acRow" data-t="${k}">+ ${TR('строка','row')}</button></div>`;
  const H=TR('H, м','H, m'), cum=[H,TR('t, мин','t, min'),TR('S, км','S, km'),TR('Q, кг','Q, kg')];
  return `<button class="back" data-act="ishBack">‹ ИШР</button><div class="ph"><h2>${TR('Характеристики самолёта','Aircraft performance')}</h2></div>
  <div class="form"><label class="f"><span>${TR('Название','Name')}</span><input data-on="acF" data-k="name" value="${esc(a.name)}"></label>
  <label class="toggle"><input type="checkbox" data-on="acOk" ${a.ok?'checked':''}> ${TR('Сверено с РЛЭ','Checked against the flight manual')}</label>
  ${a.rle?`<div class="actions"><button class="btn" data-act="acRle">${TR('Вернуть числа РЛЭ','Restore manual figures')}</button></div>`:''}${a.ok?'':`<p class="note st-warn">${TR('Числа ориентировочные. Впишите данные из РЛЭ своего самолёта.','Example figures. Enter the data from your flight manual.')}</p>`}
  <div class="grid2">${inp('acF','fuelMax',a.fuelMax,TR('Полная заправка, кг','Full tanks, kg'))}${inp('acF','unus',a.unus,TR('Невырабатываемый, кг','Unusable, kg'))}</div>
  <div class="grid2">${inp('acF','m0',a.m0,TR('Масса без топлива, кг','Mass without fuel, kg'),`placeholder="${TR('можно не указывать','optional')}"`)}</div>
  <div class="grid3">${inp('acF','gStart',a.gStart,TR('Запуск, прогрев, кг','Start, kg'))}${inp('acF','gTest',a.gTest,TR('Опробование, кг','Run-up, kg'))}${inp('acF','gTaxi',a.gTaxi,TR('Руление, кг','Taxi, kg'))}</div>
  <div class="grid2">${inp('acF','appQ',a.appQ,TR('Заход и посадка, кг','Approach, kg'))}${inp('acF','appT',a.appT,TR('Заход и посадка, мин','Approach, min'))}</div></div>
  ${tb('climb',TR('Набор с земли до высоты H','Climb from ground to H'),cum)}${tb('cruise',TR('Горизонтальный полёт','Cruise'),[H,TR('V ист., км/ч','TAS, km/h'),TR('q, кг/км','q, kg/km'),TR('Qч, кг/ч','Q, kg/h'),'n, %',TR('V пр., км/ч','IAS, km/h')])}${tb('desc',TR('Снижение с высоты H до земли','Descent from H to ground'),cum)}
  <p class="note">${TR('Между строками программа считает сама. В горизонтальном полёте достаточно одного расхода — часового или километрового.','Values between rows are interpolated.')}</p>
  <div class="actions" style="margin-top:14px"><button class="btn primary" data-act="ishBack">${TR('Готово','Done')}</button><button class="btn" data-act="acCopy">${TR('Создать копию','Duplicate')}</button><button class="btn" data-act="acNew">${TR('Новый самолёт','New aircraft')}</button>${ACS.length>1&&!a.rle?`<button class="btn danger" data-act="acDel">${TR('Удалить','Delete')}</button>`:''}</div>`; }

function ishRefresh(){ const el=$('#ishOut'), r=Rt(ISHUI.rid); if(!el||!r) return; const s=el.querySelector('.ishs'), x=s?s.scrollLeft:0; el.innerHTML=ishOutHtml(r); const q=el.querySelector('.ishs'); if(q) q.scrollLeft=x; ishTerrain(r); }
//SHEET//
const ishShow=r=>docShow(ishForm(r),'ISHR_'+r.name,'ИШР '+r.name);
function docShow(html,file,ttl){ const nm=file.replace(/[^\p{L}\p{N}_-]+/gu,'_')+'.html'; if(window.desk&&desk.print){ desk.print.open(html.replace('<h1>','<style>@media print{.bar{display:none}}.bar button{font-size:15px;padding:8px 16px;margin:0 8px 10px 0}</style><div class="bar"><button onclick="desk.print.go()">Печать</button><button onclick="desk.print.pdf(document.title)">Сохранить PDF</button><button onclick="window.close()">Закрыть</button></div><h1>'),ttl); return; }
  const o=document.createElement('div'); o.className='ishov'; o.innerHTML=`<div class="actions"><button class="btn" data-x>${TR('Закрыть','Close')}</button><button class="btn" data-s>${TR('Сохранить / отправить','Save / share')}</button>${window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()?'':`<button class="btn primary" data-p>${TR('Печать','Print')}</button>`}</div><iframe title="${esc(ttl)}"></iframe>`; document.body.appendChild(o); const f=o.querySelector('iframe'); f.srcdoc=html;
  o.querySelector('[data-x]').onclick=()=>o.remove(); o.querySelector('[data-s]').onclick=()=>download(nm,html,'text/html'); const p=o.querySelector('[data-p]'); if(p) p.onclick=()=>f.contentWindow.print(); }
/* ---------- actions ---------- */
const curIsh=()=>Rt(ISHUI.rid), edAc=()=>ACS.find(x=>x.id===ISHUI.ed);
Object.assign(ACT,{
  ishRoute:()=>openView('cat','routeEdit',ISHUI.rid), ishBack:()=>openView('ishr'), ishOpen:d=>{ ISHUI.rid=d.id; ISHUI.open=null; openView('ishr'); setSheet('full'); },
  ishLeg:(d,b,e)=>{ if(e&&e.target.closest('input')) return; const i=+d.i; ISHUI.open=ISHUI.open===i?null:i; ishRefresh(); },
  ishSafe:()=>{ const r=curIsh(), c=ishCalc(r); if(!c.legs.every(g=>g.lv!=null&&g.peak.cover>.98)){ toast(TR('Рельеф загружен не полностью — безопасные эшелоны пока не известны.','Terrain is not complete yet.'),true); return; } r.lo=r.lo||[]; c.legs.forEach(g=>{ r.lo[g.i]=Object.assign({},r.lo[g.i],{alt:g.lv}); }); save(); renderMap(); ishRefresh(); },
  ishPeak:d=>{ const p=[+d.la,+d.lo]; if(isPhone()) setSheet('min'); map.setView(p,12); L.popup({closeButton:false}).setLatLng(p).setContent(TR('Высшая точка полосы: ','Highest point: ')+fi(DEM.at(p[0],p[1],11)??(ishCalc(curIsh()).legs.find(g=>g.peak&&g.peak.lat===p[0])||{}).rel)+' '+TR('м','m')).openOn(map); },
  ishPrint:()=>ishShow(curIsh()),
  acEdit:()=>{ ISHUI.ed=acOf(ishOf(curIsh())).id; openView('ishr','ac'); $('#panel').scrollTop=0; },
  acRow:d=>{ const a=edAc(), t=a[d.t], l=t[t.length-1]; t.push([l?l[0]+1000:1000,null,null,null]); saveAcs(); renderPanel(); }, acRowDel:d=>{ edAc()[d.t].splice(+d.i,1); saveAcs(); renderPanel(); },
  acCopy:()=>{ const a=JSON.parse(JSON.stringify(edAc())); a.id='ac'+Date.now(); a.name+=' 2'; delete a.rle; ACS.push(a); ISHUI.ed=a.id; const r=curIsh(); if(r) ishOf(r).ac=a.id; saveAcs(); save(); renderPanel(); },
  acNew:()=>{ const a={id:'ac'+Date.now(),name:TR('Новый самолёт','New aircraft'),ok:false,climb:[[1000,null,null,null]],desc:[[1000,null,null,null]],cruise:[[1000,null,null,null]]}; ACS.push(a); ISHUI.ed=a.id; const r=curIsh(); if(r){ const I=ishOf(r); I.ac=a.id; I.vm=null; } saveAcs(); save(); openView('ishr','ac'); $('#panel').scrollTop=0; },
  acRle:(d,b)=>arm(b,'acrle',()=>{ ACS=ACS.map(a=>a.id==='ac-l39'?AC_L39():a); saveAcs(); renderPanel(); }),
  acDel:(d,b)=>arm(b,'ac'+ISHUI.ed,()=>{ ACS=ACS.filter(x=>x.id!==ISHUI.ed); saveAcs(); openView('ishr'); })
});
const later=()=>{ save(); clearTimeout(ISHUI.t); ISHUI.t=setTimeout(ishRefresh,250); };
Object.assign(ON,{
  ishRt:el=>{ ISHUI.rid=el.value; ISHUI.open=null; renderPanel(); },
  ish:el=>{ const I=ishOf(curIsh()), k=el.dataset.k; if(k==='ac'){ I.ac=el.value; I.vm=null; saveAcs(); save(); renderPanel(); return; } if(['mode','lvl','anzT','vm'].includes(k)) I[k]=el.value; else if(['lit','dens','fuel'].includes(k)){ const v=num(el.value); if(k==='fuel') I.fuel=v==null?null:Math.max(0,v); else { I[k]=k==='dens'?v==null?.78:clamp(v,.6,1):v; if(k==='lit') I.fuel=v==null?null:Math.round(Math.max(0,v)*I.dens); else if(I.lit!=null) I.fuel=Math.round(I.lit*I.dens); } if(k==='fuel') I.lit=null; if(I.fuel!=null) curIsh().fuel0=I.fuel; fuSync('ish',k,I.fuel==null?null:Math.round(I.fuel/I.dens),I.fuel); } else{ const v=num(el.value); I[k]=v==null&&k!=='fuel'?ISH_DEF[k]:k==='corr'?clamp(v,1,50):k==='tech'||k==='navz'?clamp(v,0,50):v; } later(); },
  ishLo:el=>{ const r=curIsh(), i=+el.dataset.i, k=el.dataset.k, v=num(el.value); if(['obs','q','Qh'].includes(k)){ const I=ishOf(r); I.o[i]=Object.assign({},I.o[i],{[k]:v}); } else { r.lo=r.lo||[]; r.lo[i]=Object.assign({},r.lo[i],{[k]:v==null?null:k==='tas'||k==='ws'?v/3.6:k==='wd'?n360(v):v}); } save(); renderMap(); ishRefresh(); },
  acF:el=>{ const a=edAc(), k=el.dataset.k; a[k]=k==='name'?el.value:num(el.value); saveAcs(); }, acOk:el=>{ edAc().ok=el.checked; saveAcs(); renderPanel(); },
  acT:el=>{ const a=edAc(), t=a[el.dataset.t], q=t&&t[+el.dataset.i]; if(q){ q[+el.dataset.j]=num(el.value); saveAcs(); } }
}); LIVE.add('ish'); LIVE.add('acF'); LIVE.add('acT');
/* hooks into the existing screens */
{ const rp=renderPanel; renderPanel=function(){ if(VIEW.tab!=='ishr') return rp(); const el=$('#panel'), y=el.scrollTop; el.innerHTML=vIshr(); el.scrollTop=y; if(!VIEW.sub&&curIsh()){ ishTerrain(curIsh()); } };
  const vh=vHome; vHome=function(){ const T=(a,i,l,c)=>`<button class="ht ${c}" data-act="${a}" data-tab="ishr">${svgI(i,1.7)}<span>${l}</span></button>`; return vh().replace(/<div class="hgrid"[^>]*>([\s\S]*?)<\/div>/,(m,b)=>'<div class="hgrid">'+b+T('tab','ishr','ИШР','amb')+T('fly3','fly3',TR('Полёт 3D','3D flight'),'grn')+'</div>'); };
  const vr=vRouteEdit; vRouteEdit=function(){ const r=Rt(VIEW.id), h=vr(); return r?h.replace('<div id="rsum">',`<div class="actions"><button class="btn big" data-act="ishOpen" data-id="${r.id}">${svgI('ishr')} ИШР</button><button class="btn big" data-act="fly3" data-id="${r.id}">${svgI('fly3')} ${TR('Полёт 3D','3D flight')}</button></div><div id="rsum">`):h; }; }
