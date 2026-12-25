/* the 3D module is unpacked only when it is opened, so the app starts as fast as before */
ACT.fly3=async d=>{ const r=Rt(d.id)||(VIEW.sub==='routeEdit'&&Rt(VIEW.id))||Rt(ISHUI.rid)||Rt(FLY.routeId)||MS.routes[0]; if(!r||routePts(r).length<2){ toast(TR('Сначала создайте маршрут хотя бы из двух точек.','Create a route with at least two points first.'),true); return; }
  if(!window.FMN3D){ const s=document.createElement('script'); s.textContent=$('#fly3d-src').textContent; document.head.appendChild(s); } if(window.FMN3D&&!FMN3D.cur) FMN3D(r); };
{ const rc=routeChanged; routeChanged=function(r,structural){ if(structural&&r.ish) r.ish.o=[]; rc(r,structural); }; }
renderTabs(); renderPanel();
