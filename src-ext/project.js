/* ====================================================================================
   One file for everything (.fmnp): the project, the maps and the 3D flight.
   "FMNP1\n" | u32 header length | header JSON | records | end record.  Record: u16 key length, u8 type, f64 data length, key, data.
   type 0 = picture/blob, 2 = JSON, 3 = file of the PC version (.mbtiles, tile folder, scan, .hgt), 9 = end (key = number of records)
   ==================================================================================== */
const FMNP={MAG:'FMNP1\n',busy:null};
const mbTxt=b=>b>=1073741824?(b/1073741824).toFixed(1).replace('.',',')+' '+TR('ГБ','GB'):b>=1048576?Math.round(b/1048576)+' '+TR('МБ','MB'):Math.max(1,Math.round(b/1024))+' '+TR('КБ','KB');
const DESKF=window.desk&&desk.file?desk.file:null;
const SVD='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">', ICO={dl:SVD+'<path d="M12 3v12M7 11l5 5 5-5M5 20h14"/></svg>',open:SVD+'<path d="M3 19V5h6l2 3h10v11z"/><path d="M12 11v5M9.500 13.500 12 11l2.500 2.500"/></svg>',save:SVD+'<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>'};

/* ---------- small window: title, contents, buttons [text, action, class] ---------- */
function fpDlg(title,body,btns){ const o=document.createElement('div'); o.className='flp fpd'; o.setAttribute('role','dialog'); o.setAttribute('aria-label',title);
  o.innerHTML=`<div><div class="f3x"><b>${title}</b><button data-c aria-label="${TR('Закрыть','Close')}">✕</button></div><div class="fpb">${body}</div>${btns.map((b,i)=>`<button class="btn big ${b[2]??(i?'':'primary')}" data-b="${i}">${b[0]}</button>`).join('')}</div>`;
  const shut=()=>{ o.remove(); removeEventListener('keydown',kd,true); }, kd=e=>{ if(e.code==='Escape'){ e.stopPropagation(); shut(); } }; addEventListener('keydown',kd,true);
  o.addEventListener('click',e=>{ const b=e.target.closest('button'); if(e.target===o||(b&&'c' in b.dataset)){ shut(); return; } if(b&&b.dataset.b){ const f=btns[+b.dataset.b][1]; if(f(o)!==false) shut(); } });
  document.body.appendChild(o); return o; }
/* progress window; J.stop is set by the button */
function fpBusy(title){ const J={stop:false}, o=document.createElement('div'); o.className='flp fpd'; o.setAttribute('role','dialog'); o.setAttribute('aria-label',title);
  o.innerHTML=`<div><div class="f3x"><b>${title}</b></div><div class="progress"><i style="width:0"></i></div><p class="note mono" aria-live="polite">…</p><button class="btn big">${TR('Отмена','Cancel')}</button></div>`; const i=o.querySelector('i'), p=o.querySelector('p');
  o.querySelector('button').onclick=()=>{ J.stop=true; p.textContent=TR('Останавливаю…','Stopping…'); }; document.body.appendChild(o); FMNP.busy=J; let last=0;
  J.set=(f,txt,now)=>{ if(J.stop||(!now&&performance.now()-last<120)) return; last=performance.now(); i.style.width=Math.min(100,f*100).toFixed(1)+'%'; p.textContent=txt||Math.floor(Math.min(1,f)*100)+' %'; };
  J.check=()=>{ if(J.stop) throw Object.assign(new Error('stop'),{stop:1}); }; J.end=()=>{ o.remove(); FMNP.busy=null; }; return J; }
const fpErr=e=>{ if(e&&e.stop){ toast(TR('Отменено.','Cancelled.')); return; } console.warn(e); const m=String(e&&e.message||e); toast(/quota|space|ENOSPC|EFBIG|full/i.test(m)?TR('Не хватает места. Освободите память или возьмите другую флешку.','Not enough space.'):m,true); };

/* ---------- where the file is written: PC = chosen place, phone = Documents, browser = download ---------- */
async function fpSink(name){
  let buf=[], n=0, out; const LIM=1572864; /* a multiple of 3: base64 pieces join without gaps */
  const join=()=>{ const u=new Uint8Array(n); let p=0; buf.forEach(b=>{ u.set(b,p); p+=b.length; }); buf=[]; n=0; return u; };
  if(DESKF){ const id=await DESKF.save(name); if(!id) return null; out={put:u=>DESKF.write(id,u),end:async()=>({path:await DESKF.close(id)}),cut:()=>DESKF.abort(id),id}; }
  else if(IS_NATIVE){ const F=Capacitor.Plugins.Filesystem; let dir='DOCUMENTS', first=true, uri='';
    const b64=u=>new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result.slice(r.result.indexOf(',')+1)); r.onerror=()=>rej(r.error); r.readAsDataURL(new Blob([u])); });
    out={put:async u=>{ const data=await b64(u); if(first){ first=false; try{ uri=(await F.writeFile({path:name,data,directory:dir})).uri; }catch(e){ dir='CACHE'; uri=(await F.writeFile({path:name,data,directory:dir})).uri; } } else await F.appendFile({path:name,data,directory:dir}); },
      end:async()=>({uri,dir}),cut:()=>F.deleteFile({path:name,directory:dir}).catch(()=>{})}; }
  else { const parts=[]; out={put:async u=>{ parts.push(new Blob([u])); },end:async()=>({blob:new Blob(parts,{type:'application/octet-stream'})}),cut:async()=>{}}; }
  const flush=async all=>{ while(n>=LIM||(all&&n)){ const u=join(); if(u.length<=LIM){ await out.put(u); } else { const k=Math.floor(u.length/LIM)*LIM; for(let p=0;p<k;p+=LIM) await out.put(u.subarray(p,p+LIM)); if(k<u.length){ buf=[u.slice(k)]; n=u.length-k; } } } };
  return {id:out.id,flush:()=>flush(true),write:async u=>{ buf.push(u); n+=u.length; if(n>=LIM) await flush(false); },close:async()=>{ await flush(true); return out.end(); },abort:async()=>{ try{ await out.cut(); }catch(e){} }}; }
async function fpDone(r,name){ if(r.path){ toast(TR('Файл сохранён: ','File saved: ')+r.path); return; }
  if(r.uri){ toast(r.dir==='DOCUMENTS'?TR('Файл сохранён в папку «Документы»: ','Saved to Documents: ')+name:TR('Выберите, куда отправить файл.','Choose where to send the file.')); try{ await Capacitor.Plugins.Share.share({title:name,files:[r.uri]}); }catch(e){ if(!/cancel/i.test(String(e&&e.message))&&r.dir!=='DOCUMENTS') throw e; } return; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(r.blob); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },60000); toast(TR('Файл сохранён в «Загрузки»: ','Saved to downloads: ')+name); }

/* ---------- what is stored on the device ---------- */
Object.assign(TileDB,{
  async countK(k){ const db=await this.open(); return new Promise(res=>{ const q=db.transaction('t').objectStore('t').count(k); q.onsuccess=()=>res(q.result); q.onerror=()=>res(0); }); },
  async keysP(p){ const db=await this.open(); return new Promise((res,rej)=>{ const q=db.transaction('t').objectStore('t').getAllKeys(IDBKeyRange.bound(p,p+'￿')); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); }); },
  async many(K){ const db=await this.open(); return new Promise((res,rej)=>{ const s=db.transaction('t').objectStore('t'), o=new Array(K.length); let n=K.length; if(!n) res(o); K.forEach((k,i)=>{ const q=s.get(k); q.onsuccess=()=>{ o[i]=q.result; if(!--n) res(o); }; q.onerror=()=>rej(q.error); }); }); },
  async putAll(A){ const db=await this.open(); return new Promise((res,rej)=>{ const tx=db.transaction('t','readwrite'), s=tx.objectStore('t'); A.forEach(([k,v])=>s.put(v,k)); tx.oncomplete=()=>res(); tx.onabort=tx.onerror=()=>rej(tx.error||new Error('quota')); }); },
  async sizeP(p){ const db=await this.open(), c=await this.countP(p); if(!c) return [0,0]; const v=await new Promise(res=>{ const q=db.transaction('t').objectStore('t').getAll(IDBKeyRange.bound(p,p+'￿'),60); q.onsuccess=()=>res(q.result); q.onerror=()=>res([]); }); const s=v.reduce((a,b)=>a+(b&&b.size||0),0); return [c,v.length?Math.round(s/v.length*c):0]; } });
async function fpStock(){ const o=[]; for(const it of OFF_ITEMS()){ const [n,b]=await TileDB.sizeP(it.key+'/'); if(n) o.push({k:it.key,pre:[it.key+'/'],name:it.key==='s2'?TR('Снимки со спутника Sentinel-2 (и для 3D)','Sentinel-2 imagery (also for 3D)'):it.name,n,b,date:((DLM.maps[it.key]||[])[0]||{}).date}); }
  { const [n,b]=await TileDB.sizeP('custom/'); if(n) o.push({k:'custom',pre:['custom/'],name:TR('Свой сервер','Own server'),n,b}); }
  { const [n,b]=await TileDB.sizeP('dem/'), [m,c]=await TileDB.sizeP('osm1/'); if(n+m) o.push({k:'dem',pre:['dem/','osm1/'],name:TR('Полёт 3D: рельеф и ориентиры','3D flight: terrain and landmarks'),n:n+m,b:b+c}); }
  if(DESKF) for(const s of await DESKF.stock()) o.push({k:'pc:'+s.id,pc:s.id,name:s.id==='hgt'?TR('Файлы высот (.hgt)','Elevation files (.hgt)'):s.name,n:s.n,b:s.b});
  return o; }

/* ---------- writing ---------- */
const fpClone=x=>JSON.parse(JSON.stringify(x));
const fpName=(s,suf='')=>((s||TR('Проект','Project')).replace(/[^\w\-. а-яА-ЯёЁўқғҳЎҚҒҲ]+/g,'_').trim().slice(0,60)||'FMN')+suf+'.fmnp';
function fpProject(name){ return {format:'fmn-package',version:4,kind:'project',created:new Date().toISOString(),name,catalog:MS,library:LIB,settings:{bank:CFG.bank,magVar:CFG.magVar},extra:{cfg:CFG,acft:ACFT,acs:ACS,terr:Object.fromEntries(TERR.map),mef:MEF,fly3:lsGet('fmn.fly3.v1')}}; }
/* head = header, stock = chosen rows of fpStock(), keys = single tiles (3D of one route) */
async function fpWrite(file,head,stock,keys){
  const sink=await fpSink(file); if(!sink) return false; const J=fpBusy(TR('Сохраняю файл','Saving the file')); const enc=new TextEncoder();
  try{ let K=(keys||[]).slice(); for(const s of stock) if(s.pre) for(const p of s.pre) K=K.concat(await TileDB.keysP(p)); if(stock.length) K=K.concat(await TileDB.keysP('border:'));
    const pcs=stock.filter(s=>s.pc).map(s=>s.pc), L=pcs.length?await DESKF.list(sink.id,pcs):{files:[],src:[]};
    const all=K.length*2e4+L.files.reduce((a,f)=>a+f.size,0)||1; let done=0, cnt=0, bytes=0;
    head.dl=Object.fromEntries(stock.filter(s=>DLM.maps[s.k]).map(s=>[s.k,DLM.maps[s.k]])); head.pc=L.src; head.has={n:K.length+L.files.length,b:stock.reduce((a,s)=>a+s.b,0)||K.length*12000,maps:stock.map(s=>s.name)};
    const h=enc.encode(JSON.stringify(head)), l=new Uint8Array(4); new DataView(l.buffer).setUint32(0,h.length,true); await sink.write(enc.encode(FMNP.MAG)); await sink.write(l); await sink.write(h);
    const rec=async(k,t,len)=>{ const q=enc.encode(k), u=new Uint8Array(11+q.length), d=new DataView(u.buffer); d.setUint16(0,q.length,true); u[2]=t; d.setFloat64(3,len,true); u.set(q,11); await sink.write(u); cnt+=t!==9; };
    for(let i=0;i<K.length;i+=60){ J.check(); const ks=K.slice(i,i+60), V=await TileDB.many(ks); for(let j=0;j<ks.length;j++){ const v=V[j]; if(v==null) continue; const bl=v instanceof Blob, u=bl?new Uint8Array(await v.arrayBuffer()):enc.encode(JSON.stringify(v)); await rec(ks[j],bl?0:2,u.length); await sink.write(u); bytes+=u.length; } done+=ks.length*2e4; J.set(done/all); }
    for(let i=0;i<L.files.length;i++){ const f=L.files[i]; await rec(f.rel,3,f.size); await sink.flush(); for(let p=0;p<f.size;p+=16777216){ J.check(); const m=Math.min(16777216,f.size-p); await DESKF.copy(sink.id,i,p,m); done+=m; J.set(done/all); } }
    await rec(String(cnt),9,0); const r=await sink.close(); J.end(); await fpDone(r,file); return true; }
  catch(e){ await sink.abort(); J.end(); fpErr(e); return false; } }

/* ---------- reading ---------- */
function fpReader(f){ let b=new Uint8Array(0), at=0, pos=0; /* pos = place in the file of b[at] */
  return {get pos(){ return pos; },left:()=>f.size-pos,skip(n){ if(at+n<=b.length) at+=n; else { b=new Uint8Array(0); at=0; } pos+=n; },
    async take(n){ if(b.length-at<n){ if(pos+n>f.size) throw new Error(TR('Файл повреждён или скопирован не полностью.','The file is damaged or was not copied completely.')); b=new Uint8Array(await f.slice(pos,pos+Math.max(n,4194304)).arrayBuffer()); at=0; } const u=b.slice(at,at+n); at+=n; pos+=n; return u; }}; }
async function fpHead(f){ const R=fpReader(f), D=new TextDecoder(); if(f.size<12||D.decode(await R.take(6))!==FMNP.MAG) return null; const n=new DataView((await R.take(4)).buffer).getUint32(0,true); const h=JSON.parse(D.decode(await R.take(n))); if(h.format!=='fmn-package') return null; h.R=R; return h; }
async function fpRead(f,h){ if(!h.R) return {n:0,skip:0}; const J=fpBusy(TR('Загружаю из файла','Loading the file')), R=h.R, D=new TextDecoder(); let A=[], sz=0, n=0, skip=0, end=false, pc=new Set();
  try{ try{ navigator.storage&&navigator.storage.persist&&navigator.storage.persist(); }catch(e){}
    const path=DESKF?DESKF.path(f):'', have=DESKF?new Set((await DESKF.stock()).map(s=>s.id)):new Set(), flush=async()=>{ if(A.length) await TileDB.putAll(A); A=[]; sz=0; };
    while(R.left()>0){ J.check(); const d=new DataView((await R.take(11)).buffer), kl=d.getUint16(0,true), t=d.getUint8(2), len=d.getFloat64(3,true), k=D.decode(await R.take(kl)); if(t===9){ end=+k===n+skip; break; }
      if(!(len>=0)||len>R.left()) throw new Error(TR('Файл повреждён или скопирован не полностью.','The file is damaged or was not copied completely.'));
      if(t===3){ const id=k.split('/')[1], own=k.startsWith('m/')&&have.has(id); if(!path||own){ R.skip(len); skip++; continue; }
        const hd=await DESKF.unpack(k); for(let p=0;p<len;p+=16777216){ J.check(); await DESKF.unpackPart(hd,path,R.pos+p,Math.min(16777216,len-p)); J.set((R.pos+p)/f.size); } await DESKF.unpackEnd(hd); if(k.startsWith('m/')) pc.add(id); R.skip(len); n++; continue; }
      if(t>2||len>67108864||!/^[\w:-]+(\/[\w.,:-]+)*$/.test(k)) throw new Error(TR('Файл повреждён.','The file is damaged.'));
      const u=await R.take(len); A.push([k,t===0?new Blob([u],{type:u[0]===0xff?'image/jpeg':u[0]===0x89?'image/png':u[0]===0x52?'image/webp':'application/json'}):JSON.parse(D.decode(u))]); sz+=len; n++; if(A.length>=250||sz>6e6) await flush(); J.set(R.pos/f.size); }
    await flush(); if(!end) throw new Error(TR('Файл скопирован не полностью. Скопируйте его ещё раз.','The file was not copied completely. Copy it again.'));
    if(DESKF){ if(pc.size) await DESKF.register((h.pc||[]).filter(s=>pc.has(s.id))); await DESKF.rescan(); if(window.deskReload) await deskReload(); }
    Object.entries(h.dl||{}).forEach(([k,a])=>{ const m=DLM.maps[k]=DLM.maps[k]||[]; (a||[]).forEach(r=>{ if(!m.some(q=>q.area===r.area&&q.z0===r.z0&&q.z1===r.z1)) m.push(r); }); }); dlSave(); applyZoomLim(); J.end(); return {n,skip}; }
  catch(e){ J.end(); if(DESKF) await DESKF.unpackAbort(); throw e; } }

/* ---------- putting the project in place ---------- */
function fpMergeLib(l){ if(!l) return; ['ads','points','zones'].forEach(k=>{ (l[k]||[]).forEach(x=>{ const i=LIB[k].findIndex(y=>y.id===x.id); if(i<0) LIB[k].push(x); else if(x.src!=='OA') LIB[k][i]=x; }); }); }
function fpMergeBy(a,b){ (b||[]).forEach(x=>{ const i=a.findIndex(y=>y.id===x.id); if(i<0) a.push(x); else a[i]=x; }); }
function fpExtra(x,cfg){ if(!x) return; fpMergeBy(ACFT,x.acft); fpMergeBy(ACS,x.acs); if(x.terr) Object.keys(x.terr).forEach(k=>TERR.map.set(k,x.terr[k])); Object.assign(MEF,x.mef||{});
  if(cfg&&x.cfg){ const c=Object.assign({},x.cfg); ['lang','theme','locCopy','offSel','offArea'].forEach(k=>delete c[k]); c.locOv=Object.assign({},CFG.locOv,c.locOv); Object.assign(CFG,c); if(!LAYERS[CFG.layer]) CFG.layer='otm'; if(x.fly3) lsSet('fmn.fly3.v1',x.fly3); }
  acftSave(); saveAcs(); terrSave(); try{ localStorage.setItem('fmn.mef.v1',JSON.stringify(MEF)); }catch(e){} }
/* the present project is kept: «Вернуть прежний проект» */
function fpReplace(h){ const old=MS; if(!lsSet('fmn.backup.v1',old)) throw new Error('quota'); MS=fpClone(h.catalog); if(h.name) MS.name=h.name; fpMergeLib(fpClone(h.library||{})); FLY.routeId=null; FLY.direct=null; fpExtra(h.extra,true); migrate(); reindex(); saveCfg();
  if(!lsSet('fmn.mission.v1',MS)||!lsSet('fmn.lib.v1',LIB)){ MS=old; lsSet('fmn.mission.v1',MS); throw new Error('quota'); }
  try{ sessionStorage.setItem('fmn.opened',MS.name||''); }catch(e){} location.reload(); }
function fpAdd(h){ applyPackage({catalog:fpClone(h.catalog||{}),library:h.library?fpClone(h.library):null},'merge'); fpExtra(h.extra,false); }
const fpWhat=c=>`${TR('Маршрутов','Routes')}: ${(c.routes||[]).length} · ${TR('точек','points')}: ${(c.points||[]).length} · ${TR('зон','zones')}: ${(c.zones||[]).length}`;
const fpDate=s=>{ const d=new Date(s||NaN); return isNaN(d)?'':d.toLocaleDateString(CFG.lang==='ru'?'ru-RU':undefined)+' '+d.toTimeString().slice(0,5); };
/* any file chosen by the user: the program finds out itself what is inside */
async function fpOpen(f){
  let h=null; const ext=(/\.([a-z0-9]+)$/i.exec(f.name)||[,''])[1].toLowerCase();
  try{ h=await fpHead(f); }catch(e){ fpErr(e); return; }
  if(!h){ if(['mbtiles','png','jpg','jpeg','webp','gif','bmp','hgt','zip'].includes(ext)){ if(DESKF&&window.deskAdd) deskAdd([DESKF.path(f)],ext); else toast(TR('Такую карту открывает программа на компьютере. Для телефона нужен файл .fmnp.','This map opens in the PC version. The phone needs a .fmnp file.'),true); return; }
    if(['gpx','kml','xml'].includes(ext)){ try{ toast(importXml(await f.text(),f.name)); renderPanel(); }catch(e){ fpErr(e); } return; }
    if(f.size<4e7) h=readPackage(await f.text()); if(!h){ toast(TR('Это не файл этой программы.','This is not a file of this program.'),true); return; } h.kind='project'; }
  const has=h.has&&h.has.n?`<p>${TR('Карты и 3D','Maps and 3D')}: ≈ ${mbTxt(h.has.b)}</p>`:'', when=`<p class="note">${esc(f.name)}${h.created?' · '+fpDate(h.created):''}</p>`;
  const warn=r=>r.skip&&!DESKF?TR(' Файлы карт .mbtiles и сканы пропущены: они работают только на компьютере.',' .mbtiles files and scans were skipped: they work only on a PC.'):'';
  const run=async(fn,msg)=>{ try{ const r=await fpRead(f,h); fn(); if(msg) toast(msg+warn(r)); if(VIEW.tab==='dl') dlRefresh(); }catch(e){ fpErr(e); } };
  if(h.kind==='maps'){ fpDlg(TR('Загрузить карты','Load maps'),`<ul class="fpl">${(h.has.maps||[]).map(m=>`<li>${esc(m)}</li>`).join('')}</ul>${has}${when}`,[[TR('Загрузить','Load'),()=>{ run(()=>{},TR('Карты загружены, работают без интернета.','Maps loaded.')); }]]); return; }
  const c=h.catalog||{};
  if(h.kind==='3d'){ const r=(c.routes||[])[0]; if(!r) return; fpDlg(TR('Полёт 3D из файла','3D flight from a file'),`<p><b>${esc(r.name)}</b></p>${has}${when}`,[[`${svgI('fly3')} ${TR('Загрузить и лететь','Load and fly')}`,()=>{ run(()=>{ fpAdd(h); open3D(Rt(r.id)); }); }],[TR('Только загрузить','Only load'),()=>{ run(()=>fpAdd(h),TR('Маршрут и 3D загружены.','Route and 3D loaded.')); }]]); return; }
  fpDlg(TR('Открыть проект','Open project'),`<p><b>${esc(h.name||TR('Без названия','Untitled'))}</b></p><p>${fpWhat(c)}</p>${has}${when}<p class="note">${TR('Ваш нынешний проект','Your present project')} «${esc(MS.name||'')}» ${TR('не пропадёт: его можно вернуть кнопкой «Вернуть прежний проект».','is kept: it can be brought back.')}</p>`,
    [[TR('Открыть','Open'),()=>{ run(()=>fpReplace(h)); }],[TR('Добавить к моему проекту','Add to my project'),()=>{ run(()=>fpAdd(h),TR('Добавлено к вашему проекту.','Added to your project.')); }]]); }
{ const i=document.createElement('input'); i.type='file'; i.id='fileAny'; i.hidden=true; document.body.appendChild(i); i.addEventListener('change',()=>{ const f=i.files[0]; if(f) fpOpen(f).catch(fpErr).finally(()=>{ i.value=''; }); }); }

/* ---------- save windows ---------- */
async function fpSaveProject(){ const st=await fpStock(), b=st.reduce((a,s)=>a+s.b,0);
  fpDlg(TR('Сохранить проект','Save project'),`<label class="f"><span>${TR('Название','Name')}</span><input id="fpN" maxlength="60" value="${esc(MS.name||TR('Проект 1','Project 1'))}"></label><p>${fpWhat(MS)}</p>${b?`<label class="toggle"><input type="checkbox" id="fpM" checked> ${TR('Вместе с картами и 3D','With maps and 3D')} (≈ ${mbTxt(b)})</label>`:''}`,
    [[`${ICO.save} ${TR('Сохранить в файл','Save to a file')}`,o=>{ const n=o.querySelector('#fpN').value.trim()||TR('Проект 1','Project 1'), m=o.querySelector('#fpM'); MS.name=n; save(); renderPanel(); fpWrite(fpName(n),fpProject(n),m&&m.checked?st:[]).catch(fpErr); }]]); }
async function fpSaveMaps(){ const st=await fpStock(); if(!st.length){ toast(TR('Сохранённых карт пока нет.','No maps stored yet.'),true); return; }
  const o=fpDlg(TR('Сохранить карты в файл','Save maps to a file'),st.map((s,i)=>`<label class="toggle"><input type="checkbox" data-i="${i}" checked> ${esc(s.name)} · ${mbTxt(s.b)}</label>`).join(''),[[`${ICO.save} ${TR('Сохранить в файл','Save to a file')}`,o=>{ const L=st.filter((s,i)=>o.querySelector(`[data-i="${i}"]`).checked); if(!L.length){ toast(TR('Отметьте хотя бы одну карту.','Tick at least one map.'),true); return false; } fpWrite(fpName(TR('Карты','Maps'),'_'+dlDay(Date.now())),{format:'fmn-package',version:4,kind:'maps',created:new Date().toISOString(),name:TR('Карты','Maps')},L).catch(fpErr); }]]); return o; }
/* 3D of one route: how detailed, then download what is missing, then (toFile) write the file */
function fp3D(r,toFile){ if(!load3D()) return; const now=[0,5,10,25,50].includes(r.f3w)?r.f3w:5, V=[5,10,25,50].map(w=>[w,`Полоса ±${w} км`,`Strip ±${w} km`]).concat([[0,'Просто, без мелких деталей','Simple, no small details']]);
  fpDlg(toFile?TR('Сохранить 3D в файл','Save 3D to a file'):TR('Скачать 3D для полёта без интернета','Download 3D for offline flight'),`<p><b>${esc(r.name)}</b></p>${V.map(([w,a,b])=>`<label class="toggle"><input type="radio" name="f3w" value="${w}"${w===now?' checked':''}> <span>${TR(a,b)}<small>≈ ${mbTxt(FMN3D.estimate(r,w).b)}</small></span></label>`).join('')}<p class="note">${TR('До 5 км от маршрута видно как с интернетом: дома, дороги, каналы. Дальше, до края полосы, — дороги, каналы и посёлки, мелкие детали там не видны. Скачивание можно прервать и продолжить позже.','Within 5 km of the route it looks the same as online; farther out, to the edge of the strip, with less detail. The download can be stopped and continued later.')}</p>`,
    [[toFile?`${ICO.save} ${TR('Сохранить в файл','Save to a file')}`:`${ICO.dl} ${TR('Скачать','Download')}`,o=>{ r.f3w=+o.querySelector('[name=f3w]:checked').value; save(); fp3DGo(r,toFile); }]]); }
async function fp3DGo(r,toFile){ const w=r.f3w||0, E=FMN3D.estimate(r,w); try{ const s=navigator.onLine!==false&&navigator.storage&&await navigator.storage.estimate(); if(s&&s.quota-s.usage<E.b*.5){ toast(TR(`Мало места: нужно около ${mbTxt(E.b)}, свободно ${mbTxt(s.quota-s.usage)}.`,'Not enough space.'),true); return; } if(navigator.storage&&navigator.storage.persist) navigator.storage.persist(); }catch(e){}
  const J=fpBusy(TR('Скачиваю 3D','Downloading 3D')), fl=FLY.wake; wake(true); /* time left: by the speed of the last minute */
  const H=[], left=f=>{ const n=Date.now(); if(!H.length||n-H[H.length-1][0]>2000) H.push([n,f]); while(H.length>2&&n-H[0][0]>60000) H.shift(); const v=(f-H[0][1])/(n-H[0][0]); if(n-H[0][0]<8000||!(v>0)) return ''; const m=Math.ceil((1-f)/v/60000); return ' · '+TR('осталось около ','about ')+(m>=60?Math.floor(m/60)+TR(' ч ',' h '):'')+m%60+TR(' мин',' min left'); };
  let K; try{ K=await FMN3D.files(r,(f,b)=>J.set(f,Math.floor(f*100)+' % · '+mbTxt(b)+left(f)),()=>J.stop,w); J.check(); }catch(e){ J.end(); fpErr(e); return; }finally{ if(!fl&&!FLY.gps&&!FLY.sim) wake(false); } J.end(); if(VIEW.tab==='dl') dlRefresh();
  const ids=new Set(routePts(r).map(p=>p.id)), pick=a=>a.filter(p=>ids.has(p.id)), go=()=>fpWrite(fpName(r.name,'_3D'),{format:'fmn-package',version:4,kind:'3d',created:new Date().toISOString(),name:r.name,catalog:{points:pick(MS.points),routes:[r],zones:[]},library:{ads:pick(LIB.ads),points:pick(LIB.points),zones:[]},extra:{acs:r.ish?ACS.filter(a=>a.id===r.ish.ac):[]}},[],K.keys).catch(fpErr);
  if(!K.miss){ if(toFile) go(); else toast(TR('Готово: по этому маршруту можно летать в 3D без интернета.','Ready: this route flies in 3D offline.')); return; } if(!K.keys.length){ toast(TR('Местность этого маршрута не скачана. Включите интернет и повторите.','The terrain of this route is not stored. Connect to the internet and try again.'),true); return; }
  fpDlg(TR('Местность скачана не вся','Terrain is incomplete'),`<p>${TR(`Не хватает ${Math.max(1,Math.round(K.miss/(K.miss+K.keys.length)*100))} %. Включите интернет и повторите.`,`${K.miss} parts are missing.`)}</p>`,[[TR('Повторить','Try again'),()=>{ fp3DGo(r,toFile); }]].concat(toFile?[[TR('Сохранить что есть','Save what is there'),()=>{ go(); }]]:[])); }
Object.assign(ACT,{ fpOpen:()=>$('#fileAny').click(), openMission:()=>$('#fileAny').click(), pkgSave:()=>{ fpSaveProject().catch(fpErr); }, fpMaps:()=>{ fpSaveMaps().catch(fpErr); },
  fpBack:(d,b)=>arm(b,'fpb',()=>{ const o=lsGet('fmn.backup.v1'); if(!o) return; try{ fpReplace({catalog:o,name:o.name}); }catch(e){ fpErr(e); } }),
  fpDel:(d,b)=>arm(b,'fpd'+d.k,async()=>{ if(d.k==='dem'){ await TileDB.delP('dem/'); await TileDB.delP('osm1/'); } else if(d.k==='custom') await TileDB.delP('custom/'); else await ACT.offDelL({k:d.k}); dlRefresh(); }) });

/* ---------- page «Проект» ---------- */
Object.assign(RU,{'Project':'Проект','Maps and data':'Карты и данные','Downloads & data':'Карты и данные','Transfer':'Проект','Settings only. Transfer, maps, data and the action log are in the main menu.':'Здесь только настройки. Проект, карты и журнал — в главном меню.',
  'Stored {n} tiles for offline use.':'Карта скачана и работает без интернета.','Stopped: {a} of {b} tiles.':'Остановлено. Скачана часть карты.','Stored {a} of {b} tiles. {c} failed — this provider may block offline storage; try OpenTopoMap or Esri.':'Карта скачана не полностью. Нажмите «Скачать» ещё раз или выберите другую карту.','{n} tiles is too many. Lower the top zoom or use a smaller view (limit {m}).':'Слишком большой район для такой подробности. Выберите «Обычная» или приблизьте карту.'}); TAB_T.xfer='Project';
vXfer=function(){ const C=moreChunks(), old=lsGet('fmn.backup.v1'), files=mcBody(mcGet(C,'Mission files')).replace(/<div class="form">[\s\S]*?<\/div>/,''), app=`<div class="actions"><button class="btn" data-act="appSave">${t('Save app with data (.html)')}</button></div>`;
  return `<div class="form" style="margin-top:4px"><label class="f"><span>${TR('Название проекта','Project name')}</span><input data-on="msName" value="${esc(MS.name)}"></label></div><p class="note">${fpWhat(MS)}</p>
  <div class="fpa"><button class="btn primary big" data-act="pkgSave">${ICO.save} ${TR('Сохранить в файл','Save to a file')}</button><button class="btn big" data-act="fpOpen">${ICO.open} ${TR('Открыть файл','Open a file')}</button></div>
  <p class="note">${TR('В файле всё сразу: маршруты, точки, зоны, ИШР, самолёты, карты и 3D. Скопируйте файл на флешку, а на другом компьютере или телефоне нажмите «Открыть файл».','The file holds everything: routes, points, zones, aircraft, maps and 3D. Copy it to a USB stick and press “Open a file” on the other computer or phone.')}</p>
  ${old?`<div class="fpa"><button class="btn" data-act="fpBack">↶ ${TR('Вернуть прежний проект','Bring back the previous project')}${old.name?' «'+esc(old.name)+'»':''}</button></div>`:''}
  ${acc('px',TR('Новый проект, GPX и KML','New project, GPX and KML'),files+app,'')}`; };

/* ---------- page «Карты и данные» ---------- */
{ const _dr=dlRefresh; dlRefresh=async function(){ DLC.stock=await fpStock(); await _dr(); };
  const _v=vDl; vDl=function(){ const h=_v(), a=h.indexOf(`<h3>${t('Navigation data')}</h3>`), b=h.indexOf(`<h3>${t('Manage')}</h3>`), S=DLC.stock, nav=h.slice(a,b).replace(/^<h3>.*?<\/h3>/,''), bad=/dl-b bad/.test(nav);
    const folds=h.slice(b).replace(/^<h3>.*?<\/h3>/,'').replace(`<b>${t('Download maps by area')}</b>`,`<b>${TR('Скачать несколько карт сразу','Download several maps at once')}</b>`), pc=window.deskMaps?deskMaps():'';
    return `<div class="fpa" style="margin-top:4px"><button class="btn primary big" data-act="dlq">${ICO.dl} ${TR('Скачать карту из интернета','Download a map')}</button><button class="btn big" data-act="fpOpen">${ICO.open} ${TR('Загрузить карту из файла','Load a map from a file')}</button>${S&&S.length?`<button class="btn big" data-act="fpMaps">${ICO.save} ${TR('Сохранить карты в файл','Save maps to a file')}</button>`:''}</div>
    <h3>${TR('Карты на этом устройстве','Maps on this device')}</h3><ul class="list dl-l">${!S?`<li class="empty">…</li>`:S.filter(s=>!s.pc).map(s=>dlRow(s.name,`${mbTxt(s.b)}${s.date?' · '+TR('скачана','stored')+' '+new Date(s.date).toLocaleDateString(CFG.lang==='ru'?'ru-RU':undefined):''}`,'',`<button class="btn sm danger" data-act="fpDel" data-k="${s.k}">${t('Delete')}</button>`)).join('')||`<li class="empty">${TR('Пока нет. Скачайте карту или загрузите её из файла.','None yet.')}</li>`}</ul>
    ${pc?acc('dl-pc',TR('Карты с диска: .mbtiles, сканы, SAS.Planet, высоты','Maps from disk: .mbtiles, scans, SAS.Planet, elevation'),pc,''):''}${acc('dl-nav',t('Navigation data'),nav,bad?TR('есть устаревшие','some expired'):'')}${folds}`; }; }

/* ---------- window «Скачать карту»: which map, which area, how detailed ---------- */
const DLV=[['o','Общая','Overview'],['s','Обычная','Standard'],['d','Подробная','Detailed']];
offDlgR=function(){ const d=$('#offDlg'); if(!d||d.hidden||!OFFD.k) return; const its=OFF_ITEMS(), it=its.find(i=>i.k===OFFD.k); if(!it){ d.hidden=true; return; } if(!DLQ_AREAS.some(a=>a[0]===CFG.offArea)) CFG.offArea='view';
  const area=CFG.offArea, P=area==='uz'?{o:[5,8],s:[5,10],d:[5,12]}:{o:[7,11],s:[7,13],d:[7,15]}; let lv=(DLV.find(([k])=>String(P[k])===String(offZ(area)))||[])[0]; const [zA,zB]=offZ(area), zs=(k,v,a,b)=>`<select data-on="offR" data-k="${k}"${B0?' disabled':''}>${Array.from({length:b-a+1},(_,i)=>a+i).map(z=>`<option value="${z}"${z===v?' selected':''}>${zScale(z)}</option>`).join('')}</select>`, B0=OFFS.busy, ZM=Math.min(17,Math.max(it.def.max||16,5)); const e=offEstimate(), r=(DLM.maps[it.key]||[])[0], B=OFFS.busy, chip=(on,act,k,l)=>`<button class="chip-b" aria-pressed="${on}" data-act="${act}" data-k="${k}"${B?' disabled':''}>${l}</button>`;
  d.innerHTML=`<div class="off-box"><div class="off-t"><b>${TR('Скачать карту','Download a map')}</b><button class="btn sm" data-act="lyrDlX" aria-label="${TR('Закрыть','Close')}">✕</button></div>
  <label class="f"><span>${TR('Карта','Map')}</span><select data-on="dlqK"${B?' disabled':''}>${its.map(i=>`<option value="${i.k}"${i.k===it.k?' selected':''}>${esc(i.name)}</option>`).join('')}</select></label>
  <p class="fpt">${TR('Какой район','Area')}</p><div class="off-areas">${chip(area==='view','offArea','view',TR('Что на экране','On the screen'))}${chip(area==='mission','offArea','mission',TR('Район маршрута','Route area'))}${chip(area==='uz','offArea','uz',TR('Весь Узбекистан','Uzbekistan'))}</div>
  <p class="fpt">${TR('Подробность','Detail')}</p><div class="off-areas">${DLV.map(([k,a,b])=>chip(lv===k,'offPre',k,TR(a,b))).join('')}</div>
  <p class="fpt">${TR('Масштаб карты','Map scale')}</p><div class="grid2"><label class="f"><span>${TR('От мелкого','From')}</span>${zs(0,Math.min(zA,ZM),5,ZM)}</label><label class="f"><span>${TR('До крупного','To')}</span>${zs(1,Math.min(zB,ZM),5,ZM)}</label></div><p class="note" style="margin:4px 0">${TR('1:200 000 — район полёта, 1:50 000 — окрестности аэродрома, 1:10 000 — улицы и дома.','1:200 000 region, 1:50 000 aerodrome, 1:10 000 streets.')}</p>
  <p class="note">${e.list.length?`${TR('Размер','Size')}: ≈ ${mbTxt(e.kb*1024)}`:TR('В проекте пока нет маршрутов и точек.','The project has no routes or points yet.')}</p>
  ${B?`<div class="progress" id="offProgD"><i></i></div><p class="note mono" id="offMsgD"></p><div class="fpa"><button class="btn big" data-act="offStop">${t('Stop')}</button></div>`:`<p class="note" id="offMsgD">${esc(OFFS.msg)}</p><div class="fpa"><button class="btn primary big" data-act="offStart">${ICO.dl} ${TR('Скачать','Download')}</button></div>`}
  ${r?`<div class="dlq-has"><span>${TR('Эта карта уже есть, скачана','Already stored,')} ${new Date(r.date).toLocaleDateString(CFG.lang==='ru'?'ru-RU':undefined)}</span></div>`:''}</div>`; offProgUI(); };
offProgUI=function(){ const f=OFFS.total?OFFS.done/OFFS.total:0; [['#offProgD','#offMsgD'],['#offProg','#offMsg']].forEach(([a,b])=>{ const p=$(a), m=$(b); if(p){ p.hidden=!OFFS.busy; const i=p.querySelector('i'); if(i) i.style.width=f*100+'%'; } if(m) m.textContent=OFFS.busy?`${Math.floor(f*100)} % · ${mbTxt(OFFS.bytes)}`:OFFS.msg; }); };
ON.dlqK=el=>{ OFFD.k=el.value; _offSig=''; OFFS.msg=''; offDlgR(); };
{ const od=offDownload; offDownload=async function(){ await od(); if(VIEW.tab==='dl') dlRefresh(); }; const q=ACT.dlq; ACT.dlq=()=>{ if(!OFFS.busy) OFFS.msg=''; if(!LAYERS[CFG.layer]||!LAYERS[CFG.layer].url||CFG.layer==='custom'||CFG.layer.startsWith('local:')){ CFG.offArea='view'; ACT.lyrDl({k:'otm'}); } else q(); }; }
try{ const n=sessionStorage.getItem('fmn.opened'); if(n!=null){ sessionStorage.removeItem('fmn.opened'); setTimeout(()=>{ toast(TR('Открыт проект','Project opened')+' «'+n+'»'); try{ ACT.fit(); }catch(e){} },900); } }catch(e){}
