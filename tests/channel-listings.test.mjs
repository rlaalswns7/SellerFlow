import test from "node:test";
import assert from "node:assert/strict";
import { registerNaverListing } from "../server/channel-listings.js";
import { genSaltSync } from "bcryptjs";
import { createNaverCommerce } from "../server/naver-commerce.js";

const draft={originProduct:{leafCategoryId:"123",detailContent:"상품 설명",
  images:{representativeImage:{url:"https://example.com/image.jpg"}},deliveryInfo:{},detailAttribute:{}}};

function setup(client){
  let state={products:[{id:"apple",name:"사과",price:12000}],settings:{systemMode:"실운영"}};
  let revision=0;
  return (input=draft,registrationLimit)=>registerNaverListing({productId:"apple",draft:input,registrationLimit,client,store:{
    rpc:async()=>{},
    load:async()=>({state:structuredClone(state),revision}),
    save:async(updated,expected)=>{
      assert.equal(expected,revision);
      state=structuredClone(updated);
      return {revision:++revision};
    },
  }});
}

test("channel registration uses the common product, starts sold out and blocks repeats",async()=>{
  let submitted=0;
  const register=setup({findByCode:async()=>false,createSoldOutListing:async(payload)=>{
    submitted++;
    assert.equal(payload.originProduct.name,"사과");
    assert.equal(payload.originProduct.salePrice,12000);
    assert.equal(payload.originProduct.stockQuantity,0);
    assert.match(payload.originProduct.detailAttribute.sellerCodeInfo.sellerManagementCode,/^SF-[a-f0-9]+$/);
    return {originId:"11",channelId:"12"};
  }});
  assert.equal((await register()).channelId,"12");
  await assert.rejects(register(),{code:"NAVER_ALREADY_REQUESTED"});
  assert.equal(submitted,1);
});

test("an ambiguous outcome blocks subsequent submissions",async()=>{
  const register=setup({findByCode:async()=>false,createSoldOutListing:async()=>{throw new Error("timeout");}});
  assert.equal((await register()).status,"needs_review");
  await assert.rejects(register(),{code:"NAVER_ALREADY_REQUESTED"});
});

test("blocks nonzero stock and existing remote seller codes before submission",async()=>{
  const register=setup({findByCode:async()=>true,createSoldOutListing:async()=>assert.fail("unexpected write")});
  const invalid=structuredClone(draft);
  invalid.originProduct.stockQuantity=1;
  await assert.rejects(register(invalid),{code:"NAVER_INVENTORY_UNSUPPORTED"});
  await assert.rejects(register(),{code:"NAVER_REMOTE_DUPLICATE"});
});

test("Naver requests use seller-code lookup, server auth and lossless product IDs",async()=>{
  const env={NAVER_COMMERCE_CLIENT_ID:"test",NAVER_COMMERCE_CLIENT_SECRET:genSaltSync(4)};
  const client=createNaverCommerce({env,now:()=>123,send:async(url,options)=>{
    const path=new URL(url).pathname;
    if(path.endsWith("/oauth2/token")){
      assert.equal(options.body.get("type"),"SELF");
      assert.equal(options.body.get("timestamp"),"123");
      assert.ok(options.body.get("client_secret_sign"));
      return Response.json({access_token:"fixture"});
    }
    assert.equal(options.headers.Authorization,"Bearer fixture");
    if(path.endsWith("/products/search")){
      assert.deepEqual(JSON.parse(options.body),{searchKeywordType:"SELLER_CODE",sellerManagementCode:"SF-test",page:1,size:1});
      return Response.json({contents:[]});
    }
    assert.ok(path.endsWith("/v2/products"));
    return new Response('{"originProductNo":9007199254740993,"smartstoreChannelProductNo":9007199254740994}');
  }});
  assert.equal(await client.findByCode("SF-test"),false);
  assert.deepEqual(await client.createSoldOutListing(draft),{originId:"9007199254740993",channelId:"9007199254740994"});
});

test("Naver dashboard reads only unanswered questions and recent order changes",async()=>{
  const env={NAVER_COMMERCE_CLIENT_ID:"test",NAVER_COMMERCE_CLIENT_SECRET:genSaltSync(4)};
  const client=createNaverCommerce({env,send:async(url)=>{
    const request=new URL(url);
    if(request.pathname.endsWith("/oauth2/token"))return Response.json({access_token:"fixture"});
    if(request.pathname.endsWith("/qnas")){
      assert.equal(request.searchParams.get("answered"),"false");
      return new Response('{"last":false,"contents":[{"questionId":9007199254740993,"question":"배송 언제?", "answered":false}]}');
    }
    assert.ok(request.searchParams.has("lastChangedFrom"));
    return Response.json({data:{lastChangeStatuses:[{productOrderId:"9007199254740995",lastChangedType:"PAYED",maskedWriterId:"excluded"}]}});
  }});
  assert.equal((await client.unansweredQuestions()).questions[0].id,"9007199254740993");
  assert.equal((await client.unansweredQuestions()).more,true);
  const data=await client.recentOrderChanges();
  assert.equal(data.changes[0].id,"9007199254740995");
  assert.equal(data.changes[0].maskedWriterId,undefined);
});

test("registration cap is enforced under the lease before Naver calls",async()=>{
  const client={findByCode:async()=>assert.fail("limit check must precede provider calls")};
  const state={products:[{id:"apple", name:"사과", price:12000}],settings:{systemMode:"실운영",
    channelListings:{other:{channel:"naver",status:"needs_review"}}}};
  const store={rpc:async()=>{},load:async()=>({state,revision:1})};
  await assert.rejects(registerNaverListing({store,client,productId:"apple",draft,registrationLimit:1}),
    {code:"NAVER_LIMIT_REACHED"});
});

test("Naver customer inquiries are distinct from product Q&A and preserve large IDs",async()=>{
  const env={NAVER_COMMERCE_CLIENT_ID:"test",NAVER_COMMERCE_CLIENT_SECRET:genSaltSync(4)};
  const client=createNaverCommerce({env,now:()=>Date.parse("2026-12-13T01:00:00Z"),send:async(url)=>{
    const request=new URL(url);
    if(request.pathname.endsWith("/oauth2/token"))return Response.json({access_token:"fixture"});
    assert.ok(request.pathname.endsWith("/pay-user/inquiries"));
    assert.equal(request.searchParams.get("startSearchDate"),"2026-12-07");
    assert.equal(request.searchParams.get("answered"),"false");
    return new Response('{"last":false,"content":[{"inquiryNo":9007199254740997,"title":"배송 확인","inquiryContent":"언제 오나요?","answered":false,"customerName":"excluded"}]}');
  }});
  const result=await client.unansweredCustomerInquiries();
  assert.equal(result.questions[0].id,"9007199254740997");
  assert.equal(result.more,true);
  assert.doesNotMatch(JSON.stringify(result),/excluded/);
});
