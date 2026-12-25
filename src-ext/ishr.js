/* ====================================================================================
   ИШР — инженерно-штурманский расчёт полёта + рельеф из открытых тайлов высот (DEM)
   Все величины внутри: метры, секунды, м/с, кг. Таблицы самолёта — как в РЛЭ: м, мин, км, кг.
   ==================================================================================== */
const TR=(ru,en)=>CFG.lang==='ru'?ru:(en||ru);
IC.ishr='<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M4 8h16M4 12.3h16M4 16.6h16M10 8v13"/>';
IC.fly3='<path d="M3 20 9 9l4 6 2.5-4L21 20z"/><path d="M4 5.5h7l2-2.5 1 .3-.8 2.6 3.8.6-3.8 1L14 10l-1 .3-2-2.6H4z"/>';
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
/* Ориентировочные числа только для примера: лётчик обязан вписать данные из РЛЭ своего самолёта */
const AC_SAMPLE=()=>({id:'ac-l39',name:'Л-39 (пример)',ok:false,fuelMax:980,unus:15,gStart:10,gTest:15,gTaxi:20,appQ:50,appT:6,
  climb:[[1000,1,7,20],[2000,2,14,37],[3000,3.1,22,54],[4000,4.3,31,71],[5000,5.7,42,88],[6000,7.3,55,106],[7000,9.2,71,125],[8000,11.6,91,147]],
  desc:[[1000,2,12,8],[2000,4,25,15],[3000,6,38,22],[4000,8,52,29],[5000,10,66,36],[6000,12,81,43],[7000,14,96,50],[8000,16,112,57]],
  cruise:[[500,450,1.3,585],[1000,450,1.22,549],[2000,470,1.12,526],[3000,490,1.03,505],[4000,510,.95,485],[5000,530,.87,461],[6000,550,.8,440],[7000,570,.74,422],[8000,590,.69,407]]});
let ACS=lsGet(AC_KEY); if(!Array.isArray(ACS)||!ACS.length) ACS=[AC_SAMPLE()];
const saveAcs=()=>lsSet(AC_KEY,ACS), acOf=I=>ACS.find(a=>a.id===I.ac)||ACS[0];
/* the route keeps a copy of the aircraft it was calculated with, so a mission package opens the same on another device */
const srt=t=>(t||[]).filter(q=>q[0]!=null&&isFinite(q[0])).slice().sort((a,b)=>a[0]-b[0]);
function tabAt(t,h,c){ const a=srt(t).filter(q=>q[c]!=null&&isFinite(q[c])); if(!a.length) return null; if(h<=a[0][0]) return a[0][c]; for(let i=1;i<a.length;i++) if(h<=a[i][0]){ const p=a[i-1],q=a[i]; return p[c]+(q[c]-p[c])*(h-p[0])/(q[0]-p[0]); } return a[a.length-1][c]; }
/* cumulative tables start from zero height */
function cumAt(t,h,c){ const a=srt(t); if(!a.length) return 0; const z=a[0][0]>0?[[0,0,0,0]].concat(a):a; if(h<=0) return 0; const m=z[z.length-1]; if(h>m[0]&&z.length>1){ const p=z[z.length-2]; return (m[c]||0)+((m[c]||0)-(p[c]||0))*(h-m[0])/(m[0]-p[0]); } return tabAt(z.map(q=>q.map(v=>v==null?0:v)),h,c); }
function cruiseAt(ac,h){ let v=tabAt(ac.cruise,h,1), q=tabAt(ac.cruise,h,2), Q=tabAt(ac.cruise,h,3); if(q==null&&Q!=null&&v) q=Q/v; if(Q==null&&q!=null&&v) Q=q*v; return {v,q,Q}; }

/* ---------- inputs kept with the route ---------- */
const ISH_DEF={ac:null,fuel:null,mode:'q',hIst:600,corr:25,hObs:0,t0:15,pmin:760,lvl:'m',anzT:'pct',anz:10,o:[],terr:null,board:'',crew:''};
function ishOf(r){ if(!r.ish) r.ish={}; for(const k in ISH_DEF) if(r.ish[k]===undefined) r.ish[k]=Array.isArray(ISH_DEF[k])?[]:ISH_DEF[k]; if(!r.ish.ac||!ACS.some(a=>a.id===r.ish.ac)) r.ish.ac=ACS[0].id; if(r.ish.fuel==null&&r.fuel0!=null) r.ish.fuel=Math.round(r.fuel0); return r.ish; }
const ishKey=(r,I)=>I.corr+'|'+routePts(r).map(p=>p.lat.toFixed(4)+','+p.lon.toFixed(4)).join(';');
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
  }catch(e){} ISHUI.busy=false;
  if(legs.some(q=>q&&q.max!=null)&&legs.length===pts.length-1){ I.terr={key,legs}; save(); } if(legs.some(q=>!q||q.cover<=.98)){ ISHUI.fail=key; ISHUI.failAt=Date.now(); }
  if(VIEW.tab==='ishr'){ if(ishKey(r,I)!==key) return ishTerrain(r); ishRefresh(); }
}

/* ---------- the calculation ---------- */
function ishCalc(r){
  const I=ishOf(r), ac=acOf(I), L=routeLegs(r), pts=routePts(r), n=L.length, W=[], out={I,ac,legs:[],warn:W}; if(!n) return out;
  const T=I.terr&&I.terr.key===ishKey(r,I)?I.terr.legs:[], elA=pts[0].elev||0, elB=pts[n].elev||0;
  const C=(h,c)=>cumAt(ac.climb,h,c), D=(h,c)=>cumAt(ac.desc,h,c);
  /* 1. safe height and level, 2. height and speed of every leg */
  const legs=L.map((l,i)=>{ const o=I.o[i]||{}, t=T[i]||null, rel=t&&t.max!=null?t.max:null, obs=o.obs!=null?o.obs:I.hObs||0;
    let hb=null,dT=0,dP=0; if(rel!=null){ const base=I.hIst+rel+obs; dT=Math.min(0,(I.t0-15)*base/300); dP=Math.max(0,(760-I.pmin)*11); hb=base-dT+dP; }
    const lv=safeLvl(hb,I.lvl,l.mc), H=l.alt!=null?l.alt:lv!=null?lv:ac.cruise[0]?ac.cruise[0][0]:0, cr=cruiseAt(ac,H), tas=l.tas||(cr.v?cr.v/3.6:null);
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
    g.top=H; g.sUp=cl?a:0; g.sDn=(cl?0:a)+z; g.sCr=Math.max(0,g.S-a-z);
    const t1=sg*(X(H,1)-X(h,1))*60, q1=sg*(X(H,3)-X(h,3)), t2=he!=null&&H>he?(D(H,1)-D(he,1))*60:0, q2=he!=null&&H>he?D(H,3)-D(he,3):0;
    g.tUp=cl?t1:0; g.qUp=cl?q1:0; g.tDn=(cl?0:t1)+t2; g.qDn=(cl?0:q1)+q2;
    g.tCr=g.sCr<1?0:g.gs?g.sCr/g.gs:null;
    g.qCr=g.tCr==null?null:I.mode==='q'?(g.q==null?null:g.q*g.sCr/1000/k(g)):(g.Qh==null?null:g.Qh*g.tCr/3600);
    g.t=g.tCr==null?null:g.tUp+g.tDn+g.tCr; g.Q=g.qCr==null?null:g.qUp+g.qDn+g.qCr;
    if(z>0) g.tod=z; prof.push([cumS+a,H]); if(z>0) prof.push([cumS+g.S-z,H]); h=he!=null?Math.min(H,he):H; prof.push([cumS+g.S,h]);
    cumS+=g.S; cumT=g.t==null||cumT==null?null:cumT+g.t; rest=rest==null||g.Q==null?null:rest-g.Q; g.cumS=cumS; g.cumT=cumT; g.rest=rest; });
  /* 4. fuel balance */
  const sum=c=>legs.reduce((s,g)=>s==null||g[c]==null?null:s+g[c],0), trip=sum('Q'), app=ac.appQ||0, unus=ac.unus||0, lastQ=legs[n-1].Qh;
  const anz=trip==null?null:I.anzT==='pct'?(trip+app)*(I.anz||0)/100:I.anzT==='min'?(lastQ==null?null:lastQ*(I.anz||0)/60):(I.anz||0);
  const need=trip==null||anz==null?null:used0+trip+app+anz+unus, land=I.fuel==null||trip==null?null:I.fuel-used0-trip-app;
  Object.assign(out,{legs,prof,S:cumS,T:cumT==null?null:cumT+(ac.appT||0)*60,ground:used0,trip,qUp:sum('qUp'),qDn:sum('qDn'),qCr:sum('qCr'),tUp:sum('tUp'),tDn:sum('tDn'),tCr:sum('tCr'),app,anz,unus,need,land,spare:need==null||I.fuel==null?null:I.fuel-need,tod:legs.reduceRight((s,g)=>s.done?s:g.tod?{v:s.v+g.tod,done:g.tod<g.S-1}:{v:s.v,done:true},{v:0}).v});
  /* 5. limit of return to the departure aerodrome */
  if(I.fuel!=null&&need!=null){ const av=I.fuel-used0-app-anz-unus; let u=0,d=0,lim=null;
    for(const g of legs){ const N=Math.max(2,Math.ceil(g.S/3000)); for(let j=1;j<=N;j++){ const f=j/N, p=interp(g.a.lat,g.a.lon,g.b.lat,g.b.lon,f), iv=inverse(p.lat,p.lon,pts[0].lat,pts[0].lon), bw=g.tas?windTri(iv.az1,g.tas,g.wd,g.ws):{gs:null}; if(!bw.gs) { lim=null; break; }
        const back=I.mode==='q'?g.q*iv.dist/1000*g.tas/bw.gs:g.Qh*iv.dist/bw.gs/3600; if(u+g.Q*f+back<=av) lim=d+g.S*f; } u+=g.Q; d+=g.S; }
    out.ret=lim; out.retAll=lim!=null&&lim>=cumS-10; }
  /* 6. warnings */
  const nm=g=>g.a.name+' – '+g.b.name, e=(c,x)=>W.push([c,x]);
  if(!ac.ok) e('warn',TR(`Характеристики «${ac.name}» — ориентировочный пример. Впишите данные из РЛЭ своего самолёта и отметьте «Сверено с РЛЭ».`,`"${ac.name}" data is only an example. Enter the figures from your flight manual and tick "Checked".`));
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
  <div class="grid2" style="align-items:end"><label class="f"><span>${TR('Тип','Type')}</span>${sel('ish','ac',ac.id,ACS.map(a=>[a.id,a.name]))}</label><button class="btn" data-act="acEdit">${TR('Характеристики…','Performance…')}</button></div>
  <div class="grid2" style="margin-top:10px">${inp('ish','fuel',I.fuel,TR('Заправка, кг','Fuel on board, kg'),`placeholder="${ac.fuelMax||''}"`)}<label class="f"><span>${TR('Расход в ГП','Cruise fuel by')}</span>${sel('ish','mode',I.mode,[['q',TR('по километровому, q','per km')],['h',TR('по часовому, Q','per hour')]])}</label></div>
  <h3>${TR('2. Условия и безопасная высота','2. Conditions & safe height')}</h3>
  <div class="grid3">${inp('ish','hIst',I.hIst,TR('Hист.без, м','Clearance, m'))}${inp('ish','corr',I.corr,TR('Полоса ±, км','Strip ±, km'))}${inp('ish','hObs',I.hObs,TR('Hискусств., м','Obstacles, m'))}
  ${inp('ish','t0',I.t0,TR('t у земли, °C','Ground t, °C'))}${inp('ish','pmin',I.pmin,TR('Pмин, мм рт. ст.','Min P, mm Hg'))}<label class="f"><span>${TR('Эшелоны','Levels')}</span>${sel('ish','lvl',I.lvl,[['m',TR('метры, 600','metric')],['ft','FL'],['300',TR('через 300 м','300 m')],['100',TR('через 100 м','100 m')]])}</label></div>
  <div class="grid2" style="margin-top:10px">${inp('ish','anz',I.anz,TR('АНЗ','Reserve'))}<label class="f"><span>&nbsp;</span>${sel('ish','anzT',I.anzT,[['pct',TR('% от расхода','% of burn')],['kg',TR('кг','kg')],['min',TR('минут полёта','minutes')]])}</label></div>
  <div id="ishOut">${ishOutHtml(r)}</div>`;
}
function ishOutHtml(r){
  const c=ishCalc(r), I=c.I; if(!c.legs.length) return `<p class="empty">${TR('В маршруте меньше двух точек.','The route needs two points.')}</p>`;
  const dep=depDate(r), cell=(v,cls='')=>`<td${cls?` class="${cls}"`:''}>${v}</td>`, ln=(a,b,cls='')=>`<div><span>${a}</span><b class="${cls}">${b}</b></div>`;
  return `${ISHUI.busy?`<p class="note">${TR('Загружаю рельеф в полосе маршрута…','Loading terrain along the route…')}</p>`:''}
  ${c.warn.length?`<ul class="ishw">${c.warn.map(([k,x])=>`<li class="${k}">${esc(x)}</li>`).join('')}</ul>`:''}
  <h3>${TR('3. Итог','3. Result')}</h3>
  <div class="sum">${ln(TR('Расстояние','Distance'),f1(c.S/1000)+'<small>'+TR('км','km')+'</small>')}${ln(TR('Время полёта','Flight time'),fT(c.T))}${ln(TR('Посадка','Landing'),dep&&c.T!=null?fmtClock(new Date(+dep+c.T*1000)):'—')}
  ${ln(TR('Q потребное','Fuel needed'),fi(c.need)+'<small>'+TR('кг','kg')+'</small>')}${ln(TR('Запас сверх','Spare'),fi(c.spare)+'<small>'+TR('кг','kg')+'</small>',c.spare!=null&&c.spare<0?'st-danger':'')}${ln(TR('Остаток на посадке','At landing'),fi(c.land)+'<small>'+TR('кг','kg')+'</small>',c.land!=null&&c.land<0?'st-danger':'')}
  ${ln(TR('Начало снижения','Descent starts'),f1(c.tod/1000)+'<small>'+TR('км до КПМ','km to go')+'</small>')}${ln(TR('Рубеж возврата','Return limit'),c.retAll?TR('весь маршрут','whole route'):c.ret==null?'—':f1(c.ret/1000)+'<small>'+TR('км','km')+'</small>')}${ln(TR('Самолёт','Aircraft'),`<small style="font-size:.75em">${esc(c.ac.name)}</small>`)}</div>
  <canvas id="ishProf" class="ishp"></canvas>
  <h3>${TR('4. Участки маршрута','4. Legs')}</h3><p class="note">${TR('Нажмите на строку, чтобы задать участку свою высоту, скорость, ветер или расход.','Tap a row to set its own height, speed, wind or fuel flow.')}</p>
  <div class="ishs"><table class="dt isht"><thead><tr>${[TR('Участок','Leg'),'МПУ','S, км','Hрел','Hбез',TR('Hэш.без','Safe lvl'),TR('H пол.','Height'),'V','δ / U','УС','МК','W','t','Σt',TR('Время','ETA'),TR('Q, кг','Fuel'),TR('Остаток','Left')].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${c.legs.map(g=>`<tr data-act="ishLeg" data-i="${g.i}" class="${ISHUI.open===g.i?'on':''}">
   ${cell(`<b>${esc(g.a.name)}</b><br>${esc(g.b.name)}`,'tx')}${cell(f3(g.mc))}${cell(f1(g.S/1000))}${cell(fi(g.rel))}${cell(fi(g.hb))}${cell(lvlTxt(g.lv,I.lvl))}${cell(fi(g.H)+(g.auto?'<small> '+TR('авто','auto')+'</small>':''),g.hb!=null&&g.H<g.hb-.5?'st-danger':'')}${cell(g.tas?fi(g.tas*3.6):'—')}${cell(g.ws?f3(g.wd)+'/'+fi(g.ws*3.6):TR('штиль','calm'))}${cell(g.wca?(g.wca>0?'+':'')+Math.round(g.wca)+'°':'0°')}${cell(f3(g.mh))}${cell(g.gs?fi(g.gs*3.6):'—')}${cell(fT(g.t))}${cell(fT(g.cumT))}${cell(dep&&g.cumT!=null?fmtClock(new Date(+dep+g.cumT*1000)):'—')}${cell(fi(g.Q))}${cell(fi(g.rest),g.rest!=null&&g.rest<(c.anz||0)+c.unus+c.app?'st-danger':'')}</tr>${ISHUI.open===g.i?`<tr class="ishd"><td colspan="17">${ishLegHtml(r,g,I)}</td></tr>`:''}`).join('')}</tbody></table></div>
  <div class="actions" style="margin-top:8px"><button class="btn" data-act="ishSafe">${TR('Назначить всем безопасный эшелон','Use the safe level everywhere')}</button></div>
  <h3>${TR('5. Топливо','5. Fuel')}</h3>
  <table class="dt ishf"><tbody>${[[TR('Запуск и прогрев','Start & warm-up'),c.ac.gStart||0],[TR('Опробование','Engine run-up'),c.ac.gTest||0],[TR('Руление','Taxi'),c.ac.gTaxi||0],[TR('Набор высоты','Climb')+' · '+fT(c.tUp),c.qUp],[TR('Горизонтальный полёт','Cruise')+' · '+fT(c.tCr),c.qCr],[TR('Снижение','Descent')+' · '+fT(c.tDn),c.qDn],[TR('Заход и посадка','Approach & landing')+' · '+fT((c.ac.appT||0)*60),c.app],[TR('АНЗ','Reserve'),c.anz],[TR('Невырабатываемый остаток','Unusable'),c.unus]].map(([a,b])=>`<tr><td class="tx">${a}</td><td>${fi(b)}</td></tr>`).join('')}<tr class="tot"><td class="tx"><b>${TR('Всего потребно, кг','Total needed, kg')}</b></td><td><b>${fi(c.need)}</b></td></tr></tbody></table>
  <div class="actions" style="margin-top:12px"><button class="btn primary big" data-act="ishPrint">${TR('Бланк ИШР','Printable form')}</button><button class="btn big" data-act="ishCsv">Excel</button></div>
  <details class="ishh"><summary>${TR('Как это посчитано','How it is calculated')}</summary><p class="note">${TR('Hбез = Hист.без + Hрел + Hискусств. − ΔHt + ΔHp. Hрел — наивысшая точка в полосе по обе стороны от линии пути, включая развороты у ППМ. ΔHt = (t₀ − 15)·H/300 учитывается только в мороз, ΔHp = (760 − Pмин)·11. Безопасный эшелон — ближайший не ниже Hбез по правилу полукругов от МПУ.','')}</p><p class="note">${TR('Набор и снижение берутся из таблиц РЛЭ между двумя высотами; путь пересчитан на ветер. В ГП: Q = q·S штилевой или Q = Qч·t. Рубеж возврата — самое дальнее место, откуда хватает топлива вернуться по прямой на аэродром вылета с сохранением АНЗ.','')}</p><p class="note">${TR('Рельеф: открытые данные Terrain Tiles (SRTM и др.), шаг около 60 м. Искусственные препятствия в них не входят — впишите Hискусств. Расчёт вспомогательный: перед полётом сверьте его с картой и документами.','')}</p></details>`;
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
  ${a.ok?'':`<p class="note st-warn">${TR('Числа ориентировочные. Впишите данные из РЛЭ своего самолёта.','Example figures. Enter the data from your flight manual.')}</p>`}
  <div class="grid2">${inp('acF','fuelMax',a.fuelMax,TR('Полная заправка, кг','Full tanks, kg'))}${inp('acF','unus',a.unus,TR('Невырабатываемый, кг','Unusable, kg'))}</div>
  <div class="grid3">${inp('acF','gStart',a.gStart,TR('Запуск, прогрев, кг','Start, kg'))}${inp('acF','gTest',a.gTest,TR('Опробование, кг','Run-up, kg'))}${inp('acF','gTaxi',a.gTaxi,TR('Руление, кг','Taxi, kg'))}</div>
  <div class="grid2">${inp('acF','appQ',a.appQ,TR('Заход и посадка, кг','Approach, kg'))}${inp('acF','appT',a.appT,TR('Заход и посадка, мин','Approach, min'))}</div></div>
  ${tb('climb',TR('Набор с земли до высоты H','Climb from ground to H'),cum)}${tb('cruise',TR('Горизонтальный полёт','Cruise'),[H,TR('V ист., км/ч','TAS, km/h'),TR('q, кг/км','q, kg/km'),TR('Qч, кг/ч','Q, kg/h')])}${tb('desc',TR('Снижение с высоты H до земли','Descent from H to ground'),cum)}
  <p class="note">${TR('Между строками программа считает сама. В горизонтальном полёте достаточно одного расхода — часового или километрового.','Values between rows are interpolated.')}</p>
  <div class="actions" style="margin-top:14px"><button class="btn primary" data-act="ishBack">${TR('Готово','Done')}</button><button class="btn" data-act="acCopy">${TR('Создать копию','Duplicate')}</button><button class="btn" data-act="acNew">${TR('Новый самолёт','New aircraft')}</button>${ACS.length>1?`<button class="btn danger" data-act="acDel">${TR('Удалить','Delete')}</button>`:''}</div>`; }

function ishRefresh(){ const el=$('#ishOut'), r=Rt(ISHUI.rid); if(!el||!r) return; const s=el.querySelector('.ishs'), x=s?s.scrollLeft:0; el.innerHTML=ishOutHtml(r); const q=el.querySelector('.ishs'); if(q) q.scrollLeft=x; ishDraw($('#ishProf'),r); ishTerrain(r); }
/* vertical profile: ground in the strip, safe height, flight path */
function ishDraw(cv,r,light){ if(!cv) return; const c=ishCalc(r); if(!c.legs.length||!c.S) return; const w=light?1500:cv.clientWidth||320, hgt=light?300:170, d=light?1:Math.min(2,devicePixelRatio||1); cv.width=w*d; cv.height=hgt*d; const g=cv.getContext('2d'); g.scale(d,d);
  const cs=getComputedStyle(document.documentElement), col=k=>light?({fg:'#000',muted:'#444',line:'#bbb',route:'#a0157a',danger:'#c00',g:'#d9cdb8'})[k]:k==='g'?'rgba(150,125,85,.55)':cs.getPropertyValue('--'+k).trim(), f=light?17:11, L=light?62:40, R=8, T=light?26:18, B=light?26:18;
  if(light){ g.fillStyle='#fff'; g.fillRect(0,0,w,hgt); }
  const top=Math.max(...c.legs.map(q=>Math.max(q.top,q.H,q.hb||0)))*1.12||1000, X=s=>L+s/c.S*(w-L-R), Y=h=>hgt-B-Math.max(0,h)/top*(hgt-T-B); g.font=`${f}px ${light?'"Times New Roman"':'system-ui'}`; g.lineWidth=1;
  const st=[100,200,500,1000,2000,3000].find(q=>top/q<=5)||5000; g.textAlign='right'; for(let h=0;h<=top;h+=st){ g.strokeStyle=col('line'); g.beginPath(); g.moveTo(L,Y(h)); g.lineTo(w-R,Y(h)); g.stroke(); g.fillStyle=col('muted'); g.fillText(fi(h),L-5,Y(h)+f/3); }
  let s=0; g.textAlign='center'; const P=r.profile&&r.profile.pts?r.profile.pts.filter(q=>q.e!=null):[];
  c.legs.forEach(q=>{ if(q.rel!=null){ g.fillStyle=col('g'); g.globalAlpha=P.length?.45:1; g.fillRect(X(s),Y(q.rel),X(s+q.S)-X(s),Y(0)-Y(q.rel)); g.globalAlpha=1; } s+=q.S; });
  if(P.length>1){ const m=P[P.length-1].d||1; g.fillStyle=col('g'); g.beginPath(); g.moveTo(X(0),Y(0)); P.forEach(q=>g.lineTo(X(q.d/m*c.S),Y(q.e))); g.lineTo(X(c.S),Y(0)); g.fill(); }
  s=0; c.legs.forEach((q,i)=>{ if(q.hb!=null){ g.strokeStyle=col('danger'); g.lineWidth=light?2:1.5; g.setLineDash([6,4]); g.beginPath(); g.moveTo(X(s),Y(q.hb)); g.lineTo(X(s+q.S),Y(q.hb)); g.stroke(); g.setLineDash([]); }
    g.fillStyle=col('fg'); if(!i){ g.textAlign='left'; g.fillText(q.a.name,X(0),hgt-5); } s+=q.S; g.strokeStyle=col('line'); g.beginPath(); g.moveTo(X(s),T); g.lineTo(X(s),Y(0)); g.stroke(); g.textAlign=i===c.legs.length-1?'right':'center'; if(q.S/c.S*(w-L)>f*4||i===c.legs.length-1) g.fillText(q.b.name,X(s),hgt-5); });
  g.strokeStyle=col('route'); g.lineWidth=light?3:2.5; g.lineJoin='round'; g.beginPath(); c.prof.forEach(([a,h],i)=>i?g.lineTo(X(a),Y(h)):g.moveTo(X(a),Y(h))); g.stroke();
  g.textAlign='left'; g.fillStyle=col('route'); g.fillText(TR('полёт','flight'),L+4,T-6); g.fillStyle=col('danger'); g.fillText('Hбез',L+(light?80:50),T-6); }

function ishForm(r){ const c=ishCalc(r), I=c.I, dep=depDate(r), cv=document.createElement('canvas'); ishDraw(cv,r,true); const td=v=>`<td>${v}</td>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>ИШР ${esc(r.name)}</title><style>@page{size:A4 landscape;margin:9mm}body{font:12pt "Times New Roman",Times,serif;color:#000;background:#fff;margin:12px}h1{font-size:15pt;text-align:center;margin:0 0 6px}table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #000;padding:2px 4px;text-align:center;font-size:10.5pt}th{font-weight:bold}td:nth-child(2){text-align:left}.i{display:flex;flex-wrap:wrap;gap:2px 22px}.r{color:#b00;font-weight:bold}.two{display:flex;gap:18px;align-items:flex-start}.two table{width:auto;min-width:330px}.two td:first-child{text-align:left}img{width:100%}ul{margin:4px 0;padding-left:20px}.s{margin-top:16px;display:flex;justify-content:space-between}</style></head><body>
  <h1>ИНЖЕНЕРНО-ШТУРМАНСКИЙ РАСЧЁТ ПОЛЁТА</h1><div class="i"><span>Маршрут: <b>${esc(r.name)}</b></span><span>Самолёт: <b>${esc(c.ac.name)}</b> № ________</span><span>Дата: ____________</span><span>Взлёт: <b>${dep?fmtClock(dep):'______'}</b></span><span>Заправка: <b>${fi(I.fuel)} кг</b></span><span>Hист.без ${fi(I.hIst)} м, полоса ±${I.corr} км, t₀ ${I.t0} °C, Pмин ${I.pmin} мм рт. ст.</span></div>
  <table><tr>${['№','Участок','МПУ','S, км','ΣS','Hрел, м','Hбез, м','Hэш.без','H пол., м','V, км/ч','δ/U','УС','МК','W, км/ч','t','Σt','Tпр','Q, кг','Остаток'].map(x=>`<th>${x}</th>`).join('')}</tr>${c.legs.map(g=>`<tr>${td(g.i+1)}${td(esc(g.a.name)+' – '+esc(g.b.name))}${td(f3(g.mc))}${td(f1(g.S/1000))}${td(f1(g.cumS/1000))}${td(fi(g.rel))}${td(fi(g.hb))}${td(lvlTxt(g.lv,I.lvl))}<td class="${g.hb!=null&&g.H<g.hb-.5?'r':''}">${fi(g.H)}</td>${td(g.tas?fi(g.tas*3.6):'—')}${td(g.ws?f3(g.wd)+'/'+fi(g.ws*3.6):'штиль')}${td((g.wca>0?'+':'')+Math.round(g.wca||0)+'°')}${td(f3(g.mh))}${td(g.gs?fi(g.gs*3.6):'—')}${td(fT(g.t))}${td(fT(g.cumT))}${td(dep&&g.cumT!=null?fmtClock(new Date(+dep+g.cumT*1000)):'')}${td(fi(g.Q))}${td(fi(g.rest))}</tr>`).join('')}</table>
  <div class="two"><table><tr><th>Топливо</th><th>t</th><th>кг</th></tr>${[['Запуск, прогрев','',c.ac.gStart||0],['Опробование','',c.ac.gTest||0],['Руление','',c.ac.gTaxi||0],['Набор высоты',fT(c.tUp),c.qUp],['Горизонтальный полёт',fT(c.tCr),c.qCr],['Снижение',fT(c.tDn),c.qDn],['Заход и посадка',fT((c.ac.appT||0)*60),c.app],['АНЗ','',c.anz],['Невырабатываемый остаток','',c.unus],['<b>Потребно</b>',fT(c.T),c.need],['Запас сверх потребного','',c.spare],['Остаток на посадке','',c.land]].map(q=>`<tr>${td(q[0])}${td(q[1])}${td(fi(q[2]))}</tr>`).join('')}</table>
  <div style="flex:1"><img src="${cv.toDataURL('image/png')}" alt=""><div class="i"><span>Начало снижения: <b>${f1(c.tod/1000)} км</b> до КПМ</span><span>Рубеж возврата: <b>${c.retAll?'весь маршрут':c.ret==null?'—':f1(c.ret/1000)+' км'}</b></span></div>${c.warn.length?`<ul>${c.warn.map(q=>`<li class="${q[0]==='danger'?'r':''}">${esc(q[1])}</li>`).join('')}</ul>`:''}</div></div>
  <div class="s"><span>Расчёт выполнил ____________________</span><span>Проверил ____________________</span></div></body></html>`; }
function ishShow(r){ const html=ishForm(r), nm='ISHR_'+r.name.replace(/[^\p{L}\p{N}_-]+/gu,'_')+'.html'; if(window.desk&&desk.print){ desk.print.open(html.replace('<h1>','<style>@media print{.bar{display:none}}.bar button{font-size:15px;padding:8px 16px;margin:0 8px 10px 0}</style><div class="bar"><button onclick="desk.print.go()">Печать</button><button onclick="desk.print.pdf(document.title)">Сохранить PDF</button><button onclick="window.close()">Закрыть</button></div><h1>'),'ИШР '+r.name); return; }
  const o=document.createElement('div'); o.className='ishov'; o.innerHTML=`<div class="actions"><button class="btn" data-x>${TR('Закрыть','Close')}</button><button class="btn" data-s>${TR('Сохранить / отправить','Save / share')}</button>${window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()?'':`<button class="btn primary" data-p>${TR('Печать','Print')}</button>`}</div><iframe title="ИШР"></iframe>`; document.body.appendChild(o); const f=o.querySelector('iframe'); f.srcdoc=html;
  o.querySelector('[data-x]').onclick=()=>o.remove(); o.querySelector('[data-s]').onclick=()=>download(nm,html,'text/html'); const p=o.querySelector('[data-p]'); if(p) p.onclick=()=>f.contentWindow.print(); }
function ishCsvText(r){ const c=ishCalc(r), I=c.I, n=(v,d=0)=>v==null||!isFinite(v)?'':(+v).toFixed(d).replace('.',','), q=s=>'"'+String(s).replace(/"/g,'""')+'"';
  const L=[['Участок','МПУ','S, км','Hрел','Hбез','Hэш.без','H полёта','V, км/ч','Ветер, °','Ветер, км/ч','УС','МК','W, км/ч','t','Σt','Q, кг','Остаток, кг']].concat(c.legs.map(g=>[q(g.a.name+' – '+g.b.name),n(g.mc),n(g.S/1000,1),n(g.rel),n(g.hb),lvlTxt(g.lv,I.lvl),n(g.H),n(g.tas*3.6),n(g.wd),n((g.ws||0)*3.6),n(g.wca),n(g.mh),n(g.gs*3.6),fT(g.t),fT(g.cumT),n(g.Q),n(g.rest)]));
  L.push([],['Земля',n(c.ground)],['Набор',n(c.qUp)],['ГП',n(c.qCr)],['Снижение',n(c.qDn)],['Заход и посадка',n(c.app)],['АНЗ',n(c.anz)],['Невырабатываемый',n(c.unus)],['Потребно',n(c.need)],['Заправка',n(I.fuel)],['Запас',n(c.spare)]); return '\ufeff'+L.map(x=>x.join(';')).join('\r\n'); }

/* ---------- actions ---------- */
const curIsh=()=>Rt(ISHUI.rid), edAc=()=>ACS.find(x=>x.id===ISHUI.ed);
Object.assign(ACT,{
  ishRoute:()=>openView('cat','routeEdit',ISHUI.rid), ishBack:()=>openView('ishr'), ishOpen:d=>{ ISHUI.rid=d.id; ISHUI.open=null; openView('ishr'); setSheet('full'); },
  ishLeg:(d,b,e)=>{ if(e&&e.target.closest('input')) return; const i=+d.i; ISHUI.open=ISHUI.open===i?null:i; ishRefresh(); },
  ishSafe:()=>{ const r=curIsh(), c=ishCalc(r); if(!c.legs.every(g=>g.lv!=null&&g.peak.cover>.98)){ toast(TR('Рельеф загружен не полностью — безопасные эшелоны пока не известны.','Terrain is not complete yet.'),true); return; } r.lo=r.lo||[]; c.legs.forEach(g=>{ r.lo[g.i]=Object.assign({},r.lo[g.i],{alt:g.lv}); }); save(); renderMap(); ishRefresh(); },
  ishPeak:d=>{ const p=[+d.la,+d.lo]; if(isPhone()) setSheet('min'); map.setView(p,12); L.popup({closeButton:false}).setLatLng(p).setContent(TR('Высшая точка полосы: ','Highest point: ')+fi(DEM.at(p[0],p[1],11)??(ishCalc(curIsh()).legs.find(g=>g.peak&&g.peak.lat===p[0])||{}).rel)+' '+TR('м','m')).openOn(map); },
  ishPrint:()=>ishShow(curIsh()), ishCsv:()=>{ const r=curIsh(); download('ISHR_'+r.name+'.csv',ishCsvText(r),'text/csv'); },
  acEdit:()=>{ ISHUI.ed=acOf(ishOf(curIsh())).id; openView('ishr','ac'); $('#panel').scrollTop=0; },
  acRow:d=>{ const a=edAc(), t=a[d.t], l=t[t.length-1]; t.push([l?l[0]+1000:1000,null,null,null]); saveAcs(); renderPanel(); }, acRowDel:d=>{ edAc()[d.t].splice(+d.i,1); saveAcs(); renderPanel(); },
  acCopy:()=>{ const a=JSON.parse(JSON.stringify(edAc())); a.id='ac'+Date.now(); a.name+=' 2'; ACS.push(a); ISHUI.ed=a.id; const r=curIsh(); if(r) ishOf(r).ac=a.id; saveAcs(); save(); renderPanel(); },
  acNew:()=>{ const a={id:'ac'+Date.now(),name:TR('Новый самолёт','New aircraft'),ok:false,climb:[[1000,null,null,null]],desc:[[1000,null,null,null]],cruise:[[1000,null,null,null]]}; ACS.push(a); ISHUI.ed=a.id; const r=curIsh(); if(r) ishOf(r).ac=a.id; saveAcs(); save(); renderPanel(); $('#panel').scrollTop=0; },
  acDel:(d,b)=>arm(b,'ac'+ISHUI.ed,()=>{ ACS=ACS.filter(x=>x.id!==ISHUI.ed); saveAcs(); openView('ishr'); })
});
const later=()=>{ save(); clearTimeout(ISHUI.t); ISHUI.t=setTimeout(ishRefresh,250); };
Object.assign(ON,{
  ishRt:el=>{ ISHUI.rid=el.value; ISHUI.open=null; renderPanel(); },
  ish:el=>{ const I=ishOf(curIsh()), k=el.dataset.k; if(k==='ac'){ I.ac=el.value; saveAcs(); save(); renderPanel(); return; } if(['mode','lvl','anzT'].includes(k)) I[k]=el.value; else{ const v=num(el.value); I[k]=v==null&&k!=='fuel'?ISH_DEF[k]:k==='corr'?clamp(v,1,50):v; if(k==='fuel'&&v!=null) curIsh().fuel0=v; } later(); },
  ishLo:el=>{ const r=curIsh(), i=+el.dataset.i, k=el.dataset.k, v=num(el.value); if(['obs','q','Qh'].includes(k)){ const I=ishOf(r); I.o[i]=Object.assign({},I.o[i],{[k]:v}); } else { r.lo=r.lo||[]; r.lo[i]=Object.assign({},r.lo[i],{[k]:v==null?null:k==='tas'||k==='ws'?v/3.6:k==='wd'?n360(v):v}); } save(); renderMap(); ishRefresh(); },
  acF:el=>{ const a=edAc(), k=el.dataset.k; a[k]=k==='name'?el.value:num(el.value); saveAcs(); }, acOk:el=>{ edAc().ok=el.checked; saveAcs(); renderPanel(); },
  acT:el=>{ const a=edAc(), t=a[el.dataset.t], q=t&&t[+el.dataset.i]; if(q){ q[+el.dataset.j]=num(el.value); saveAcs(); } }
}); LIVE.add('ish'); LIVE.add('acF'); LIVE.add('acT');
addEventListener('resize',()=>{ clearTimeout(ISHUI.rs); ISHUI.rs=setTimeout(()=>{ const c=$('#ishProf'); if(c&&curIsh()) ishDraw(c,curIsh()); },200); });
/* hooks into the existing screens */
{ const rp=renderPanel; renderPanel=function(){ if(VIEW.tab!=='ishr') return rp(); const el=$('#panel'), y=el.scrollTop; el.innerHTML=vIshr(); el.scrollTop=y; if(!VIEW.sub&&curIsh()){ ishDraw($('#ishProf'),curIsh()); ishTerrain(curIsh()); } };
  const vh=vHome; vHome=function(){ const T=(a,i,l,c)=>`<button class="ht ${c}" data-act="${a}" data-tab="ishr">${svgI(i,1.7)}<span>${l}</span></button>`; return vh().replace(/<div class="hgrid"[^>]*>([\s\S]*?)<\/div>/,(m,b)=>'<div class="hgrid">'+b+T('tab','ishr','ИШР','amb')+T('fly3','fly3',TR('Полёт 3D','3D flight'),'grn')+'</div>'); };
  const vr=vRouteEdit; vRouteEdit=function(){ const r=Rt(VIEW.id), h=vr(); return r?h.replace('<div id="rsum">',`<div class="actions"><button class="btn big" data-act="ishOpen" data-id="${r.id}">${svgI('ishr')} ИШР</button><button class="btn big" data-act="fly3" data-id="${r.id}">${svgI('fly3')} ${TR('Полёт 3D','3D flight')}</button></div><div id="rsum">`):h; }; }
