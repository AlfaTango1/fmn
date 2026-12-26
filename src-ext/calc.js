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

const CALC_DEF={rid:null,t:15,p:760,wd:null,ws:0,end:null,hdg:null,len:null,crew:2,m1:80,m2:80,load:'none',om:null,ox:null,fuel:null,lf:null,la:null,src:''};
const calcC=()=>{ const c=CFG.calc=CFG.calc||{}; for(const k in CALC_DEF) if(c[k]===undefined) c[k]=CALC_DEF[k]; return c; };
function calcCtx(){ const C=calcC(), r=Rt(C.rid)||Rt(FLY.routeId)||MS.routes[0]||null, p=r?routePts(r)[0]:null; let ad=null,d=6000; if(p) LIB.ads.forEach(a=>{ if(a.lat==null) return; const s=inverse(p.lat,p.lon,a.lat,a.lon).dist; if(s<d&&(a.rwys||[]).length){ d=s; ad=a; } });
  const ends=[]; if(ad) ad.rwys.forEach(w=>{ (rwyEnds(ad,w)||[]).forEach(e=>{ if(e&&e.ik!=null) ends.push({des:e.des,ik:e.ik,len:w.len}); }); });
  const hw=ik=>C.ws&&C.wd!=null?C.ws*Math.cos((C.wd-ik)*Math.PI/180):0; let end=ends.find(e=>e.des===C.end)||[...ends].sort((a,b)=>hw(b.ik)-hw(a.ik))[0]||null; const ik=C.hdg!=null?C.hdg:end?end.ik:null;
  const fuel=C.fuel!=null?C.fuel:r&&r.ish&&r.ish.fuel!=null?r.ish.fuel:825; return {C,r,p,ad,ends,end,ik,u:ik==null?0:hw(ik),side:ik==null||C.wd==null?0:Math.abs(C.ws*Math.sin((C.wd-ik)*Math.PI/180)),len:C.len!=null?C.len:end&&end.len||null,fuel}; }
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
function calcOut(){ const K=calcCtx(), C=K.C, a=wbCalc(C,K.fuel), b=wbCalc(C,Math.min(150,K.fuel)), R=tkoRun(C.t,C.p,a.m,K.u), W=[], e=(k,x)=>W.push(`<li class="${k}">${x}</li>`), D=R.L*2.4, m='<small>'+TR('м','m')+'</small>', kg='<small>'+TR('кг','kg')+'</small>', ln=(x,y,c='')=>`<div><span>${x}</span><b class="${c}">${y}</b></div>`;
  const O=R.out; if(a.m>4600) e('danger',TR(`Взлётная масса ${fi(a.m)} кг больше 4600 кг — наибольшей в таблице 19 и на номограмме.`,`Take-off mass ${fi(a.m)} kg is above 4600 kg.`));
  if(K.fuel>975) e('danger',TR('Топлива больше 975 кг — полной заправки фюзеляжных и концевых баков.','More than 975 kg of fuel.'));
  if(O.includes('t')&&C.t>30) e('danger',TR(`Номограмма дана до +30 °C. Для ${C.t} °C линия продолжена — число приблизительное, берите запас.`,`The nomogram ends at +30 °C: this value is extrapolated.`));
  if(O.includes('p')&&C.p<720) e('danger',TR(`Номограмма дана от 720 мм рт. ст. Для ${C.p} мм линия продолжена — число приблизительное, берите запас.`,`The nomogram starts at 720 mm Hg: this value is extrapolated.`));
  if(O.includes('u-')) e('danger',TR('Попутный ветер больше 10 м/с — за пределами номограммы.','Tail wind above 10 m/s is outside the nomogram.')); else if(K.u<-.5) e('warn',TR(`Ветер попутный ${f2(-K.u)} м/с: разбег длиннее. Проверьте другой курс взлёта.`,`Tail wind ${f2(-K.u)} m/s.`));
  if(O.includes('u+')) e('warn',TR('Встречный ветер больше 10 м/с: взято 10 м/с, с запасом.','Head wind above 10 m/s: 10 m/s is used.'));
  if(O.includes('Gm')) e('warn',TR('Масса меньше 4100 кг: взята линия 4100 кг, с запасом.','Mass below 4100 kg: the 4100 kg line is used.'));
  if(K.ik==null&&C.ws) e('warn',TR('Не указан курс взлёта — ветер не учтён.','No runway heading: wind is ignored.'));
  if(K.len){ if(R.L>K.len) e('danger',TR(`Разбег ${fi(R.L)} м больше длины ВПП ${fi(K.len)} м.`,'The take-off run is longer than the runway.')); }
  const lim=C.lf!=null&&C.la!=null, f=lim?C.lf:21.2, z=lim?C.la:23.7, bad=q=>q.dn<f-(lim?0:.15)||q.dn>z+(lim?0:.15), B=bad(a)||bad(b);
  if(B) e('danger',lim?TR(`Центровка вне пределов ${f2(f)}–${f2(z)} % САХ.`,'The centre of gravity is outside the limits.'):TR('Центровка выходит за варианты загрузки таблицы 19. Сверьте с пределами из РЛЭ.','The centre of gravity is outside the variants of table 19.'));
  const pc=v=>clamp((v-19)/(27-19)*100,0,100), mk=(q,n)=>`<i class="cgm${bad(q)?' r':''}" style="left:${pc(q.dn)}%"><em>${n}</em></i>`;
  return `${W.length?`<ul class="ishw">${W.join('')}</ul>`:''}<h3>${TR('Разбег и взлёт','Take-off')}</h3>
  <div class="sum">${ln(TR('Длина разбега','Take-off run'),fi(R.L)+m,K.len&&R.L>K.len?'st-danger':'')}${ln(TR('До высоты 25 м','To 25 m height'),fi(D)+m)}${ln(TR('Скорость отрыва','Lift-off speed'),fi(R.V)+'<small>'+TR('км/ч','km/h')+'</small>')}
  ${ln(TR('Взлётная масса','Take-off mass'),fi(a.m)+kg,a.m>4600?'st-danger':'')}${ln(TR('Ветер вдоль ВПП','Wind along runway'),(Math.abs(K.u)<.05?'0':f2(Math.abs(K.u)))+'<small>'+(K.u<-.05?TR('м/с попутный','m/s tail'):TR('м/с встречный','m/s head'))+'</small>')}${ln(TR('Остаток ВПП','Runway left'),K.len?fi(K.len-R.L)+m:'—',K.len&&K.len<R.L?'st-danger':'')}</div>
  <details class="ishh" open><summary>${TR('Номограмма: как получено','Nomogram')}</summary>${nomoSvg(C.t,C.p,a.m,K.u,R)}<p class="note">${TR(`Ключ: t ${C.t} °C → p ${C.p} мм → G ${fi(a.m)} кг → разбег без ветра ${fi(R.L0)} м → с ветром ${fi(R.L)} м. Сухая бетонная ВПП, закрылки 25°, двигатель на максимальном режиме.`,'')}</p></details>
  <h3>${TR('Центровка','Balance')}</h3>
  <p class="cgv ${B?'st-danger':'st-ok'}">${B?TR('Центровка нарушена','Out of balance'):lim?TR('Центровка в пределах','Within limits'):TR('Центровка как в таблице 19 РЛЭ','Within the variants of table 19')}</p>
  <div class="cgb"><u style="left:${pc(f)}%;width:${pc(z)-pc(f)}%"></u>${mk(a,TR('взлёт','take-off'))}${mk(b,TR('150 кг','150 kg'))}</div><div class="cgs"><span>19 %</span><span>${f2(f)}–${f2(z)} %</span><span>27 %</span></div>
  <table class="dt cgt"><thead><tr><th></th><th>${TR('Масса','Mass')}</th><th>${TR('Шасси вып.','Gear down')}</th><th>${TR('Шасси убр.','Gear up')}</th></tr></thead><tbody><tr><td>${TR('Взлёт','Take-off')}</td><td>${fi(a.m)}</td><td>${f2(a.dn)} %</td><td>${f2(a.up)} %</td></tr><tr><td>${TR('Остаток 150 кг','150 kg left')}</td><td>${fi(b.m)}</td><td>${f2(b.dn)} %</td><td>${f2(b.up)} %</td></tr></tbody></table>
  ${lim?'':`<p class="note">${TR('Предельных центровок на присланных страницах нет, поэтому сравнение идёт с вариантами таблицы 19 (21,2–23,7 %, шасси выпущено). Впишите пределы из РЛЭ — программа будет проверять по ним.','The limits are not in the source pages; enter them from the flight manual.')}</p>`}
  <h3>${TR('Посадка (4300 кг, справочно)','Landing (4300 kg, reference)')}</h3><table class="dt cgt"><tbody><tr><td>${TR('С высоты 25 м до касания','From 25 m to touchdown')}</td><td>700 ${TR('м','m')}</td></tr><tr><td>${TR('Пробег, закрылки 44°, с тормозами','Roll, flaps 44°')}</td><td>690 ${TR('м','m')}</td></tr><tr><td>${TR('Пробег без закрылков','Roll without flaps')}</td><td>1400 ${TR('м','m')}</td></tr></tbody></table>
  <p class="note">${TR('Расчёт вспомогательный: перед полётом сверьте его с РЛЭ.','Check against the flight manual before flight.')}</p>`; }
function vCalc(){ const K=calcCtx(), C=K.C, chip=(k,v,on,l)=>`<button class="chip-b" data-act="calcSet" data-k="${k}" data-v="${v}" aria-pressed="${on}">${l}</button>`, I=(k,l,ex='')=>inp('calc',k,C[k],l,ex);
  return `<div class="ph"><h2>${TR('Полётные расчёты','Flight calculations')}</h2></div><p class="note">${TR('Самолёт Л-39. Длина разбега и центровка.','L-39: take-off run and balance.')}</p>
  ${MS.routes.length?`<div class="form"><label class="f"><span>${TR('Маршрут (аэродром вылета)','Route (departure)')}</span><select data-on="calcRt">${MS.routes.map(r=>`<option value="${r.id}"${K.r&&r.id===K.r.id?' selected':''}>${esc(r.name)}${routePts(r)[0]?' · '+esc(routePts(r)[0].name):''}</option>`).join('')}</select></label></div>`:''}
  <h3>${TR('1. Погода и ВПП','1. Weather and runway')}</h3><div class="fpa"><button class="btn primary" data-act="calcWx">${TR('Взять погоду из интернета','Get weather online')}</button></div>${C.src?`<p class="note">${esc(C.src)}</p>`:''}
  <div class="grid2">${I('t',TR('Температура, °C','Temperature, °C'))}${I('p',TR('Давление на аэродроме, мм рт. ст.','Aerodrome pressure, mm Hg'))}${I('wd',TR('Ветер откуда, °','Wind from, °'))}${I('ws',TR('Ветер, м/с','Wind, m/s'))}</div>
  ${K.ends.length?`<p class="fpt">${TR('Взлёт с ВПП','Runway')} (${esc(K.ad.name)})</p><div class="off-areas">${K.ends.map(e=>chip('end',esc(e.des),C.hdg==null&&K.end===e,esc(e.des))).join('')}</div>`:''}
  <div class="grid2" style="margin-top:10px">${I('hdg',TR('Курс взлёта, °','Take-off heading, °'),`placeholder="${K.end?Math.round(K.end.ik):''}"`)}${I('len',TR('Длина ВПП, м','Runway length, m'),`placeholder="${K.end&&K.end.len?Math.round(K.end.len):''}"`)}</div>
  <h3>${TR('2. Загрузка','2. Loading')}</h3><div class="off-areas">${chip('crew',1,C.crew===1,TR('1 лётчик','1 pilot'))}${chip('crew',2,C.crew===2,TR('2 лётчика','2 pilots'))}</div>
  <p class="fpt">${TR('Подвеска','External load')}</p><div class="off-areas">${Object.entries(WB.load).map(([k,v])=>chip('load',k,C.load===k,TR(...v[0]))).join('')}</div>
  <div class="grid2" style="margin-top:10px">${I('fuel',TR('Топливо, кг','Fuel, kg'),`placeholder="${Math.round(K.fuel)}"`)}</div><p class="note">${TR('Фюзеляжные баки — 825 кг, с концевыми — 975 кг. Если не вписано, берётся заправка из ИШР.','Fuselage tanks 825 kg, with tip tanks 975 kg.')}</p>
  <details class="ishh"${C.om||C.lf!=null?' open':''}><summary>${TR('Вес лётчиков, свой груз, пределы центровки','Pilot weights, own load, limits')}</summary><div class="grid2">${I('m1',TR('Лётчик в передней, кг','Front pilot, kg'))}${I('m2',TR('Лётчик в задней, кг','Rear pilot, kg'))}${I('om',TR('Свой груз, кг','Own load, kg'))}${I('ox',TR('Координата груза, м','Load arm, m'))}${I('lf',TR('Предел передний, % САХ','Forward limit, % MAC'))}${I('la',TR('Предел задний, % САХ','Aft limit, % MAC'))}</div></details>
  <div id="calcOut">${calcOut()}</div>`; }
const calcRe=()=>{ saveCfg(); const o=$('#calcOut'); if(o) o.innerHTML=calcOut(); };
Object.assign(ACT,{ calcSet:d=>{ const C=calcC(); if(d.k==='end'){ C.end=d.v; C.hdg=null; C.len=null; } else C[d.k]=d.k==='crew'?+d.v:d.v; saveCfg(); renderPanel(); },
  calcWx:async(d,b)=>{ const K=calcCtx(), C=K.C, p=K.ad||K.p; if(!p){ toast(TR('Сначала создайте маршрут: по нему берётся аэродром.','Create a route first.'),true); return; } if(b) b.disabled=true;
    try{ const j=await httpJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}${p.elev!=null?'&elevation='+Math.round(p.elev):''}&current=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timezone=auto`), q=j.current; if(!q||q.temperature_2m==null) throw 0;
      C.t=Math.round(q.temperature_2m); C.p=Math.round(q.surface_pressure*.750062); C.wd=Math.round(q.wind_direction_10m); C.ws=Math.round(q.wind_speed_10m*10)/10; C.end=null; C.src=TR('Погода','Weather')+': '+p.name+', '+q.time.replace('T',' ')+' (Open-Meteo)'; saveCfg(); if(VIEW.tab==='calc') renderPanel(); }
    catch(e){ if(b) b.disabled=false; toast(TR('Нет связи. Впишите погоду вручную.','No connection. Enter the weather by hand.'),true); } } });
Object.assign(ON,{ calcRt:el=>{ const C=calcC(); C.rid=el.value; C.end=C.hdg=C.len=null; saveCfg(); renderPanel(); }, calc:el=>{ const C=calcC(), k=el.dataset.k, v=num(el.value); C[k]=v==null?(['t','p','m1','m2','ws'].includes(k)?CALC_DEF[k]:null):k==='wd'||k==='hdg'?n360(v):['m1','m2','om','fuel','ws','len'].includes(k)?Math.max(0,v):k==='p'?clamp(v,500,820):k==='t'?clamp(v,-60,55):v; if(['t','p','wd','ws'].includes(k)) C.src=''; calcRe(); } }); LIVE.add('calc');
IC.calc='<path d="M3 20.5h18"/><path d="M3 16.5l5 .5 11-7.5c1.300-.900 .600-2.300-1-1.900l-4 1.200-5.500-2.600-1.800 .700 3.700 3.600-3.400 2.300-2.400-.900-1.600 .600z"/>';
{ const rp=renderPanel; renderPanel=function(){ if(VIEW.tab!=='calc') return rp(); const el=$('#panel'), y=el.scrollTop; el.innerHTML=vCalc(); el.scrollTop=y; };
  const vh=vHome; vHome=function(){ return vh().replace(/(<button[^>]*data-act="fly3"[\s\S]*?<\/button>)<\/div>/,(m,b)=>b+`<button class="ht cy htw" data-act="tab" data-tab="calc">${svgI('calc',1.7)}<span>${TR('Полётные расчёты','Flight calculations')}</span></button></div>`); }; }

/* ---------- the column of map buttons always fits between the top bar and the bottom bar ---------- */
function fabFit(){ const f=$('#fab'); if(!f) return; const B=[...f.children].filter(b=>!b.hidden&&getComputedStyle(b).display!=='none'), n=B.length; if(!n) return; const vis=e=>e&&e.offsetParent!==null||e&&getComputedStyle(e).position==='fixed'&&e.offsetHeight;
  let end=innerHeight; ['#gnav','#gsoft'].forEach(q=>{ const e=$(q); if(vis(e)){ const r=e.getBoundingClientRect(); if(r.height&&r.top>innerHeight*.5&&r.width>innerWidth*.5) end=Math.min(end,r.top); } });
  const top=f.getBoundingClientRect().top, H=end-top-8; let c=1, gap=5, s=0; for(;c<4;c++){ const k=Math.ceil(n/c); gap=H/k>46?6:4; s=Math.floor((H-gap*(k-1))/k); if(s>=36||(c===1&&s>=34)) break; } s=clamp(s,30,innerWidth>=1800&&innerHeight>=950?50:44);
  const k=Math.ceil(n/c), z=`${c}|${s}|${gap}|${k}`; if(f.dataset.fit===z) return; f.dataset.fit=z; f.style.cssText=`display:grid;grid-auto-flow:column;direction:rtl;grid-template-rows:repeat(${k},${s}px);gap:${gap}px;--fs:${s}px`; }
{ const go=()=>requestAnimationFrame(fabFit); addEventListener('resize',go); addEventListener('orientationchange',()=>setTimeout(fabFit,300)); const f=$('#fab'); if(f){ new MutationObserver(go).observe(f,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']}); if(window.ResizeObserver){ const o=new ResizeObserver(go); ['#hud','#gnav','#gsoft'].forEach(q=>{ const e=$(q); if(e) o.observe(e); }); } } setTimeout(fabFit,200); setTimeout(fabFit,1500); }
