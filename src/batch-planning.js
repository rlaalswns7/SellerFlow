import {reduceStock,windowIssue,timed} from "./stock-window.js";
import {quoteIssue,needsPack} from "./quote-basis.js";
import {supplyCandidates} from "./operating-decisions.js";
import {channels} from "./channel-support.js";
import {catalogReadiness,detailHtml} from "./catalog-studio.js";

function unique(list,predicate){
  const matches=list.filter(predicate);
  return matches.length===1?matches[0]:null;
}
export function allocationTemplate(products,suppliers,settings,today){
  const rows=[];
  for(const p of products){
    if(p.active===false)continue;
    const key="product-"+p.id;
    const quotes=settings.supplyObservations?.[key];
    if(!Array.isArray(quotes))continue;
    for(const q of quotes){
      if(q?.date!==today||!timed(q)||q.source!=="supplier"||q.productKey!==key||quoteIssue(p,q))continue;
      const farm=unique(suppliers,s=>s.active&&String(s.id)===String(q.supplierId));
      if(farm)rows.push({kind:"dailyAllocation",productKey:key,supplierId:String(farm.id),
        product:p.name,option:p.option,supplier:farm.name,date:today,at:"",total:null});
    }
  }
  return rows;
}
// Prepare a complete replacement only after every input is validated.
// The caller compares the original snapshot again before committing.
export function allocationBatch(rows,products,suppliers,settings,now){
  if(!Array.isArray(rows)||rows.length<1||rows.length>500)throw Error("1~500행의 JSON 배열이 필요해요.");
  const before=settings.supplyObservations;
  const next={...before},changes=[],seen=new Set();
  for(const [i,r] of rows.entries()){
    const fail=msg=>{throw Error((i+1)+"행 · "+msg);};
    if(!r||typeof r.productKey!=="string"||typeof r.supplierId!=="string")fail("식별자 확인");
    const pair=JSON.stringify([r.productKey,r.supplierId]);
    if(seen.has(pair))fail("같은 상품과 공급처가 중복돼요.");
    seen.add(pair);
    const p=unique(products,p=>"product-"+p.id===r.productKey);
    const s=unique(suppliers,s=>String(s.id)===r.supplierId);
    if(!p||p.active===false||!s?.active||p.name!==r.product||p.option!==r.option||s.name!==r.supplier)fail("상품·옵션·공급처 확인");
    const list=next[r.productKey];
    if(!Array.isArray(list))fail("견적 없음");
    const q=unique(list,q=>q&&String(q.supplierId)===r.supplierId);
    if(!q||quoteIssue(p,q))fail("견적 중복 또는 규격 불일치");
    let result;
    try{result=reduceStock(q,r,now);}catch{fail("당일 배정량 감소 또는 갱신 시각 확인");}
    next[r.productKey]=list.map(row=>row===q?result:row);
    changes.push({label:[p.name,p.option,s.name].join(" · "),from:Number(q.stock),to:result.stock,at:r.at});
  }
  return {before,next,changes};
}
export function channelPlan(p,products,suppliers,settings,batches,targets,now){
  const key="product-"+p.id;
  const facts=settings.catalogFacts?.[key]??{};
  const issues=catalogReadiness(p,facts);
  if(!unique(products,x=>String(x.id)===String(p.id)))issues.push("상품 ID 중복");
  if(p.active===false||p.stockout)issues.push("판매 중단 또는 품절");
  if(!String(p.option??"").trim())issues.push("옵션 누락");
  if(p.origin && p.origin!==facts.origin)issues.push("원산지 불일치");
  const farm=unique(suppliers,s=>s.active&&s.name===p.supplier);
  const quotes=settings.supplyObservations?.[key];
  const q=farm&&Array.isArray(quotes)&&unique(quotes,row=>row&&String(row.supplierId)===String(farm.id));
  let available=0;
  if(!q||!timed(q)||q.productKey!==key||q.source!=="supplier"||(needsPack(p)&&!q.supplierPack))
    issues.push("연결 공급처의 당일 견적·포장 확인");
  else{
    const candidate=supplyCandidates(p,suppliers,settings,now,batches).find(x=>x.supplier===farm);
    if(!candidate)issues.push(windowIssue(q,now)||quoteIssue(p,q)||"가용 재고·배송 조건·수수료 확인");
    else if(candidate.cost!==Number(p.cost)||candidate.shipping!==Number(p.shippingCost??0))
      issues.push("공급처 견적과 상품 원가·운임 불일치");
    else if(!candidate.margin||candidate.margin.discount===null)issues.push("최소 이익 확인");
    else available=candidate.stock;
  }
  let total=0;
  const rows=[];
  for(const c of channels){
    const raw=targets[c.id];
    if(raw==null||raw==="")continue;
    if(!["string","number"].includes(typeof raw)||!/^\d{1,8}$/.test(String(raw))){issues.push(c.name+" 수량 확인");continue;}
    total+=Number(raw);
    rows.push({channel:c.id,name:c.name,planned:Number(raw),status:c.status});
  }
  if(!rows.length)issues.push("검토할 마켓의 수량 입력");
  if(total>available)issues.push("가용 수량 "+(total-available)+"개 초과");
  const draft=issues.length?null:{kind:"sellerflow-review-only",createdAt:now.toISOString(),
    product:{name:p.name,option:p.option,price:Number(p.price),origin:facts.origin,weight:facts.weight,
      detail:detailHtml(p,facts)},rows};
  return {issues,total,available,rows,draft};
}

import {skuBasis} from "./quote-basis.js";
import {coldProfile,coldIssue} from "./cold-chain.js";

export function offerTemplate(product,suppliers,settings,today){
  const cold=coldProfile(product,settings);
  return suppliers.filter(s=>s.active).map(s=>({
    productKey:"product-"+product.id,basis:skuBasis(product),source:"supplier",supplierId:String(s.id),
    supplierName:s.name,date:today,supplierPack:"",cost:null,shippingIncluded:null,shipping:null,
    expectedLoss:null,stock:null,shipDays:null,confirmedAt:"",validUntil:"",cutoff:"",
    ...(cold.mode?{coldMode:"",packConfirmed:null,transitHours:null,keepHours:null,arrivalBy:""}:{})
  }));
}
export function offerReview(rows,p,suppliers,settings,batches,now){
  if(!Array.isArray(rows)||!rows.length||rows.length>500)throw Error("견적 1~500행이 필요해요.");
  const key="product-"+p.id;
  const cold=coldProfile(p,settings);
  const rejected=[],accepted=[];
  for(const [i,r] of rows.entries()){
    const hold=reason=>rejected.push({row:i+1,reason});
    const farm=unique(suppliers,s=>s.active&&String(s.id)===r?.supplierId);
    if(!farm||farm.name!==r.supplierName||r.productKey!==key||r.source!=="supplier"){
      hold("상품·공급처·출처 확인");continue;
    }
    if(!unique(rows,x=>x?.supplierId===r.supplierId)){hold("중복 공급처");continue;}
    if(!["cost","shipping","expectedLoss","stock","shipDays"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)||!r.cost||
       typeof r.shippingIncluded!=="boolean"||!timed(r)||(needsPack(p)&&!r.supplierPack)){
      hold("금액·재고·포장·시각 확인");continue;
    }
    const q=cold.mode?{...r,coldBasis:cold.basis}:r;
    const issue=quoteIssue(p,q)||windowIssue(q,now)||coldIssue(p,settings,q,now);
    if(issue){hold(issue);continue;}
    const saved=settings.supplyObservations?.[key];
    const prior=Array.isArray(saved)?saved.filter(x=>x?.date===r.date&&String(x.supplierId)===r.supplierId):[];
    if(prior.length>1||prior.some(x=>(x.reducedAt??x.confirmedAt)>r.confirmedAt||
      (x.reducedAt===r.confirmedAt&&Number(x.stock)<r.stock))){
      hold("기존 배정량·갱신 시각 확인");continue;
    }
    const [candidate]=supplyCandidates(p,suppliers,{...settings,supplyObservations:{[key]:[q]}},now,batches);
    if(!candidate||candidate.margin?.discount==null){hold("가용 재고 또는 최소 이익 확인");continue;}
    accepted.push({row:i+1,name:farm.name,contribution:candidate.contribution,stock:candidate.stock,days:candidate.days});
  }
  accepted.sort((a,b)=>b.contribution-a.contribution||a.days-b.days);
  return {accepted,rejected};
}
