import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalIssues, preapprovedInquiry, productApprovalKey, supplierApprovalKey } from "../src/commerce-control.js";
import { analysisConfigured, analyzeProduct } from "../server/commerce-analysis.js";

test("approval is scoped to supplier route, product linkage and a maximum daily spend", () => {
  const supplier={id:1,name:"A",dispatchRecipientId:"r"};
  const product={id:2,name:"사과",supplier:"A",option:"5kg"};
  const settings={commerceApprovalRequired:true,serverDailyCostLimit:30000,commerceApprovals:{
    dailyCap:30000,suppliers:[supplierApprovalKey(supplier)],products:[productApprovalKey(product)],
  }};
  assert.deepEqual(approvalIssues(product,supplier,settings),[]);
  assert.equal(approvalIssues({...product,option:"10kg"},supplier,settings).length,1);
  assert.equal(approvalIssues(product,{...supplier,dispatchRecipientId:"other"},settings).length,1);
  assert.equal(approvalIssues(product,supplier,{...settings,serverDailyCostLimit:40000}).length,1);
});

test("only preapproved exact shipping lookup questions qualify for automatic reply", () => {
  const settings={autoShippingLookupReply:true};
  assert.ok(preapprovedInquiry(settings,"배송 조회는 어디서 하나요?"));
  assert.equal(preapprovedInquiry(settings,"배송 조회는 어디서 하나요? 반품도 해주세요."),null);
  assert.equal(preapprovedInquiry({}, "배송 조회는 어디서 하나요?"),null);
});

test("product analysis calls two configured models with allowed evidence only", async () => {
  const env={SELLERFLOW_AI_KEY:"mock",SELLERFLOW_AI_MODEL:"analysis",SELLERFLOW_AI_REVIEW_MODEL:"review"};
  assert.ok(analysisConfigured(env));
  assert.equal(analysisConfigured({...env,SELLERFLOW_AI_REVIEW_MODEL:"analysis"}),false);
  const requests=[];
  const send=async(url,options)=>{
    assert.equal(url,"https://api.openai.com/v1/responses");
    requests.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify({assessment:"검토",risks:[],nextChecks:[]})}]}]})};
  };
  const result=await analyzeProduct({name:"사과",option:"5kg",price:20000,cost:10000,customer:"private"}, {}, env, send);
  assert.deepEqual(requests.map(row=>row.model),["analysis","review"]);
  assert.ok(requests.every(row=>!row.store && !row.input.includes("private")));
  assert.equal(result.evidence.economics.contribution,8000);
});

test("malformed enabled policy and coerced limits never authorize purchases",()=>{
  const settings={commerceApprovalRequired:true,serverDailyCostLimit:1,commerceApprovals:{dailyCap:1}};
  for(const raw of [true,[1],"1e0","0x1",null,-1])
    assert.ok(approvalIssues(null,null,{...settings,serverDailyCostLimit:raw}).length);
  for(const flag of ["true","false",null,1,{}])
    assert.ok(approvalIssues(null,null,{...settings,commerceApprovalRequired:flag}).length);
});
