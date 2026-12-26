import test from "node:test";
import assert from "node:assert/strict";
import {skuBasis,referenceComparison} from "../src/quote-basis.js";
import {supplyCandidates,supplyGate} from "../src/operating-decisions.js";
const date="2026-12-17",now=new Date(date+"T01:00Z");
const p={id:1,name:"사과",variety:"가상 품종",grade:"상",origin:"가상 산지",option:"2kg",cost:9000,shippingCost:0,feeRate:10,price:20000};
const farm={id:1,name:"가상 농장",active:true};
const q={source:"supplier",supplierId:1,date,basis:skuBasis(p),stock:6,cost:"9000",shipping:"0",shippingIncluded:true,expectedLoss:100,shipDays:1};
const ref={...skuBasis(p),source:"KAMIS",date,unit:"10kg",price:30000};
const settings=(quote,r=ref)=>({supplyGuard:{"product-1":true},supplyObservations:{"product-1":[quote]},wholesaleReferences:{"product-1":r}});
const rank=(quote,r)=>supplyCandidates(p,[farm],settings(quote,r),now);
const gate=(quote,product=p)=>supplyGate(product,farm,settings(quote),[],1,now);
test("included freight suppresses spread and cannot be counted twice",()=>{
 assert.deepEqual(rank(q)[0].comparison,{reference:6000,difference:null});
 assert.deepEqual(gate(q),[]);
 const bad={...q,shipping:3000};
 assert.deepEqual(rank(bad),[]);
 assert.match(gate(bad,{...p,shippingCost:3000})[0],/배송비/);
});
test("reference is informational and only compared on matching terms",()=>{
 const separate={...q,shippingIncluded:false};
 const base=rank(separate)[0];
 assert.deepEqual(base.comparison,{reference:6000,difference:3000});
 for(const change of [{unit:"10개"},{unit:"1kg×10"},{grade:"중"},{variety:"다른 품종"},{origin:""},{date:"2026-12-16"},{price:0},{source:"other"}]){
  const result=rank(separate,{...ref,...change})[0];
  assert.equal(result.comparison,undefined);
  assert.equal(result.contribution,base.contribution);
 }
 assert.deepEqual(referenceComparison(p,separate,{...ref,unit:"10000g"}),base.comparison);
});
test("market data and missing quotes cannot authorize supply",()=>{
 for(const change of [{source:"KAMIS"},{source:undefined},{basis:null},{cost:null},{unit:"10개"},{shippingIncluded:"false"}]){
  const bad={...q,...change};
  assert.deepEqual(rank(bad),[]);
  assert.ok(gate(bad).length);
 }
 assert.deepEqual(rank(null),[]);
 assert.ok(gate(null).length);
});
test("same SKU id with changed option, grade or origin requires a fresh quote",()=>{
 for(const change of [{option:"2개"},{grade:"특"},{origin:"다른 산지"},{variety:"다른 품종"}]){
  const product={...p,...change};
  assert.match(gate(q,product)[0],/규격/);
  assert.deepEqual(supplyCandidates(product,[farm],settings(q),now),[]);
 }
});
