import {channelPlan} from "./batch-planning.js";
import {cashProjection} from "./commerce.js";
import {approvalIssues} from "./commerce-control.js";
import {supplyCandidates} from "./operating-decisions.js";
export const manualChecks=[
 "법정대리인의 해당 영업 허락과 마켓별 연령·판매 자격 확인",
 "사업자등록·통신판매업 신고 대상과 처리 결과, 판매자 승인·정산 계좌 확인",
 "상품별 허용 품목·신고 요건, 원산지·생산자·구성·고시 및 사진 사용권 확인",
 "공급 계약, 검수·포장·온도·마감·지연 통지와 반품·보상 비용 분담 확인",
 "주문정보 위탁·보호·파기, 고객 문의와 교환·환불 기준 확인",
 "실제 수수료·배송비·도서산간 비용·정산 주기와 환불 예비금 확인",
 "채널 재고와 공유 물량 대조, 품절 시 판매 중지 및 복구 담당 확인"
];
const won=n=>["number","string"].includes(typeof n)&&/^\d+$/.test(String(n))&&Number.isSafeInteger(Number(n));
export function preflight({product:p,products=[],suppliers=[],settings:s={},orders=[],purchaseBatches=[],purchaseDispatches=[],market,health},now=new Date()){
 const holds=[],automation=[];
 if(!p)return {holds:["검토할 상품 없음"],automation};
 const key="product-"+p.id;
 const plan=channelPlan(p,products,suppliers,s,purchaseBatches,{[market]:1},now);
 holds.push(...plan.issues);
 const farm=suppliers.find(x=>x.active&&x.name===p.supplier);
 const candidate=farm&&supplyCandidates(p,suppliers,s,now,purchaseBatches).find(x=>x.supplier===farm);
 const policy=s.productMarginPolicy?.[key];
 if(!won(p.shippingCost)||!won(p.price)||!won(p.cost)||!["packaging","advertising","expectedLoss","minimum"].every(k=>won(policy?.[k])))
  holds.push("원가·운임·포장비·광고비·예상 손실·최소 이익 입력 확인 (없으면 0)");
 const cash=cashProjection(s.cashScenario??{});
 if(!cash||!won(s.cashScenario?.refundReserve)||!Number(s.cashScenario.refundReserve))holds.push("현금 계획과 환불 예비금 확인");
 else if(candidate?.margin&&cash.available<candidate.cost+candidate.shipping+candidate.margin.reserve)holds.push("가용 자금이 한 건의 발주비와 비용 여유분보다 적음");
 if(orders.some(o=>o.source==="demo"||o.customer==="데모고객"||(!o.source&&/^C1000[1-4]$/.test(o.id))))holds.push("데모 주문 혼재 · 백업 후 운영 자료와 분리");
 if(purchaseDispatches.some(d=>["전송중","결과확인필요"].includes(d.status)))holds.push("기존 발주 전송 결과 확인");
 if(Object.values(s.channelListings??{}).some(x=>["needs_review","submitting"].includes(x?.status)))holds.push("미확정 등록 내역 대조");
 if(s.apiOutage)holds.push("API 장애 상태");
 if(s.privacyMasking!==true)holds.push("개인정보 마스킹 설정 확인");
 if(!health?.dbConfigured||!health.runtimeEnabled)automation.push("서버와 저장소 설정 미확인");
 if(market==="coupang"){
  if(!health?.wingConfigured||!health?.supplierConfigured)automation.push("쿠팡·공급처 설정 미확인");
  if(!p.vendorItemId)automation.push("쿠팡 옵션 ID 연결 확인");
  if(s.commerceApprovalRequired!==true)automation.push("발주 승인 규칙 확인");
  automation.push(...approvalIssues(p,farm,s));
  if(!won(s.serverDailyCostLimit)||!Number(s.serverDailyCostLimit))automation.push("자동발주 한도 없음");
 }else automation.push("이 채널은 자동발주 미지원");
 if(s.systemMode!=="실운영"||!health?.liveEnabled||!s.serverAutomationEnabled)automation.push("실운영 자동화 꺼짐");
 return {holds:[...new Set(holds)],automation,available:plan.available,
   contribution:plan.issues.length||!candidate?.margin?null:candidate.contribution};
}

export function allowSupplierTransfer(settings,items){
 return settings?.systemMode==="실운영"&&settings.apiOutage===false&&
   Array.isArray(items)&&items.length>0&&items.every(o=>o?.source==="coupang"&&
     o.shipmentBoxId&&o.coupangOrderId&&!o.cancelHold&&!o.hold&&!o.marketing);
}
