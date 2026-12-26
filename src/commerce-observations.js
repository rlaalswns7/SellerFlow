import { orderEconomics } from "./commerce.js";

const numeric = value => ["string","number"].includes(typeof value) && String(value).trim() !== "" ? Number(value) : NaN;
const dateInKorea = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});

export function marketComparison(input, price) {
  const [previous,current,low,high,sale]=[input.previous,input.current,input.low,input.high,price].map(numeric);
  const demand = Number.isFinite(previous) && previous > 0 && Number.isFinite(current) && current >= 0
    ? Math.round((current-previous)/previous*1000)/10 : null;
  const competition = [low,high,sale].every(n=>Number.isSafeInteger(n) && n>0) && high>=low
    ? sale<low ? "경쟁가 하단보다 낮음" : sale>high ? "경쟁가 상단보다 높음" : "입력한 경쟁가 범위 안" : null;
  return { demand,competition };
}

export function adContribution(input,product,baseReserve) {
  const [spend,orders,revenue]=[input.spend,input.orders,input.revenue].map(numeric);
  if (![spend,orders,revenue].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      (orders===0 && revenue>0) || (orders>0 && revenue===0)) return null;
  const economics=orders>0 && orderEconomics({price:revenue/orders,quantity:1,cost:product?.cost,
    shipping:product?.shippingCost ?? 0,feeRate:product?.feeRate ?? 10,riskReserve:baseReserve});
  if(orders>0 && !economics)return null;
  const result=(economics ? economics.contribution*orders : 0)-spend;
  return Number.isSafeInteger(result) ? {result,roas:spend>0 ? revenue/spend*100 : null} : null;
}

export function overdueDispatches(orders,invoices,batches,now=new Date()) {
  const today=dateInKorea.format(now);
  const invoicesById=new Map(invoices.map(row=>[row.id,row]));
  const batchesById=new Map(batches.map(row=>[row.id,row]));
  return orders.flatMap(order=>{
    const batch=batchesById.get(order.purchaseBatchId);
    const reply=batch?.deliveries?.[order.supplier]?.supplyConfirmation;
    const invoice=invoicesById.get(order.id);
    if(batch?.status!=="발주완료" || order.cancelHold || /취소|환불/.test(order.channelStatus || "") ||
       invoice?.status==="등록완료" || !reply?.shipDate || reply.shipDate>=today) return [];
    return [{id:order.id,product:order.product,supplier:order.supplier,shipDate:reply.shipDate,
      issue:invoice?.invoice && invoice?.carrier ? "쿠팡 등록 확인" : "송장 미수신"}];
  }).sort((a,b)=>a.shipDate.localeCompare(b.shipDate));
}

export function recurringClaims(returnCases, now=new Date()) {
  const end=now.getTime(),begin=end-30*86400000;
  const groups=new Map(),seen=new Set();
  for(const item of returnCases){
    const at=Date.parse(item.createdAt);
    if(item.source!=="coupang" || !Number.isFinite(at) || at<begin || at>end ||
        !item.product || !item.reason) continue;
    const id=item.receiptId || item.id;
    if(id && seen.has(id)) continue;
    if(id)seen.add(id);
    const key=JSON.stringify([item.product,item.supplier || "",item.reason]);
    const group=groups.get(key) ?? {key,product:item.product,supplier:item.supplier,reason:item.reason,count:0};
    group.count+=1;groups.set(key,group);
  }
  return [...groups.values()].filter(row=>row.count>=2).sort((a,b)=>b.count-a.count);
}

// Retrospective ceiling for this report only. This cannot authorize spending.
export function adReview(record,product,policy,serverMinimum=0){
  if(!policy || typeof record?.period!=="string" || !record.period.trim())return null;
  const floor=numeric(serverMinimum);
  if(!Number.isSafeInteger(floor)||floor<0)return null;
  const orders=numeric(record.orders),spend=numeric(record.spend);
  if(orders>0 && ![product?.feeRate,product?.shippingCost].every(v=>Number.isFinite(numeric(v))))return null;
  const ad=adContribution(record,product,policy.reserve-policy.advertising);
  if(!ad || !spend)return null;
  const required=Math.max(1,policy.minimum,floor)*orders;
  const gross=ad.result+spend;
  if(!Number.isSafeInteger(required)||!Number.isSafeInteger(gross))return null;
  const ceiling=gross-required;
  if(!Number.isSafeInteger(ceiling))return null;
  return {...ad,ceiling:Math.max(0,ceiling),meetsFloor:orders>0 && spend<=ceiling,
    targetRoas:ceiling>0?Math.ceil(numeric(record.revenue)/ceiling*100):null};
}
