import {test} from "node:test";
import assert from "node:assert/strict";
import {interestReview,localCopy} from "../src/local-review.js";
import {periods,searchBasis} from "../src/search-evidence.js";
const p={id:1,name:"토마토",option:"2kg"};
const now=new Date("2026-12-19T03:00Z");
const make=(extra={})=>{
 const o={source:"가상 검색",date:"2026-12-19",searchWords:["토마토"],previous:50,current:100,...periods("2026-12-18"),...extra};
 return {...o,confirmation:searchBasis(o,p)};
};
const review=(extra={},orders={previous:8,current:12})=>interestReview(p,{...make({pastWeeks:[2025,2024].map(y=>({end:y+"-12-18",same:50,next:70}))}),shoppingClicks:make({source:"네이버 쇼핑인사이트 · 키워드별 클릭",metric:"shoppingClick",...extra})},orders,now);
test("same direction and confirmed history only support review",()=>{
 assert.match(review().reason,/공급 여력/);
 assert.equal(review().baseline,10);
 assert.equal(review({current:300}).baseline,10);
 assert.equal(review({},{current:0,previous:8}).baseline,null);
});
test("inconsistent or risky demand indicators hold",()=>{
 assert.match(review({current:20}).reason,/방향/);
 assert.match(review(periods("2026-12-17")).reason,/마감일/);
 assert.match(review({},{current:12,previous:8,claims:1}).reason,/클레임/);
 assert.match(review({searchWords:["사과"]}).reason,/모두 확인/);
});
const copy=extra=>localCopy(p,{catalogFacts:{"product-1":{origin:"가상 산지",storage:"냉장",shipping:"냉장 배송",weight:"2kg",...extra}}});
test("copy uses supplied facts and does not replace existing descriptions",()=>{
 assert.match(copy({}),/가상 산지/);
 for(const extra of [{weight:"3kg"},{shipping:"상온"},{description:"기존"},{storage:""},{shipping:"가".repeat(241)}])assert.equal(copy(extra),"");
});
