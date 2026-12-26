import test from "node:test";
import assert from "node:assert/strict";
import {runFulfillmentRehearsal,naverFulfillmentPreview} from "../server/fulfillment-verification.js";

test("isolated rehearsal exercises purchase, supplier receipt, invoice and duplicate protection",async()=>{
  const report=await runFulfillmentRehearsal();
  assert.equal(report.mode,"sandbox");
  assert.equal(report.stages.length,8);
  assert.ok(report.stages.every(row=>row.passed));
});

test("read-only Naver check withholds private fields, invalid claims and unmatched SKUs",()=>{
  const result=naverFulfillmentPreview({productOrder:{productOrderId:"ABC123",productId:"85",
    productOrderStatus:"PAYED",quantity:2,remainQuantity:1,remainPaymentAmount:15000,
    shippingAddress:{name:"private",baseAddress:"private",zipCode:"private",tel1:"private"}},cancel:{status:"requested"}},
    {settings:{},products:[],suppliers:[]});
  assert.ok(result.issues.includes("활성 상품 연결 확인 필요"));
  assert.ok(result.issues.includes("결제·클레임·잔여 수량 확인 필요"));
  assert.equal(result.quantity,null);
  assert.doesNotMatch(JSON.stringify(result),/private/);
});

test("read-only preview accepts a matched approved order with current allocation and sufficient margin",()=>{
  const product={id:1,name:"사과",supplier:"농장",cost:8000,shippingCost:3000};
  const supplier={id:1,name:"농장",active:true,dispatchEnabled:true,dispatchRecipientId:"route"};
  const settings={naverFulfillmentFeeRate:12,serverDailyCostLimit:30000,commerceApprovalRequired:true,
    commerceApprovals:{dailyCap:30000,products:[JSON.stringify([1,"사과","","","농장"])],suppliers:[JSON.stringify([1,"농장","route"])]},
    channelListings:{a:{channel:"naver",status:"registered",channelId:"85",productId:"1"}},
    supplyGuard:{"product-1":true},
    supplyObservations:{"product-1":[{supplierId:"1",date:"2026-12-13",cost:8000,shipping:3000,stock:1}]},
  };
  const result=naverFulfillmentPreview({productOrder:{productOrderId:"ABC123",productId:"85",
    productOrderStatus:"PAYED",quantity:1,remainQuantity:1,remainPaymentAmount:20000,
    shippingAddress:{name:"private",baseAddress:"private",zipCode:"private",tel1:"private"}}},
    {settings,products:[product],suppliers:[supplier]},new Date("2026-12-13T03:00:00Z"));
  assert.deepEqual(result.issues,[]);
  assert.equal(result.estimatedContribution,6600);
  assert.doesNotMatch(JSON.stringify(result),/private/);
});

test("Naver detail adapter uses the documented read route and exact string ID",async()=>{
  const {createNaverCommerce}=await import("../server/naver-commerce.js");
  const {genSaltSync}=await import("bcryptjs");
  const id="900719925474099303";
  const client=createNaverCommerce({env:{NAVER_COMMERCE_CLIENT_ID:"test",NAVER_COMMERCE_CLIENT_SECRET:genSaltSync(4)},
    send:async(url,options)=>{
      if(url.endsWith("/oauth2/token"))return Response.json({access_token:"fixture"});
      assert.ok(url.endsWith("/seller/product-orders/query"));
      assert.deepEqual(JSON.parse(options.body),{productOrderIds:[id],quantityClaimCompatibility:true});
      return Response.json({data:[{productOrder:{productOrderId:id}}]});
    },
  });
  assert.equal((await client.getProductOrder(id)).productOrder.productOrderId,id);
});
