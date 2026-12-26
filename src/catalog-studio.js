import {packageIssues} from "./package-check.js";
export {channels} from "./channel-support.js";

const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;",
})[char]);

export function imageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function catalogKey(product,facts){
  return JSON.stringify([product?.id,product?.name,product?.option,product?.weight,product?.price,product?.stockout,product?.active,facts]);
}

export function weightConflict(option,weight){
  return packageIssues({option},{weight}).length>0;
}

export function catalogReadiness(product, facts = {}, profile) {
  const checks = {
    상품명: product?.name,
    "판매가": Number.isSafeInteger(Number(product?.price)) && Number(product.price) > 0,
    원산지: facts.origin,
    "구성·중량": facts.weight,
    "보관 방법": facts.storage,
    "배송 안내": facts.shipping,
    "대표 이미지": imageUrl(facts.image),
  };
  return Object.keys(checks).filter(key => !String(checks[key] || "").trim()).concat(packageIssues(product,facts,profile?.originProduct?.detailAttribute?.productInfoProvidedNotice));
}

export function detailHtml(product, facts) {
  const title = escape(product.name);
  const option=String(product.option??"").trim();
  const photo = imageUrl(facts.image);
  const row = (label, value) => value?.trim() ? `<tr><th scope="row" style="text-align:left;padding:14px;background:#eef3ec">${label}</th><td style="padding:14px;border-bottom:1px solid #e0e7dd">${escape(value)}</td></tr>` : "";
  return `<div style="overflow-wrap:anywhere;max-width:860px;margin:auto;font-family:system-ui,sans-serif;color:#15271d;background:#fff">
  <div style="padding:36px 24px;background:#153a2d;color:#fff;text-align:center">
    ${facts.origin?.trim() ? `<p style="margin:0;color:#ccdfce">${escape(facts.origin)}</p>` : ""}
    <h1 style="font-size:clamp(26px,6vw,50px);margin:12px 0">${title}</h1>
    <p style="margin:0">${escape(facts.weight)}</p>
  </div>
  ${photo ? `<img src="${escape(photo)}" alt="${title}" style="width:100%;height:auto;display:block">` : ""}
  <div style="padding:28px 24px">
    ${facts.description?.trim() ? `<p style="font-size:18px;line-height:1.8;white-space:pre-wrap">${escape(facts.description)}</p>` : ""}
    <h2>상품 정보</h2>
    <table style="width:100%;border-collapse:collapse">${option && option!==facts.weight?row("선택 옵션",option):""}${row("원산지",facts.origin)}${row("구성·중량",facts.weight)}${row("보관 방법",facts.storage)}${row("배송 안내",facts.shipping)}</table>
  </div></div>`;
}

export function buildNaverDraft(product, facts, profile) {
  const missing = catalogReadiness(product, facts, profile);
  if (missing.length) throw Error(`필수 정보 확인 · ${missing.join(", ")}`);
  const origin = profile?.originProduct;
  if (!origin?.leafCategoryId || !origin.deliveryInfo || !origin.detailAttribute) {
    throw Error("카테고리·배송·고시가 포함된 스마트스토어 프로필이 필요해요.");
  }
  return {originProduct:{...origin, name:product.name,salePrice:Number(product.price),stockQuantity:0, detailContent:detailHtml(product,facts),
    images:{...origin.images,representativeImage:{url:imageUrl(facts.image)}}},
    smartstoreChannelProduct:{...profile.smartstoreChannelProduct}};
}

export function registrationCapacity(listings, cap) {
  const used = Object.values(listings ?? {}).filter(row=>row?.channel==="naver" && row.status!=="rejected").length;
  const limit = Number.isSafeInteger(cap) && cap>0 ? cap : null;
  return {used, limit, remaining:limit===null ? null : Math.max(0,limit-used)};
}

export async function submitCatalogBatch(payloads,send,report=()=>{}) {
  const results=[];
  for(const payload of payloads){
    try{
      const {ok,data}=await send(payload);
      const registered=ok && data.ok && data.listing?.status==="registered";
      results.push({id:payload.productId,status:registered?"등록 응답 수신":data.message || data.listing?.message || "결과 확인 필요"});
      report(results.slice());
      if(!registered)break;
    }catch{
      results.push({id:payload.productId,status:"응답 확인 필요 · 남은 요청 중지"});
      report(results.slice());
      break;
    }
  }
  return results;
}
