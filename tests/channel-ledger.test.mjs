import {test} from "node:test";
import assert from "node:assert/strict";
import {ledgerTemplate,reconcile} from "../src/channel-ledger.js";
import {skuBasis} from "../src/quote-basis.js";
import {channels} from "../src/channel-support.js";
const now=new Date("2026-12-20T01:00Z");
const products=[1,2].map(id=>({id,name:"가상 배"+id,option:id+"kg",supplier:"가상 농장",price:15000,cost:5000,shippingCost:0,feeRate:10,active:true}));
const suppliers=[{id:1,name:"가상 농장",active:true}];
const settings={catalogFacts:{},supplyObservations:{}};
for(const p of products){
 const key="product-"+p.id;
 settings.catalogFacts[key]={weight:p.option,origin:"가상",shipping:"택배",storage:"실온",image:"https://example.invalid/image.jpg"};
 settings.supplyObservations[key]=[{productKey:key,supplierId:"1",source:"supplier",basis:skuBasis(p),supplierPack:p.option,
 date:"2026-12-20",confirmedAt:"09:00",validUntil:"16:00",cutoff:"14:00",stock:8,cost:5000,shipping:0,shippingIncluded:true,shipDays:1,expectedLoss:0}];
}
const make=()=>{
 const d=ledgerTemplate(products,now);d.complete=true;d.pools=[{id:"P",available:12}];
 for(const r of d.items){r.pool="P";r.units=Number(r.sku);for(const c of channels)r.stock[c.id]=0;r.stock.naver=4;}
 return d;
};
const run=(d,t=now)=>reconcile(d,{products,suppliers,settings},t);
const event=(version,type,extra={})=>({version,type,sku:"1",line:"A",channel:"naver",event:"E"+version,...extra});
const paid=event(1,"paid",{qty:2}),ship=event(2,"shipped",{tracking:"T1"}),settle=event(3,"settled",{net:27000});
test("replay once and match estimated net without mutating input",()=>{
 const d=make();d.events=[paid,paid,ship,settle];const copy=structuredClone(d);
 const r=run(d);assert.deepEqual(r.issues,[]);assert.equal(r.duplicates,1);assert.equal(r.orders[0].delta,0);
 assert.deepEqual(r,run(d));assert.deepEqual(d,copy);assert.equal(r.pools[0].free,0);
});
test("shared pool bound across packs and channels",()=>{
 const d=make();d.items[0].stock.temu=4;const r=run(d);
 assert.equal(r.pools[0].free,-4);assert.deepEqual(r.reductions.map(b=>b.rows.find(c=>c.id==="naver").target),[3,3]);
});
test("zero on expiry and never increase after cancellation",()=>{
 const d=make();d.events=[paid,event(2,"cancelled")];assert.equal(run(d).pools[0].free,2);
 assert.ok(run(d,new Date("2026-12-20T05:00Z")).reductions.every(b=>b.rows.every(r=>!r.target)));
});
test("settlement then claim holds stock and flags discrepancy",()=>{
 const d=make();d.events=[paid,ship,{...settle,net:25000},event(4,"claim")];
 const r=run(d);assert.equal(r.orders[0].delta,-2000);assert.equal(r.issues.length,2);assert.equal(r.balances[0].used,2);
});
test("channel namespace isolates matching line ids",()=>{
 const d=make();d.events=channels.map(c=>({...paid,channel:c.id}));assert.equal(run(d).orders.length,6);
});
for(const [name,change] of Object.entries({
 partial:d=>d.complete=false,stale:d=>d.date="2026-12-19",missing:d=>delete d.items[0].stock.temu,
 duplicate:d=>d.items.push(d.items[0]),changed:d=>d.items[1].signature="wrong",negative:d=>d.pools[0].available=-1,
 badUnit:d=>d.items[0].units=0,conflict:d=>d.events=[paid,{...paid,qty:1}],gap:d=>d.events=[paid,settle],
 missingOrder:d=>d.events=[ship],duplicateInvoice:d=>d.events=[paid,ship,...[paid,ship].map(r=>({...r,channel:"temu"}))],
 badState:d=>d.events=[paid,ship,event(3,"cancelled")],badSku:d=>d.events=[paid,{...ship,sku:"2"}],
 double:d=>d.events=[paid,{...paid,event:"B"}],zero:d=>d.events=[{...paid,qty:0}]
}))test("reject "+name,()=>{const d=make();change(d);assert.throws(()=>run(d));});
test("reductions respect all ceilings across 1000 virtual allocations",()=>{
 for(let i=0;i<1000;i++){
  const d=make();d.pools[0].available=i%25;
  for(const row of d.items)for(const [j,c] of channels.entries())row.stock[c.id]=(i+j*Number(row.sku))%5;
  const r=run(d);let total=0;
  for(const b of r.reductions){
   const n=b.rows.reduce((s,c)=>s+c.target,0);assert.ok(n<=8);assert.ok(b.rows.every(c=>c.target<=c.current));
   total+=Number(b.sku)*n;
  }
  assert.ok(total<=i%25);
 }
});
test("allocation drop and complete replacement evidence remain local",()=>{
 const d=make(),p=products[0],q=settings.supplyObservations["product-1"][0];
 d.allocations=[{kind:"dailyAllocation",date:d.date,at:"09:30",total:0,supplierId:"1",productKey:"product-1",supplier:p.supplier,product:p.name,option:p.option}];
 d.offers=[{...q,supplierId:"2",supplierName:"가상 대체"}];
 const scenario=()=>reconcile(d,{products,suppliers:[...suppliers,{id:2,name:"가상 대체",active:true}],settings},now);
 assert.equal(scenario().alternatives[0].choices.length,0);
 d.evidence=[{...d.offers[0],parcel:true,inspection:true,notice:true,claims:true}];
 assert.equal(scenario().alternatives[0].choices[0].stock,8);
 assert.equal(scenario().balances[0].free,-4);
 assert.equal(q.stock,8);
 d.offers[0].stock=3;
 assert.equal(scenario().alternatives[0].choices.length,0);
 d.offers[0].stock=8;d.evidence[0].gap={};
 assert.equal(scenario().alternatives[0].choices.length,0);
});
test("no silent omission of a shared product",()=>{const d=make();d.items.pop();assert.throws(()=>run(d));});
