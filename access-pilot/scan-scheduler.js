/* Scanner scheduling only. The server remains authoritative for access and quotas.
 * Results are scoped to this iframe and timeframe; never written to persistent storage. */
function createScanScheduler({now=()=>Date.now(),freshMs=60000,minGapMs=1000}={}){
 const results=new Map();
 let resetAt=0,requests=10,symbols=40,nextAt=0,blockedUntil=0;
 function roll(){
  if(resetAt&&now()>=resetAt){resetAt=0;requests=10;symbols=40;}
 }
 return {
  get(tf){return results.get(tf);},
  fresh(tf){const entry=results.get(tf);return !!entry&&now()-entry.at<freshMs;},
  save(tf,rows){const entry={rows:[...rows],at:now()};results.set(tf,entry);return entry;},
  clearResults(){results.clear();},
  waitMs(count){
   roll();
   const quota=requests<1||symbols<count?resetAt:0;
   return Math.max(0,quota-now(),nextAt-now(),blockedUntil-now());
  },
  sent(count){
   roll();
   if(!resetAt)resetAt=now()+60000+300;
   requests=Math.max(0,requests-1);symbols=Math.max(0,symbols-count);
   nextAt=now()+minGapMs;
  },
  accept(budget){
   if(!budget||!Number.isInteger(budget.remainingRequests)||budget.remainingRequests<0||budget.remainingRequests>10||
      !Number.isInteger(budget.remainingSymbols)||budget.remainingSymbols<0||budget.remainingSymbols>40||
      !Number.isFinite(budget.resetAfterMs)||budget.resetAfterMs<0||budget.resetAfterMs>60000)return;
   requests=budget.remainingRequests;symbols=budget.remainingSymbols;
   resetAt=now()+budget.resetAfterMs+300;
  },
  block(seconds){
   blockedUntil=Math.max(blockedUntil,now()+Math.max(1,Math.min(65,Number(seconds)||60))*1000+300);
  }
 };
}
const cjScanScheduler=createScanScheduler();
if(typeof module==='object'&&module.exports)module.exports={createScanScheduler};
