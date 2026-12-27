import {blockHosted} from "../server/release-lock.js";
import {requireAuth,sameOrigin} from "./_auth.js";
import {createWing,kstDate,normalizeBox} from "../server/wing.js";
import {readiness} from "./coupang-health.js";

// Fail closed on ambiguous flags or monetary values before normalizing a preview.
function natural(v){
  return (typeof v==="number"||typeof v==="string") && /^(0|[1-9]\d*)$/.test(String(v)) && Number.isSafeInteger(Number(v));
}
function validatePreview(box){
  for(const flag of ["splitShipping","preSplitShipped"]){
    if(flag in box && box[flag]!==false)throw new Error("REVIEW");
  }
  for(const item of box.orderItems){
    if(!natural(item.shippingCount)||Number(item.shippingCount)<1 ||
       typeof item.sellerProductName!=="string" ||
       ("canceled" in item && item.canceled!==false))throw new Error("REVIEW");
    for(const k of ["holdCountForCancel","cancelCount"]){
      if(k in item && (!natural(item[k])||Number(item[k])!==0))throw new Error("REVIEW");
    }
    const amount=item.salesPrice===undefined?item.orderPrice:item.salesPrice;
    if(amount && typeof amount==="object"){
      if(!natural(amount.units)||("nanos" in amount && ![0,"0"].includes(amount.nanos))||
        ("currencyCode" in amount && amount.currencyCode!=="KRW"))throw new Error("REVIEW");
    }else if(!natural(amount))throw new Error("REVIEW");
  }
}
export async function readOrders(wing,query={},now=new Date()){
  const today=kstDate(now);
  const from=query.createdAtFrom??kstDate(new Date(now.getTime()-2*86400000));
  const to=query.createdAtTo??today;
  const status=query.status??"ACCEPT";
  const valid=d=>typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  if(!valid(from)||!valid(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>2*86400000 ||
    !["ACCEPT","INSTRUCT"].includes(status))throw new Error("RANGE");
  const boxes=await wing.listOrders({from,to,status});
  const seen=new Set();
  const orders=[];
  for(const box of boxes){
    if(box.status!==status || seen.has(String(box.shipmentBoxId)))throw new Error("CONFLICT");
    validatePreview(box);
    seen.add(String(box.shipmentBoxId));
    for(const row of normalizeBox(box)){
      if(!row.product.trim()||row.cancelHold||row.splitShipping||row.remoteInvoice||
        !Number.isFinite(Date.parse(row.createdAt)))throw new Error("REVIEW");
      const {id,product,option,qty,saleAmount,channelStatus}=row;
      if(!Number.isSafeInteger(saleAmount*qty)||!Number.isSafeInteger(saleAmount))throw new Error("REVIEW");
      orders.push({id,product,option,qty,saleAmount,channelStatus});
    }
  }
  return {orders,from,to,status,boxCount:boxes.length,sourceCount:orders.length};
}

export default async function handler(req,res){
  res.setHeader?.("Cache-Control","private, no-store");
  const state=readiness();
  if((req.method!=="GET"||!state.canRead)&&blockHosted(req,res,"coupang-orders"))return;
  if(req.method!=="GET")return res.status(405).json({ok:false});
  if(!sameOrigin(req)||req.headers?.["sec-fetch-site"]==="cross-site")return res.status(403).json({ok:false});
  if(!requireAuth(req,res))return;
  if(!state.canRead)return res.status(403).json({ok:false,code:"READ_LOCKED",message:"쿠팡 조회가 잠겨 있습니다."});
  try{
    const result=await readOrders(createWing(),req.query);
    return res.status(200).json({ok:true,...result,fetchedAt:new Date().toISOString()});
  }catch(e){
    const range=e.message==="RANGE";
    const message=range?"조회 기간과 상태를 확인하세요.":({
      WING_401:"쿠팡 인증 정보와 서버 시간을 확인하세요.",
      WING_403:"판매자 권한과 등록된 연동 정보를 확인하세요.",
      WING_429:"요청이 많습니다. 잠시 후 다시 확인하세요.",
      CONNECTION_FAILED:"쿠팡 응답을 확인하지 못했습니다."
    })[e.code]||"응답 누락, 중복 또는 취소·분할 가능성이 있어 전체 조회를 보류했습니다.";
    return res.status(range?400:502).json({ok:false,code:"READ_FAILED",message});
  }
}
