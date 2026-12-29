import test from "node:test";
import assert from "node:assert/strict";
import {planJobs,executeJob} from "../server/engine.js";
import {workspaceEvidence} from "../server/ai-workspaces.js";
import {growthPlan} from "../src/growth-plan.js";

const now=()=>new Date("2026-12-15T01:01:01Z");
const item={id:1,name:"private-fruit",price:20000,cost:12000,shippingCost:2000,feeRate:10,supplier:"A"};
const order={id:"x",source:"coupang",shipmentBoxId:"1",coupangOrderId:"2",coupangVendorItemId:"3",product:item.name,
  saleAmount:item.price,qty:1,customer:"PRIVATE",phone:"x",address:"address long",postCode:"01234",supplier:"A",
  createdAt:"2026-12-14T04:00:00Z",channelStatus:"ACCEPT",purchaseStatus:"발주대기"};
function state(){return structuredClone({orders:[order],products:[item],suppliers:[{id:1,name:"A",dispatchEnabled:true,active:true,dispatchRecipientId:"a"}],
  returnCases:[],invoices:[],inquiries:[],purchaseBatches:[],settings:{serverDailyCostLimit:90000,senderName:"s",senderPhone:"p",senderAddress:"a"}});}
for(const [name,change] of Object.entries({
  supplier:s=>s.suppliers.push({...s.suppliers[0]}),
  duplicate:s=>s.purchaseBatches.push({orderIds:["x"]}),
  ledger:s=>s.settings.serverCostReservations={old:{date:"2026-12-15",cost:-1}},
  quotes:s=>{s.settings.supplyGuard={"product-1":true};s.settings.supplyObservations={"product-1":Array(2).fill({date:"2026-12-15",supplierId:1,cost:12000,stock:5,shipping:2000})};}
}))test("purchase gate "+name,()=>{const s=state();assert.equal(planJobs(s,now()).jobs.length,1);change(s);assert.equal(planJobs(s,now()).jobs.length,0);});
for(const field of ["cost","recipient","date"])test("queued terms change "+field,async()=>{
  const s=state(),job=planJobs(s,now()).jobs[0];
  if(field==="cost")s.products[0].cost++;
  if(field==="recipient")s.suppliers[0].dispatchRecipientId="b";
  await assert.rejects(executeJob(job,s,{now:field==="date"?()=>new Date(+now()+86400000):now}),{code:"STALE_ORDER"});
});
test("wrong remote order cannot be acknowledged",async()=>{
  const s=state(),job=planJobs(s,now()).jobs[0];
  await assert.rejects(executeJob(job,s,{now,wing:{getBox:async()=>({shipmentBoxId:"1",orderId:"999",orderedAt:now().toISOString(),status:"ACCEPT",
    orderItems:[{vendorItemId:"3",sellerProductName:item.name,shippingCount:1,salesPrice:item.price}]})}}),{code:"ORDER_CHANGED"});
});
test("growth comparisons exclude duplicates and claims, keep ad costs separate and remove names",()=>{
  const s=state();
  s.orders.push(order,{...order,id:"y",qty:7,createdAt:"2026-12-06T00:00:00Z"},{...order,id:"z"});
  s.returnCases.push({orderId:"z",processed:false});
  s.settings.growthObservations={"product-1":{period:"Q1",orders:1,revenue:20000,spend:5000}};
  const [p]=growthPlan(s,now());
  assert.deepEqual([p.current,p.previous,p.claims,p.stress,p.adNet,p.rank],[1,7,1,1900,-1000,2]);
  const data=workspaceEvidence("operations",s,now());
  assert.equal(data.growth.experiments[0].current,1);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE|private-fruit/);
});
