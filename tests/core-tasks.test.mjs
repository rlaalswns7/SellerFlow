import test from 'node:test';
import assert from 'node:assert/strict';
import {approvalCandidates,coreTasks} from '../src/core-tasks.js';
import {supplierApprovalKey,productApprovalKey} from '../src/commerce-control.js';

const base={settings:{currentRole:"관리자"},pending:1,alerts:[],canAccess:()=>true};
test("one queue prioritises risk over approvals and reminders",()=>{
  const risk={level:"danger",type:"고위험 환불",page:"CS 관리"};
  const queue=coreTasks({...base,alerts:[{level:"warning",type:"재고",page:"상품 연결"},risk,risk],status:{summary:{blockedCount:2}}});
  assert.deepEqual(queue.map(row=>row.priority),[0,0,1,2]);
  assert.equal(queue[2].anchor,"core-approvals");
});
test("no inaccessible tasks or admin prompts for a restricted operator",()=>{
  assert.deepEqual(coreTasks({...base,settings:{currentRole:"조회 전용"},canAccess:()=>false,status:{unavailable:true}}),[]);
});
test("only active dispatchable products are approval candidates, changed recipient needs fresh approval",()=>{
  const farm={id:1,name:"A",active:true,dispatchEnabled:true,dispatchRecipientId:"one"};
  const item={id:2,name:"배",supplier:"A"};
  const settings={commerceApprovals:{suppliers:[supplierApprovalKey(farm)],products:[productApprovalKey(item)]}};
  const result=approvalCandidates([item,{...item,id:3,stockout:true}],[{...farm,dispatchRecipientId:"two"}],settings);
  assert.equal(result.pendingSuppliers.length,1);
  assert.equal(result.pendingProducts.length,0);
});

test("approval prompts require explicit admin, valid count and accessible destination",()=>{
  for(const currentRole of [undefined,null,"","조회 전용","발주 담당","CS 담당","기타"]){
    assert.deepEqual(coreTasks({...base,settings:{currentRole}}),[]);
  }
  for(const pending of [-1,0,NaN,1.2,"1",true])assert.deepEqual(coreTasks({...base,pending}),[]);
  assert.deepEqual(coreTasks({...base,canAccess:()=>false}),[]);
});
test("ambiguous or incomplete dispatch identities cannot be newly approved",()=>{
  const farm={id:1,name:"A",active:true,dispatchEnabled:true,dispatchRecipientId:"one"};
  const item={id:2,name:"배",supplier:"A"};
  for(const farms of [[farm,{...farm,id:2}],[farm,{...farm,id:"1",name:"B"}],[{...farm,dispatchRecipientId:"  "}]]){
    const candidates=approvalCandidates([item],farms,{});
    assert.equal(candidates.pendingSuppliers.length+candidates.pendingProducts.length,0);
  }
  assert.deepEqual(approvalCandidates([item,{...item,id:"2"}],[farm],{}).eligibleProducts,[]);
});
