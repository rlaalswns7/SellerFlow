import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocationBatch,allocationTemplate,channelPlan} from '../src/batch-planning.js';
import {skuBasis} from '../src/quote-basis.js';
const date="2026-12-19",now=new Date(date+"T03:00Z");
const p={id:1,active:true,name:"가상 배",option:"2kg",supplier:"가상 농장1",price:20000,feeRate:10,cost:8000,shippingCost:0};
const farms=[1,2].map(id=>({id,name:"가상 농장"+id,active:true}));
const quotes=farms.map(({id})=>({productKey:"product-1",supplierId:String(id),source:"supplier",basis:skuBasis(p),supplierPack:"2kg",
 date,confirmedAt:"09:00",validUntil:"16:00",cutoff:"14:00",stock:8,cost:8000,shipping:0,shippingIncluded:true,shipDays:1,expectedLoss:0}));
const settings={supplyObservations:{"product-1":quotes},catalogFacts:{"product-1":{weight:"2kg",origin:"가상",shipping:"택배",storage:"실온",image:"https://example.invalid/image.jpg"}}};
const rows=()=>allocationTemplate([p],farms,settings,date).map((r,i)=>({...r,total:i?0:4,at:"10:00"}));
const apply=(input,s=settings)=>allocationBatch(input,[p],farms,s,now);
const plan=(targets,s=settings,t=now)=>channelPlan(p,[p],farms,s,[],targets,t);
test("review two suppliers together and retain zero",()=>{
 const result=apply(rows());
 assert.deepEqual(result.next['product-1'].map(q=>q.stock),[4,0]);
 assert.deepEqual(quotes.map(q=>q.stock),[8,8]);
 const s={...settings,supplyObservations:result.next};
 assert.throws(()=>apply(rows(),s));
 assert.equal(plan({coupang:5},s).draft,null);
});
for(const change of [{total:9},{total:-1},{total:"0"},{at:"12:01"},{at:"09:00"},{date:"2026-12-18"},{option:"3kg"},{supplier:"다른 농장"},{supplierId:"1"}]){
 test("reject whole batch "+JSON.stringify(change),()=>{
  const r=rows();Object.assign(r[1],change);
  assert.throws(()=>apply(r));assert.equal(quotes[0].stock,8);
 });
}
test('export review only without supplier secrets, costs or grants',()=>{
 const r=plan({coupang:2,naver:2,auction:1,temu:1,gmarket:2,"11st":0});
 assert.equal(r.total,8);assert.equal(r.draft.rows.length,6);
 assert.equal(r.draft.kind,'sellerflow-review-only');
 assert.doesNotMatch(JSON.stringify(r.draft),/가상 농장1|8000|commerceApprovals/);
});
test('one stock ceiling across channels and expiry',()=>{
 assert.equal(plan({coupang:5,naver:4}).draft,null);
 assert.equal(plan({coupang:1},settings,new Date(date+"T05:00Z")).draft,null);
 assert.equal(plan({coupang:1},{...settings,catalogFacts:{}}).draft,null);
 assert.equal(plan({coupang:1},{...settings,serverMinContribution:20000}).draft,null);
});
for(const v of [-1,1.2,"-0","1e2",true])test("invalid units "+v,()=>assert.equal(plan({naver:v}).draft,null));
import {offerTemplate,offerReview} from "../src/batch-planning.js";
const offers=()=>offerTemplate(p,farms,settings,date).map((r,i)=>({...r,...quotes[i],cost:8500-i*500}));
const compare=(rows,s=settings)=>offerReview(rows,p,farms,s,[],now);
test("rank an isolated file without changing settings",()=>{
 const before=JSON.stringify(settings);
 assert.deepEqual(compare(offers()).accepted.map(x=>x.row),[2,1]);
 assert.equal(before,JSON.stringify(settings));
});
test("duplicate farm blocks both",()=>assert.equal(compare([offers()[0],offers()[0]]).rejected.length,2));
for(const change of [{cost:null},{cutoff:"11:00"},{supplierPack:"1kg x 2"},{source:"KAMIS"},{shipping:1},{stock:0},{basis:{}}]){
 test("exclude invalid supplier "+JSON.stringify(change),()=>{
 const rows=offers();Object.assign(rows[1],change);
 assert.deepEqual(compare(rows).accepted.map(x=>x.row),[1]);
 });
}
test("chilled items require matching shipment evidence",()=>{
 assert.equal(compare(offers(),{...settings,coldRequirements:{"product-1":"냉장"}}).accepted.length,0);
});
