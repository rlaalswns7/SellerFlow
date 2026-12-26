import test from "node:test";
import assert from "node:assert/strict";
import {skuBasis} from "../src/quote-basis.js";
import {supplyCandidates,supplyGate} from "../src/operating-decisions.js";
import {reduceStock} from "../src/stock-window.js";
const date="2026-12-18",now=new Date(date+"T05:00Z");
const p={id:1,name:"가상 감자",option:"2kg",cost:9000,shippingCost:0,feeRate:10,price:20000};
const farm={id:1,name:"가상 공급처",active:true};
const q={source:"supplier",productKey:"product-1",supplierId:1,date,basis:skuBasis(p),stock:6,cost:"9000",shipping:"0",shippingIncluded:true,expectedLoss:100,shipDays:"0",
 confirmedAt:"13:00",validUntil:"16:00",cutoff:"15:00"};
const row={kind:"dailyAllocation",date,productKey:"product-1",supplierId:"1",at:"13:59",total:3};
function check(ok,change={},time=now){
 const s={supplyObservations:{"product-1":[{...q,...change}]}};
 assert.equal(supplyCandidates(p,[farm],s,time).length,Number(ok));
 assert.equal(supplyGate(p,farm,s,[],1,time).length===0,ok);
}
test("KST 마감 직전 통과, 마감 시각과 다음날 차단",()=>{
 check(true,{},new Date(+now+3599999));
 check(false,{},new Date(+now+3600000));
 check(false,{},new Date(+now+86400000));
});
test("재고 검증 옵션과 무관하게 만료·미래·불완전한 시간 차단",()=>{
 check(true,{confirmedAt:"14:00"});
 for(const change of [{validUntil:"14:00"},{confirmedAt:"14:01"},{cutoff:"24:00"},{confirmedAt:null},{cutoff:undefined}])check(false,change);
});
test("총 배정량 하향 조정은 만료와 마감을 연장하지 않음",()=>{
 const next=reduceStock(q,row,now);
 assert.deepEqual(next,{...q,stock:3,reducedAt:row.at});
 assert.throws(()=>reduceStock(next,row,now));
 check(false,reduceStock(q,{...row,total:0},now));
 const s={supplyObservations:{"product-1":[next]},serverCostReservations:{a:{date,supplyProductId:1,supplyQty:2,supplier:farm.name}}};
 assert.equal(supplyCandidates(p,[farm],s,now)[0].stock,1);
 assert.ok(supplyGate(p,farm,s,[],1,now,1).length);
});
test("다른 상품·농장·잔여재고·증량·미래 기록 거부",()=>{
 for(const change of [{productKey:"product-2"},{supplierId:"2"},{kind:"remaining"},{total:7},{total:-1},{at:"14:01"},{at:"12:59"},{date:"2026-12-17"}])
 assert.throws(()=>reduceStock(q,{...row,...change},now));
});
