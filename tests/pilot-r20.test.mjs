import test from "node:test";
import assert from "node:assert/strict";
import {approvalCandidates,coreTasks} from "../src/core-tasks.js";
import {productApprovalKey,supplierApprovalKey,approvalIssues} from "../src/commerce-control.js";
const farm={id:1,name:"가상 농장",active:true,dispatchEnabled:true,dispatchRecipientId:"private-new"};
const p={id:2,name:"가상 배",option:"2kg",supplier:farm.name,vendorItemId:"12"};
const sk=supplierApprovalKey(farm),pk=productApprovalKey(p);
function run(products=[pk],suppliers=[sk],currentRole="관리자"){
 const settings={currentRole,commerceApprovalRequired:true,serverDailyCostLimit:10,commerceApprovals:{products,suppliers,dailyCap:10}};
 const before=JSON.stringify(settings);
 const {reviewReasons}=approvalCandidates([p],[farm],settings);
 const tasks=coreTasks({settings,pending:reviewReasons.length,reviewReasons,alerts:[],canAccess:()=>true});
 assert.equal(JSON.stringify(settings),before);
 return {tasks,issues:approvalIssues(p,farm,settings)};
}
test("same approval",()=>assert.deepEqual(run(),{tasks:[],issues:[]}));
for(const [field,label] of Object.entries({name:"상품명",option:"옵션",supplier:"연결 공급처",vendorItemId:"쿠팡 옵션 ID"})){
 test(field,()=>{
 const {tasks,issues}=run([productApprovalKey({...p,[field]:"old"})]);
 assert.ok(tasks[0].label.includes(label+" 변경"));
 assert.deepEqual(issues,["상품 자동발주 승인 필요"]);
 });
}
const old=supplierApprovalKey({...farm,dispatchRecipientId:"private-old"});
test("recipient never exposed",()=>{
 const {tasks,issues}=run([pk],[old]);
 assert.match(tasks[0].label,/발주 수신처 변경/);
 assert.doesNotMatch(JSON.stringify(tasks),/private/);
 assert.deepEqual(issues,["농장 자동발주 승인 필요"]);
});
test("read-only",()=>assert.equal(run([],[old],"조회 전용").tasks.length,0));
test("no inference from multiple approvals",()=>assert.match(run([pk],[old,supplierApprovalKey({...farm,name:"B"})]).tasks[0].label,/여러 개/));
test("invalid history",()=>assert.match(run(["bad"]).tasks[0].label,/형식 확인/));
test("same count, change reopens prompt",()=>assert.notEqual(run([]).tasks[0].key,run([pk],[old]).tasks[0].key));
