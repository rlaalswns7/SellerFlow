import test from "node:test";
import assert from "node:assert/strict";
import {analyzeWorkspace,workspaceEvidence} from "../server/ai-workspaces.js";

test("CS AI receives categories and counts without customer records or message content",async()=>{
  const requests=[];
  const state={inquiries:[{content:"배송 문의 PRIVATE_ADDRESS",customer:"PRIVATE_NAME",status:"답변대기"}]};
  const env={SELLERFLOW_AI_KEY:"fixture",SELLERFLOW_AI_MODEL:"analysis",SELLERFLOW_AI_REVIEW_MODEL:"review"};
  const result=await analyzeWorkspace("support",state,env,async(url,options)=>{
    const body=JSON.parse(options.body);
    requests.push(body);
    assert.doesNotMatch(body.input,/PRIVATE_ADDRESS|PRIVATE_NAME/);
    assert.match(body.input,/배송/);
    assert.equal(body.store,false);
    return Response.json({status:"completed",output:[{content:[{type:"output_text",
      text:JSON.stringify({assessment:"배송 문의부터 확인",risks:[],nextChecks:[]})}]}]});
  });
  assert.deepEqual(requests.map(body=>body.model),["analysis","review"]);
  assert.equal(result.review.assessment,"배송 문의부터 확인");
  assert.throws(()=>workspaceEvidence("constructor",state),{code:"AI_UNKNOWN_WORKSPACE"});
});
