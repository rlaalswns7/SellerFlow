import test from "node:test";
import assert from "node:assert/strict";
import {localRecoverySettings,validateBackup} from "../src/reliability.js";
import {approvalIssues,productApprovalKey,supplierApprovalKey} from "../src/commerce-control.js";
import {approvalCandidates} from "../src/core-tasks.js";
const defaults={dataVersion:7,currentRole:"관리자",autoPurchaseDispatch:true,purchaseDispatchEndpoint:"/api/purchase-dispatch"};
const farm={id:1,name:"가상 농장",active:true,dispatchEnabled:true,dispatchRecipientId:"old"};
const fruit={id:3,name:"가상 배",option:"2kg",vendorItemId:"40",supplier:farm.name};
const flags=["serverAutomationEnabled","autoPurchaseDispatch","serverSimpleRefund","autoShippingLookupReply","scheduledResearchEnabled","scheduledCopyEnabled","autonomousDiscoveryEnabled","autoRetentionCleanup"];
const old={...Object.fromEntries(flags.map(k=>[k,true])),systemMode:"실운영",currentRole:"관리자",theme:"dark",privacyMasking:false,
 purchaseDispatchEndpoint:"/old",serverDailyCostLimit:10000,commerceApprovalRequired:true,
 commerceApprovals:{products:[productApprovalKey(fruit)],suppliers:[supplierApprovalKey(farm)],dailyCap:10000}};
for(const role of ["조회 전용","CS 담당","발주 담당","관리자",undefined,"unknown"]){
 test("role on recovery "+role,()=>{
  const restored=localRecoverySettings(defaults,old,{currentRole:role});
  assert.equal(restored.currentRole,!role||role==="unknown"?"조회 전용":role);
  assert.equal(restored.systemMode,"테스트");
  assert.equal(restored.privacyMasking,true);
  for(const key of flags)assert.equal(restored[key],false,key);
  assert.equal(restored.purchaseDispatchEndpoint,defaults.purchaseDispatchEndpoint);
  assert.equal(restored.theme,"dark");
 });
}
test("previously approved matching option, recipient and daily cap need review",()=>{
 const data=validateBackup({orders:[],products:[fruit],suppliers:[farm],settings:old});
 const before=JSON.stringify(data);
 assert.deepEqual(approvalIssues(fruit,farm,old),[]);
 const restored=localRecoverySettings(defaults,data.settings,old);
 assert.equal(approvalIssues(fruit,farm,restored).length,3);
 assert.equal(approvalCandidates(data.products,data.suppliers,restored).reviewReasons.length,2);
 assert.equal(JSON.stringify(data),before);
});
test("legacy backups cannot turn off the guard",()=>{
 for(const saved of [undefined,{commerceApprovalRequired:false,commerceApprovals:old.commerceApprovals}]){
  const result=localRecoverySettings(defaults,saved,{purchaseDispatchEndpoint:"/current"});
  assert.equal(result.purchaseDispatchEndpoint,"/current");
  assert.equal(result.commerceApprovalRequired,true);
  assert.equal(approvalIssues(fruit,farm,result).length,3);
 }
});
