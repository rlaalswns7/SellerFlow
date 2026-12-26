import test from "node:test";
import assert from "node:assert/strict";
import {activeApprovals,reviseApprovals,approvalIssues,productApprovalKey,supplierApprovalKey} from "../src/commerce-control.js";
import {approvalCandidates} from "../src/core-tasks.js";
import {mergeBoxes,planJobs} from "../server/engine.js";
const farm={id:1,name:"가상 농장",active:true,dispatchEnabled:true,dispatchRecipientId:"fixture"};
const item={id:1,name:"가상 배",option:"2kg",vendorItemId:"30",supplier:farm.name,cost:8000,shippingCost:3000,feeRate:10};
const p=productApprovalKey(item),s=supplierApprovalKey(farm);
const settings=(products,suppliers)=>({currentRole:"관리자",commerceApprovalRequired:true,serverDailyCostLimit:30000,
  commerceApprovals:{products,suppliers,dailyCap:30000},senderName:"가상",senderPhone:"0000",senderAddress:"가상 주소"});
for(const [kind,a,b] of [["products",p,productApprovalKey({...item,vendorItemId:"31"})],
  ["suppliers",s,supplierApprovalKey({...farm,dispatchRecipientId:"other"})]]){
 const policy=history=>kind==="products"?settings(history,[s]):settings([p],history);
 test(kind+" legacy conflict blocks even an exact match",()=>{
   for(const history of [[a,b],[b,a],[a,b,a]]){
     const cfg=policy(history);
     assert.equal(approvalIssues(item,farm,cfg).length,1);
     assert.match(approvalCandidates([item],[farm],cfg).reviewReasons[0].reason,/여러 개/);
   }
 });
 test(kind+" approving B invalidates A on rollback",()=>{
   const history=reviseApprovals([a],[b],true);
   assert.deepEqual(history,[b]);
   assert.equal(approvalIssues(item,farm,policy(history)).length,1);
 });
 test(kind+" explicit review resolves, revoke clears both",()=>{
   const old=Object.freeze([a,b]);
   assert.deepEqual(approvalIssues(item,farm,policy(reviseApprovals(old,[a],true))),[]);
   assert.deepEqual(reviseApprovals(old,[a],false),[]);
 });
}
test("duplicate exact keys, ID aliases, unrelated IDs and malformed history",()=>{
 const other=productApprovalKey({...item,id:2});
 const alias=productApprovalKey({...item,id:" 1 "});
 assert.ok(activeApprovals([p,p]).has(p));
 assert.deepEqual([...activeApprovals([p,alias,other,"bad"])],[other]);
 assert.deepEqual(reviseApprovals([alias,other],[p],true),[other,p]);
});
test("purchase plan blocks ambiguous approval and recovers after review",()=>{
 const now=new Date("2026-12-19T03:00:00Z");
 const box={shipmentBoxId:"20",orderId:"10",status:"ACCEPT",orderedAt:now.toISOString(),
   receiver:{name:"가상",safeNumber:"0000",addr1:"가상 테스트 수취 주소",postCode:"00000"},
   orderItems:[{vendorItemId:"30",shippingCount:1,salesPrice:20000,sellerProductName:item.name,sellerProductItemName:item.option}]};
 const plan=keys=>planJobs(mergeBoxes({products:[item],suppliers:[farm],settings:settings([p],keys)},[box]),now);
 const keys=[s,supplierApprovalKey({...farm,dispatchRecipientId:"old"})];
 assert.ok(plan(keys).blocked.some(r=>r.issues.includes("농장 자동발주 승인 필요")));
 assert.ok(!plan(keys).jobs.some(j=>j.kind==="purchase"));
 const reviewed=plan(reviseApprovals(keys,[s],true));
 assert.ok(reviewed.jobs.some(j=>j.kind==="purchase"),JSON.stringify(reviewed.blocked));
});
