import {executeJob, jobId, mergeBoxes, planJobs, createSupplierSender} from "./engine.js";
import {approvalIssues, productApprovalKey, supplierApprovalKey} from "../src/commerce-control.js";
import {supplierEconomics} from "../src/commerce.js";
import {supplyGate} from "../src/operating-decisions.js";
import {AutomationError, kstDate} from "./wing.js";

export function runFulfillmentRehearsal() {
  const now=()=>new Date("2026-12-13T03:00:00.000Z");
  const product={id:1,name:"테스트 사과",option:"2kg",vendorItemId:"30",supplier:"테스트 농장",cost:8000,shippingCost:3000,feeRate:10};
  const farm={id:1,name:product.supplier,active:true,dispatchEnabled:true,dispatchRecipientId:"fixture"};
  const settings={senderName:"테스트",senderPhone:"0000",senderAddress:"가상 발송 주소",serverDailyCostLimit:30000,
    commerceApprovalRequired:true,commerceApprovals:{dailyCap:30000,products:[productApprovalKey(product)],suppliers:[supplierApprovalKey(farm)]},
    supplyGuard:{"product-1":true},supplyObservations:{"product-1":[{supplierId:"1",date:kstDate(now()),stock:1,cost:8000,shipping:3000}]}};
  const box={shipmentBoxId:"20",orderId:"10",status:"ACCEPT",orderedAt:now().toISOString(),
    receiver:{name:"가상 수취인",safeNumber:"0000",addr1:"가상 테스트 수취 주소",postCode:"00000"},
    orderItems:[{vendorItemId:"30",shippingCount:1,salesPrice:20000,sellerProductName:product.name,sellerProductItemName:product.option}]};
  const tracking="123456789012";
  const sendSupplier=createSupplierSender({env:{
    SELLERFLOW_SUPPLIER_DELIVERY_MODE:"portal",
    SELLERFLOW_SUPPLIER_KEYS_JSON:JSON.stringify({[farm.name]:"fixture-portal-key-is-not-real"}),
  },fetchImpl:()=>{throw Error("rehearsal cannot use the network");}});
  const wing={
    getBox:async()=>structuredClone(box),
    acknowledge:async()=>{box.status="INSTRUCT";},
    registerInvoice:async()=>{box.status="DEPARTURE";box.invoiceNumber=tracking;},
  };
  return executeRehearsal({now,product,farm,settings,box,tracking,wing,sendSupplier});
}

async function executeRehearsal({now,product,farm,settings,box,tracking,wing,sendSupplier}) {
  const stages=[];
  function verify(label,condition){
    stages.push({label,passed:Boolean(condition)});
    if(!condition)throw new AutomationError("REHEARSAL_FAILED",label+" 검증 실패");
  }
  const context={wing,sendSupplier,now};
  let state=mergeBoxes({products:[product],suppliers:[farm],settings},[box,box]);
  verify("중복 주문 수집 방지",state.orders.length===1);
  const plan=planJobs(state,now());
  verify("상품·농장·재고·수익·예산 검증",plan.jobs.length===1 && plan.blocked.length===0);
  const shortage=structuredClone(state);
  shortage.settings.supplyObservations["product-1"][0].stock=0;
  verify("재고 부족 시 발주 차단",planJobs(shortage,now()).blocked.some(row=>row.issues.includes("확인된 농장 재고 초과")));
  ({state}=await executeJob(plan.jobs[0],state,context));
  const batch=state.purchaseBatches[0];
  verify("엑셀 발주서 생성·포털 게시",batch.deliveries[farm.name].receiptId.startsWith("portal:") &&
    batch.deliveries[farm.name].status==="도매처확인대기");
  verify("처리한 주문 재발주 방지",!planJobs(state,now()).jobs.some(job=>job.kind==="purchase"));
  ({state}=await executeJob({kind:"receipt",payload:{batchId:batch.id,supplierName:farm.name,
    confirmation:{availability:"available",totalCost:11000,shipDate:kstDate(now())}}},state,context));
  verify("농장 접수 및 확정가 검증",state.purchaseBatches[0].deliveries[farm.name].supplyConfirmation?.needsReview===false);
  const order=state.orders[0];
  ({state}=await executeJob({kind:"inbox",payload:{supplierName:farm.name,rows:[{id:order.id,carrier:"CJ대한통운",invoice:tracking}]}},state,context));
  const invoicePlan=planJobs(state,now());
  verify("농장 송장 자동 매칭",invoicePlan.jobs.some(job=>job.id===jobId("invoice",box.shipmentBoxId)));
  ({state}=await executeJob(invoicePlan.jobs.find(job=>job.kind==="invoice"),state,context));
  verify("모의 마켓 송장 응답",state.invoices[0].status==="등록완료" && box.invoiceNumber===tracking);
  return {mode:"sandbox",stages};
}

export function naverFulfillmentPreview(row,state,now=new Date()) {
  const remote=row?.productOrder;
  if(!remote?.productOrderId)throw new AutomationError("NAVER_ORDER_SCHEMA","상품 주문 상세 응답 형식을 확인하세요");
  const settings=state.settings ?? {};
  const listings=Object.values(settings.channelListings ?? {}).filter(item=>item?.channel==="naver" &&
    item.status==="registered" && String(item.channelId)===String(remote.productId));
  const product=listings.length===1 && state.products.find(item=>String(item.id)===String(listings[0].productId));
  const farm=product && state.suppliers.find(item=>item.name===product.supplier);
  const qty=remote.remainQuantity;
  const amount=remote.remainPaymentAmount;
  const valid=Number.isSafeInteger(qty) && qty>0 && qty===remote.quantity &&
    Number.isSafeInteger(amount) && amount>0;
  const issues=[];
  if(remote.productOrderStatus!=="PAYED" || row.cancel || row.return || row.exchange || remote.claimStatus || !valid){
    issues.push("결제·클레임·잔여 수량 확인 필요");
  }
  if(!product || product.active===false || product.stockout)issues.push("활성 상품 연결 확인 필요");
  if(!farm?.active || farm.dispatchEnabled!==true || !farm.dispatchRecipientId)issues.push("승인된 농장 자동전송 설정 필요");
  if(settings.commerceApprovalRequired!==true)issues.push("운영 승인 규칙 활성화 필요");
  issues.push(...approvalIssues(product,farm,settings));
  const address=remote.shippingAddress;
  if(!address?.name || !address?.tel1 || !address?.baseAddress || !address?.zipCode)issues.push("배송지 필수 항목 확인 필요");
  const fee=settings.naverFulfillmentFeeRate;
  const economics=product && valid && typeof fee==="number" ?
    supplierEconomics(product,settings,amount/qty,qty,fee) : null;
  if(!economics || economics.contribution<Math.max(1,economics.minimum,Number(settings.serverMinContribution)||0)){
    issues.push("스마트스토어 수수료 또는 최소 이익 확인 필요");
  }
  if(product && farm){
    if(!settings.supplyGuard?.[`product-${product.id}`])issues.push("당일 농장 재고 검증 활성화 필요");
    issues.push(...supplyGate(product,farm,settings,state.purchaseBatches ?? [],qty,now));
  }
  const today=kstDate(now);
  const spent=(state.purchaseBatches ?? []).filter(batch=>batch.serverCreated && batch.costDate===today && batch.status!=="취소")
    .reduce((sum,batch)=>sum+Number(batch.purchaseCost ?? 0),0);
  const held=Object.values(settings.serverCostReservations ?? {}).filter(item=>item.date===today)
    .reduce((sum,item)=>sum+Number(item.cost ?? 0),0);
  const budget=Number(settings.serverDailyCostLimit);
  if(!economics || !Number.isSafeInteger(budget) || !(spent+held+economics.purchaseCost<=budget))issues.push("일일 발주 예산 확인 필요");
  return {mode:"read-only",id:String(remote.productOrderId),product:product?.name ?? null,
    supplier:farm?.name ?? null,quantity:valid?qty:null,estimatedContribution:economics?.contribution ?? null,issues};
}
