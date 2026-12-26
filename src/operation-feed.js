const orderLabels={ACCEPT:"결제 완료",INSTRUCT:"상품 준비 중",DEPARTURE:"출고",DELIVERING:"배송 중",FINAL_DELIVERY:"배송 완료"};

export function operationSnapshot({orders,invoices,purchaseBatches}) {
  return new Map([
    ...orders.map(row=>[`order:${row.id}`,{type:"주문",id:row.id,value:orderLabels[row.channelStatus] || row.channelStatus || row.purchaseStatus || "수집"}]),
    ...purchaseBatches.map(row=>{
      const deliveries=Object.values(row.deliveries ?? {});
      const states=deliveries.map(delivery=>delivery.supplyConfirmation?.needsReview ? "확정 회신 검토" :
        delivery.supplyConfirmation ? "공급 확정" : delivery.status).filter(Boolean);
      return [`purchase:${row.id}`,{type:"발주",id:row.id,value:[row.status,...new Set(states)].filter(Boolean).join(" · ")}];
    }),
    ...invoices.map(row=>[`invoice:${row.id}`,{type:"송장",id:row.id,value:row.status || "등록 대기"}]),
  ]);
}

export function operationChanges(previous,current) {
  if(!previous)return [];
  return [...current.entries()].flatMap(([key,row])=>{
    const prior=previous.get(key);
    if(prior?.value===row.value)return [];
    return [{...row,key,from:prior?.value ?? null}];
  }).slice(0,6);
}

export function operationExceptions({held,claims,shippingErrors,blocked}) {
  const rows=[];
  if(held)rows.push({key:"held",priority:"우선",label:"보류·취소 주문",value:held,target:"운영 센터"});
  if(claims)rows.push({key:"claims",priority:"우선",label:"고위험 고객 요청",value:claims,target:"CS 관리"});
  for(const row of blocked.slice(0,5)){
    if(!row.issues?.length)continue;
    rows.push({key:`blocked-${row.id}`,priority:"확인",label:`작업 보류 · ${row.id}`,details:row.issues.join(" · "),target:"자동 처리 현황"});
  }
  if(shippingErrors)rows.push({key:"shipping",priority:"확인",label:"배송 상태 재확인",value:shippingErrors,target:"운송장 관리"});
  return rows;
}
