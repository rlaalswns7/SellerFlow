import test from "node:test";
import assert from "node:assert/strict";
import {buildNaverDraft,catalogReadiness,detailHtml,registrationCapacity,submitCatalogBatch} from "../src/catalog-studio.js";

const product={name:"사과 <과수원>",price:19900};
const facts={origin:"국내산",weight:"2kg",storage:"냉장",shipping:"택배",
  image:"https://example.com/apple.jpg",description:"<script>alert(1)</script>"};

test("detail templates escape editable text and omit unsafe image URLs",()=>{
  const html=detailHtml(product,facts);
  assert.match(html,/사과 &lt;과수원&gt;/);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(detailHtml(product,{...facts,image:"javascript:1"}),/<img/);
  assert.deepEqual(catalogReadiness(product,facts),[]);
});

test("catalog requires grounded fields and leaves Naver listing at zero stock",()=>{
  const profile={originProduct:{leafCategoryId:"123",deliveryInfo:{},detailAttribute:{},stockQuantity:100}};
  assert.throws(()=>buildNaverDraft(product,{...facts,origin:""},profile),/원산지/);
  assert.equal(buildNaverDraft(product,facts,profile).originProduct.stockQuantity,0);
  assert.equal(profile.originProduct.stockQuantity,100);
});

test("registration headroom reserves ambiguous and in-flight submissions",()=>{
  const listings={a:{channel:"naver",status:"registered"},b:{channel:"naver",status:"submitting"},
    c:{channel:"naver",status:"needs_review"},d:{channel:"naver",status:"rejected"},e:{channel:"temu",status:"registered"}};
  assert.deepEqual(registrationCapacity(listings,3),{used:3,limit:3,remaining:0});
});

test("bulk registration stops on an ambiguous response and leaves later products untouched",async()=>{
  const requests=[];
  const result=await submitCatalogBatch(["1","2","3"].map(productId=>({productId})),async payload=>{
    requests.push(payload.productId);
    if(payload.productId==="2")throw Error("connection closed");
    return {ok:true,data:{ok:true,listing:{status:"registered"}}};
  });
  assert.deepEqual(requests,["1","2"]);
  assert.equal(result[0].status,"등록 응답 수신");
  assert.match(result[1].status,/남은 요청 중지/);
});
