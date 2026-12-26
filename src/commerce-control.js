export const supplierApprovalKey = supplier => JSON.stringify([supplier.id, supplier.name, supplier.dispatchRecipientId ?? ""]);
export const productApprovalKey = product => JSON.stringify([product.id, product.name, product.option ?? "", product.vendorItemId ?? "", product.supplier ?? ""]);

// One active approval per logical ID. Never infer ordering from legacy arrays.
function approvalId(raw){
  try{
    if(typeof raw!=="string")return null;
    const entry=JSON.parse(raw);
    if(!Array.isArray(entry))return null;
    const id=entry[0];
    return typeof id==="string" || Number.isSafeInteger(id) ? String(id).trim() || null : null;
  }catch{return null;}
}

export function activeApprovals(history){
  const unique=new Map();
  for(const key of Array.isArray(history)?history:[]){
    const id=approvalId(key);
    if(id===null)continue;
    unique.set(id,unique.has(id)&&unique.get(id)!==key ? null : key);
  }
  return new Set([...unique.values()].filter(Boolean));
}

export function reviseApprovals(history,keys,grant){
  const ids=new Set(keys.map(approvalId).filter(Boolean));
  const kept=(Array.isArray(history)?history:[]).filter(raw=>!ids.has(approvalId(raw)));
  if(grant===true)kept.push(...keys.filter(key=>approvalId(key)!==null));
  return [...new Set(kept)];
}

export function approvalIssues(product, supplier, settings) {
  const required=settings.commerceApprovalRequired;
  if (required===undefined || required===false) return [];
  if (required!==true) return ["승인 규칙 형식 확인 필요"];
  const approvals = settings.commerceApprovals ?? {};
  const raw=settings.serverDailyCostLimit;
  const cap=typeof raw==="number" || (typeof raw==="string" && /^\d+$/.test(raw)) ? Number(raw) : NaN;
  const issues = [];
  if (!Number.isSafeInteger(cap) || cap <= 0 || !Number.isSafeInteger(approvals.dailyCap) || cap > approvals.dailyCap) {
    issues.push("현재 일일 발주 한도 승인 필요");
  }
  if (supplier && (!activeApprovals(approvals.suppliers).has(supplierApprovalKey(supplier)))) issues.push("농장 자동발주 승인 필요");
  if (product && (!activeApprovals(approvals.products).has(productApprovalKey(product)))) issues.push("상품 자동발주 승인 필요");
  return issues;
}

const shippingLookupQuestions = new Set([
  "배송조회어디서하나요", "배송조회는어디서하나요", "배송조회방법알려주세요", "운송장번호어디서확인하나요",
]);
export const shippingLookupReply = "안녕하세요. 배송 정보는 쿠팡 앱의 주문목록에서 해당 주문을 선택해 확인하실 수 있습니다.";
export function preapprovedInquiry(settings, content) {
  if (settings.autoShippingLookupReply !== true) return null;
  const normalized = String(content ?? "").trim().replace(/[\s?？.!。！]+/g, "");
  return shippingLookupQuestions.has(normalized) ? shippingLookupReply : null;
}

// Bind confirmation to the displayed question and the provider's order context.
export function inquiryKey(q) {
  if (q.source !== "coupang" || !q.inquiryId || typeof q.content !== "string" || !q.content.trim()) return null;
  if (!Array.isArray(q.providerOrders) || typeof q.providerItem !== "string") return null;
  return JSON.stringify([q.source,String(q.inquiryId),q.content,q.providerItem,q.providerOrders.map(String).sort()]);
}
export function confirmReply(q, displayed, answer) {
  const key=inquiryKey(q);
  if (!key || key!==inquiryKey(displayed) || q.id!==displayed.id || q.status==="답변완료" || !answer?.trim()) return q;
  return {...q, approvedAnswer:answer.trim(), approvedInquiryKey:key, replyReview:false, status:"답변전송대기"};
}
