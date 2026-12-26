import {inventorySnapshot} from "./inventory.js";
import { isDeepStrictEqual } from "node:util";
import {supports} from "../src/channel-support.js";
import { supplyGate } from "../src/operating-decisions.js";
import crypto from "node:crypto";
import { approvalIssues, preapprovedInquiry, inquiryKey } from "../src/commerce-control.js";
import { inquiryDraft, supplierEconomics } from "../src/commerce.js";
import XLSX from "xlsx-js-style";
import { invoiceValueIssues, fulfillmentIssues, csBlockedIds, mergeSyncedOrder, safeFileName, safeSheetName, planInvoiceImport } from "../src/reliability.js";
import { AutomationError, normalizeBox, wingCourier, kstDate } from "./wing.js";

export const jobId = (kind, key) => crypto.createHash("sha256").update(`${kind}:${key}`).digest("hex");
const copy = value => JSON.parse(JSON.stringify(value));
export function matchProduct(order, products) {
  const byId = order.coupangVendorItemId ? products.filter(p => String(p.vendorItemId || "") === order.coupangVendorItemId) : [];
  const candidates = byId.length ? byId : products.filter(p => !p.vendorItemId && p.name === order.product && (!p.option || p.option === order.option));
  return candidates.length === 1 ? candidates[0] : null;
}
function providerContext(row) {
  return {source:"coupang", inquiryId:String(row.inquiryId), content:row.content,
    providerOrders:(row.orderIds ?? []).map(String), providerItem:String(row.vendorItemId ?? "")};
}
function replyAnswer(q,settings) {
  const key=inquiryKey(q);
  if (!key || q.replyReview || q.status==="답변완료" || q.serverSentAt) return null;
  if (q.approvedAnswer) return key===q.approvedInquiryKey ? q.approvedAnswer : null;
  return preapprovedInquiry(settings,q.content);
}
function init(state) {
  const s = copy(state);
  for (const key of ["orders","products","suppliers","invoices","purchaseBatches","purchaseDispatches","inquiries","returnCases","csLogs","invoiceLogs","activityLogs","notifications","marketingLogs"]) s[key] ||= [];
  s.settings ||= {};
  return s;
}
function trace(state, type, message, now) {
  state.activityLogs.unshift({ id: crypto.randomUUID(), time: now().toISOString(), type, message, actor: "서버 자동화" });
  state.activityLogs = state.activityLogs.slice(0,250);
}
function wingRecord(rows,field,id,localId){
  const matches=rows.filter(row=>row.source==="coupang" && String(row[field])===String(id));
  const local=matches[0]?.id??localId;
  if(matches.length>1 || rows.some(row=>row!==matches[0] && row.id===local))
    throw new AutomationError("CHANNEL_CONFLICT","판매 채널 또는 내부 식별자 중복 확인 필요");
  return matches[0];
}
function uniqueTarget(rows,row,field,kind){
  return supports(row?.source,kind) && !!row.id && !!row[field] &&
    rows.filter(r=>r.id===row.id).length===1 &&
    rows.filter(r=>r.source===row.source && String(r[field])===String(row[field])).length===1;
}
// Compare entire normalized shipments before local IDs or supplier fields change.
function distinctShipments(boxes) {
  const seen = new Map();
  for (const box of boxes) {
    const rows = normalizeBox(box);
    const key = rows[0].shipmentBoxId;
    const items = new Map(rows.map(row => [row.id, row]));
    if (seen.has(key)) {
      if (!isDeepStrictEqual(seen.get(key), items))
        throw new AutomationError("SHIPMENT_CONFLICT", "같은 배송번호의 조회 결과가 달라 이번 동기화를 중단했습니다. 재조회 후에도 반복되면 주문 변경 내역을 확인하세요.");
    } else seen.set(key, items);
  }
  return seen.values();
}
export function mergeBoxes(state, boxes) {
  const next = init(state);
  for (const items of distinctShipments(boxes)) for (const row of items.values()) {
    const exact = wingRecord(next.orders,"id",row.id,row.id);
    const legacy = next.orders.filter(o => o.source === "coupang" && o.coupangOrderId === row.coupangOrderId && o.coupangVendorItemId === row.coupangVendorItemId && (!o.shipmentBoxId || o.shipmentBoxId === row.shipmentBoxId));
    if (!exact && legacy.length > 1) throw new AutomationError("AMBIGUOUS_LEGACY", "이전 주문 식별자가 겹칩니다. 수동 정리가 필요합니다");
    const old = exact || legacy[0];
    const legacyConflict = !old && next.orders.some(o => o.source === "coupang" && o.coupangOrderId === row.coupangOrderId && o.coupangVendorItemId === row.coupangVendorItemId && (o.purchaseBatchId || o.purchaseStatus === "발주완료"));
    if (old) row.id = old.id;
    const product = matchProduct(row, next.products);
    row.supplier = product?.supplier || "미연결";
    row.purchaseStatus = row.supplier === "미연결" ? "도매처 연결 필요" : "발주대기";
    if (legacyConflict) { row.hold=true; row.holdReason="이전 발주와 배송번호가 다릅니다. 재발주 전 확인 필요"; }
    if (old) next.orders[next.orders.indexOf(old)] = mergeSyncedOrder(old, row);
    else next.orders.push(row);
  }
  return next;
}
const purchaseEconomics=(p,settings,order)=>
  supplierEconomics(p,settings,order.saleAmount,order.qty,p?.feeRate ?? 10);
// Bind queued work to a specific commercial agreement. Do not hash customer data.
function purchaseIntent(order,state,date){
  const product=matchProduct(order,state.products);
  const supplier=state.suppliers.find(row=>row.name===order.supplier);
  const terms=state.settings.productMarginPolicy?.[`product-${product?.id}`];
  const extra=terms?.shippingEvery || terms?.packagingBasis || terms?.expectedLossBasis
    ? [terms.shippingEvery,terms.packagingBasis,terms.expectedLossBasis,purchaseEconomics(product,state.settings,order)] : [];
  return jobId("terms-v1",JSON.stringify([kstDate(date),order.coupangOrderId,order.shipmentBoxId,
    order.coupangVendorItemId,order.saleAmount,order.qty,product?.id,product?.cost,
    product?.shippingCost,product?.feeRate,product?.supplierProductName,product?.vendorProductName,
    product?.supplier,supplier?.id,supplier?.dispatchRecipientId,...extra]));
}
function sameBox(rows,order){
  const row=rows[0];
  return rows.length===1 && row.shipmentBoxId===order.shipmentBoxId &&
    row.coupangOrderId===order.coupangOrderId && row.coupangVendorItemId===order.coupangVendorItemId &&
    row.qty===order.qty && row.saleAmount===order.saleAmount && row.product===order.product &&
    row.option===order.option && !row.cancelHold && !row.splitShipping;
}
export function purchaseIssues(order, state, now = new Date(), plannedCost = 0, plannedUnits = 0) {
  const p = matchProduct(order,state.products), supplier = state.suppliers.find(s => s.name === order.supplier), settings = state.settings;
  const issues = [...approvalIssues(p, supplier, settings), ...supplyGate(p,supplier,settings,state.purchaseBatches ?? [],order.qty,now,plannedUnits,jobId("purchase",order.shipmentBoxId))];
  if(p && (p.supplier!==order.supplier || state.suppliers.filter(row=>row.name===order.supplier).length!==1))
    issues.push("공급처 변경 또는 동명 농장 확인 필요");
  if(state.purchaseBatches?.some(batch=>batch.status!=="취소" && batch.orderIds?.includes(order.id)))
    issues.push("기존 발주서에 포함된 주문");
  if(!order.shipmentBoxId || state.orders.filter(row=>row.id===order.id).length!==1)
    issues.push("주문 식별자 누락 또는 중복");
  const validCost=value=>["number","string"].includes(typeof value) && Number.isSafeInteger(Number(value)) && Number(value)>0;
  if(Object.values(settings.serverCostReservations ?? {}).some(row=>!row || !validCost(row.cost) || !row.date) ||
    (state.purchaseBatches ?? []).some(row=>row.serverCreated && row.status!=="취소" &&
      (!row.costDate || (row.costDate===kstDate(now) && !validCost(row.purchaseCost)))))
    issues.push("발주 원가 기록 손상 확인 필요");
  if (order.source !== "coupang") issues.push("실제 쿠팡 주문 아님");
  if (order.marketing || order.hold || order.cancelHold || csBlockedIds(state.returnCases).has(order.id) || (state.returnCases || []).some(c => (c.orderId === order.id || c.linkedOrderIds?.includes(order.id)) && !c.processed)) issues.push("보류·취소·CS 확인 필요");
  if (!["ACCEPT","INSTRUCT"].includes(order.channelStatus) || order.splitShipping) issues.push("발주 가능한 원격 주문 상태가 아님");
  if (!p || p.active === false || p.stockout || p.automationMode === "수동검토" && !order.manualApproved) issues.push("상품 연결·자동화 규칙 확인 필요");
  if (!supplier?.active || supplier.dispatchEnabled !== true || !supplier.dispatchRecipientId) issues.push("도매처 자동전송 설정 필요");
  if (String(supplier?.holidays || "").split(",").map(x=>x.trim()).includes(kstDate(now))) issues.push("도매처 휴무일");
  if (!order.customer || !order.phone || String(order.address || "").length < 8 || !order.postCode) issues.push("수취 정보 누락");
  if (!settings.senderName || !settings.senderPhone || !settings.senderAddress) issues.push("발신자 설정 필요");
  if (!Number.isSafeInteger(order.qty) || order.qty < 1) issues.push("수량 오류");
  const amount = Number(order.saleAmount) * order.qty;
  const economics = purchaseEconomics(p,settings,order);
  const cost = economics?.purchaseCost;
  const floor = Number(settings.serverMinContribution ?? 0);
  if (!economics || !Number.isSafeInteger(floor) || floor < 0) issues.push("원가·마진 확인 필요");
  else if (economics.contribution < Math.max(floor, economics.minimum)) issues.push("자동발주 최소 이익 미달");
  if (amount >= Number(settings.highValueThreshold || 100000) || order.qty >= Number(settings.bulkQtyThreshold || 5)) issues.push("고가·다량 수동 확인 필요");
  const limit = Number(settings.serverDailyCostLimit || 0);
  const reservations = Object.entries(settings.serverCostReservations || {}).filter(([key,r]) => key !== jobId("purchase",order.shipmentBoxId) && r?.date === kstDate(now)).reduce((sum,[,r])=>sum+Number(r.cost || 0),0);
  const spent = reservations + (state.purchaseBatches || []).filter(b => b.serverCreated && b.costDate === kstDate(now) && b.status !== "취소").reduce((n,b)=>n+Number(b.purchaseCost || 0),0);
  if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(spent) || limit <= 0 || spent + cost + plannedCost > limit) issues.push("일일 발주 원가 한도 확인 필요");
  if (order.purchaseBatchId || order.purchaseStatus !== "발주대기") issues.push("이미 발주했거나 대기 대상이 아님");
  if (order.qty < Number(supplier?.minOrderQty || 1) || amount < Number(supplier?.minOrderAmount || 0)) issues.push("도매처 최소 주문 기준 미달");
  if (state.orders.filter(o=>o.shipmentBoxId === order.shipmentBoxId && o.source === "coupang").length !== 1) issues.push("묶음·분리배송은 수동 확인 필요");
  return [...new Set(issues)];
}
// Read only the stored snapshot. No provider reads, leases, acknowledgements or writes.
export async function inspectSaved(store,now=new Date()){
  const loaded=await store.load();
  if(!loaded?.exists||!loaded.state||!Array.isArray(loaded.state.orders)||!loaded.state.settings)
    throw new AutomationError("NO_STATE","저장된 주문과 설정을 확인하세요.");
  const state=init(loaded.state);
  const {jobs,blocked}=planJobs(state,now);
  return {ok:true,scope:"stored",revision:loaded.revision,dryRun:true,
    planned:jobs.map(({kind})=>({kind})),blocked:blocked.map(({id,issues})=>({id,issues}))};
}
export function planJobs(state, now = new Date()) {
  const jobs = [], blocked = [];
  let plannedCost = 0;
  const plannedSupply=new Map();
  for (const order of state.orders) {
    if (!supports(order.source,"purchase") || order.marketing) continue;
    if (order.purchaseStatus === "도매처 연결 필요" && ["ACCEPT", "INSTRUCT"].includes(order.channelStatus)) {
      blocked.push({ id: order.id, issues: ["도매처 연결 필요"] });
      continue;
    }
    if (order.purchaseStatus !== "발주대기") continue;
    const product = matchProduct(order,state.products);
    const supplyKey=JSON.stringify([product?.id,order.supplier]);
    const plannedUnits=plannedSupply.get(supplyKey) ?? 0;
    const issues = purchaseIssues(order,state,now,plannedCost,plannedUnits);
    if (issues.length) { blocked.push({ id:order.id, issues }); continue; }
    const id = jobId("purchase", order.shipmentBoxId);
    if (state.settings.serverCostReservations?.[id]?.date !== kstDate(now)) {
      plannedCost += purchaseEconomics(product,state.settings,order).purchaseCost;
      plannedSupply.set(supplyKey,plannedUnits+order.qty);
    }
    jobs.push({ id,kind:"purchase",payload:{ intent:purchaseIntent(order,state,now),orderId:order.id, shipmentBoxId:order.shipmentBoxId, qty:order.qty, supplier:order.supplier } });
  }
  for (const invoice of state.invoices) {
    if (invoice.status !== "등록대기") continue;
    const order = state.orders.find(o=>o.id === invoice.id);
    const issues = fulfillmentIssues(order,invoice,state.returnCases);
    if (!order || !supports(order.source,"invoice") || state.orders.filter(o=>o.id===invoice.id).length!==1 || state.invoices.filter(i=>i.id===invoice.id).length!==1 || order.cancelHold || order.splitShipping || (state.returnCases || []).some(c => !c.processed && (c.orderId === order.id || c.linkedOrderIds?.includes(order.id)))) issues.push("실제 주문 상태 확인 필요");
    if (order && state.orders.filter(o=>o.source === "coupang" && o.shipmentBoxId === order.shipmentBoxId).length !== 1) issues.push("묶음·분리배송 자동등록 미지원");
    issues.push(...invoiceValueIssues(invoice.carrier,invoice.invoice));
    const purchase = state.purchaseBatches?.find(batch => batch.id === order?.purchaseBatchId);
    if (purchase?.deliveries?.[order?.supplier]?.supplyConfirmation?.needsReview) {
      issues.push("농장 확정 회신 검토 필요");
    }
    const tracking = String(invoice.invoice ?? "").trim().replace(/[ -]/g, "");
    if (tracking && state.invoices.some(row => row.id !== invoice.id &&
      String(row.invoice ?? "").trim().replace(/[ -]/g, "") === tracking)) {
      issues.push("다른 주문과 운송장 번호 중복");
    }
    try { wingCourier(invoice.carrier,invoice.invoice); } catch (e) { issues.push(e.message); }
    if (issues.length) { blocked.push({id:invoice.id,issues}); continue; }
    jobs.push({id:jobId("invoice",order.shipmentBoxId),kind:"invoice",payload:{orderId:order.id,carrier:invoice.carrier,invoice:invoice.invoice}});
  }
  for (const q of state.inquiries) {
    if (q.source !== "coupang" || !q.inquiryId || q.status === "답변완료") continue;
    const answer = replyAnswer(q,state.settings);
    if (!answer && (q.replyReview || q.approvedAnswer)) {
      blocked.push({id:q.id,issues:["문의 원문·주문 정보 확인 후 답변 재승인 필요"]});continue;
    }
    if(answer && !uniqueTarget(state.inquiries,q,"inquiryId","reply")){
      blocked.push({id:q.id,issues:["문의 채널·번호 중복 확인 필요"]});continue;
    }
    if (answer) jobs.push({id:jobId("reply",q.inquiryId),kind:"reply",payload:{inquiryId:q.inquiryId,answer,context:jobId("question",inquiryKey(q))}});
  }
  for (const c of state.returnCases) if (c.source === "coupang" && c.reason === "단순변심" && c.resolution === "환불" && c.remoteApprovalReady === true && !c.processed) {
    if(!uniqueTarget(state.returnCases,c,"receiptId","refund")){
      blocked.push({id:c.id,issues:["반품 채널·번호 중복 확인 필요"]});continue;
    }
    jobs.push({id:jobId("refund",c.receiptId),kind:"refund",payload:{caseId:c.id,receiptId:c.receiptId,cancelCount:c.cancelCount}});
  }
  return { jobs, blocked };
}
export function supplierFile(order,state) {
  const supplier = state.suppliers.find(s=>s.name === order.supplier), product = matchProduct(order,state.products);
  const row = { 주문번호:order.id, 쿠팡주문번호:order.coupangOrderId, 주문일:order.date, 수취인:order.customer, 상품명:product?.supplierProductName || product?.vendorProductName || order.product, 옵션:order.option, 수량:order.qty, 연락처:order.phone, 우편번호:order.postCode, 주소:order.address, 배송메모:order.customerNote, 보내는사람:state.settings.senderName, 보내는사람연락처:state.settings.senderPhone, 보내는사람주소:state.settings.senderAddress };
  const ws = XLSX.utils.json_to_sheet([row]);
  ws["!cols"] = Object.keys(row).map(k=>({wch:k.includes("주소")?48:20}));
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,safeSheetName(supplier?.orderSheetName || "발주서"));
  return {fileName:safeFileName(`${order.supplier}_${order.id}_발주서`) + ".xlsx",fileBase64:XLSX.write(wb,{type:"base64",bookType:"xlsx"}),supplierName:order.supplier,recipientId:supplier.dispatchRecipientId,orderCount:1};
}
export function createSupplierSender({env=process.env,fetchImpl=fetch}={}) {
  return async (file,idempotencyKey) => {
    if (env.SELLERFLOW_SUPPLIER_DELIVERY_MODE === "portal") {
      let keys;try{keys=JSON.parse(env.SELLERFLOW_SUPPLIER_KEYS_JSON||"{}");}catch{throw new AutomationError("NOT_CONFIGURED","도매처 수신 키 설정 오류");}
      if(typeof keys[file.supplierName]!=="string"||keys[file.supplierName].length<24)throw new AutomationError("NOT_CONFIGURED","도매처 전용 키는 24자 이상으로 설정해주세요");
      return {receiptId:"portal:"+idempotencyKey,deliveryState:"portal_available"};
    }
    if (!env.SELLERFLOW_PURCHASE_WEBHOOK_URL || !env.SELLERFLOW_PURCHASE_WEBHOOK_TOKEN) throw new AutomationError("NOT_CONFIGURED","도매처 전송 어댑터 설정 필요");
    let response;
    try { response=await fetchImpl(env.SELLERFLOW_PURCHASE_WEBHOOK_URL,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${env.SELLERFLOW_PURCHASE_WEBHOOK_TOKEN}`,"Idempotency-Key":idempotencyKey},body:JSON.stringify({...file,idempotencyKey,batchId:`AUTO-${idempotencyKey.slice(0,20)}`}),signal:AbortSignal.timeout(10000)}); }
    catch { throw new AutomationError("DELIVERY_UNKNOWN","도매처 전달 여부 확인 필요",true); }
    let data;try{data=await response.json();}catch{throw new AutomationError("DELIVERY_UNKNOWN","도매처 응답 형식 확인 필요",true);}
    // A test receiver or a queue ack is never proof of actual supplier delivery.
    if (!response.ok || data?.ok !== true || data?.delivered !== true || !data?.receiptId || data?.test === true) throw new AutomationError("DELIVERY_UNCONFIRMED","실제 전달 확인 응답이 없습니다",true);
    return {receiptId:String(data.receiptId).slice(0,200)};
  };
}
export async function executeJob(job,state,{wing,sendSupplier,now=()=>new Date(),beforeEffect=async()=>{}}) {
  const next=init(state), p=job.payload, order=next.orders.find(o=>o.id === p.orderId);
  if (job.kind === "purchase") {
    if (!order || p.intent!==purchaseIntent(order,next,now()) || purchaseIssues(order,next,now()).length || order.qty !== p.qty || order.supplier !== p.supplier) throw new AutomationError("STALE_ORDER","발주 조건이 변경됐습니다");
    let box=await wing.getBox(order.shipmentBoxId);
    const before=normalizeBox(box);
    if(!sameBox(before,order))throw new AutomationError("ORDER_CHANGED","준비중 처리 전 원격 주문 재검증 실패");
    if (box.status === "ACCEPT") { await beforeEffect(); if(purchaseIssues(order,next,now()).length)throw new AutomationError("STALE_TERMS","준비중 처리 직전 발주 조건 변경"); await wing.acknowledge(order.shipmentBoxId); box=await wing.getBox(order.shipmentBoxId); }
    if (box.status !== "INSTRUCT") throw new AutomationError("WRONG_STATUS","상품준비중 주문이 아닙니다");
    const fresh=normalizeBox(box);
    if (!sameBox(fresh,order)) throw new AutomationError("ORDER_CHANGED","최신 주문 상품·수량·취소 상태 확인 필요");
    Object.assign(order,{customer:fresh[0].customer,phone:fresh[0].phone,address:fresh[0].address,postCode:fresh[0].postCode,customerNote:fresh[0].customerNote,channelStatus:"INSTRUCT"});
    if (purchaseIssues(order,next,now()).length) throw new AutomationError("FRESH_VALIDATION_FAILED","최신 배송지·발주 조건 검증 실패");
    await beforeEffect();
    const dispatchTime=now();
    if(p.intent!==purchaseIntent(order,next,dispatchTime) || purchaseIssues(order,next,dispatchTime).length)throw new AutomationError("STALE_TERMS","발주일 또는 공급 조건 변경");
    const receipt=await sendSupplier(supplierFile(order,next),job.id);
    const batchId=`AUTO-${job.id.slice(0,20)}`, product=matchProduct(order,next.products);
    delete (next.settings.serverCostReservations || {})[job.id];
    order.purchaseBatchId=batchId;order.purchaseStatus="발주완료";order.invoiceStatus="송장대기";
    next.purchaseBatches.unshift({id:batchId,createdAt:now().toISOString(),orderIds:[order.id],suppliers:[order.supplier],status:"발주완료",serverCreated:true,supplierExport:{order:copy(order),productName:product?.supplierProductName||product?.vendorProductName||order.product,senderName:next.settings.senderName,senderPhone:next.settings.senderPhone,senderAddress:next.settings.senderAddress},costDate:kstDate(now()),supplyProductId:product.id,supplyQty:order.qty,purchaseCost:purchaseEconomics(product,next.settings,order).purchaseCost,deliveries:{[order.supplier]:{status:receipt.deliveryState==="portal_available"?"도매처확인대기":"자동전송완료",sentAt:receipt.deliveryState==="portal_available"?"":now().toISOString(),receiptId:receipt.receiptId}}});
    if (!next.invoices.some(i=>i.id === order.id)) next.invoices.push({id:order.id,product:order.product,supplier:order.supplier,carrier:"",invoice:"",status:"송장대기",source:"도매처",updatedAt:now().toISOString()});
    trace(next,receipt.deliveryState==="portal_available"?"발주서 도매처 페이지 게시":"서버 발주 전달완료",`${order.id} · ${order.supplier}`,now);
    return {state:next,result:{batchId,receiptId:receipt.receiptId}};
  }
  if (job.kind === "invoice") {
    const invoice=next.invoices.find(i=>i.id === p.orderId);
    const candidate=planJobs(next,now()).jobs.find(j=>j.id === job.id);
    if (!candidate || candidate.kind!=="invoice" || candidate.payload.orderId!==p.orderId || !invoice || invoice.carrier !== p.carrier || invoice.invoice !== p.invoice) throw new AutomationError("STALE_INVOICE","송장 또는 주문 상태가 바뀌었습니다");
    const box=await wing.getBox(order.shipmentBoxId), fresh=normalizeBox(box);
    if (fresh.length !== 1 || fresh[0].coupangOrderId !== order.coupangOrderId || fresh[0].coupangVendorItemId !== order.coupangVendorItemId || fresh[0].cancelHold || fresh[0].qty !== order.qty) throw new AutomationError("ORDER_CHANGED","원격 주문 변경·취소 확인 필요");
    const code=wingCourier(invoice.carrier,invoice.invoice);
    const already=["DEPARTURE","DELIVERING","FINAL_DELIVERY"].includes(box.status) && String(box.invoiceNumber) === p.invoice && box.deliveryCompanyCode === code;
    if (!already) {
      if (box.status !== "INSTRUCT" || box.invoiceNumber || box.splitShipping) throw new AutomationError("REMOTE_INVOICE_CONFLICT","원격 송장·주문 상태 확인 필요");
      await beforeEffect();await wing.registerInvoice(order,invoice);
    }
    invoice.status="등록완료";invoice.updatedAt=now().toISOString();order.invoiceStatus="등록완료";order.channelStatus="DEPARTURE";
    next.invoiceLogs.unshift({id:crypto.randomUUID(),time:now().toISOString(),orderId:order.id,type:"실제 쿠팡 등록",message:`${invoice.carrier} / ${invoice.invoice}`});
    trace(next,"서버 송장 등록완료",order.id,now);
    return {state:next,result:{orderId:order.id,reconciled:already}};
  }
  if (job.kind === "reply") {
    const q=next.inquiries.find(q=>q.source==="coupang" && q.inquiryId === p.inquiryId);
    if (!uniqueTarget(next.inquiries,q,"inquiryId","reply") || job.id!==jobId("reply",p.inquiryId) || !p.answer || replyAnswer(q,next.settings) !== p.answer || p.context!==jobId("question",inquiryKey(q)) || q.status === "답변완료") throw new AutomationError("STALE_REPLY","승인한 답변이 변경됐습니다");
    const qs=await wing.listInquiries({from:kstDate(new Date(now().getTime()-6*86400000)),to:kstDate(now())});
    const matches=qs.filter(row=>String(row.inquiryId)===p.inquiryId);
    const remote=matches[0];
    if (matches.length!==1 || !Array.isArray(remote.commentDtoList) || remote.commentDtoList.length)
      throw new AutomationError("REPLY_CONFLICT","문의 중복·누락 또는 기존 답변 여부 확인 필요");
    if (inquiryKey(providerContext(remote))!==inquiryKey(q))
      throw new AutomationError("REPLY_CONTENT_CHANGED","문의 내용이나 연결 주문이 변경되어 전송을 중단했습니다");
    await beforeEffect();await wing.reply(p.inquiryId,p.answer);
    q.status="답변완료";q.answer=p.answer;q.serverSentAt=now().toISOString();
    trace(next,"실제 고객문의 답변",q.id,now);return {state:next,result:{inquiryId:p.inquiryId}};
  }
  if (job.kind === "refund") {
    const c=next.returnCases.find(c=>c.id===p.caseId);
    if (!uniqueTarget(next.returnCases,c,"receiptId","refund") || c.receiptId!==p.receiptId || job.id!==jobId("refund",p.receiptId) || c.cancelCount!==p.cancelCount || c.processed || c.reason !== "단순변심" || c.resolution !== "환불" || c.remoteApprovalReady !== true) throw new AutomationError("REFUND_NOT_APPROVED","환불 규칙·상태 확인 필요");
    const remote=await wing.getReturn(p.receiptId);
    if (!remote || String(remote.receiptId)!==p.receiptId || remote.receiptStatus !== "VENDOR_WAREHOUSE_CONFIRM" || remote.preRefund === true || !["단순변심","단순변심(사유없음)"].includes(remote.cancelReasonCategory2) || Number(remote.cancelCountSum ?? remote.cancelCount)!==p.cancelCount) throw new AutomationError("REFUND_NOT_READY","원격 반품이 승인 가능한 상태가 아닙니다");
    await beforeEffect();await wing.approveReturn({...remote,cancelCount:p.cancelCount});
    c.processed=true;c.status="환불승인완료";trace(next,"실제 반품 환불 승인",c.id,now);
    return {state:next,result:{receiptId:p.receiptId}};
  }
  if (job.kind === "receipt") {
    const batch=next.purchaseBatches.find(b=>b.id===p.batchId && b.serverCreated && b.status==="발주완료" && b.suppliers.includes(p.supplierName));
    if(!batch)throw new AutomationError("INVALID_RECEIPT","유효한 발주 묶음이 아닙니다");
    const info=batch.deliveries?.[p.supplierName];
    if(!info)throw new AutomationError("INVALID_RECEIPT","도매처 전달 정보가 없습니다");
    if(info.status!=="자동전송완료")Object.assign(info,{status:"전달완료",sentAt:now().toISOString(),confirmedAt:now().toISOString(),confirmationMode:"supplier-portal"});
    if (p.confirmation) {
      const costMatches = Number.isSafeInteger(batch.purchaseCost) && p.confirmation.totalCost === batch.purchaseCost;
      const needsReview = p.confirmation.availability !== "available" || !costMatches ||
        p.confirmation.shipDate < kstDate(now());
      info.supplyConfirmation = { ...p.confirmation, needsReview, receivedAt: now().toISOString() };
    }
    trace(next,"도매처 발주 수신 확인",`${batch.id} · ${p.supplierName}`,now);
    return {state:next,result:{batchId:batch.id,supplierName:p.supplierName}};
  }
  if (job.kind === "inbox") {
    const parsed={fileName:`${p.supplierName}_회신`,fileSupplier:p.supplierName,detectedSupplier:p.supplierName,entries:p.rows.map((r,i)=>({...r,rowNo:i+1}))};
    const result=planInvoiceImport([parsed],next.orders,next.invoices,next.returnCases);
    const values=new Map(result.valid.map(r=>[r.id,r]));
    for(const row of next.invoices) if(values.has(row.id)) Object.assign(row,{carrier:values.get(row.id).carrier,invoice:values.get(row.id).invoice,status:"등록대기",updatedAt:now().toISOString()});
    for(const o of next.orders)if(values.has(o.id))o.invoiceStatus="쿠팡 등록 가능";
    trace(next,"도매처 송장 자동 수신",`${p.supplierName} · ${result.valid.length}건 반영`,now);
    return {state:next,result:result.results[0]};
  }
  throw new AutomationError("UNSUPPORTED_JOB","지원하지 않는 작업");
}
async function refreshShipmentProgress(state, wing, now) {
  const registered = new Set(state.invoices.filter(row=>row.status==="등록완료").map(row=>row.id));
  const due = state.orders.filter(order=>order.source==="coupang" && registered.has(order.id) &&
    order.shipmentBoxId && !order.splitShipping && !order.cancelHold && order.shippingStatus!=="FINAL_DELIVERY")
    .sort((a,b)=>String(a.shippingCheckedAt || "").localeCompare(String(b.shippingCheckedAt || ""))).slice(0,3);
  await Promise.allSettled(due.map(async order=>{
    order.shippingCheckedAt=now().toISOString();
    order.shippingCheckFailed=true;
    const box=await wing.getBox(order.shipmentBoxId);
    if (String(box?.shipmentBoxId)!==String(order.shipmentBoxId) ||
        String(box?.orderId)!==String(order.coupangOrderId) ||
        !["DEPARTURE","DELIVERING","FINAL_DELIVERY"].includes(box.status)) return;
    order.shippingStatus=box.status;
    order.shippingCheckFailed=false;
  }));
}
import {observe} from "../src/pilot.js";
export async function runAutomation({scheduled=false,store,wing,sendSupplier,env=process.env,now=()=>new Date(),dryRun=false,syncOnly=false,maxJobs=3}) {
  const owner=crypto.randomUUID(); await store.rpc("lease",{owner});
  try {
    let loaded=await store.load();
    if (!loaded.exists) throw new AutomationError("NO_STATE","먼저 현재 데이터를 서버에 저장하세요");
    let state=init(loaded.state), revision=loaded.revision;
    if (state.settings.apiOutage) return {ok:true,paused:true,reason:"API 장애모드"};
    if (!dryRun && !syncOnly && (!state.settings.serverAutomationEnabled || env.SELLERFLOW_LIVE_AUTOMATION !== "true")) return {ok:true,paused:true,reason:"서버 자동화 꺼짐"};
    if (!dryRun && !syncOnly && state.settings.systemMode !== "실운영") return {ok:true,paused:true,reason:"실운영 모드가 아님"};
    const last=state.settings.serverLastCompleteSyncAt;
    if(last && (!Number.isFinite(Date.parse(last)) || Date.parse(last)>now().getTime() || now().getTime()-Date.parse(last)>6*86400000)) throw new AutomationError("SYNC_GAP","마지막 수집 시각이 잘못됐거나 6일을 초과했습니다. 누락 기간을 수동으로 조회한 뒤 수집 기준을 설정하세요");
    const from=kstDate(last?new Date(Date.parse(last)-86400000):new Date(now().getTime()-3*86400000)),to=kstDate(now());
    // Complete reads before committing any snapshot. Failure never erases orders.
    const boxes=[...await wing.listOrders({from,to,status:"ACCEPT"}),...await wing.listOrders({from,to,status:"INSTRUCT"})];
    state=mergeBoxes(state,boxes);
    const inquiries=await wing.listInquiries({from,to});
    for (const inquiry of inquiries) {
      const id=String(inquiry.inquiryId);
      const existing=wingRecord(state.inquiries,"inquiryId",id,`CQ-${id}`);
      const content=String(inquiry.content || "");
      const draft=inquiryDraft(content);
      const mapped={
        ...providerContext(inquiry), id:existing?.id??`CQ-${id}`, content,
        category:draft.category, draft:draft.draft, createdAt:inquiry.inquiryAt,
        status:inquiry.commentDtoList?.length || existing?.serverSentAt ? "답변완료" : "답변대기",
        orderId:state.orders.find(order=>order.source==="coupang" && (inquiry.orderIds || []).map(String).includes(order.coupangOrderId))?.id || "",
        product:state.orders.find(order=>order.source==="coupang" && order.coupangVendorItemId===String(inquiry.vendorItemId))?.product || "상품문의",
        deadline:"확인 필요",
      };
      if (existing) {
        if (existing.approvedAnswer && (!inquiryKey(mapped) || existing.approvedInquiryKey!==inquiryKey(mapped))) {
          delete existing.approvedAnswer;
          delete existing.approvedInquiryKey;
          existing.replyReview=true;
        }
        if (mapped.status!=="답변완료") {
          if (existing.replyReview) mapped.status="답변 재승인 필요";
          else if (existing.approvedAnswer) mapped.status="답변전송대기";
        }
        Object.assign(existing,mapped);
      }
      else state.inquiries.push(mapped);
    }
    state.settings.apiLastSyncAt=now().toISOString();state.settings.wingStatus="실제 주문·문의 수집";
    const returns=await wing.listReturns({from,to});
    for(const r of returns) {
      const receiptId=String(r.receiptId), old=wingRecord(state.returnCases,"receiptId",receiptId,`CR-${receiptId}`);
      const linked=state.orders.filter(o=>o.source==="coupang" && o.coupangOrderId===String(r.orderId) && (r.returnItems||[]).some(i=>String(i.vendorItemId)===o.coupangVendorItemId));
      const simple=["단순변심(사유없음)","단순변심"].includes(r.cancelReasonCategory2);
      const finished=r.receiptStatus==="RETURNS_COMPLETED";
      const mapped={id:old?.id||`CR-${receiptId}`,receiptId,source:"coupang",orderId:linked.length===1?linked[0].id:"",linkedOrderIds:linked.map(o=>o.id),product:linked.map(o=>o.product).join(", "),customer:r.requesterName||"",caseType:r.receiptType==="CANCEL"?"취소":"반품",reason:simple?"단순변심":"수동검토",remoteStatus:r.receiptStatus,cancelCount:Number(r.cancelCountSum),createdAt:r.createdAt,status:finished?"환불완료":"실제 반품 확인 필요",processed:finished,supplier:linked.length===1?linked[0].supplier:"수동 확인",remoteApprovalReady:simple && linked.length===1 && r.receiptStatus==="VENDOR_WAREHOUSE_CONFIRM" && !r.preRefund && state.settings.serverSimpleRefund===true,resolution:simple?"환불":""};
      if(old){const preserve={evidence:old.evidence,evidenceImages:old.evidenceImages,reviewNote:old.reviewNote};if(old.processed && old.status==="환불승인완료"&&!finished){mapped.processed=true;mapped.status=old.status;}Object.assign(old,mapped,preserve);}else state.returnCases.push(mapped);
    }
    if (!dryRun && state.settings.serverShipmentMonitoring===true) await refreshShipmentProgress(state,wing,now);
    if(syncOnly && env.SELLERFLOW_INVENTORY_READ==="true"){
      state.settings.coupangInventory=await inventorySnapshot(state.products,wing,now,boxes,state.settings.coupangInventory);
    }
    state.settings.serverLastCompleteSyncAt=now().toISOString();
    const plan=planJobs(state,now());
    const previousSummary=state.settings.serverAutomationSummary;
    let pilot=previousSummary?.pilot??null;
    let lastWorkerAt=previousSummary?.lastWorkerAt??null;
    if(scheduled && !syncOnly && !dryRun){
      lastWorkerAt=state.settings.serverLastCompleteSyncAt;
      try{
        const observation=observe(state,now());
        state.settings.pilotHistory=observation.history;
        pilot=observation.summary;
      }catch{pilot={error:true};} // Analytics must never interrupt shipment processing.
    }
    state.settings.serverAutomationSummary = {
      lastWorkerAt,pilot,
      checkedAt: state.settings.serverLastCompleteSyncAt,
      blockedCount: new Set(plan.blocked.map(row => row.id)).size,
      blocked: plan.blocked.slice(0, 12),
    };
    if(syncOnly){const saved=await store.save(state,revision,owner);return{ok:true,synced:true,revision:saved.revision};}
    if(dryRun)return{ok:true,dryRun:true,planned:plan.jobs.map(j=>({kind:j.kind,orderId:j.payload.orderId||j.payload.inquiryId||j.payload.caseId})),blocked:plan.blocked};
    revision=(await store.save(state,revision,owner)).revision;
    const enqueue = async job => {
      try {
        return (await store.rpc("enqueue", { owner, job })).job;
      } catch (error) {
        if (error.code !== "INTENT_CONFLICT") throw error;
        plan.blocked.push({
          id: job.payload.orderId || job.payload.inquiryId || job.payload.caseId,
          issues: ["기존 작업과 요청 내용이 다릅니다. 이전 처리 결과 확인 필요"],
        });
        return null;
      }
    };
    for (const job of plan.jobs) await enqueue(job);
    const priority={receipt:0,inbox:1,refund:2,reply:3,invoice:4,purchase:5};
    const byPriority = (a, b) => priority[a.kind] - priority[b.kind];
    const pending=(await store.jobs(true)).filter(j=>j.status==="queued").sort(byPriority);
    const completed=[];const started=Date.now();
    for (let slot = 0; slot < Math.min(5, maxJobs) && pending.length; slot++) {
      if(Date.now()-started>20000)break;
      const candidate = pending.shift();
      const job=(await store.rpc("claim",{owner,job:{id:candidate.id}})).job;if(!job)continue;
      // DB lease is rechecked immediately before each external write.
      const beforeEffect=()=>store.rpc("renew",{owner});
      // A transport error code alone cannot prove the supplier did not receive the order.
      let dispatchStarted=false;
      const dispatch=async(...args)=>{
        dispatchStarted=true;
        return sendSupplier(...args);
      };
      try {
        if (job.kind === "purchase") {
          const order=state.orders.find(o=>o.id===job.payload.orderId),product=order&&matchProduct(order,state.products);
          if(!order||job.payload.intent!==purchaseIntent(order,state,now())||purchaseIssues(order,state,now()).length)throw new AutomationError("STALE_ORDER","최신 발주 조건 확인 필요");
          state.settings.serverCostReservations ||= {};
          state.settings.serverCostReservations[job.id]={date:kstDate(now()),cost:purchaseEconomics(product,state.settings,order).purchaseCost,
            supplyProductId:product.id,supplyQty:order.qty,supplier:order.supplier};
          revision=(await store.save(state,revision,owner)).revision;
        }
        const output=await executeJob(job,state,{wing,sendSupplier:dispatch,now,beforeEffect});
        const finished=await store.rpc("finish",{owner,revision,data:output.state,job:{id:job.id,status:"succeeded",result:output.result}});
        state=output.state;revision=finished.revision;completed.push({id:job.id,status:"succeeded"});
      } catch(error) {
        const status=dispatchStarted || error.ambiguous || !error.code || /^DB_|LEASE_|REVISION_/.test(error.code)?"needs_review":"failed";
        // If success was sent but the DB acknowledgement was lost, finish cannot be repeated as a write to Coupang.
        try {
          if (status === "failed" && job.kind === "purchase") {
            const released=copy(state);delete (released.settings.serverCostReservations || {})[job.id];
            const result=await store.rpc("finish",{owner,revision,data:released,job:{id:job.id,status,result:{code:error.code,message:String(error.message).slice(0,240)}}});state=released;revision=result.revision;
          } else await store.rpc("finish",{owner,job:{id:job.id,status,result:{code:error.code||"UNEXPECTED_ERROR",message:String(error.message).slice(0,240)}}});
        } catch { throw new AutomationError("PERSISTENCE_UNKNOWN","처리 결과 저장 확인 필요"); }
        completed.push({id:job.id,status});
        continue;
      }
      if (job.kind === "inbox") {
        const received = new Set(job.payload.rows.map(row => row.id));
        for (const invoice of planJobs(state, now()).jobs) {
          if (invoice.kind !== "invoice" || !received.has(invoice.payload.orderId) ||
              pending.some(queued => queued.id === invoice.id)) continue;
          const queued = await enqueue(invoice);
          if (queued?.status === "queued") pending.push(queued);
        }
        pending.sort(byPriority);
      }
    }
    return{ok:true,dryRun:false,completed,blocked:plan.blocked,revision};
  } finally { await store.rpc("release",{owner}).catch(()=>{}); }
}
