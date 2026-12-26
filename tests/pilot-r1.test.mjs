import {periods,searchBasis} from "../src/search-evidence.js";
import test from "node:test";
import assert from "node:assert/strict";
import {adReview} from "../src/commerce-observations.js";
import {growthPlan} from "../src/growth-plan.js";
import {marginPolicy} from "../src/commerce.js";
const p={id:1,name:"가상 상품",price:20000,cost:9000,shippingCost:2000,feeRate:10};
const settings={productMarginPolicy:{"product-1":{advertising:500,expectedLoss:1000,minimum:2000}}};
const policy=marginPolicy(p,settings);
const report={period:"가상 기간",orders:2,revenue:40000,spend:8000};
test("no spend or missing costs are not positive evidence",()=>{
 for(const change of [{spend:0},{orders:0,revenue:0,spend:0},{period:" "}])
   assert.equal(adReview({...report,...change},p,policy),null);
 for(const key of ["feeRate","shippingCost"])assert.equal(adReview(report,{...p,[key]:null},policy),null);
});
test("historical ceiling does not double-charge budgeted ads",()=>{
 const a=adReview(report,p,policy);
 assert.deepEqual([a.result,a.ceiling,a.meetsFloor,a.targetRoas],[4000,8000,true,500]);
 assert.equal(adReview({...report,spend:8001},p,policy).meetsFloor,false);
 assert.equal(adReview(report,p,policy,3000).ceiling,6000);
});
test("zero conversions retain full loss",()=>{
 const a=adReview({...report,orders:0,revenue:0},p,policy);
 assert.deepEqual([a.result,a.ceiling,a.meetsFloor,a.targetRoas],[-8000,0,false,null]);
});
test("positive campaign below minimum is flagged for review",()=>{
 const [row]=growthPlan({products:[p],settings:{...settings,growthObservations:{"product-1":{...report,spend:8001}}}});
 assert.equal(row.adNet,3999);
 assert.match(row.step,/최소 이익 미달/);
});
test("otherwise qualified product cannot scale on an empty ad report",()=>{
 const date="2026-12-16";
 const state={products:[{...p,supplier:"A"}],suppliers:[{name:"A",id:1,active:true}],
   orders:[{id:"A",product:p.name,qty:6,source:"coupang",createdAt:date}],
   settings:{...settings,cashScenario:{balance:500000,duePurchases:0,refundReserve:0,taxReserve:0,operatingCosts:0,growthReserve:0},
     supplyObservations:{"product-1":[{date,supplierId:1,cost:p.cost,shipping:2000,shipDays:1,stock:10,expectedLoss:0}]},
     marketObservations:{"product-1":{date,source:"fixture",previous:10,current:20,low:19000,high:21000}},
     productSettlements:{"product-1":{start:date,end:date,received:20000,costs:12000,units:1}},
     opportunityEvidence:{"product-1":{demand:5,competition:5,supply:5,quality:5,season:5}}}};
 const observation=state.settings.marketObservations["product-1"];
 Object.assign(observation,periods("2026-12-15"));
 observation.confirmation=searchBasis(observation,state.products[0]);
 const assess=data=>{state.settings.growthObservations={"product-1":data};return growthPlan(state,new Date(date+"T03:00Z"))[0].step;};
 assert.match(assess(report),/소량 확대 실험/);
 observation.current=50;
 assert.doesNotMatch(assess(report),/소량 확대 실험/);
 observation.current=20;
 assert.doesNotMatch(assess({...report,orders:0,spend:0,revenue:0}),/소량 확대 실험/);
 assert.doesNotMatch(assess({...report,spend:8001}),/소량 확대 실험/);
});
