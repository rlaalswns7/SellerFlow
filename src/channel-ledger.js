// Replay a complete, synthetic snapshot. No adapters, runtime writes or permissions.
import {channels} from "./channel-support.js";
import {inspectEvidence} from "./supplier-evidence.js";
import {allocationBatch,offerReview,channelPlan} from "./batch-planning.js";
import {supplierEconomics} from "./commerce.js";
import {skuBasis} from "./quote-basis.js";

const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999;
const id=s=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,60}$/.test(s);
const signature=p=>JSON.stringify([Object.values(skuBasis(p)),p.supplier,p.price,p.cost,p.shippingCost,p.feeRate]);
const requireValue=(ok,msg)=>{if(!ok)throw Error(msg);};
export function ledgerTemplate(products,now){
 return {kind:"virtual-ledger-v1",date:day.format(now),complete:false,pools:[],allocations:[],offers:[],evidence:[],
  items:products.filter(p=>p.active!==false).map(p=>({sku:String(p.id),signature:signature(p),pool:"",units:1,
    stock:Object.fromEntries(channels.map(c=>[c.id,null]))})),events:[]};
}
export function reconcile(data,{products,suppliers,settings,purchaseBatches=[]},now){
 requireValue(data?.kind==="virtual-ledger-v1"&&data.date===day.format(now)&&data.complete===true,"당일 가상 자료와 전체 수집 여부를 확인하세요.");
 requireValue(Array.isArray(data.pools)&&data.pools.length<=500&&Array.isArray(data.items)&&data.items.length&&data.items.length<=500&&
   Array.isArray(data.events)&&data.events.length<=5000,"상품 1~500개와 변경 내역 5천 건 이내로 구성하세요.");
 const {allocations=[],offers=[],evidence=[]}=data;
 requireValue([allocations,offers,evidence].every(x=>Array.isArray(x)&&x.length<=500),"배정량·견적·공급 근거는 각각 500행까지 검토해요.");
 if(allocations.length){
  const {next}=allocationBatch(allocations,products,suppliers,settings,now);
  settings={...settings,supplyObservations:next};
 }
 const pools=new Map(),items=new Map(),orders=new Map(),seen=new Map(),invoices=new Set(),issues=new Set();
 for(const r of data.pools){
  requireValue(id(r?.id)&&!pools.has(r.id)&&count(r.available),"공유 재고 코드·잔량 확인");
  pools.set(r.id,{...r,used:0,listed:0});
 }
 for(const r of data.items){
  const matches=products.filter(p=>String(p.id)===r?.sku),p=matches[0];
  requireValue(matches.length===1&&p.active!==false&&!items.has(r.sku)&&r.signature===signature(p),"상품 중복 또는 상품·단가 변경");
  requireValue(pools.has(r.pool)&&count(r.units)&&r.units>0,"공유 재고와 한 상품당 차감 단위 확인");
  requireValue(r.stock&&Object.keys(r.stock).length===channels.length&&channels.every(c=>count(r.stock[c.id])),"여섯 채널 잔량 필요 · 미판매는 0으로 입력");
  const plan=channelPlan(p,products,suppliers,settings,purchaseBatches,{naver:0},now);
  if(!plan.draft)issues.add(p.name+" · "+plan.issues.join(" / "));
  items.set(r.sku,{p,pool:pools.get(r.pool),units:r.units,stock:{...r.stock},available:plan.draft?plan.available:0,used:0});
 }
 requireValue(products.filter(p=>p.active!==false).length===items.size,"활성 상품 누락 · 공유 재고 재확인");
 requireValue([...offers,...evidence].every(r=>typeof r?.productKey==="string"&&r.productKey.startsWith("product-")&&items.has(r.productKey.slice(8))),"견적 또는 근거 상품 누락");
 let duplicates=0;
 for(const [i,e] of data.events.entries()){
  const check=(ok,msg)=>requireValue(ok,(i+1)+"행 · "+msg);
  check(e&&id(e.event)&&id(e.line)&&channels.some(c=>c.id===e.channel)&&items.has(e.sku),"이벤트·주문행·채널·상품 확인");
  const eventKey=e.channel+"/"+e.event,key=e.channel+"/"+e.line;
  const value=JSON.stringify(Object.entries(e).sort(([a],[b])=>a.localeCompare(b)));
  if(seen.has(eventKey)){check(seen.get(eventKey)===value,"이벤트 충돌");duplicates++;continue;}
  seen.set(eventKey,value);
  const item=items.get(e.sku),order=orders.get(key);
  check(e.version===(order?.version??0)+1&&(!order||order.sku===e.sku),"상품 불일치 또는 변경 순서 누락");
  if(e.type==="paid"){
   check(!order&&count(e.qty)&&e.qty>0,"주문 중복 또는 수량 오류");
   const econ=supplierEconomics(item.p,settings,item.p.price,e.qty,item.p.feeRate);
   check(econ&&Number.isSafeInteger(econ.contribution+econ.purchaseCost+econ.reserve),"원가·운임·수수료 확인");
   const expected=econ.contribution+econ.purchaseCost+econ.reserve;
   orders.set(key,{key,sku:e.sku,version:1,state:"paid",qty:e.qty,expected,task:"발주 전 재고·마감 확인"});
   item.stock[e.channel]-=e.qty;
   if(item.stock[e.channel]<0)issues.add(key+" · 채널 재고 초과");
   item.used+=e.qty;
   continue;
  }
  check(order,"신규 주문 누락");
  order.version=e.version;
  const prev=order.state;
  if(e.type==="cancelled"&&prev==="paid"){
   item.used-=order.qty;
   order.task="취소 확인 · 채널 재고 자동 복원 안 함";
  }else if(e.type==="shipped"&&prev==="paid"){
   check(id(e.tracking)&&!invoices.has(e.tracking),"송장 중복 또는 누락");
   invoices.add(e.tracking);order.task="배송 결과 확인";
  }else if(e.type==="claim"&&["paid","shipped","settled"].includes(prev)){
   order.task="클레임 증빙과 공급처 보상 확인 · 재고 복원 보류";
   issues.add(key+" · "+order.task);
  }else if(e.type==="settled"&&prev==="shipped"){
   check(Number.isSafeInteger(e.net)&&e.net>=0,"정산액 확인");
   order.delta=e.net-order.expected;
   order.task=order.delta?"예상 입금액 대비 "+order.delta+"원 · 공제 내역 확인":"예상 입금액 일치";
   if(order.delta)issues.add(key+" · "+order.task);
  }else check(false,"상태 전이 확인 · 임의 환불·재발주 금지");
  order.state=e.type;
 }
 const balances=[];
 for(const [sku,item] of items){
  const listed=Object.values(item.stock).reduce((n,x)=>n+Math.max(0,x),0);
  const free=item.available-item.used-listed;
  if(free<0)issues.add(item.p.name+" · 공급량 "+(-free)+"개 초과");
  const pool=item.pool;
  pool.used+=item.used*item.units;pool.listed+=listed*item.units;
  requireValue(Number.isSafeInteger(pool.used+pool.listed),"공유 수량 범위 초과");
  balances.push({sku,pool:pool.id,units:item.units,name:item.p.name,listed,used:item.used,free,stock:item.stock});
 }
 for(const pool of pools.values()){
  pool.free=pool.available-pool.used-pool.listed;
  if(pool.free<0)issues.add(pool.id+" · 공유 재고 "+(-pool.free)+"단위 초과");
 }
 const alternatives=[];
 for(const b of balances){
  const p=items.get(b.sku).p;
  const rows=offers.filter(r=>r.productKey==="product-"+b.sku);
  if(!rows.length)continue;
  const {accepted,rejected}=offerReview(rows,p,suppliers,settings,purchaseBatches,now);
  const required=Math.max(1,b.used+b.listed);
  const choices=[];
  for(const a of accepted){
   const q=rows[a.row-1],farm=suppliers.find(s=>String(s.id)===q.supplierId);
   const {label:proof,ok}=inspectEvidence(evidence,p,farm,data.date);
   let reason="";
   if(a.name===p.supplier)reason="기존 공급처";
   else if(a.stock<required)reason="전체 수량 부족";
   else if(!ok)reason=proof;
   if(reason)rejected.push({row:a.row,reason});
   else choices.push({...a,proof});
  }
  alternatives.push({sku:b.sku,name:b.name,required,choices,rejected});
 }
 const report={alternatives,kind:"virtual-review-only",duplicates,issues:[...issues],balances,orders:[...orders.values()],
  pools:Array.from(pools.values(),({id,free})=>({id,free}))};
 return {...report,reductions:reductionPlan(report)};
}

// Proportional reductions only. Leave rounding remainder unassigned.
export function reductionPlan(report){
 const scale=new Map(report.pools.map(p=>[p.id,{free:p.free,total:0}]));
 for(const b of report.balances)scale.get(b.pool).total+=b.listed*b.units;
 return report.balances.map(b=>{
  const pool=scale.get(b.pool);
  const ceiling=Math.max(0,b.listed+b.free);
  const shared=Math.max(0,pool.total+pool.free);
  const rows=channels.map(({id,name})=>{
   const current=Math.max(0,b.stock[id]);
   const cap=(max,total)=>!total||max>=total?current:Number(BigInt(current)*BigInt(max)/BigInt(total));
   const target=Math.min(cap(ceiling,b.listed),cap(shared,pool.total));
   return {id,name,current,target,reduce:current-target};
  });
  return {sku:b.sku,name:b.name,rows};
 });
}
