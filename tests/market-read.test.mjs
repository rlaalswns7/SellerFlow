import test from "node:test";
import assert from "node:assert/strict";
import {genSaltSync} from "bcryptjs";
import {readConfig,readMarketProduct} from "../server/market-read.js";
import {createAutomationHandler} from "../api/automation.js";
import {createSessionValue} from "../api/_auth.js";
const env={SELLERFLOW_RUNTIME_ENABLED:"true",SELLERFLOW_MARKET_READ:"true",SELLERFLOW_READ_CHANNELS:"coupang,naver,auction,gmarket,temu,11st",
 NAVER_COMMERCE_CLIENT_ID:"test",NAVER_COMMERCE_CLIENT_SECRET:genSaltSync(4),TEMU_APP_KEY:"app",TEMU_APP_SECRET:"secret",TEMU_ACCESS_TOKEN:"token",
 COUPANG_VENDOR_ID:"A1",COUPANG_ACCESS_KEY:"fake",COUPANG_SECRET_KEY:"secret",ESM_BRIDGE_ORIGIN:"https://bridge.invalid",
 GMARKET_BRIDGE_TOKEN:"G",AUCTION_BRIDGE_TOKEN:"A",ELEVENST_OPEN_API_KEY:"fake-key"};
const id="1234567890123456789",name="가상 배";
const now=()=>Date.parse("2026-12-20T00:00Z");
const rows={
 coupang:{code:"SUCCESS",data:{sellerProductName:name,sellerProductId:id,vendorId:"A1"}},
 naver:{originProduct:{originProductNo:id,name}},
 temu:{success:true,result:{goodsList:[{goodsId:id,goodsName:name}]}},
 "11st":"<Product><prdNo>"+id+"</prdNo><prdNm><![CDATA["+name+"]]></prdNm></Product>",
 gmarket:{ok:true,market:"gmarket",name,id},auction:{ok:true,market:"auction",name,id}
};
const response=r=>typeof r==="string"?new Response(r):Response.json(r);
for(const [market,row] of Object.entries(rows)){
 test(market+" exact ID, minimal data and request destination",async()=>{
  const calls=[];
  const send=async(url,opts)=>{
   calls.push([url,opts]);
   if(url.endsWith("/oauth2/token"))return Response.json({access_token:"test"});
   return response(row);
  };
  const product=await readMarketProduct({market,id},{env,send,now});
  assert.deepEqual(product,{market,id,name});assert.equal(calls.length,market==="naver"?2:1);
  const [url,o]=calls.at(-1);assert.equal(o.redirect,"error");assert.equal(o.cache,"no-store");
  assert.equal(o.method,market==="temu"?"POST":"GET");
  if(market==="temu"){
   assert.equal(url,"https://openapi-b-global.temu.com/openapi/router");
   const b=JSON.parse(o.body);assert.equal(b.type,"temu.local.goods.list.retrieve");assert.deepEqual(b.goodsIdList,[id]);
   assert.match(b.sign,/^[A-F0-9]{32}$/);assert.equal(b.timestamp,String(now()/1000));assert.ok(!o.body.includes("secret"));
  }else if(market==="coupang"){
   assert.ok(url.endsWith("/seller-products/"+id));assert.match(o.headers.Authorization,/CEA algorithm=HmacSHA256/);
  }else if(market==="naver"){
   assert.ok(url.endsWith("/origin-products/"+id));assert.equal(o.headers.Authorization,"Bearer test");
  }else if(market==="11st"){
   assert.equal(url,"https://api.11st.co.kr/rest/prodservices/product/details/"+id);assert.equal(o.headers.openapikey,"fake-key");
  }else{
   assert.equal(url,"https://bridge.invalid/v1/"+market+"/products/"+id);
   assert.equal(o.headers.Authorization,market==="auction"?"Bearer A":"Bearer G");
  }
 });
 test(market+" refuses mismatched product",async()=>{
  const send=async url=>url.endsWith("token")?Response.json({access_token:"test"}):response(typeof row==="string"?row.replace(id,"9"):JSON.parse(JSON.stringify(row).replaceAll(id,"9")));
  await assert.rejects(readMarketProduct({market,id},{env,send,now}),{code:"PRODUCT_READ_FAILED"});
 });
}
for(const [market,change] of [["constructor",{}],["temu",{TEMU_APP_SECRET:""}],["auction",{ESM_BRIDGE_ORIGIN:"https://bad.invalid/path"}],["11st",{SELLERFLOW_MARKET_READ:"false"}],["gmarket",{SELLERFLOW_READ_CHANNELS:"auction"}]]){
 test(market+" fail closed",async()=>{
  let calls=0;
  await assert.rejects(readMarketProduct({market,id},{env:{...env,...change},send:()=>calls++}));
  assert.equal(calls,0);
 });
}
test("no credential echo or retries on upstream error",async()=>{
 let calls=0;
 const send=async()=>{calls++;throw Error("secret-token");};
 await assert.rejects(readMarketProduct({market:"temu",id},{env,send}),e=>e.code==="PRODUCT_READ_FAILED"&&!e.message.includes("secret"));
 assert.equal(calls,1);assert.ok(!JSON.stringify(readConfig(env)).includes("secret"));
});
test("reject XML entity and duplicate elements",async()=>{
 for(const prefix of ["<!DOCTYPE product>","<prdNo>9</prdNo>"])
 await assert.rejects(readMarketProduct({market:"11st",id},{env,send:async()=>response(prefix+rows["11st"])}));
});
test("authenticated handler checks origin, outage, simulation and actual response",async()=>{
 process.env.SELLERFLOW_ADMIN_PASSWORD="virtual-only";
 const headers={host:"test.invalid",origin:"https://test.invalid",cookie:"sellerflow_admin="+createSessionValue()};
 let calls=0;
 const settings={systemMode:"실운영"};
 const handler=createAutomationHandler({env,store:{load:async()=>({state:{settings}})},marketFetch:async()=>{calls++;return response(rows.temu);}});
 async function run(h=headers,action="market-product"){
  const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
  await handler({method:action==="market-product"?"POST":"GET",query:{action},body:{market:"temu",id},headers:h},res);
  return res;
 }
 assert.equal((await run({...headers,cookie:""})).code,401);
 assert.equal((await run({...headers,origin:"https://other.invalid"})).code,403);
 assert.equal((await run(headers,"market-read-config")).body.channels.temu,"configured");
 settings.apiOutage=true;assert.equal((await run()).code,409);
 settings.apiOutage=false;settings.systemMode="모의";assert.equal((await run()).code,409);
 assert.equal(calls,0);
 settings.systemMode="실운영";assert.deepEqual((await run()).body.product,{market:"temu",name,id});assert.equal(calls,1);
});
for(const market of ["auction","gmarket"])test("server-only GET profile checks site for "+market,async()=>{
 const key=market.toUpperCase();
 const profile={url:"https://example.esmplus.com/demo/{id}",code:"result",success:"OK",id:"item.no",site:"item.site",siteValue:market,name:"item.title"};
 const local={...env,[key+"_READ_PROFILE"]:JSON.stringify(profile),[key+"_READ_JWT"]:"virtual"};
 let calls=0;
 const send=async(url,o)=>{
  calls++;assert.equal(url,profile.url.replace("{id}",id));assert.equal(o.headers.Authorization,"Bearer virtual");
  return response({result:"OK",item:{no:id,title:name,site:calls===1?market:"other"}});
 };
 assert.deepEqual(await readMarketProduct({market,id},{env:local,send}),{market,id,name});
 await assert.rejects(readMarketProduct({market,id},{env:local,send}));
 local[key+"_READ_PROFILE"]=JSON.stringify({...profile,url:"https://example.esmplus.com.bad.invalid/{id}"});
 await assert.rejects(readMarketProduct({market,id},{env:local,send}));
 assert.equal(calls,2);
});
