import {confirmReply} from "../src/commerce-control.js";
import test from "node:test";
import assert from "node:assert/strict";
import {channels,supports} from "../src/channel-support.js";
import {planJobs,executeJob,jobId} from "../server/engine.js";
import {listingDraft} from "../server/channel-listings.js";

const question={id:"CQ-12",source:"coupang",inquiryId:"12",content:"가상 문의",providerOrders:[],providerItem:"",commentDtoList:[]};
const q=confirmReply(question,question,"가상 답변");
const c={id:"CR-7",source:"coupang",receiptId:"7",reason:"단순변심",resolution:"환불",remoteApprovalReady:true,cancelCount:1};
const state=()=>({settings:{},orders:[],invoices:[],inquiries:[{...q}],returnCases:[{...c}]});

test("adapter coverage defaults to deny, including unknown names",()=>{
 assert.equal(channels.length,6);
 for(const channel of [...channels.map(x=>x.id),undefined,"unknown","constructor"]){
   for(const kind of ["purchase","invoice","reply","refund"])assert.equal(supports(channel,kind),channel==="coupang");
   assert.equal(supports(channel,"register-naver"),channel==="naver");
   assert.equal(supports(channel,"other"),false);
 }
});
test("explicitly foreign listing metadata blocked before registration",()=>{
 for(const channel of ["coupang","temu",null,""]){
  assert.throws(()=>listingDraft({},{channel},"x"),{code:"CHANNEL_CONFLICT"});
  assert.throws(()=>listingDraft({},{originProduct:{source:channel}},"x"),{code:"CHANNEL_CONFLICT"});
 }
});
test("one channel cannot inherit another channel's queued approval",async()=>{
 const s=state(),jobs=planJobs(s).jobs;
 assert.equal(jobs.length,2);
 s.inquiries[0].source="naver";s.returnCases[0].source="naver";
 assert.deepEqual(planJobs(s).jobs,[]);
 for(const job of jobs)await assert.rejects(executeJob(job,s,{wing:{}}),{code:job.kind==="reply"?"STALE_REPLY":"REFUND_NOT_APPROVED"});
});
test("cross-market numeric matches preserve independent inquiry records",async()=>{
 const s=state();
 s.inquiries.unshift({...q,id:"other",source:"naver"});
 const job=planJobs(s).jobs.find(j=>j.kind==="reply");
 let calls=0;
 const result=await executeJob(job,s,{wing:{listInquiries:async()=>[q],reply:async()=>calls++}});
 assert.equal(calls,1);
 assert.deepEqual(result.state.inquiries[0],s.inquiries[0]);
 assert.equal(result.state.inquiries[1].status,"답변완료");
});
test("duplicate local keys or same-market remote keys quarantine CS jobs",()=>{
 for(const collision of [{source:"naver"},{id:"duplicate"}]){
   const s=state();s.inquiries.push({...q,...collision});s.returnCases.push({...c,...collision});
   const plan=planJobs(s);
   assert.equal(plan.jobs.length,0);assert.ok(plan.blocked.length>=2);
 }
});
test("refund receipt substitution rejected even with matching job hash",async()=>{
 const s=state(),job=planJobs(s).jobs.find(j=>j.kind==="refund");
 job.payload.receiptId="9";job.id=jobId("refund","9");
 await assert.rejects(executeJob(job,s,{wing:{}}),{code:"REFUND_NOT_APPROVED"});
});

for(const change of [{content:"환불 요청"},{vendorItemId:"123"},{orderIds:[5]},{commentDtoList:null},{commentDtoList:[{}]}, "duplicate"]){
 test("human reply preflight blocks "+JSON.stringify(change),async()=>{
  const s=state(),job=planJobs(s).jobs.find(j=>j.kind==="reply");
  let sent=0;
  const wing={listInquiries:async()=>change==="duplicate"?[q,q]:[{...q,...change}],reply:async()=>sent++};
  await assert.rejects(executeJob(job,s,{wing}),{code:/^REPLY_(CONTENT_CHANGED|CONFLICT)$/});
  assert.equal(sent,0);
 });
}
test("legacy approval or queued payload without context cannot send",async()=>{
 const s=state(),job=planJobs(s).jobs.find(j=>j.kind==="reply");
 delete job.payload.context;
 await assert.rejects(executeJob(job,s,{wing:{}}),{code:"STALE_REPLY"});
 delete s.inquiries[0].approvedInquiryKey;
 assert.equal(planJobs(s).jobs.some(j=>j.kind==="reply"),false);
});
