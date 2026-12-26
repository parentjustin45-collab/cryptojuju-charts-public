/* Pilot-only human call review. No credential, storage secret or market write.
 * Drafts are kept in this iframe's memory; only a committed server receipt
 * counts as saved. No drafts in the public site's shared localStorage. */
const CJ_REVIEW_VERSIONS=Object.freeze({vector:'Vector Always In Trade V1.1',speed:'CJ SPEED Candle V3.0',frank:'Frank Test v2.2',momfusion:'Momentum Fusion',cipher:'CJ Cipher WT V1.0'});
const CJ_REVIEW_LABELS=Object.freeze({vector:'CJ Vector Long/Short',speed:'CJ Vector Candle',frank:'CJ Divergence',momfusion:'CJ Momentum',cipher:'CJ Cipher'});
const CJ_REVIEW_STEPS=Object.freeze({'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400});
const CJ_REVIEW_FIELDS=['time','open','high','low','close','volume'];
function cjReviewBar(panel,time,now=Date.now()){
 const step=CJ_REVIEW_STEPS[panel.interval],b=panel.data.find(x=>x.time===time);
 if(!step||panel.cjLoading||panel.cjSuspended||!String(panel.historySource||'').startsWith('Bitunix')||!['CLEAN_RAW','DERIVED_WITH_RAW_PROVENANCE'].includes(panel.cjHistoryQuality?.status)||!b||!Number.isSafeInteger(time)||time%step||time+step>Math.floor(now/1000)||!CJ_REVIEW_FIELDS.every(k=>Number.isFinite(b[k]))||b.low<=0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)||b.volume<0)throw Error('Chandelle fermée requise');
 // Client selection is only a claim. The account server independently verifies the exact OHLCV.
 return Object.fromEntries(CJ_REVIEW_FIELDS.map(k=>[k,b[k]]));
}
function cjReviewPayload({scope,access,indicator,direction,rating,original,desired,comment,now=Date.now(),id=crypto.randomUUID()}){
 if(!access||scope.buildSha256!==access.buildSha256||!access.indicators.includes(indicator)||!Object.hasOwn(CJ_REVIEW_VERSIONS,indicator))throw Error('Accès bêta requis');
 if(!['BTCUSDT','ETHUSDT','SOLUSDT'].includes(scope.symbol)||!Object.hasOwn(CJ_REVIEW_STEPS,scope.interval)||!['LONG','SHORT'].includes(direction)||!['excellent','early','late','wrong','move','missing'].includes(rating)||typeof comment!=='string'||comment.length>500)throw Error('Évaluation invalide');
 const moving=['early','late','move'].includes(rating);
 if(rating==='missing'?original!==null||!desired:!original||(moving?!desired:desired!==null))throw Error('Choisis les chandelles nécessaires');
 if(rating==='early'&&desired.time<=original.time||rating==='late'&&desired.time>=original.time||rating==='move'&&desired.time===original.time)throw Error('Vérifie l’ordre des chandelles');
 return {id,buildSha256:scope.buildSha256,symbol:scope.symbol,timeframe:scope.interval,indicator,direction,rating,original,desired,createdAt:now,comment};
}
async function cjReviewHash(p){
 const canonical={protocol:'CJ_CALL_REVIEW_V1',id:p.id,buildSha256:p.buildSha256,exchange:'BITUNIX',symbol:p.symbol,timeframe:p.timeframe,indicator:p.indicator,indicatorVersion:CJ_REVIEW_VERSIONS[p.indicator],direction:p.direction,rating:p.rating,original:p.original,desired:p.desired,createdAt:p.createdAt,comment:p.comment,source:'HUMAN_REPORTED',status:'PENDING_REVIEW',noPromotion:true,noTrading:true};
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical)));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function initCJCallReview(cards,{access,send}){
 const make=(tag,label)=>{const e=document.createElement(tag);if(label)e.textContent=label;return e;};
 const style=make('style');style.textContent='.cjReviewDialog,.cjReviewPicker{position:fixed;z-index:610;border:1px solid #397755;background:#0a1510;color:#deeee5;border-radius:12px;padding:14px;box-sizing:border-box;max-height:85dvh;overflow:auto;width:min(390px,calc(100vw - 20px));left:50%;top:50%;transform:translate(-50%,-50%)}.cjReviewDialog[hidden],.cjReviewPicker[hidden],.cjReviewToggle[hidden]{display:none!important}.cjReviewDialog h3{margin:0 0 8px}.cjReviewDialog label{display:block;margin:8px 0}.cjReviewDialog select,.cjReviewDialog textarea,.cjReviewPicker select{display:block;box-sizing:border-box;width:100%;min-height:36px;color:#e4eee8;background:#101e16;border:1px solid #356148;border-radius:6px}.cjReviewDialog button,.cjReviewPicker button{min-height:36px;margin:4px 5px 4px 0}.cjReviewDialog p,.cjReviewPicker p{font-size:13px;line-height:1.4}.cjReviewPicker{top:8px;transform:translateX(-50%);max-height:32dvh}.cjReviewToggle{flex-shrink:0}@media(min-width:760px){.cjReviewDialog{left:auto;right:10px;top:70px;transform:none}}';document.head.append(style);
 const dialog=make('section'),picker=make('section');dialog.className='cjReviewDialog';picker.className='cjReviewPicker';dialog.hidden=picker.hidden=true;dialog.setAttribute('role','dialog');dialog.setAttribute('aria-label','Annotation bêta');document.body.append(dialog,picker);
 let panel=null,scope=null,original=null,desired=null,picking=null,pending=null,saving=false;
 const title=make('h3','Annoter un call'),context=make('p'),note=make('p','Choisis une chandelle fermée. Seul le reçu de la base confirme la sauvegarde. Évite les informations personnelles.');dialog.append(title,context,note);
 function select(label,values,host=dialog){const l=make('label',label),s=make('select');s.setAttribute('aria-label',label);for(const [v,n] of values){const o=make('option',n);o.value=v;s.append(o)}l.append(s);host.append(l);return s}
 const indicator=select('Indicateur',[]),direction=select('Direction',[['LONG','LONG'],['SHORT','SHORT']]),rating=select('Évaluation',[['missing','Call manquant'],['excellent','Excellent'],['early','Trop tôt'],['late','Trop tard'],['wrong','Mauvais call'],['move','Déplacer le call']]);
 const times=make('p'),message=make('p');message.setAttribute('role','status');
 const button=(label,fn)=>{const b=make('button',label);b.type='button';b.onclick=fn;return b};
 const timeLabel=b=>b?new Date(b.time*1000).toLocaleString('fr-CA',{timeZone:'America/Toronto'}):'Non choisie';
 const scopeValid=()=>!!panel&&!panel.cjLoading&&!panel.cjSuspended&&panel.el.querySelector('.sym').value===scope.symbol&&panel.interval===scope.interval&&panel.loadToken===scope.loadToken;
 function update(){const a=access(),allowed=!!a&&(!scope||scope.buildSha256===a.buildSha256)&&a.indicators.includes(indicator.value);times.textContent='Original : '+timeLabel(original)+' | Souhaité : '+timeLabel(desired);
  const locked=saving||!!pending;for(const x of [indicator,direction,rating,comment])x.disabled=locked;
  originalButton.disabled=locked||rating.value==='missing';desiredButton.disabled=locked||!['early','late','move','missing'].includes(rating.value);
  save.disabled=saving||!allowed;save.textContent=pending?'Réessayer le même envoi':'Enregistrer dans la base';abandon.hidden=!pending;abandon.disabled=saving;
 }
 function choose(kind){if(!scopeValid()||!access())return message.textContent='Graphique ou accès modifié. Rouvre une annotation.';picking=kind;pickerText.textContent=kind==='original'?'Clique sur la chandelle originale ou choisis son heure.':'Clique sur la chandelle souhaitée ou choisis son heure.';pickerSelect.replaceChildren();const opt=make('option','Choisir une heure');opt.value='';pickerSelect.append(opt);
  for(const b of panel.data.slice().reverse()){try{const bar=cjReviewBar(panel,b.time),o=make('option',timeLabel(bar));o.value=String(bar.time);pickerSelect.append(o)}catch{}}
  dialog.hidden=true;picker.hidden=false;
 }
 function accept(time){try{if(!picking||!scopeValid()||!access())throw Error('Graphique ou accès modifié');const bar=cjReviewBar(panel,time);if(picking==='original')original=bar;else desired=bar;message.textContent='Chandelle choisie.'}catch(e){message.textContent=e.message}
  picking=null;picker.hidden=true;dialog.hidden=false;update();
 }
 const originalButton=button('Choisir original',()=>choose('original')),desiredButton=button('Choisir souhaité',()=>choose('desired'));dialog.append(originalButton,desiredButton,times);
 const label=make('label','Commentaire facultatif'),comment=make('textarea');comment.maxLength=500;label.append(comment);dialog.append(label);
 async function saveNow(){if(saving)return;try{
  const a=access();if(!a)throw Error('Accès bêta expiré');
  if(!pending){if(!scopeValid())throw Error('Graphique modifié, recommence');pending=cjReviewPayload({scope,access:a,indicator:indicator.value,direction:direction.value,rating:rating.value,original,desired,comment:comment.value});}
  if(pending.buildSha256!==a.buildSha256||!a.indicators.includes(pending.indicator))throw Error('Accès retiré');
  const record=pending;saving=true;update();message.textContent='Enregistrement et vérification en cours…';
  const hash=await cjReviewHash(record),r=await send(record);
  if(!r||r.stored!==true||r.id!==record.id||r.payloadSha256!==hash||!['PENDING_REVIEW','VERIFIED','REJECTED'].includes(r.status)||!Number.isFinite(Date.parse(r.receivedAt)))throw Error('Reçu invalide');
  pending=null;original=desired=null;comment.value='';message.textContent='✓ Enregistré dans la base • '+(r.duplicate?'reçu retrouvé':'reçu confirmé')+' • '+timeLabel({time:Date.parse(r.receivedAt)/1000});
 }catch(e){message.textContent='Non confirmé : '+(pending?'réessaie le même envoi; ne ferme pas cette page.':e.message);}
 finally{saving=false;update();}}
 const save=button('Enregistrer dans la base',()=>void saveNow());
 const close=button('Fermer',()=>{if(saving||pending){message.textContent='Envoi non confirmé. Réessaie avant de fermer.';return;}dialog.hidden=true;panel=null;scope=null;});
 const abandon=button('Abandonner le brouillon',()=>{if(!pending||saving)return;if(!window.confirm('Aucun reçu reçu. Le serveur a peut-être déjà enregistré ce call. Abandonner la tentative et perdre ce brouillon local ?'))return;pending=null;original=desired=null;comment.value='';message.textContent='Brouillon abandonné, aucun enregistrement confirmé.';update();});abandon.hidden=true;
 dialog.append(save,close,abandon,message);
 const pickerText=make('p'),pickerSelect=make('select');pickerSelect.setAttribute('aria-label','Heure de la chandelle');pickerSelect.onchange=()=>{if(pickerSelect.value)accept(Number(pickerSelect.value));};
 picker.append(pickerText,pickerSelect,button('Annuler',()=>{picker.hidden=true;picking=null;dialog.hidden=false;}));
 rating.onchange=()=>{original=desired=null;update();};
 function open(o){const a=access();if(!a)return;if(pending&&panel!==o){dialog.hidden=false;message.textContent='Une annotation attend son reçu.';return;}if(pending){dialog.hidden=false;update();return;}
  const symbol=o.el.querySelector('.sym').value;if(!['BTCUSDT','ETHUSDT','SOLUSDT'].includes(symbol)||!Object.hasOwn(CJ_REVIEW_STEPS,o.interval))return;
  panel=o;scope={symbol,interval:o.interval,loadToken:o.loadToken,buildSha256:a.buildSha256};original=desired=null;comment.value='';indicator.replaceChildren();for(const id of a.indicators){const op=make('option',CJ_REVIEW_LABELS[id]);op.value=id;indicator.append(op);}
  context.textContent=symbol+' · '+o.interval+' · Bêta';message.textContent='';rating.value='missing';picker.hidden=true;dialog.hidden=false;update();
 }
 for(const o of cards){const toggle=button('🎯 Annoter',()=>open(o));toggle.className='cjReviewToggle';toggle.hidden=true;o.el.querySelector('.toolbar').append(toggle);
  o.ch.subscribeClick(ev=>{if(panel===o&&picking&&typeof ev.time==='number')accept(ev.time)});
  o.cjReviewRefresh=()=>{const a=access(),symbol=o.el.querySelector('.sym').value;toggle.hidden=!a||(!pending&&(!['BTCUSDT','ETHUSDT','SOLUSDT'].includes(symbol)||!Object.hasOwn(CJ_REVIEW_STEPS,o.interval)));
   if(!a&&panel===o){picker.hidden=true;dialog.hidden=true;picking=null;}else if(panel===o&&!dialog.hidden)update();};
 }
 window.addEventListener('beforeunload',e=>{if(pending){e.preventDefault();e.returnValue='';}});
}
