import {packageIssues} from "./package-check.js";
import {growthPlan} from "./growth-plan.js";
const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});

export function pilotHealth(settings,status,now=new Date()){
  if(!settings.serverAutomationEnabled || settings.systemMode!=="실운영")return "";
  if(status?.liveEnabled===false || status?.paused)return "서버 자동 실행 정지";
  const at=Date.parse(status?.summary?.lastWorkerAt || settings.serverAutomationSummary?.lastWorkerAt);
  const age=now-at;
  return !Number.isFinite(age)?"예약 점검 이력 없음":age< -60000?"예약 점검 시각 오류":
    age>1200000?"예약 점검 20분 이상 지연":"";
}

// Store a bounded daily observation, never an authorization or executable model output.
export function observe(state,now){
  const date=day.format(now), previous=day.format(new Date(+now-7*86400000));
  const history=(Array.isArray(state.settings.pilotHistory)?state.settings.pilotHistory:[])
    .filter(row=>row?.date<date && Array.isArray(row.items)).slice(0,13);
  const plan=growthPlan(state,now);
  const items=plan.slice(0,30).map(({id,current,rank,claims})=>({id,current,rank,claims}));
  const prior=history.find(row=>row.date===previous)?.items??[];
  const compared=[];
  for(const old of prior){
    const matches=plan.filter(row=>row.id===old.id);
    if(old.id==null || matches.length!==1 || !Number.isSafeInteger(old.current))continue;
    const row=matches[0];
    compared.push({units:row.current-old.current,unresolved:old.rank<5 && row.rank<5});
  }
  const first=plan[0];
  return {history:[{date,items},...history],summary:{date,tracked:plan.length,
    lead:first?{name:first.name,step:first.step,current:first.current,previous:first.previous,
      backup:first.backup,rank:first.rank}:null,
    outcome:{matched:compared.length,unitDelta:compared.reduce((sum,r)=>sum+r.units,0),
      stillAtRisk:compared.filter(r=>r.unresolved).length}}};
}

export function catalogEvidence(product,settings){
  if(!product?.name || product.stockout || product.active===false)return null;
  const source=settings.catalogFacts?.["product-"+product.id];
  const facts=Object.fromEntries(["origin","weight","storage","shipping"].map(k=>
    [k,typeof source?.[k]==="string"?source[k].trim().slice(0,240):""]));
  if(!facts.origin || !facts.weight || packageIssues(product,facts).length || source.description?.trim())return null;
  return {name:product.name,option:product.option??"",facts};
}
export function validCopy(record,product,settings,now=new Date()){
  const input=catalogEvidence(product,settings);
  return !!input && settings.scheduledResearchEnabled===true && settings.scheduledCopyEnabled===true &&
    record?.date===day.format(now) && product.id===record.productId && typeof record.copy==="string" && !!record.copy.trim() &&
    !packageIssues(product,{...input.facts,description:record.copy}).length &&
    input.name===record.basis?.name && input.option===record.basis.option &&
    Object.keys(input.facts).every(key=>input.facts[key]===record.basis.facts?.[key]);
}
