/* Private chart pilot: parent is the account portal. No token, cookie, grant write
 * or arbitrary URL is ever accepted from the chart iframe. */
// Explicitly allow both branded and legacy portal origins during migration.
const CJ_PORTAL_ORIGINS=Object.freeze(['https://cryptojuju-accounts-pilot.onrender.com','https://compte.cryptojujucharts.com']);
let cjPortalOrigin=null;
function cjPostToPortal(message){
 const ancestor=window.location.ancestorOrigins?.[0];
 if(ancestor&&!CJ_PORTAL_ORIGINS.includes(ancestor))return;
 const target=cjPortalOrigin||ancestor;
 if(target){window.parent.postMessage(message,target);return;}
 // Browsers without ancestorOrigins: only the matching exact target receives the message.
 for(const origin of CJ_PORTAL_ORIGINS)window.parent.postMessage(message,origin);
}
const CJ_ENGINE_IDS=Object.freeze(['speed','sr','momfusion','vector','frank','zscore','cipher','watchstate']);
const CJ_TIERS=Object.freeze({speed:'free',sr:'free',momfusion:'free',vector:'premium',frank:'premium',zscore:'premium',cipher:'premium',watchstate:'beta'});
let cjAllowed=new Set(),cjAccessUntil=0,cjAccessBusy=false,cjScannerAllowed=false;
let cjReviewManifest=null;
function cjReviewAccess(){return Date.now()<cjAccessUntil?cjReviewManifest:null;}
function cjScannerPermitted(){return cjScannerAllowed&&Date.now()<cjAccessUntil;}
let cjHistoryGeneration=0;
function cjForgetScan(){cjHistoryGeneration++;cjScanScheduler.clearResults();cjPilotStorage.removeItem("cjSignalHistory124");cjPilotStorage.removeItem("cjSignalSnapshot124");}
const cjRequests=new Map();
function cjRpc(method,payload=null){
 if(window.parent===window)return Promise.reject(Error('VISITOR'));
 const id=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cjRequests.delete(id);reject(Error('TIMEOUT'))},15000);
  cjRequests.set(id,{timer,resolve,reject});
  cjPostToPortal({type:'CJ_CHART_REQUEST_V1',id,method,payload});
 });
}
window.addEventListener('message',event=>{
 if(!CJ_PORTAL_ORIGINS.includes(event.origin)||event.source!==window.parent||(cjPortalOrigin&&event.origin!==cjPortalOrigin))return;
 const m=event.data;
 if(m?.type!=='CJ_CHART_RESPONSE_V1'||typeof m.id!=='string')return;
 const pending=cjRequests.get(m.id);if(!pending)return;
 cjPortalOrigin=event.origin;
 cjRequests.delete(m.id);clearTimeout(pending.timer);
 if(m.status===200)pending.resolve(m.data);else{const err=Error('ACCESS_'+String(m.status));if(m.status===429)err.retryAfter=Math.max(1,Math.min(65,Math.ceil(Number(m.data?.retryAfter)||60)));pending.reject(err);}
});
function cjPermitted(id){return Date.now()<cjAccessUntil&&cjAllowed.has(id)&&CJ_ENGINE_IDS.includes(id);}
function cjSnapshot(o){return [o.loadToken,o.interval,o.data.length,o.data[0]?.time,o.data.at(-1)?.time].join('|')}
function cjResult(o,id){
 const r=cjPermitted(id)&&o.el.querySelector('[data-x="'+id+'"]')?.checked&&o.cjServerSnapshot===cjSnapshot(o)&&o.cjServerResults?.[id]||null;
 if(r&&(id==='cipher'||id==='watchstate')&&o.cjClosedFingerprint!==cjClosedFingerprint(o.data,o.interval))return null;
 return r;
}
function cjClosedFingerprint(candles,interval){
 const step=intervalSeconds(interval),cutoff=bucketTime(Math.floor(Date.now()/1000),interval);
 return candles.filter(b=>b.time<cutoff&&b.time+step<=Date.now()/1000).map(b=>[b.time,b.open,b.high,b.low,b.close,b.volume].join(',')).join('|');
}
function cjApplyControls(o){
 for(const input of o.el.querySelectorAll('input[data-x]')){
  const id=input.dataset.x,label=input.closest('label'),known=Object.hasOwn(CJ_TIERS,id);
  if(!known){input.checked=false;input.disabled=true;label.hidden=true;continue;}
  const permitted=cjPermitted(id);
  input.disabled=!permitted;if(!permitted)input.checked=false;
  let tag=label.querySelector('.cjAccessTag');if(!tag){tag=document.createElement('small');tag.className='cjAccessTag';label.append(tag);}
  tag.textContent=CJ_ENGINE_IDS.includes(id)?permitted?'':'🔒 '+(CJ_TIERS[id]==='free'?'Compte gratuit':CJ_TIERS[id]==='beta'?'Bêta':'Premium'):'Migration serveur';
 }
 o.cjScannerAccess?.();o.cjReviewRefresh?.();
 const info=o.el.querySelector('.cjAccessInfo');
 if(info)info.textContent=cjAllowed.size&&Date.now()<cjAccessUntil?'Accès validés par le serveur · actualisation des calculs toutes les 12 secondes au maximum. WATCH est réservé à la bêta.':'Mode visiteur · aucun indicateur. Connectez-vous au portail pour accéder aux outils autorisés.';
}
function cjClearAccess(){
 cjCalcQueue.clear();
 cjAllowed=new Set();cjAccessUntil=0;cjScannerAllowed=false;cjReviewManifest=null;cjForgetScan();
 for(const o of cards){cjClearSelectionRequest(o);o.cjCipherMemory=null;o.cjServerResults=null;o.cjServerSnapshot=null;o.cjCalcGeneration=(o.cjCalcGeneration||0)+1;cjApplyControls(o);if(!o.cjLoading)cjRenderLayers(o);}
}
async function cjRefreshAccess(){
 if(cjAccessBusy)return;cjAccessBusy=true;
 try{
  const m=await cjRpc('access');
  if(m?.version!=='2'||!Array.isArray(m.indicators)||m.indicators.length!==8)throw Error('MANIFEST');
  const next=new Set(m.indicators.filter(i=>i.allowed===true&&Object.hasOwn(CJ_TIERS,i.id)&&i.tier===CJ_TIERS[i.id]).map(i=>i.id));
  const changed=[...new Set([...next,...cjAllowed])].some(id=>next.has(id)!==cjAllowed.has(id));
  cjScannerAllowed=m.scannerAdvanced===true&&m.premium===true;if(!cjScannerAllowed)cjForgetScan();
  cjAllowed=next;cjAccessUntil=Date.now()+35000;
  const review=m.callReview;
  cjReviewManifest=m.beta===true&&review&&/^[a-f0-9]{64}$/.test(review.buildSha256||'')&&Array.isArray(review.indicators)&&review.indicators.length>0&&review.indicators.every(i=>['vector','speed','frank','momfusion','cipher'].includes(i)&&next.has(i))?{buildSha256:review.buildSha256,indicators:[...new Set(review.indicators)]}:null;
  for(const o of cards){
   cjApplyControls(o);
   restoreIndicatorState(o,true);
   if(changed){o.cjCipherMemory=null;o.cjServerResults=null;o.cjServerSnapshot=null;o.cjCalcGeneration=(o.cjCalcGeneration||0)+1;o.cjCalcAt=0;if(!o.cjLoading)renderIndicators(o)}
  }
 }catch(err){if(!/ACCESS_429/.test(err.message)||Date.now()>=cjAccessUntil)cjClearAccess()}finally{cjAccessBusy=false}
}
// Never substitute an intrabar reading or repair a different chart. Server
// reconciliation contains only audited Bitunix close bars; require the same
// closed snapshot still on screen and recalculate every selected indicator.
function cjReconcileCipher(o,output,fingerprint){
 const bars=output?.reconcile;
 if(output?.status!=='unverified'||!Array.isArray(bars)||!bars.length||bars.length>2||
    !String(o.historySource||'').startsWith('Bitunix')||fingerprint!==cjClosedFingerprint(o.data,o.interval))return false;
 const step=intervalSeconds(o.interval),cutoff=bucketTime(Math.floor(Date.now()/1000),o.interval);
 const closed=o.data.filter(b=>b.time<cutoff),lastTimes=new Set(closed.slice(-2).map(b=>b.time)),byTime=new Map();
 if(closed.at(-1)?.time!==cutoff-step)return false;
 for(const b of bars){
  if(!b||!lastTimes.has(b.time)||byTime.has(b.time)||b.time<cutoff-2*step||
     ![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||Math.min(b.open,b.high,b.low,b.close)<=0||
     Math.max(b.open,b.high,b.low,b.close)>1e12||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||b.volume<0||b.volume>1e20)return false;
  byTime.set(b.time,{time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume});
 }
 const next=o.data.map(b=>byTime.get(b.time)||b);
 if(cjClosedFingerprint(next,o.interval)===fingerprint)return false;
 const range=o.ch.timeScale().getVisibleLogicalRange();
 o.data=next;o.cs.setData(next);
 if(range)o.ch.timeScale().setVisibleLogicalRange(range);
 o.cjServerResults=null;o.cjServerSnapshot=null;
 cjRenderLayers(o);
 return true;
}
// Temporary, local-only pilot timing display. No payloads, tokens, identities or network logs.
function cjCalcDiag(o,stage,detail=''){
 try{
  const generation=o.cjCalcGeneration||0;
  let d=o.cjCalcDiag;
  if(!d||d.generation!==generation||stage==='Changement'||stage==='Sélection modifiée'){
   d={generation,start:performance.now(),events:[],last:'',ready:false,rendered:false,invalidated:false};
   o.cjCalcDiag=d;
  }
  if(performance.now()-d.start>30000||(stage==='Chandelles prêtes'&&d.ready)||d.last===stage)return;
  if(stage==='Fenêtre LIVE modifiée'){
   if(d.invalidated)return;
   d.invalidated=true;
  }else if(d.rendered&&!d.invalidated)return;
  if(stage==='Chandelles prêtes')d.ready=true;
  d.last=stage;
  d.events.push('+'+((performance.now()-d.start)/1000).toFixed(2)+' s · '+stage+(detail?' · '+detail:''));
  if(d.events.length>18)d.events.splice(1,1);
  if(stage==='Rendu terminé'){d.rendered=true;d.invalidated=false;}
  const drawer=o.el.querySelector('.drawer'),anchor=drawer?.querySelector('.cjAccessInfo');
  if(!anchor)return;
  let box=drawer.querySelector('.cjCalcDiag');
  if(!box){
   box=document.createElement('div');box.className='cjCalcDiag';
   Object.assign(box.style,{whiteSpace:'pre-line',fontSize:'11px',lineHeight:'1.4',color:'#9bafaa',border:'1px solid #23452d',borderRadius:'7px',padding:'7px',margin:'6px 0'});
   anchor.insertAdjacentElement('afterend',box);
  }
  box.textContent='Diagnostic indicateurs · 054\n'+d.events.join('\n');
 }catch(_){/* Timing diagnostics cannot interrupt normal chart calculations. */}
}
// Coalesce rapid manual activations. Keep existing authorized results while
// the next complete selection is calculated; never shorten the ordinary poll.
const CJ_SELECTION_DEBOUNCE_MS=300, CJ_SELECTION_MIN_GAP_MS=750;
function cjClearSelectionRequest(o){
 clearTimeout(o.cjCalcSelectionTimer);o.cjCalcSelectionTimer=null;
 o.cjCalcSelectionPending=false;o.cjCalcSelectionDueAt=0;
}
function cjIndicatorSelectionChanged(o,input){
 if(!input?.checked||input.disabled||!cjPermitted(input.dataset.x))return;
 cjCalcDiag(o,'Sélection modifiée');
 o.cjCalcSelectionPending=true;
 const now=Date.now();
 o.cjCalcSelectionDueAt=Math.max(now+CJ_SELECTION_DEBOUNCE_MS,(o.cjCalcAt||0)+CJ_SELECTION_MIN_GAP_MS);
 clearTimeout(o.cjCalcSelectionTimer);
 o.cjCalcSelectionTimer=setTimeout(()=>{
  o.cjCalcSelectionTimer=null;cjMaybeCalculate(o);
 },Math.max(0,o.cjCalcSelectionDueAt-now));
}
// During initial Bitunix history-to-LIVE alignment, do not calculate an
// indicator window known to be missing the current candle. This is bounded
// per load, and never delays the candle feed or a complete historical window.
const CJ_INITIAL_LIVE_WAIT_MS=2200;
function cjClearInitialLiveWait(o){
 clearTimeout(o.cjInitialLiveTimer);
 o.cjInitialLiveTimer=null;o.cjInitialLiveWait=null;
}
function cjHasCurrentCandle(o,now=Date.now()){
 return o.data.at(-1)?.time===bucketTime(Math.floor(now/1000),o.interval);
}
function cjStartInitialLiveWait(o,source){
 cjClearInitialLiveWait(o);
 if(!String(source||'').startsWith('Bitunix')||!o.data.length||cjHasCurrentCandle(o))return;
 const token=o.loadToken;
 o.cjInitialLiveWait={token,deadline:Date.now()+CJ_INITIAL_LIVE_WAIT_MS};
 o.cjInitialLiveTimer=setTimeout(()=>{
  if(o.loadToken!==token||o.cjInitialLiveWait?.token!==token)return;
  o.cjInitialLiveTimer=null;
  cjMaybeCalculate(o);
 },CJ_INITIAL_LIVE_WAIT_MS);
}
function cjWaitingInitialLive(o,now){
 const wait=o.cjInitialLiveWait;
 if(!wait)return false;
 if(wait.token!==o.loadToken){cjClearInitialLiveWait(o);return false;}
 if(cjHasCurrentCandle(o,now)||now>=wait.deadline){
  cjCalcDiag(o,cjHasCurrentCandle(o,now)?'Fenêtre LIVE prête':'Délai LIVE atteint');
  cjClearInitialLiveWait(o);return false;
 }
 cjCalcDiag(o,'Attente première chandelle LIVE');return true;
}
function cjInitialLiveArrived(o){
 // Called only after an accepted exchange update has changed the data.
 if(o.cjInitialLiveWait?.token===o.loadToken&&cjHasCurrentCandle(o))cjMaybeCalculate(o);
}
// One fair FIFO lane per account iframe. Count attempted dispatches, not only
// successes, and keep two requests of headroom below the server's 30/min limit.
// The 12 s per-chart cadence, selection debounce and initial LIVE gate remain.
const CJ_CALC_MAX_IN_FLIGHT=2,CJ_CALC_CLIENT_LIMIT=28,CJ_CALC_WINDOW_MS=60000;
const cjCalcQueue=new Set(),cjCalcSentAt=[];
let cjCalcActive=0,cjCalcGlobalRetryAt=0,cjCalcDraining=false;
function cjCalcCapacity(now=Date.now()){
 while(cjCalcSentAt.length&&now-cjCalcSentAt[0]>=CJ_CALC_WINDOW_MS)cjCalcSentAt.shift();
 return cjCalcActive<CJ_CALC_MAX_IN_FLIGHT&&now>=cjCalcGlobalRetryAt&&cjCalcSentAt.length<CJ_CALC_CLIENT_LIMIT;
}
function cjDrainCalcQueue(){
 if(cjCalcDraining)return;
 cjCalcDraining=true;
 try{
  while(cjCalcQueue.size&&cjCalcCapacity()){
   const o=cjCalcQueue.values().next().value;
   cjCalcQueue.delete(o);
   // Revalidate current chart, grants, selection, generation and readiness
   // at dispatch; do not store stale payloads in the queue.
   cjMaybeCalculate(o,true);
  }
 }finally{cjCalcDraining=false;}
}
function cjMaybeCalculate(o,dispatch=false){
 if(o.cjPanelActive===false||o.cjLoading||!o.data.length||getComputedStyle(o.el).display==='none')return;
 const ids=CJ_ENGINE_IDS.filter(id=>cjPermitted(id)&&o.el.querySelector('[data-x="'+id+'"]')?.checked);
 cjCalcDiag(o,'Chandelles prêtes',String(o.data.length)+' barres');
 if(!ids.length){cjCalcQueue.delete(o);cjClearSelectionRequest(o);cjCalcDiag(o,'Attente des droits ou de la sélection');return;}
 const key=cjSnapshot(o), now=Date.now();
 if(cjWaitingInitialLive(o,now))return;
 const snapshotLost=!!o.cjServerSnapshot&&o.cjServerSnapshot!==key;
 // A response already covering every selected indicator needs no extra call.
 if(o.cjCalcSelectionPending&&!o.cjCalcInFlight&&o.cjServerSnapshot===key&&ids.every(id=>Object.hasOwn(o.cjServerResults||{},id)))cjClearSelectionRequest(o);
 const selectionPending=o.cjCalcSelectionPending===true;
 if(snapshotLost)cjCalcDiag(o,'Fenêtre LIVE modifiée');
 if(o.cjCalcInFlight){cjCalcDiag(o,'Attente calcul en cours');return;}
 if(now<(o.cjCalcRetryAt||0)){cjCalcDiag(o,'Pause réponse serveur',Math.ceil((o.cjCalcRetryAt-now)/1000)+' s');return;}
 if(selectionPending&&now<o.cjCalcSelectionDueAt){cjCalcDiag(o,'Regroupement sélection');return;}
 // Only one extra early calculation per chart load, after an accepted snapshot
 // loses alignment during the initial history-to-live transition. Never bypass
 // the server retry deadline or shorten the steady-state cadence.
 let liveRecovery=false;
 if(now-(o.cjCalcAt||0)<12000){
  const age=now-o.cjCalcChangedAt;
  liveRecovery=snapshotLost&&o.cjCalcRecoveryLoadToken!==o.loadToken&&Number.isFinite(age)&&age>=0&&age<=20000;
  if(!selectionPending&&!liveRecovery){
   cjCalcDiag(o,'Pause cadence',Math.ceil((12000-now+(o.cjCalcAt||0))/1000)+' s');return;
  }
 }
 if(!dispatch){
  cjCalcQueue.add(o);
  if(!cjCalcCapacity(now))cjCalcDiag(o,'File calculs partagée');
  cjDrainCalcQueue();
  return;
 }
 if(liveRecovery){
  o.cjCalcRecoveryLoadToken=o.loadToken;
  cjCalcDiag(o,'Relance LIVE immédiate');
 }
 if(selectionPending){
  cjClearSelectionRequest(o);cjCalcDiag(o,'Relance sélection immédiate');
 }
 const generation=o.cjCalcGeneration||0,closedFingerprint=cjClosedFingerprint(o.data,o.interval); o.cjCalcAt=now;o.cjCalcInFlight=true;
 const candles=o.data.slice(-600).map(({time,open,high,low,close,volume})=>({time,open,high,low,close,volume:Number(volume)||0}));
 // Never apply truncated output to different candle indices.
 if(candles.length!==o.data.length){cjCalcDiag(o,'Fenêtre de données invalide');o.cjCalcInFlight=false;return;}
 cjCalcActive++;cjCalcSentAt.push(now);
 cjCalcDiag(o,'Envoi',String(ids.length)+' indicateur(s)');
 cjRpc('calculate',{ids,interval:o.interval,candles,symbol:o.el.querySelector('.sym').value}).then(m=>{
  if(generation!==(o.cjCalcGeneration||0)){cjCalcDiag(o,'Réponse ancien graphique');return;}
  cjCalcDiag(o,'Réponse 200',String(Date.now()-now)+' ms');
  if(key!==cjSnapshot(o)){
   cjCalcDiag(o,'Instantané périmé');
   // A live candle can advance the first snapshot after switching charts. Retry
   // once promptly; never apply the stale result or accelerate normal live polling.
   if(!o.cjServerSnapshot&&o.cjCalcInitialRetryGeneration!==generation){
    o.cjCalcInitialRetryGeneration=generation;o.cjCalcAt=0;
    o.cjCalcRetryAt=Math.max(o.cjCalcRetryAt||0,Date.now()+2000);
   }
   return;
  }
  if(m?.version!=='1'||m.interval!==o.interval||m.candleCount!==candles.length||m.lastTime!==candles.at(-1).time||
       !m.results||Object.keys(m.results).length!==ids.length||ids.some(id=>!Object.hasOwn(m.results,id)||!cjPermitted(id))){cjCalcDiag(o,'Réponse non conforme');return;}
  if(ids.includes('cipher')&&o.el.querySelector('[data-x="cipher"]')?.checked&&cjReconcileCipher(o,m.results.cipher,closedFingerprint)){cjCalcDiag(o,'Réconciliation Cipher');return;}
  o.cjServerSnapshot=key;o.cjServerResults=m.results;o.cjClosedFingerprint=closedFingerprint;cjRenderLayers(o);
  const moreSelected=o.cjCalcSelectionPending&&CJ_ENGINE_IDS.some(id=>cjPermitted(id)&&o.el.querySelector('[data-x="'+id+'"]')?.checked&&!Object.hasOwn(m.results,id));
  cjCalcDiag(o,moreSelected?'Rendu partiel':'Rendu terminé');
 }).catch(err=>{
  if(generation===(o.cjCalcGeneration||0))cjCalcDiag(o,'Erreur',(/^ACCESS_\d{3}$/.test(err.message)?err.message:err.message==='TIMEOUT'?'TIMEOUT':'CLIENT')+' · '+String(Date.now()-now)+' ms');
  // Respect the server's Retry-After, including when the user changes charts.
  // A transient two-second concurrency rejection need not wait a full cadence.
  if(err.message==='ACCESS_429'){
   o.cjCalcRetryAt=Math.max(o.cjCalcRetryAt||0,Date.now()+1000*Math.max(1,Math.min(65,Math.ceil(Number(err.retryAfter)||60))));
   cjCalcGlobalRetryAt=Math.max(cjCalcGlobalRetryAt,o.cjCalcRetryAt);
   o.cjCalcAt=0;
  }
  if(generation!==(o.cjCalcGeneration||0))return;
  if(/ACCESS_40[13]/.test(err.message)){cjClearAccess();void cjRefreshAccess();return;}
  // A 429 is a scheduling decision, not a revoked entitlement. Keep only
  // a still-aligned result; cjResult continues to enforce rights/fingerprints.
  if(err.message==='ACCESS_429'&&o.cjServerSnapshot===cjSnapshot(o)&&o.cjServerResults){cjRenderLayers(o);return;}
  o.cjServerResults=null;o.cjServerSnapshot=null;cjRenderLayers(o);
 }).finally(()=>{
  o.cjCalcInFlight=false;cjCalcActive--;
  // A new chart or selection may be waiting for this request to finish.
  if(generation!==(o.cjCalcGeneration||0)||o.cjCalcSelectionPending)cjMaybeCalculate(o);
  cjDrainCalcQueue();
 });
}
// Separate pilot storage: no production watchlist, indicator or layout changes.
const cjPilotStorage=Object.create(null);
Object.defineProperties(cjPilotStorage,{getItem:{value:k=>Object.hasOwn(cjPilotStorage,k)?cjPilotStorage[k]:null},setItem:{value:(k,v)=>{cjPilotStorage[k]=String(v)}},removeItem:{value:k=>{delete cjPilotStorage[k]}}});

// Only foreground, trusted human input counts toward the portal's idle timer.
let cjLastActivitySent=0;
function cjActivity(e){
 if(!e.isTrusted||document.visibilityState!=='visible'||window.parent===window)return;
 const now=Date.now();if(now-cjLastActivitySent<5000)return;cjLastActivitySent=now;
 cjPostToPortal({type:'CJ_CHART_ACTIVITY_V1'});
}
for(const type of ['pointerdown','pointermove','keydown','touchstart','wheel'])window.addEventListener(type,cjActivity,{capture:true,passive:true});

// OS sleep/browser freeze can outlast the 35 s entitlement lease. Revalidate
// immediately when the same iframe becomes active; never extend the lease or
// touch the account idle timer without actual authenticated/user activity.
let cjLastResumeCheck=0;
function cjResumeAccess(){
 if(document.visibilityState!=='visible'||window.parent===window)return;
 const now=Date.now();
 if(now>=cjAccessUntil&&cjAllowed.size)cjClearAccess();
 if(now-cjLastResumeCheck<3000)return;
 cjLastResumeCheck=now;void cjRefreshAccess();
}
document.addEventListener('visibilitychange',cjResumeAccess);
window.addEventListener('focus',cjResumeAccess);
window.addEventListener('pageshow',cjResumeAccess);
