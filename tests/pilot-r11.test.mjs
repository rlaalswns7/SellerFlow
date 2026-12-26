import test from "node:test";
import assert from "node:assert/strict";
import {buildNaverDraft,catalogReadiness} from "../src/catalog-studio.js";
import {catalogEvidence,validCopy} from "../src/pilot.js";
import {listingDraft} from "../server/channel-listings.js";
const p={id:1,name:"가상 감자 2kg",option:"특품 1kgx2",price:17000};
const f={weight:"2,000g",origin:"가상 산지",storage:"서늘한 곳",shipping:"택배",image:"https://example.invalid/a"};
const food={foodItem:"가상 감자",weight:"1㎏ × 2",amount:"2팩",size:"중",producer:"가상 농장"};
const profile=(fields={},type="FOOD")=>({originProduct:{leafCategoryId:"1",deliveryInfo:{},detailAttribute:{productInfoProvidedNotice:{productInfoProvidedNoticeType:type,food:{...food,...fields}}}}});
const settings={catalogFacts:{"product-1":f},scheduledCopyEnabled:true,scheduledResearchEnabled:true};
test("embedded and equivalent pack weights match across gates",()=>{
 const d=buildNaverDraft(p,f,profile());
 assert.equal(listingDraft(p,d,"test",f).originProduct.stockQuantity,0);
});
test("name, option, facts and copy disagreement holds drafts",()=>{
 for(const k of ["option","name","weight"])assert.ok(catalogReadiness({...p,[k]:"대 3kg"},f).length);
 assert.throws(()=>buildNaverDraft(p,{...f,description:"총 4kg"},profile()),/불일치/);
 assert.equal(catalogEvidence({...p,name:"감자 4kg"},settings),null);
});
test("ambiguous range, malformed and zero mass held",()=>{
 for(const weight of ["1~2kg","2kg~3kg","0g","2kg × 2 × 3","2kg x 0"])assert.ok(catalogReadiness(p,{...f,weight}).length,weight);
});
test("food notice fields, type and pack count validated",()=>{
 for(const key of Object.keys(food))assert.throws(()=>buildNaverDraft(p,f,profile({[key]:" "})),/고시/);
 for(const change of [{amount:"3팩"},{weight:"500g×4"},{weight:"상세참조"},{weight:"가".repeat(51)+"2kg"}])
   assert.ok(catalogReadiness(p,f,profile(change)).length);
 assert.throws(()=>buildNaverDraft(p,f,profile({},"GENERAL_FOOD")),/유형/);
});
test("server rejects changed notice, product facts and stale HTML",()=>{
 const d=buildNaverDraft(p,f,profile());
 assert.throws(()=>listingDraft(p,d,"test",{...f,origin:"다른 산지"}),/다시 생성/);
 d.originProduct.detailContent+=" 5kg";
 assert.throws(()=>listingDraft(p,d,"test",f),/다시 생성/);
 d.originProduct.detailAttribute.productInfoProvidedNotice.food.weight="5kg";
 assert.throws(()=>listingDraft(p,d,"test",f),/불일치/);
});
test("automatic copy rechecked against packaging",()=>{
 const record={productId:1,date:"2026-12-18",basis:catalogEvidence(p,settings)};
 const ok=copy=>validCopy({...record,copy},p,settings,new Date("2026-12-18T01:00Z"));
 assert.equal(ok("총 2kg"),true);
 assert.equal(ok("총 3kg"),false);
});
