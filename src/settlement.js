// Estimated order economics only. No payout, bank balance or reserve mutation.
function integer(value) {
  if (typeof value !== "number" && !(typeof value==="string" && /^\d+$/.test(value))) return null;
  const n=Number(value);
  return Number.isSafeInteger(n) && n>=0 ? n : null;
}
function refundUnits(order,cases) {
  const seen=new Map();
  let units=0;
  for(const c of cases) {
    if(c.orderId!==order.id && !c.linkedOrderIds?.includes(order.id)) continue;
    if(c.source && order.source && c.source!==order.source) continue;
    if(c.processed && c.resolution==="교환" && !String(c.status).includes("환불")) continue;
    const receipt=String(c.receiptId ?? c.id ?? "").trim();
    const count=integer(c.cancelCount);
    if(!receipt || !count || c.orderId!==order.id ||
       (c.linkedOrderIds && (c.linkedOrderIds.length!==1 || c.linkedOrderIds[0]!==order.id)) ||
       c.processed!==true || !String(c.status).includes("환불완료") ||
       (c.remoteStatus && c.remoteStatus!=="RETURNS_COMPLETED")) return null;
    if(seen.has(receipt)) {
      if(seen.get(receipt)!==count) return null;
      continue;
    }
    seen.set(receipt,count);
    units+=count;
  }
  return units;
}

export function estimateOrder(order,products,cases) {
  const review=issue=>({...order,issue,netAfterRefund:null,refundLoss:null});
  const matches=products.filter(p=>p.vendorItemId && order.coupangVendorItemId ?
    String(p.vendorItemId)===String(order.coupangVendorItemId) :
    p.name===order.product && (!p.option || p.option===order.option));
  if(matches.length!==1) return review("상품 연결 확인");
  const [p]=matches;
  const qty=integer(order.qty), price=integer(order.saleAmount), unit=integer(p.cost), shipping=integer(p.shippingCost);
  const rate=p.feeRate ?? 10;
  if(!qty || price===null || unit===null || shipping===null ||
    !/^\d+(\.\d+)?$/.test(String(rate)) || Number(rate)>100) return review("원가·수량·수수료 확인");
  const returned=refundUnits(order,cases);
  if(returned===null || returned>qty || (order.cancelHold && !returned)) return review("환불 상태·수량 확인");
  const revenue=price*qty,cost=unit*qty,fee=Math.round(revenue*Number(rate)/100);
  const refundLoss=returned*price,estimatedProfit=revenue-cost-shipping-fee;
  const netAfterRefund=estimatedProfit-refundLoss;
  if(![revenue,cost,fee,estimatedProfit,netAfterRefund].every(Number.isSafeInteger)) return review("금액 범위 확인");
  return {...order,revenue,cost,shipping,fee,estimatedProfit,refundLoss,netAfterRefund,issue:""};
}
export function settlementTotals(rows) {
  const total={revenue:0,cost:0,shipping:0,fee:0,refundLoss:0,net:0};
  for(const row of rows) {
    if(row.issue) return null;
    for(const key of Object.keys(total)){
      total[key]+=row[key==="net"?"netAfterRefund":key];
      if(!Number.isSafeInteger(total[key])) return null;
    }
  }
  return total;
}
