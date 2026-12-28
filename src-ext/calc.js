/* ---------- «Полётные расчёты»: take-off run by the nomogram (fig. 66), mass and balance (tables 19, 20) of the L-39 ----------
   The lines of the nomogram were traced from the scan; coordinates below are pixels of that scan. Checked against the book:
   t 15, p 750, 4500 kg, head wind 10 m/s -> about 350 m; 4300 kg, t +30, p 720 -> about 630 m; standard day 4300 kg -> about 480 m. */
const TKO={T:[-30,-20,-10,0,10,20,30],TX:[213,254.1,293,333.7,373.9,411,452.5],P:[720,730,740,750,760,770],
  N:[[23.9,19.8,15.7,10.9,6.8,2.5],[28.8,24.7,20.5,15.4,10.9,6.7],[36.7,32.4,27.9,22.8,17.2,13.7],[48,43.7,38.8,33.4,27.3,23.4],[63.6,59.1,53.5,48.1,41.1,36.8],[83.1,78.2,72.3,66.5,58.8,54.1],[111.9,106.4,99.8,93.9,84.9,79.9]],
  G:[[4100,559.35,.4202,180],[4220,563.24,.4533,180],[4300,567.34,.4878,185],[4500,573.43,.5288,190],[4600,577.75,.5685,195]],
  X:[[300,550.2],[500,590.3],[700,633.3],[900,673.4],[1000,693.9]],
  U:[-10,-8,-6,-4,-2,0,2,4,6,8,10],K:[1.44,1.348,1.255,1.164,1.082,1,.92,.85,.783,.706,.642],
  Y:[[200,1261.9],[400,1225],[600,1185.9],[800,1146.1],[1000,1105.5],[1200,1064.1],[1400,1025.8],[1600,987]],Y0:1064.1};
const lin=(A,v,i=0,o=1)=>{ let k=1; while(k<A.length-1&&v>A[k][i]) k++; const p=A[k-1],q=A[k]; return p[o]+(q[o]-p[o])*(v-p[i])/(q[i]-p[i]); };
/* t °C, p mm Hg, G kg, u m/s (+ head wind). out = what lies outside the printed lines */
function tkoRun(t,p,G,u){ const out=[], T=TKO.T, last=T.length-1;
  if(t<-30){ out.push('t'); t=-30; } if(t>30) out.push('t'); if(p>770){ out.push('p'); p=770; } if(p<720) out.push('p'); if(G<4100){ out.push('Gm'); G=4100; } if(G>4600) out.push('G'); if(u>10){ out.push('u+'); u=10; } if(u<-10) out.push('u-');
  const row=j=>{ const c=TKO.N.map(q=>q[j]); if(t<=30) return lin(T.map((x,i)=>[x,c[i]]),t); const a=c[last]-c[last-1], b=a-(c[last-1]-c[last-2]), s=(t-30)/10; return c[last]+(a+b/2)*s+b*s*s/2; };
  const n=lin(TKO.P.map((x,j)=>[x,row(j)]),p), xs=TKO.G.map(g=>[g[0],g[1]+g[2]*(n-4.1)]), x=lin(xs,G), L0=lin(TKO.X,x,1,0), k=lin(TKO.U.map((v,i)=>[v,TKO.K[i]]),u);
  return {n,x,L0,L:L0*k,k,V:lin(TKO.G,G,0,3),out}; }
/* table 20: weight and arm, m */
const WB={empty:[3395,.553],p1:[80,-2.474],p2:[80,-.973],main:.608,tip:.588,b:2.15,up:.46,
  load:{none:[['Без подвески','Clean'],[]],bomb:[['2 бомбы ОФАБ-100','2 bombs OFAB-100'],[[34,.718],[246,.478]]],ub:[['2 блока УБ-16-57','2 rocket pods UB-16-57'],[[34,.718],[104,.578],[124,.550]]],msl:[['2 ракеты','2 missiles'],[[34,.718],[42,.534],[106,.467]]]}};
function wbCalc(C,fuel){ const A=[WB.empty,[C.m1,WB.p1[1]]]; if(C.crew===2) A.push([C.m2,WB.p2[1]]); A.push([Math.min(fuel,825),WB.main]); if(fuel>825) A.push([fuel-825,WB.tip]); A.push(...WB.load[C.load][1]); if(C.om) A.push([C.om,C.ox||0]);
  const m=A.reduce((s,q)=>s+q[0],0), x=A.reduce((s,q)=>s+q[0]*q[1],0)/m, dn=x/WB.b*100; return {m,dn,up:dn+WB.up}; }

const CALC_DEF={rid:null,t:15,p:760,wd:null,ws:0,end:null,hdg:null,len:null,crew:2,m1:80,m2:80,load:'none',om:null,ox:null,fuel:null,flit:null,dens:null,surf:'bet',src:''};
const calcC=()=>{ const c=CFG.calc=CFG.calc||{}; for(const k in CALC_DEF) if(c[k]===undefined) c[k]=CALC_DEF[k]; return c; };
const adNear=p=>{ let ad=null,d=6000; if(p) LIB.ads.forEach(a=>{ if(a.lat==null) return; const s=inverse(p.lat,p.lon,a.lat,a.lon).dist; if(s<d&&(a.rwys||[]).length){ d=s; ad=a; } }); return ad; };
function calcCtx(){ const C=calcC(), r=Rt(C.rid)||Rt(FLY.routeId)||MS.routes[0]||null, p=r?routePts(r)[0]:null, ad=adNear(p);
  const ends=[]; if(ad) ad.rwys.forEach(w=>{ (rwyEnds(ad,w)||[]).forEach(e=>{ if(e&&e.ik!=null) ends.push({des:e.des,ik:e.ik,len:w.len}); }); });
  const hw=ik=>C.ws&&C.wd!=null?C.ws*Math.cos((C.wd-ik)*Math.PI/180):0; let end=ends.find(e=>e.des===C.end)||[...ends].sort((a,b)=>hw(b.ik)-hw(a.ik))[0]||null; const ik=C.hdg!=null?C.hdg:end?end.ik:null;
  const fuel=C.fuel!=null?C.fuel:r&&r.ish&&r.ish.fuel!=null?r.ish.fuel:825; return {C,r,p,ad,ends,end,ik,u:ik==null?0:hw(ik),side:ik==null||C.wd==null?0:C.ws*Math.sin((C.wd-ik)*Math.PI/180),len:C.len!=null?C.len:end&&end.len||null,fuel}; }
const f2=v=>v.toFixed(1).replace('.',',');
function nomoSvg(t,p,G,u,R){ const X0=165, Y0=822, g=[], ln=(a,b,c,d,s)=>g.push(`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" ${s}/>`), tx=(x,y,s,a='middle',c='')=>g.push(`<text x="${x}" y="${y}" text-anchor="${a}" ${c}>${s}</text>`), GR='class="ng"', LI='class="nl"';
  const yn=n=>TKO.Y0-n, xl=L=>lin(TKO.X,L), yl=L=>lin(TKO.Y,L), tX=v=>lin(TKO.T.map((q,i)=>[q,TKO.TX[i]]),v);
  TKO.TX.forEach((x,i)=>{ ln(x,945,x,1105,GR); tx(x,1119,TKO.T[i]); }); [949,987,1026,1064].forEach(y=>ln(213,y,694,y,GR)); TKO.X.forEach(([L,x])=>{ ln(x,830,x,1262,GR); tx(x,1275,L); }); TKO.Y.forEach(([L,y])=>{ ln(550,y,694,y,GR); tx(700,y+4,L,'start'); }); ln(200,1105.5,694,1105.5,'class="nx"');
  tx(333,1134,'t, °C'); tx(622,1289,'L при U = 0, м'); tx(700,972,'L разбега, м','start');
  TKO.P.forEach((q,j)=>g.push(`<polyline points="${TKO.TX.map((x,i)=>x+','+yn(TKO.N[i][j]).toFixed(1)).join(' ')}" ${LI}/>`)); tx(208,1038,'720','end'); tx(208,1068,'770','end'); tx(208,1053,'p, мм','end');
  TKO.G.forEach(q=>{ const n=205-(q[0]-4100)*.13; ln(q[1]-q[2]*4.1,1064.1,q[1]+q[2]*(n-4.1),yn(n),LI); }); tx(642,846,'4100 кг'); tx(660,928,'4600 кг','start');
  TKO.U.forEach((v,i)=>{ const k=TKO.K[i], a=Math.max(300,310/k); ln(xl(a),yl(a*k),694,yl(1000*k),LI); }); tx(545,1222,'U −10','end'); tx(545,1250,'U +10','end');
  const x1=tX(Math.max(-30,t)), y1=yn(R.n), y2=yl(R.L); g.push(`<polyline points="${x1},1105.5 ${x1},${y1} ${R.x},${y1} ${R.x},${y2} 694,${y2}" class="nk"/><circle cx="${x1}" cy="${y1}" r="3.5" class="nd"/><circle cx="${R.x}" cy="${y1}" r="3.5" class="nd"/><circle cx="${R.x}" cy="${y2}" r="3.5" class="nd"/>`);
  return `<svg class="nomo" viewBox="${X0} ${Y0} 590 474" role="img" aria-label="${TR('Номограмма длины разбега','Take-off run nomogram')}">${g.join('')}</svg>`; }
IC.calc='<path d="M3 20.5h18"/><path d="M3 16.5l5 .5 11-7.5c1.300-.900 .600-2.300-1-1.900l-4 1.200-5.500-2.600-1.800 .700 3.700 3.600-3.400 2.300-2.400-.900-1.600 .600z"/>';

/* ---------- the column of map buttons always fits between the top bar and the bottom bar ---------- */
function fabFit(){ const f=$('#fab'); if(!f) return; const B=[...f.children].filter(b=>!b.hidden&&getComputedStyle(b).display!=='none'), n=B.length; if(!n) return; const vis=e=>e&&e.offsetParent!==null||e&&getComputedStyle(e).position==='fixed'&&e.offsetHeight;
  let end=innerHeight; ['#gnav','#gsoft'].forEach(q=>{ const e=$(q); if(vis(e)){ const r=e.getBoundingClientRect(); if(r.height&&r.top>innerHeight*.5&&r.width>innerWidth*.5) end=Math.min(end,r.top); } });
  const top=f.getBoundingClientRect().top, H=end-top-8; let c=1, gap=5, s=0; for(;c<4;c++){ const k=Math.ceil(n/c); gap=H/k>46?6:4; s=Math.floor((H-gap*(k-1))/k); if(s>=36||(c===1&&s>=34)) break; } s=clamp(s,30,innerWidth>=1800&&innerHeight>=950?50:44);
  const k=Math.ceil(n/c), z=`${c}|${s}|${gap}|${k}`; if(f.dataset.fit===z) return; f.dataset.fit=z; f.style.cssText=`display:grid;grid-auto-flow:column;direction:rtl;grid-template-rows:repeat(${k},${s}px);gap:${gap}px;--fs:${s}px`; }
{ const go=()=>requestAnimationFrame(fabFit); addEventListener('resize',go); addEventListener('orientationchange',()=>setTimeout(fabFit,300)); const f=$('#fab'); if(f){ new MutationObserver(go).observe(f,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']}); if(window.ResizeObserver){ const o=new ResizeObserver(go); ['#hud','#gnav','#gsoft'].forEach(q=>{ const e=$(q); if(e) o.observe(e); }); } } setTimeout(fabFit,200); setTimeout(fabFit,1500); }
