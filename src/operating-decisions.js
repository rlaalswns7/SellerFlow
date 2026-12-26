import {quoteMargin} from "./quote-margin.js";
import {timed,windowIssue} from "./stock-window.js";
import {coldProfile,coldIssue} from "./cold-chain.js";
import {searchReview} from "./search-evidence.js";
import {quoteIssue,referenceComparison} from "./quote-basis.js";
import {demandWindows} from "./demand.js";
import {capacityEstimate,cashProjection,evaluateOpportunity,marginPolicy,orderEconomics} from "./commerce.js";
import {adReview,overdueDispatches,recurringClaims} from "./commerce-observations.js";

const koreaDate = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const integer = value => (typeof value==="string" && value.trim() || typeof value==="number") && Number.isSafeInteger(Number(value)) && Number(value)>=0 ? Number(value) : null;
const rate = value => value!==null && value!==undefined && String(value).trim() && Number.isFinite(Number(value)) && Number(value)>=0 && Number(value)<100 ? Number(value) : null;
const keyFor = id => `product-${id}`;

function allocation(product,supplier,settings,batches,today,ownReservation){
  const committed=batches.filter(row=>row.serverCreated && row.costDate===today && row.status!=="취소" &&
    row.suppliers?.includes(supplier.name));
  const held=Object.entries(settings.serverCostReservations ?? {}).filter(([id,row])=>id!==ownReservation && row?.date===today);
  if(committed.some(row=>row.supplyProductId==null) || held.some(([,row])=>row.supplyProductId==null)){
    return {error:"오늘 이전 발주·전송 대기 수량 확인 필요"};
  }
  if([...committed,...held.map(([,row])=>row)].some(row=>!integer(row.supplyQty)))
    return {error:"기존 발주 재고 차감 수량 확인 필요"};
  const used=committed.filter(row=>String(row.supplyProductId)===String(product.id))
    .reduce((sum,row)=>sum+(integer(row.supplyQty) ?? 0),0);
  const reserved=held.filter(([,row])=>String(row.supplyProductId)===String(product.id) && row.supplier===supplier.name)
    .reduce((sum,[,row])=>sum+(integer(row.supplyQty) ?? 0),0);
  return {used,reserved};
}

export function supplyCandidates(product,suppliers,settings,now=new Date(),batches=[]) {
  const today=koreaDate.format(now);
  const policy=marginPolicy(product,settings);
  const quotes=settings.supplyObservations?.[keyFor(product.id)];
  if(!Array.isArray(quotes) || !policy || rate(product.feeRate)===null)return [];
  const current=quotes.filter(q=>q?.date===today && q.supplierId!=null);
  return current.flatMap(quote=>{
    if(current.filter(q=>String(q.supplierId)===String(quote.supplierId)).length!==1)return [];
    const supplier=suppliers.find(row=>row.active && String(row.id)===String(quote.supplierId));
    const stock=integer(quote.stock),days=integer(quote.shipDays),loss=integer(quote.expectedLoss);
    const cost=integer(quote.cost),shipping=integer(quote.shipping);
    if(quoteIssue(product,quote) || coldIssue(product,settings,quote,now) || windowIssue(quote,now) || !supplier || quote.date!==today || stock===null || stock===0 || days===null || loss===null || !cost || shipping===null)return [];
    if(!supplier.name || suppliers.filter(r=>r.active && (String(r.id)===String(supplier.id) || r.name===supplier.name)).length!==1)return [];
    const {error,used,reserved}=allocation(product,supplier,settings,batches,today);
    if(error || used+reserved>=stock)return [];
    const economics=orderEconomics({price:product.price,quantity:1,cost,shipping,
      feeRate:rate(product.feeRate),riskReserve:policy.reserve+loss});
    if(!economics)return [];
    const comparison=referenceComparison(product,quote,settings.wholesaleReferences?.[keyFor(product.id)]);
    const serverFloor=integer(settings.serverMinContribution ?? 0);
    const margin=serverFloor===null ? null : quoteMargin({price:Number(product.price),cost,shipping,
      shippingIncluded:quote.shippingIncluded,feeRate:rate(product.feeRate),reserve:policy.reserve+loss,
      minimum:Math.max(1,policy.minimum,serverFloor)});
    return [{margin,...(comparison?{comparison}:{}),supplier,quoteDate:quote.date,stock:stock-used-reserved,allocated:used+reserved,days,cost,shipping,contribution:economics.contribution}];
  }).sort((a,b)=>b.contribution-a.contribution || a.days-b.days || b.stock-a.stock);
}

export function operationsReview({products,suppliers,orders,invoices,purchaseBatches,returnCases,settings},now=new Date()) {
  const cash=cashProjection(settings.cashScenario ?? {});
  const windows=demandWindows(products,orders,returnCases,now);
  const reviewed=products.filter(product=>product.active!==false).map(product=>{
    const id=keyFor(product.id);
    const policy=marginPolicy(product,settings);
    const fee=rate(product.feeRate);
    const economics=policy && fee!==null && !product.stockout ? orderEconomics({
      price:product.price,quantity:1,cost:product.cost,shipping:product.shippingCost ?? 0,feeRate:fee,riskReserve:policy.reserve,
    }) : null;
    const minimum=policy ? Math.max(1,policy.minimum,integer(settings.serverMinContribution) ?? 0) : null;
    const demand=windows.get(product);
    const units=demand.current;
    const quotes=supplyCandidates(product,suppliers,settings,now,purchaseBatches);
    const primary=quotes.find(row=>row.supplier.name===product.supplier &&
      row.cost===integer(product.cost) && row.shipping===integer(product.shippingCost ?? 0));
    const capacity=cash && primary && economics && units>0 ? capacityEstimate({
      cash:cash.available,landedCost:economics.purchaseCost,stock:primary.stock,dailyDemand:units/7,
    }) : null;
    const observation=settings.marketObservations?.[id];
    const {trend,reason:searchIssue}=searchReview(observation,product,now);
    const opportunity=evaluateOpportunity(product,settings.opportunityEvidence?.[id] ?? {},policy?.reserve ?? NaN);
    const actual=settledResult(settings.productSettlements?.[id]);
    const recentActual=actual && actual.end<=koreaDate.format(now) &&
      actual.end>=koreaDate.format(new Date(now.getTime()-30*86400000));
    const belowFloor=(primary && primary.contribution<minimum) || (economics && economics.contribution<minimum) || (recentActual && actual.net<0);
    const report=settings.growthObservations?.[id];
    const ad=adReview(report,product,policy,settings.serverMinContribution);
    const action=product.stockout ? "품절 검토" : belowFloor ? "중단 검토" : !economics || !primary || !trend || trend.demand===null || !trend?.competition || !capacity || opportunity.score===null
      ? "근거 보충" : capacity.surgeShortfall>0 ? "판매량 유지" :
        !demand.claims && trend.demand>0 && opportunity.score>=70 && ad?.meetsFloor ? "소량 확대 검토" : "판매량 유지";
    const backup=backupReview(product,quotes,settings,cash,units,minimum);
    return {product,demand,ad,quotes,backup,economics,minimum,units,trend,searchIssue,capacity,opportunity,action,actual};
  });
  return {reviewed,cash,late:overdueDispatches(orders,invoices,purchaseBatches,now),claims:recurringClaims(returnCases,now)};
}

export function supplyGate(product,supplier,settings,batches,qty,now=new Date(),planned=0,ownReservation="") {
  const key=keyFor(product?.id);
  const rows=settings.supplyObservations?.[key];
  const priorCold=Array.isArray(rows) && rows.some(q=>String(q?.supplierId)===String(supplier?.id) && (q?.coldMode!=null || q?.coldBasis!=null));
  if(!settings.supplyGuard?.[key] && !coldProfile(product,settings).mode && !priorCold && !(Array.isArray(rows) && rows.some(q=>timed(q) && String(q.supplierId)===String(supplier?.id))))return [];
  const today=koreaDate.format(now);
  const quotes=settings.supplyObservations?.[key];
  const matches=Array.isArray(quotes)?quotes.filter(row=>row && row.date===today && String(row.supplierId)===String(supplier?.id)):[];
  if(matches.length>1)return ["동일 농장 당일 견적 중복"];
  const quote=matches[0];
  if(!quote || quote.date!==today || integer(quote.stock)===null)return ["오늘 확인된 농장 재고 필요"];
  const issue=quoteIssue(product,quote) || coldIssue(product,settings,quote,now) || windowIssue(quote,now);
  if(issue)return [issue];
  if(integer(quote.cost)!==Number(product.cost) || integer(quote.shipping)!==Number(product.shippingCost ?? 0))return ["농장 견적과 발주 원가 불일치"];
  const {error,used,reserved}=allocation(product,supplier,settings,batches,today,ownReservation);
  if(error)return [error];
  if(qty+used+reserved+planned>Number(quote.stock))return ["확인된 농장 재고 초과"];
  return [];
}

export function settledResult(input) {
  const start=String(input?.start ?? "");
  const end=String(input?.end ?? "");
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
  const received=integer(input?.received);
  const costs=integer(input?.costs);
  const units=integer(input?.units);
  if(!validDate(start) || !validDate(end) || start>end || received===null || costs===null || !units)return null;
  return {start,end,net:received-costs,perUnit:Math.round((received-costs)/units)};
}

export function unattendedReadiness(status,settings,now=new Date()) {
  if(!status || status.unavailable)return "서버 작업 상태를 확인할 수 없어요";
  if(status.paused || !status.enabled || !status.liveEnabled || settings.apiOutage)return "실행 조건 또는 일시 정지 상태를 확인하세요";
  const syncedAt=Date.parse(status.lastSyncAt);
  if(!Number.isFinite(syncedAt))return "실제 주문 동기화 기록이 없어요";
  if(syncedAt>now.getTime() || now.getTime()-syncedAt>86400000)return "최근 24시간 주문 동기화 상태를 확인하세요";
  if((status.jobs ?? []).some(job=>["needs_review","failed"].includes(job.status)) || status.summary?.blockedCount>0){
    return "실패·보류된 작업에 확인이 필요해요";
  }
  return "자동 처리 활성 · 최근 작업 목록에 확인 건 없음";
}

// One replacement at a time. Independent quotes may share inventory and cash.
export function backupReview(product,quotes,settings,cash,units,minimum) {
  if(!product.supplier || !Number.isSafeInteger(units) || units<=0 || !Number.isSafeInteger(minimum))return null;
  const target=Math.ceil(units*2/7);
  const observations=settings.supplyObservations?.[keyFor(product.id)];
  const candidates=quotes.flatMap(row=>{
    const farm=row.supplier;
    if(farm.name===product.supplier || row.days!==0 || row.contribution<minimum || farm.active!==true)return [];
    const evidence=observations?.find(q=>q?.date===row.quoteDate && String(q.supplierId)===String(farm.id));
    if(evidence?.source!=="supplier" || !timed(evidence))return [];
    const estimate=cash && capacityEstimate({cash:cash.available,landedCost:row.cost+row.shipping,
      stock:row.stock,dailyDemand:units/7});
    return [{name:farm.name,stock:row.stock,capacity:estimate?.capacity??null,
      shortfall:estimate?.surgeShortfall??null,contribution:row.contribution}];
  }).sort((a,b)=>(b.capacity??b.stock)-(a.capacity??a.stock)||b.contribution-a.contribution);
  return {target,count:candidates.length,best:candidates[0]??null};
}
