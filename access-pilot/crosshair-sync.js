/* Private pilot: synchronize the visual time cursor only, never indicator values.
 * Each card owns its controller. Native crosshair remains on the source pane;
 * peer overlays have no pointer events, labels, or synthetic market values. */
function createCJCrosshairSync(){
 const entries=new Map();let active=null,frame=0;
 const finite=Number.isFinite;
 const hide=e=>{e.line.hidden=true};
 function clear(){active=null;for(const e of entries.values())hide(e)}
 function geometry(e){
  if(!e.host.clientWidth||!e.host.clientHeight)return null;
  const ts=e.chart.timeScale(),w=ts.width(),h=e.host.clientHeight-ts.height();
  if(!finite(w)||w<=0||!finite(h)||h<=0)return null;
  return {ts,w,h};
 }
 function sameView(a,b){
  const x=a.ts.getVisibleLogicalRange(),y=b.ts.getVisibleLogicalRange();
  return x&&y&&Math.abs(x.from-y.from)<1e-6&&Math.abs(x.to-y.to)<1e-6&&Math.abs(a.w-b.w)<1;
 }
 function paint(){
  if(!active)return;
  const src=entries.get(active.key);
  if(!src){clear();return}
  try{
   const g=geometry(src),sx=g?.ts.timeToCoordinate(active.time);
   if(!g||!finite(sx)||sx<0||sx>=g.w){clear();return}
   // When a target has no value or time yet, the master's exact bar time
   // can still locate the vertical cursor on an identically aligned scale.
   const master=entries.get('price'),mg=master&&geometry(master),mx=mg?.ts.timeToCoordinate(active.time);
   for(const e of entries.values()){
    if(e===src){hide(e);continue}
    const target=geometry(e);
    if(!target){hide(e);continue}
    let x=target.ts.timeToCoordinate(active.time);
    if(!finite(x)&&mg&&finite(mx)&&sameView(mg,target))x=mx;
    if(!finite(x)||x<0||x>=target.w){hide(e);continue}
    e.line.style.left=x+'px';e.line.style.height=target.h+'px';e.line.hidden=false;
   }
  }catch(_){clear()}
 }
 function schedule(){
  if(!active||frame)return;
  frame=requestAnimationFrame(()=>{frame=0;paint()});
 }
 function detach(e){
  if(active?.key===e.key)clear();
  try{e.chart.unsubscribeCrosshairMove(e.move)}catch(_){}
  try{e.chart.timeScale().unsubscribeVisibleLogicalRangeChange(e.range)}catch(_){}
  e.host.removeEventListener('pointerleave',e.leave);
  e.host.removeEventListener('pointercancel',e.leave);
  e.observer?.disconnect();e.line.remove();entries.delete(e.key);
 }
 function attach(key,chart,host){
  const line=document.createElement('div');
  line.className='cjLinkedCrosshair';line.hidden=true;line.setAttribute('aria-hidden','true');
  host.appendChild(line);
  const e={key,chart,host,line};
  e.move=param=>{
   if(entries.get(key)!==e)return;
   if(!param?.point||!Number.isSafeInteger(param.time)||param.time<=0){
    if(active?.key===key)clear();return;
   }
   active={key,time:param.time};paint();
  };
  e.leave=()=>{if(active?.key===key)clear()};
  e.range=schedule;
  entries.set(key,e);
  try{
   chart.subscribeCrosshairMove(e.move);
   chart.timeScale().subscribeVisibleLogicalRangeChange(e.range);
   host.addEventListener('pointerleave',e.leave,{passive:true});
   host.addEventListener('pointercancel',e.leave,{passive:true});
   e.observer=new ResizeObserver(schedule);e.observer.observe(host);
  }catch(_){detach(e)}
 }
 function sync(panes){
  const next=new Map(panes.filter(p=>p.chart&&p.host).map(p=>[p.key,p]));
  for(const e of [...entries.values()]){
   const p=next.get(e.key);
   if(!p||p.chart!==e.chart||p.host!==e.host)detach(e);
  }
  for(const p of next.values())if(!entries.has(p.key))attach(p.key,p.chart,p.host);
  schedule();
 }
 return {sync,clear};
}
