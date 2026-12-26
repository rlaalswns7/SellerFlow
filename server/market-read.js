import crypto from "node:crypto";
import {createWing,AutomationError,parseLosslessJson} from "./wing.js";
import {createNaverCommerce} from "./naver-commerce.js";

const keys=new Map([
 ["coupang",["COUPANG_VENDOR_ID","COUPANG_ACCESS_KEY","COUPANG_SECRET_KEY"]],
 ["naver",["NAVER_COMMERCE_CLIENT_ID","NAVER_COMMERCE_CLIENT_SECRET"]],
 ["temu",["TEMU_APP_KEY","TEMU_APP_SECRET","TEMU_ACCESS_TOKEN"]],
 ["11st",["ELEVENST_OPEN_API_KEY"]],
 ["gmarket",["ESM_BRIDGE_ORIGIN","GMARKET_BRIDGE_TOKEN"]],
 ["auction",["ESM_BRIDGE_ORIGIN","AUCTION_BRIDGE_TOKEN"]]
]);
const enabled=(env,market)=>env.SELLERFLOW_MARKET_READ==="true"&&
 String(env.SELLERFLOW_READ_CHANNELS||"").split(",").map(x=>x.trim()).includes(market);
// Only use a contract supplied by the server operator. Never infer an ESM path or site code.
function esmProfile(env,market){
 const prefix=market==="auction"?"AUCTION":"GMARKET";
 const raw=env[prefix+"_READ_PROFILE"];
 if(raw!==undefined){
  const profile=JSON.parse(raw);
  const url=new URL(profile.url);
  if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash||
    !/^(?:[a-z0-9-]+\.)+(?:gmarket\.com|gmarket\.co\.kr|auction\.co\.kr|esmplus\.com)$/.test(url.hostname)||
    profile.url.split("{id}").length!==2||!env[prefix+"_READ_JWT"]?.trim()||
    !["code","id","name","site"].every(k=>typeof profile[k]==="string"&&/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+){0,6}$/.test(profile[k]))||
    ![profile.success,profile.siteValue].every(v=>typeof v==="string"&&v.trim()))throw Error();
  return {...profile,token:env[prefix+"_READ_JWT"]};
 }
 const url=new URL(env.ESM_BRIDGE_ORIGIN);
 if(url.protocol!=="https:"||url.origin!==env.ESM_BRIDGE_ORIGIN||url.port||
   !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)||!env[prefix+"_BRIDGE_TOKEN"]?.trim())throw Error();
 return {url:url.origin+"/v1/"+market+"/products/{id}",token:env[prefix+"_BRIDGE_TOKEN"],
  code:"ok",success:"true",id:"id",name:"name",site:"market",siteValue:market,bridge:true};
}
function field(data,path){
 const value=path.split(".").reduce((v,k)=>v&&typeof v==="object"&&Object.hasOwn(v,k)?v[k]:undefined,data);
 if(!["string","boolean","number"].includes(typeof value))throw Error();
 return value;
}
function configured(env,market){
 if(["gmarket","auction"].includes(market))try{esmProfile(env,market);return true;}catch{return false;}
 if(!keys.get(market)?.every(k=>typeof env[k]==="string"&&!!env[k].trim()))return false;

 return true;
}
export function readConfig(env){
 return Object.fromEntries([...keys.keys()].map(k=>[k,!enabled(env,k)?"disabled":configured(env,k)?"configured":"missing"]));
}
function temuRequest(env,id,now){
 const data={type:"temu.local.goods.list.retrieve",app_key:env.TEMU_APP_KEY,access_token:env.TEMU_ACCESS_TOKEN,
 timestamp:String(Math.floor(now()/1000)),goodsIdList:[id],pageSize:1,data_type:"JSON"};
 const parts=Object.keys(data).sort().map(k=>k+(typeof data[k]==="string"?data[k]:JSON.stringify(data[k]))).join("");
 const sign=crypto.createHash("md5").update(env.TEMU_APP_SECRET+parts+env.TEMU_APP_SECRET).digest("hex").toUpperCase();
 return JSON.stringify({...data,sign});
}
// Restricted XML subset. Reject declarations for entities, ambiguous fields and non-product replies.
function elevenName(xml,id){
 if(/<!DOCTYPE|<!ENTITY|<resultCode\b|<error\b|\uFFFD/i.test(xml))throw Error();
 function field(tag){
  const matches=[...xml.matchAll(new RegExp("<"+tag+">(<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|[^<]*)</"+tag+">","g"))];
  if(matches.length!==1)throw Error();
  const s=matches[0][1].trim();
  return s.startsWith("<![CDATA[")?s.slice(9,-3):s.replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&amp;","&");
 }
 if(field("prdNo")!==id)throw Error();
 return field("prdNm");
}
export async function readMarketProduct({market,id},{env,send=fetch,now=Date.now}){
 if(!keys.has(market)||typeof id!=="string"||
   !(market==="auction"?/^[A-Z0-9]{1,25}$/:/^[1-9]\d{0,24}$/).test(id))
   throw new AutomationError("INVALID_MARKET_PRODUCT","마켓과 상품 번호를 확인하세요.");
 if(!enabled(env,market)||!configured(env,market))throw new AutomationError("READ_DISABLED","조회가 꺼져 있거나 서버 설정이 부족합니다.");
 const fetchSafe=async(url,init)=>{
   const response=await send(url,{...init,redirect:"error",cache:"no-store",signal:init.signal??AbortSignal.timeout(9000)});
   if(!response.ok||response.redirected||Number(response.headers?.get("content-length"))>4000000)throw Error();
   const chunks=[];let length=0;
   for await(const chunk of response.body){
    length+=chunk.byteLength;
    if(length>4000000)throw Error();
    chunks.push(chunk);
   }
   const bytes=Buffer.concat(chunks);
   return new Response(bytes,{headers:{"content-type":response.headers.get("content-type")||""}});
 };
 try{
  let name;
  if(market==="coupang")name=await createWing({env,fetchImpl:fetchSafe,now:()=>new Date(now())}).readSellerProduct(id);
  else if(market==="naver")name=await createNaverCommerce({env,send:fetchSafe,now}).readOriginProduct(id);
  else if(market==="temu"){
   const res=await fetchSafe("https://openapi-b-global.temu.com/openapi/router",{method:"POST",headers:{"Content-Type":"application/json"},body:temuRequest(env,id,now)});
   const d=parseLosslessJson(await res.text()),list=d.result?.goodsList;
   if(d.success!==true||!Array.isArray(list)||list.length!==1||String(list[0].goodsId)!==id)throw Error();
   name=list[0].goodsName;
  }else if(market==="11st"){
   const res=await fetchSafe("https://api.11st.co.kr/rest/prodservices/product/details/"+id,{method:"GET",headers:{openapikey:env.ELEVENST_OPEN_API_KEY,Accept:"application/xml"}});
   const bytes=await res.arrayBuffer();
   const charset=/euc-kr|cp949/i.test(res.headers.get("content-type")+new TextDecoder().decode(bytes.slice(0,120)))?"euc-kr":"utf-8";
   name=elevenName(new TextDecoder(charset,{fatal:true}).decode(bytes),id);
  }else{
   const profile=esmProfile(env,market);
   const res=await fetchSafe(profile.url.replace("{id}",id),{method:"GET",headers:{Authorization:"Bearer "+profile.token}});
   const d=parseLosslessJson(await res.text());
   if(String(field(d,profile.code))!==profile.success||String(field(d,profile.site))!==profile.siteValue||
      String(field(d,profile.id))!==id||(profile.bridge&&d.ok!==true))throw Error();
   name=field(d,profile.name);
  }
  if(typeof name!=="string"||!name.trim()||name.length>300||/[\x00-\x1f]/.test(name))throw Error();
  return {market,id,name:name.trim()};
 }catch{throw new AutomationError("PRODUCT_READ_FAILED","상품을 확인하지 못했어요. 연결 권한과 상품 번호·응답 형식을 확인하세요.");}
}
