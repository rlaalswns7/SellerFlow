import {supports} from "../src/channel-support.js";
import {packageIssues} from "../src/package-check.js";
import { registrationCapacity,detailHtml,catalogReadiness } from "../src/catalog-studio.js";
import crypto from "node:crypto";
import { AutomationError } from "./wing.js";

export function listingDraft(product,draft,code,facts={}) {
  const origin=draft?.originProduct;
  if([draft,origin].some(row=>row && ["channel","source"].some(key=>Object.hasOwn(row,key) && !supports(row[key],"register-naver"))))
    throw new AutomationError("CHANNEL_CONFLICT","스마트스토어 전용 등록 자료인지 확인하세요");
  const price=Number(product.price);
  if(!origin || typeof origin.detailContent!=="string" || !origin.detailContent.trim() ||
     typeof origin.leafCategoryId!=="string" || !/^\d+$/.test(origin.leafCategoryId) ||
     !/^https:\/\//.test(origin.images?.representativeImage?.url ?? "") ||
     !origin.deliveryInfo || !origin.detailAttribute || !Number.isSafeInteger(price) || price<=0) {
    throw new AutomationError("NAVER_DRAFT_INVALID","카테고리·상세설명·대표 이미지·배송·고시 정보와 상품 가격을 확인하세요");
  }
  if(origin.detailAttribute.optionInfo || origin.optionInfo || origin.stockQuantity>0 || !product.name) {
    throw new AutomationError("NAVER_INVENTORY_UNSUPPORTED","현재 등록은 재고 0인 단일 옵션 상품만 지원합니다");
  }
  const issues=packageIssues(product,facts,origin.detailAttribute.productInfoProvidedNotice);
  if(origin.detailAttribute.productInfoProvidedNotice?.productInfoProvidedNoticeType==="FOOD" &&
     (catalogReadiness(product,facts).length || origin.detailContent!==detailHtml(product,facts)))
    issues.push("서버 상품 정보로 상세페이지를 다시 생성하세요");
  if(issues.length)throw new AutomationError("NAVER_DRAFT_INVALID",issues.join(", "));
  return {
    originProduct:{
      ...origin,name:String(product.name),salePrice:price,statusType:"SALE",stockQuantity:0,
      detailAttribute:{...origin.detailAttribute,sellerCodeInfo:{...origin.detailAttribute.sellerCodeInfo,sellerManagementCode:code}},
    },
    smartstoreChannelProduct:{...draft.smartstoreChannelProduct},
  };
}

export async function registerNaverListing({store,client,productId,draft,registrationLimit,now=()=>new Date()}) {
  if(typeof productId!=="string" || productId.length>120 || !draft || typeof draft!=="object" ||
     Buffer.byteLength(JSON.stringify(draft))>180000)throw new AutomationError("NAVER_DRAFT_INVALID","등록 초안이 없거나 크기를 초과했습니다");
  const owner=crypto.randomUUID();
  const key=`naver-${productId}`;
  const code="SF-"+crypto.createHash("sha256").update(key).digest("hex").slice(0,26);
  await store.rpc("lease",{owner});
  try {
    const loaded=await store.load();
    const state=loaded.state;
    if(state?.settings?.systemMode!=="실운영" || state.settings.apiOutage)throw new AutomationError("NAVER_WRITES_PAUSED","실운영 모드와 서버 장애 상태를 확인하세요");
    const product=state?.products?.find(row=>String(row.id)===productId);
    if(!product || product.active===false)throw new AutomationError("NAVER_PRODUCT_REQUIRED","서버에 저장된 활성 상품을 선택하세요");
    state.settings ||= {};
    state.settings.channelListings ||= {};
    const listings=state.settings.channelListings;
    if(typeof listings!=="object" || Array.isArray(listings))throw new AutomationError("NAVER_REGISTRY_INVALID","서버의 판매 채널 등록 기록을 확인하세요");
    if(listings[key] && listings[key].status!=="rejected")throw new AutomationError("NAVER_ALREADY_REQUESTED","이미 등록했거나 이전 등록 결과를 확인해야 합니다");
    if(registrationCapacity(listings,registrationLimit).remaining===0)throw new AutomationError("NAVER_LIMIT_REACHED","SellerFlow 스마트스토어 등록 한도에 도달했습니다");
    const payload=listingDraft(product,draft,code,state.settings.catalogFacts?.["product-"+productId]);
    if(await client.findByCode(code))throw new AutomationError("NAVER_REMOTE_DUPLICATE","같은 관리코드가 검색됐습니다. 스마트스토어에서 등록 상태를 확인하세요");
    const base={channel:"naver",productId,code,updatedAt:now().toISOString()};
    listings[key]={...base,status:"submitting"};
    const reserved=await store.save(state,loaded.revision,owner);
    let outcome;
    try {
      const ids=await client.createSoldOutListing(payload);
      outcome={...base,status:"registered",...ids};
    }catch(error){
      outcome={...base,status:["NAVER_REJECTED","NAVER_AUTH_FAILED"].includes(error.code)?"rejected":"needs_review",
        message:error.code==="NAVER_REJECTED" ? error.message : "스마트스토어 등록 여부를 확인하세요"};
    }
    listings[key]=outcome;
    await store.save(state,reserved.revision,owner);
    return outcome;
  } finally { await store.rpc("release",{owner}).catch(()=>{}); }
}
