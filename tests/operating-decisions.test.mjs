import test from "node:test";
import assert from "node:assert/strict";
import {operationsReview,supplyGate} from "../src/operating-decisions.js";
import {planJobs} from "../server/engine.js";

const now=new Date("2026-12-13T04:00:00Z");
const product={id:1,name:"사과",option:"2kg",supplier:"A",vendorItemId:"10",price:20000,cost:13000,feeRate:10.5,shippingCost:3000};
const farm={id:1,name:"A",active:true,dispatchEnabled:true,dispatchRecipientId:"a"};
const settings={supplyGuard:{"product-1":true},supplyObservations:{"product-1":[{supplierId:"1",date:"2026-12-13",stock:"3",cost:"13000",shipping:"3000",shipDays:"1",expectedLoss:"500"}]}};

test("evaluates decimal marketplace fees and prioritizes below-floor products",()=>{
  const report=operationsReview({products:[product],suppliers:[farm],orders:[],invoices:[],purchaseBatches:[],returnCases:[],
    settings:{...settings,serverMinContribution:2500}},now);
  assert.equal(report.reviewed[0].economics.contribution,1900);
  assert.equal(report.reviewed[0].action,"중단 검토");
  assert.equal(report.reviewed[0].quotes[0].contribution,1400);
});

test("stock guard counts committed and uncertain sends, excluding only the current reservation",()=>{
  const batches=[{serverCreated:true,costDate:"2026-12-13",suppliers:["A"],supplyProductId:1,supplyQty:1}];
  const held={...settings,serverCostReservations:{existing:{date:"2026-12-13",supplyProductId:1,supplyQty:2,supplier:"A"}}};
  assert.deepEqual(supplyGate(product,farm,held,batches,1,now),["확인된 농장 재고 초과"]);
  assert.deepEqual(supplyGate(product,farm,held,batches,2,now,0,"existing"),[]);
  assert.deepEqual(supplyGate({...product,cost:1},farm,settings,[],1,now),["농장 견적과 발주 원가 불일치"]);
  assert.deepEqual(supplyGate(product,farm,settings,[],1,new Date("2026-12-14T04:00:00Z")),["오늘 확인된 농장 재고 필요"]);
});

test("planning blocks the second order when combined quantity exceeds allocation",()=>{
  const order={source:"coupang",product:"사과",option:"2kg",supplier:"A",qty:2,coupangVendorItemId:"10",
    saleAmount:20000,channelStatus:"INSTRUCT",purchaseStatus:"발주대기",customer:"test",phone:"test",address:"address long",postCode:"12345"};
  const plan=planJobs({orders:[{...order,id:"one",shipmentBoxId:"one"},{...order,id:"two",shipmentBoxId:"two"}],
    suppliers:[farm],products:[product],purchaseBatches:[],invoices:[],inquiries:[],returnCases:[],
    settings:{...settings,serverDailyCostLimit:100000,senderName:"a",senderPhone:"b",senderAddress:"c"}},now);
  assert.equal(plan.jobs.length,1);
  assert.ok(plan.blocked[0].issues.includes("확인된 농장 재고 초과"));
});

test("recent negative settlement takes precedence over positive forecast",()=>{
  const report=operationsReview({products:[product],suppliers:[farm],orders:[],invoices:[],purchaseBatches:[],returnCases:[],
    settings:{...settings,productSettlements:{"product-1":{start:"2026-12-01",end:"2026-12-12",received:"10000",costs:"12000",units:"2"}}}},now);
  assert.equal(report.reviewed[0].action,"중단 검토");
  assert.equal(report.reviewed[0].actual.perUnit,-1000);
  assert.ok(report.reviewed[0].economics.contribution>0);
});
