import test from "node:test";
import assert from "node:assert/strict";
import {skuBasis} from "../src/quote-basis.js";
import {coldProfile} from "../src/cold-chain.js";
import {supplyCandidates,supplyGate} from "../src/operating-decisions.js";
const date="2026-12-18",now=new Date(date+"T13:00Z");
const p={id:1,name:"가상 생선",option:"2kg",cost:9000,shippingCost:0,feeRate:10,price:20000};
const farm={id:1,name:"가상 공급처",active:true};
const facts=storage=>({catalogFacts:{"product-1":{storage}}});
const s=facts("냉 장");
const q={source:"supplier",supplierId:1,date,basis:skuBasis(p),stock:6,cost:"9000",shipping:"0",shippingIncluded:true,expectedLoss:100,shipDays:"0",
 coldMode:"냉장",coldBasis:coldProfile(p,s).basis,packConfirmed:true,transitHours:"2",keepHours:"2",arrivalBy:"2026-12-19"};
function check(ok,change={},config=s,time=now){
 const settings={...config,supplyObservations:{"product-1":[{...q,...change}]}};
 assert.equal(supplyCandidates(p,[farm],settings,time).length,Number(ok));
 assert.equal(supplyGate(p,farm,settings,[],1,time).length===0,ok);
}
test("보냉과 한국 도착일 경계",()=>{
 check(true);
 check(false,{arrivalBy:date});
 check(true,{arrivalBy:date},s,new Date(+now-1));
 check(false,{shipDays:1});
});
test("배송·포장·시간 미확인 또는 부족",()=>{
 for(const change of [{coldMode:"냉동"},{packConfirmed:"true"},{keepHours:1},{transitHours:0},{keepHours:true},{arrivalBy:"2027-02-29"},{coldBasis:undefined}])check(false,change);
});
test("조건 수정과 삭제 시 예전 증빙 무효",()=>{
 for(const config of [facts("냉장 보관"),facts("냉동"),{},facts("냉장 상온")])check(false,{},config);
});
test("수동 냉동 지정 및 상충 차단",()=>{
 const config={coldRequirements:{"product-1":"냉동"}};
 check(true,{coldMode:"냉동",coldBasis:coldProfile(p,config).basis},config);
 assert.equal(coldProfile(p,{...s,...config}).mode,"확인 필요");
 assert.equal(coldProfile({...p,option:"냉동 1kg"},{}).mode,"냉동");
});
test("재고 검증이 꺼져 있어도 저온 상품은 당일 견적 필수",()=>{
 assert.deepEqual(supplyGate(p,farm,{},[],1,now),[]);
 assert.ok(supplyGate(p,farm,s,[],1,now).length);
 check(false,{date:"2026-12-17"});
});
