import { hash } from "bcryptjs";
import { AutomationError, kstDate, parseLosslessJson } from "./wing.js";

const root="https://api.commerce.naver.com/external";
export const naverConfigured=env=>Boolean(env.NAVER_COMMERCE_CLIENT_ID && env.NAVER_COMMERCE_CLIENT_SECRET);
export const marketplaceId=value=>typeof value==="string" ? /^[1-9]\d*$/.test(value) : Number.isSafeInteger(value) && value>0;

export function createNaverCommerce({env=process.env,send=fetch,now=Date.now}={}) {
  async function request(path,options) {
    return send(root+path,{...options,redirect:"error",signal:AbortSignal.timeout(9000)});
  }
  async function authorize() {
    if(!naverConfigured(env))throw new AutomationError("NAVER_NOT_CONFIGURED","스마트스토어 서버 연결 설정이 필요합니다");
    const id=env.NAVER_COMMERCE_CLIENT_ID;
    const timestamp=String(now());
    let signature;
    try{signature=Buffer.from(await hash(`${id}_${timestamp}`,env.NAVER_COMMERCE_CLIENT_SECRET)).toString("base64");}
    catch{throw new AutomationError("NAVER_AUTH_FAILED","스마트스토어 인증 설정을 확인하세요");}
    const response=await request("/v1/oauth2/token",{method:"POST",body:new URLSearchParams({
      client_id:id,timestamp,client_secret_sign:signature,grant_type:"client_credentials",type:"SELF",
    })});
    const data=await response.json();
    if(!response.ok || typeof data.access_token!=="string")throw new AutomationError("NAVER_AUTH_FAILED","스마트스토어 인증에 실패했습니다");
    return {Authorization:`Bearer ${data.access_token}`,"Content-Type":"application/json"};
  }

  return {
    async readOriginProduct(id){
      if(!marketplaceId(id))throw new AutomationError("INVALID_PRODUCT","원상품 번호 확인");
      const headers=await authorize();
      const response=await request("/v2/products/origin-products/"+id,{headers,method:"GET"});
      if(!response.ok)throw new AutomationError("NAVER_READ_FAILED","네이버 상품 조회 실패");
      const data=parseLosslessJson(await response.text());
      if(data.code||data.originProduct?.originProductNo!=null&&String(data.originProduct.originProductNo)!==id)
        throw new AutomationError("PRODUCT_MISMATCH","원상품 정보 확인");
      return data.originProduct?.name;
    },
    async getProductOrder(id){
      if(typeof id!=="string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id))throw new AutomationError("NAVER_INVALID_ORDER_ID","스마트스토어 상품주문번호를 확인하세요");
      const headers=await authorize();
      const response=await request("/v1/pay-order/seller/product-orders/query",{
        method:"POST",headers,body:JSON.stringify({productOrderIds:[id],quantityClaimCompatibility:true}),
      });
      const data=parseLosslessJson(await response.text());
      const rows=Array.isArray(data?.data) ? data.data.filter(row=>String(row?.productOrder?.productOrderId)===id) : [];
      if(!response.ok || rows.length!==1)throw new AutomationError("NAVER_ORDER_DETAIL_FAILED","일치하는 스마트스토어 상품주문을 확인하지 못했습니다");
      return rows[0];
    },
    async recentOrderChanges(){
      const headers=await authorize();
      const end=now();
      const query=new URLSearchParams({lastChangedFrom:new Date(end-3600000).toISOString(),
        lastChangedTo:new Date(end).toISOString(),limitCount:"100"});
      const response=await request("/v1/pay-order/seller/product-orders/last-changed-statuses?"+query,{headers});
      const body=parseLosslessJson(await response.text());
      if(!response.ok || !Array.isArray(body?.data?.lastChangeStatuses))throw new AutomationError("NAVER_ORDERS_FAILED","스마트스토어 주문 변경을 조회하지 못했습니다");
      const changes=body.data.lastChangeStatuses.filter(row=>typeof row?.productOrderId==="string" && /^[A-Za-z0-9_-]{1,64}$/.test(row.productOrderId)).map(row=>({
        id:String(row.productOrderId),type:row.lastChangedType,changedAt:row.lastChangedDate,
        status:row.productOrderStatus,claim:row.claimType,
      }));
      return {changes,more:Boolean(body.data.more)};
    },
    async unansweredCustomerInquiries(){
      const headers=await authorize();
      const end=now();
      const query=new URLSearchParams({page:"1",size:"100",answered:"false",
        startSearchDate:kstDate(new Date(end-6*86400000)),endSearchDate:kstDate(new Date(end))});
      const response=await request("/v1/pay-user/inquiries?"+query,{headers});
      const data=parseLosslessJson(await response.text());
      if(!response.ok || !Array.isArray(data?.content))throw new AutomationError("NAVER_CUSTOMER_INQUIRIES_FAILED","스마트스토어 고객 문의를 읽을 수 없습니다");
      const questions=data.content.filter(row=>row?.answered===false && marketplaceId(row.inquiryNo)).map(row=>({
        id:String(row.inquiryNo),product:String(row.productName ?? "").slice(0,150),
        title:String(row.title ?? "").slice(0,150),question:String(row.inquiryContent ?? "").slice(0,3000),
        createdAt:String(row.inquiryRegistrationDateTime ?? ""),category:String(row.category ?? "").slice(0,40),
      }));
      return {questions,more:data.last===false || Number(data.totalPages)>1};
    },
    async unansweredQuestions(){
      const headers=await authorize();
      const end=now();
      const query=new URLSearchParams({page:"1",size:"100",answered:"false",
        fromDate:new Date(end-7*86400000).toISOString(),toDate:new Date(end).toISOString()});
      const response=await request("/v1/contents/qnas?"+query,{headers});
      const data=parseLosslessJson(await response.text());
      if(!response.ok || !Array.isArray(data?.contents))throw new AutomationError("NAVER_QUESTIONS_FAILED","스마트스토어 상품 문의를 읽을 수 없습니다");
      const questions=data.contents.filter(row=>row?.answered===false && marketplaceId(row.questionId)).map(row=>({
        id:String(row.questionId),product:String(row.productName ?? "").slice(0,150),
        question:String(row.question ?? "").slice(0,3000),createdAt:String(row.createDate ?? ""),
      }));
      return {questions,more:data.last===false || Number(data.totalPages)>1};
    },
    async findByCode(code){
      const headers=await authorize();
      const response=await request("/v1/products/search",{method:"POST",headers,body:JSON.stringify({searchKeywordType:"SELLER_CODE",sellerManagementCode:code,page:1,size:1})});
      const data=parseLosslessJson(await response.text());
      if(!response.ok || !Array.isArray(data.contents))throw new AutomationError("NAVER_SEARCH_FAILED","스마트스토어 상품 조회 결과를 확인하지 못했습니다");
      return data.contents.length>0;
    },
    async createSoldOutListing(draft){
      const headers=await authorize();
      let response;
      try{response=await request("/v2/products",{method:"POST",headers,body:JSON.stringify(draft)});}
      catch{throw new AutomationError("NAVER_RESULT_UNKNOWN","스마트스토어 등록 결과 확인 필요",true);}
      if([400,401,403].includes(response.status))throw new AutomationError("NAVER_REJECTED","스마트스토어가 등록을 거절했습니다. 제출 자료 또는 API 권한을 확인하세요");
      let data;
      try{data=parseLosslessJson(await response.text());}
      catch{throw new AutomationError("NAVER_RESULT_UNKNOWN","스마트스토어 등록 응답을 확인할 수 없습니다",true);}
      if(!response.ok || !marketplaceId(data.originProductNo) || !marketplaceId(data.smartstoreChannelProductNo)){
        throw new AutomationError("NAVER_RESULT_UNKNOWN","스마트스토어 원상품·채널 상품 번호 확인 필요",true);
      }
      return {originId:String(data.originProductNo),channelId:String(data.smartstoreChannelProductNo)};
    },
  };
}
