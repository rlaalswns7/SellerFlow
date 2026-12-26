import test from "node:test";
import assert from "node:assert/strict";
import {supplierEconomics} from "../src/commerce.js";
import {settledResult} from "../src/operating-decisions.js";
import {naverFulfillmentPreview} from "../server/fulfillment-verification.js";
const p={id:1,cost:8000,shippingCost:3000,name:"가상 배"};
const policy={packaging:500,expectedLoss:400,advertising:300};
const config=extra=>({serverOrderRiskReserve:100,productMarginPolicy:{"product-1":{...policy,...extra}}});
const calc=(extra,n=3)=>supplierEconomics(p,config(extra),20000,n,10);
test("legacy order costs remain fixed, including shipping",()=>{
 assert.equal(calc({}).contribution,25700);
 assert.equal(calc({}).reserve,1300);
});
test("unit packaging and loss scale independently of advertising and buffer",()=>{
 assert.equal(calc({packagingBasis:"unit"}).reserve,2300);
 assert.equal(calc({expectedLossBasis:"unit"}).reserve,2100);
 const multi=calc({packagingBasis:"unit",expectedLossBasis:"unit",shippingEvery:"2"});
 assert.equal(multi.reserve,3100);
 assert.equal(multi.purchaseCost,30000);
 assert.equal(multi.contribution,20900);
});
test("repeat freight respects exact boundaries and included shipping",()=>{
 for(const n of [1,2,3,4,5])assert.equal(calc({shippingEvery:2},n).shipping,3000*Math.ceil(n/2));
 assert.equal(supplierEconomics({...p,shippingCost:0},config({shippingEvery:1}),20000,3,10).shipping,0);
});
test("ambiguous terms and overflows stop financial decisions",()=>{
 for(const shippingEvery of [0,-1,true,1.4,[],{}," "])assert.equal(calc({shippingEvery}),null);
 for(const extra of [{packagingBasis:"box"},{expectedLossBasis:false},{packaging:Number.MAX_SAFE_INTEGER,packagingBasis:"unit"}])assert.equal(calc(extra),null);
 assert.equal(supplierEconomics(p,{...config({}),serverOrderRiskReserve:-1},20000,1,10),null);
});
test("net received less external actual costs ignores all projected allowances",()=>{
 assert.deepEqual(settledResult({start:"2026-12-01",end:"2026-12-10",received:30000,costs:24000,units:3,...policy}),
 {start:"2026-12-01",end:"2026-12-10",net:6000,perUnit:2000});
});
test("Naver read-only preview checks repeated freight against daily budget",()=>{
 const settings={...config({shippingEvery:2,expectedLossBasis:"unit"}),channelListings:{a:{channel:"naver",status:"registered",channelId:"85",productId:"1"}},naverFulfillmentFeeRate:10,serverDailyCostLimit:29999};
 const r=naverFulfillmentPreview({productOrder:{productOrderId:"sample",productId:"85",quantity:3,remainQuantity:3,remainPaymentAmount:60000,productOrderStatus:"PAYED"}},{settings,products:[p],suppliers:[]});
 assert.equal(r.estimatedContribution,21900);
 assert.ok(r.issues.includes("일일 발주 예산 확인 필요"));
});
