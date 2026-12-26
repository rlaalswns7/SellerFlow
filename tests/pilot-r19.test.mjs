import test from "node:test";
import assert from "node:assert/strict";
import {importDailySearch,searchBasis,searchReview} from "../src/search-evidence.js";
const now=new Date("2026-12-18T01:00Z");
const p={id:2,name:"사과 2kg",variety:"홍로",option:"2kg"};
const data=keywords=>({startDate:"2026-12-04",endDate:"2026-12-17",timeUnit:"date",results:[{title:"홍로 사과",keywords,
 data:Array.from({length:14},(_,i)=>({period:"2026-12-"+String(4+i).padStart(2,"0"),ratio:i<7?10:20}))}]});
const read=words=>importDailySearch(data(words),p,now);
const ok=read(["홍로 사과","홍로사과"]);
const confirmed={...ok,confirmation:searchBasis(ok,p)};
test("확인 전 보류, 확인 후 관심도",()=>{
 assert.equal(searchReview(ok,p,now).trend,null);
 assert.equal(searchReview(confirmed,p,now).trend.demand,100);
});
for(const [k,w] of Object.entries({다른품종:["부사 사과"],혼합:["홍로 사과","부사 사과"],품종누락:["사과"],누락:undefined,공백:[" "],객체:[{}],접두어:["청홍로사과"]}))
 test(k+" 제목이 맞아도 거부",()=>assert.equal(read(w),null));
test("검색어 배열 변경 시 재확인",()=>assert.equal(searchReview({...confirmed,searchWords:["홍로사과"]},p,now).trend,null));
test("재확인으로도 품종 불일치 차단",()=>{
 for(const searchWords of [undefined,["부사사과"]]){
  const o={...ok,searchWords};
  assert.equal(searchReview({...o,confirmation:searchBasis(o,p)},p,now).trend,null);
 }
});
