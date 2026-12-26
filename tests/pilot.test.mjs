import test from "node:test";
import assert from "node:assert/strict";
import {observe,pilotHealth,validCopy} from "../src/pilot.js";
import {runScheduledResearch} from "../server/research-schedule.js";
import {workspaceEvidence} from "../server/ai-workspaces.js";
const now=()=>new Date("2026-12-16T00:00Z");
const product={id:1,name:"private-apple",supplier:"alpha",price:20000,cost:10000,shippingCost:2000,feeRate:10};
const state=()=>({products:[product],settings:{scheduledResearchEnabled:true,scheduledCopyEnabled:true,
  catalogFacts:{"product-1":{origin:"국내산",weight:"3kg",image:"PRIVATE"}}}});
test("60 worker observations in five simulated hours keep only one snapshot and compare after seven days",()=>{
 const s=state();
 for(let i=0;i<60;i++)s.settings.pilotHistory=observe(s,new Date(+now()+i*300000)).history;
 assert.equal(s.settings.pilotHistory.length,1);
 s.orders=[{id:11,product:product.name,source:"coupang",qty:3,createdAt:"2026-12-22T01:00Z"}];
 const result=observe(s,new Date(+now()+7*86400000));
 assert.equal(result.summary.outcome.unitDelta,3);
 for(let i=1;i<=20;i++)s.settings.pilotHistory=observe(s,new Date(+now()+i*86400000)).history;
 assert.equal(s.settings.pilotHistory.length,14);
});
test("manual sync does not hide missing worker, future clock or stale worker",()=>{
 const settings={serverAutomationEnabled:true,systemMode:"실운영",serverLastCompleteSyncAt:now().toISOString()};
 for(const delay of [NaN,21,-5,5]){
   const status={summary:{lastWorkerAt:delay?new Date(+now()-delay*60000).toISOString():null}};
   assert.equal(!!pilotHealth(settings,status,now()),delay!==5);
 }
});
test("supplier comparison excludes slow, ambiguous and expired options and hides identifiers from AI",()=>{
 const s=state();
 s.suppliers=["alpha","private-beta"].map((name,id)=>({id,name,active:true}));
 const quotes=[0,1].map(supplierId=>({supplierId,date:"2026-12-16",cost:10000-supplierId*1000,shipping:2000,stock:5,shipDays:1,expectedLoss:0}));
 s.settings.supplyObservations={"product-1":quotes};
 assert.equal(observe(s,now()).summary.lead.backup.gain,1000);
 assert.ok(!JSON.stringify(workspaceEvidence("growth",s,now())).includes("private-"));
 for(const change of [{shipDays:3},{date:"2026-12-15"},{stock:0}]){
   s.settings.supplyObservations["product-1"]=[quotes[0],{...quotes[1],...change}];
   assert.equal(observe(s,now()).summary.lead.backup,null);
 }
 s.settings.supplyObservations["product-1"]=[...quotes,quotes[1]];
 assert.equal(observe(s,now()).summary.lead.backup,null);
});
for(const mode of ["accepted","disabled","changed","existing","optout"])test("automatic copy "+mode,async()=>{
 let saved=state(),calls=0;
 if(mode==="optout")saved.settings.scheduledCopyEnabled=false;
 const store={rpc:async()=>{},load:async()=>({state:structuredClone(saved),exists:true}),save:async s=>{saved=structuredClone(s);}};
 const env={SELLERFLOW_AI_KEY:"mock",SELLERFLOW_AI_MODEL:"one",SELLERFLOW_AI_REVIEW_MODEL:"two"};
 const params={store,env,now,analyze:async()=>({}),copy:async input=>{
   calls++;assert.ok(!JSON.stringify(input).includes("PRIVATE"));
   if(mode==="disabled")saved.settings.scheduledCopyEnabled=false;
   if(mode==="changed")saved.settings.catalogFacts["product-1"].weight="1kg";
   if(mode==="existing")saved.settings.catalogFacts["product-1"].description="manual";
   return "draft";
 }};
 await runScheduledResearch(params);
 await runScheduledResearch(params);
 const record=saved.settings.scheduledResearchReports[0];
 assert.equal(calls,mode==="optout"?0:1);
 assert.equal(!!record.copy,mode==="accepted");
 assert.equal(validCopy(record,product,saved.settings,now()),mode==="accepted");
 assert.equal(validCopy(record,product,saved.settings,new Date(+now()+86400000)),false);
});
