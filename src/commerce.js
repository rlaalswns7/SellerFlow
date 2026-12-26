const number = value => ["number", "string"].includes(typeof value) && String(value).trim() ? Number(value) : NaN;

export function orderEconomics({ price, quantity, cost, shipping = 0, feeRate = 10, riskReserve = 0 }) {
  const [unitPrice, units, unitCost, delivery, fee, reserve] =
    [price, quantity, cost, shipping, feeRate, riskReserve].map(number);
  if (![unitPrice, unitCost, delivery, fee, reserve].every(n => Number.isFinite(n) && n >= 0) ||
      !Number.isSafeInteger(units) || units < 1 || unitPrice <= 0 || unitCost <= 0 || fee >= 100) return null;
  const revenue = Math.floor(unitPrice * units);
  const purchaseCost = Math.ceil(unitCost * units + delivery);
  const feeAmount = Math.ceil(revenue * fee / 100);
  const contribution = revenue - purchaseCost - feeAmount - Math.ceil(reserve);
  if (![revenue, purchaseCost, feeAmount, contribution].every(Number.isSafeInteger)) return null;
  return { revenue, purchaseCost, contribution, breakEvenRoas: contribution > 0 ? revenue / contribution * 100 : null };
}

const kstDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

export function visibleSales(orders, returnCases, range, now = new Date()) {
  const days = new Map(Array.from({ length: range }, (_, i) => {
    const key = kstDay.format(new Date(now.getTime() - (range - 1 - i) * 86400000));
    return [key, { date: key.slice(5).replace("-", "/"), orderCount: 0, revenue: 0, orderIds: new Set() }];
  }));
  const relatedOrders = new Set(returnCases.filter(c => !c.processed || /환불|취소|반품완료/.test(c.status || ""))
    .flatMap(c => [c.orderId, ...(c.linkedOrderIds || [])]));
  for (const order of orders) {
    if (order.source !== "coupang" || order.marketing || order.cancelHold || relatedOrders.has(order.id) ||
        /취소|환불|반품/.test(order.purchaseStatus || "") || /CANCEL|RETURN/.test(order.channelStatus || "")) continue;
    const time = Date.parse(order.createdAt || "");
    const revenue = number(order.saleAmount) * number(order.qty);
    if (!Number.isFinite(time) || !Number.isFinite(revenue) || revenue <= 0) continue;
    const day = days.get(kstDay.format(time));
    if (!day) continue;
    day.orderIds.add(order.coupangOrderId || order.id);
    day.revenue += revenue;
  }
  return [...days.values()].map(({ date, orderIds, revenue }) => ({ date, orderCount: orderIds.size, revenue }));
}

export const opportunityCriteria = [
  ["demand", "검색 수요와 구매 의도", 20],
  ["competition", "경쟁 여유", 15],
  ["profit", "예상 건당 기여이익", 25],
  ["supply", "농장 공급 안정성", 15],
  ["quality", "품질·반품 안정성", 15],
  ["season", "계절성 및 성장 가능성", 10],
];

export function evaluateOpportunity(product, evidence, reserve) {
  const economics = orderEconomics({
    price: product?.price, quantity: 1, cost: product?.cost,
    shipping: product?.shippingCost ?? 0, feeRate: product?.feeRate ?? 10, riskReserve: reserve,
  });
  const criteria = opportunityCriteria.map(([key, label, max]) => {
    const signal = number(evidence[key]);
    const score = key === "profit"
      ? economics ? max * Math.min(1, Math.max(0, economics.contribution / economics.revenue / .20)) : null
      : Number.isInteger(signal) && signal >= 0 && signal <= 5 ? max * signal / 5 : null;
    return { key, label, max, score };
  });
  const score = criteria.every(row => row.score !== null)
    ? Math.round(criteria.reduce((sum, row) => sum + row.score, 0) * 10) / 10 : null;
  const reasons = [];
  if (!product?.name || !product.supplier || product.supplier === "미연결") reasons.push("상품과 도매처 연결 확인");
  if (product?.active === false || product?.stockout) reasons.push("판매 중지·품절 상태 확인");
  if (!economics || economics.contribution <= 0) reasons.push("양수 기여이익 확인");
  if (score === null) reasons.push("평가 근거 입력 필요");
  return { criteria, economics, score, reasons };
}

export const cashFields = [
  ["balance", "현재 사용 가능한 잔액"],
  ["duePurchases", "아직 지급하지 않은 발주비"],
  ["refundReserve", "반품·환불 예비금"],
  ["taxReserve", "세금 예비금"],
  ["operatingCosts", "예정 운영비"],
  ["growthReserve", "추가 발주용 운전자금"],
];

export function cashProjection(input) {
  const amounts = cashFields.map(([key]) => number(input[key]));
  if (!amounts.every(amount => Number.isSafeInteger(amount) && amount >= 0)) return null;
  const [balance, ...obligations] = amounts;
  const reserved = obligations.reduce((sum, amount) => sum + amount, 0);
  if (!Number.isSafeInteger(reserved)) return null;
  return { available: Math.max(0, balance - reserved), reserved, shortfall: Math.max(0, reserved - balance) };
}

export function inquiryDraft(content) {
  const text = String(content || "");
  if (/불량|파손|오배송|상했|변질|품질/.test(text)) return {
    category: "품질·오배송", draft: "이용에 불편을 드려 죄송합니다. 상품 상태와 주문 내역을 확인한 뒤 처리 방법을 안내드리겠습니다.",
  };
  if (/취소|반품|교환|환불/.test(text)) return {
    category: "취소·반품", draft: "문의 주신 건의 주문 및 배송 상태를 확인한 뒤 가능한 처리 방법을 안내드리겠습니다.",
  };
  if (/배송|출고|송장|언제.*(오|도착)/.test(text)) return {
    category: "배송", draft: "문의 주셔서 감사합니다. 현재 출고와 배송 상태를 확인한 뒤 안내드리겠습니다.",
  };
  return { category: "일반 문의", draft: "문의 주셔서 감사합니다. 문의하신 내용을 확인한 뒤 안내드리겠습니다." };
}

export function marginPolicy(product, settings, quantity = 1) {
  const policy = settings.productMarginPolicy?.[`product-${product?.id}`] ?? {};
  const values = ["packaging", "advertising", "expectedLoss", "minimum"].map(key =>
    policy[key] === "" || policy[key] == null ? 0 : number(policy[key]));
  if (!values.every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const [packaging, advertising, expectedLoss, minimum] = values;
  const fixed = number(settings.serverOrderRiskReserve ?? 0);
  const packBasis = policy.packagingBasis ?? "order";
  const lossBasis = policy.expectedLossBasis ?? "order";
  if (!Number.isSafeInteger(quantity) || quantity < 1 ||
      !Number.isSafeInteger(fixed) || fixed < 0 ||
      ![packBasis,lossBasis].every(v=>v==="unit" || v==="order")) return null;
  const reserve = packaging * (packBasis==="unit" ? quantity : 1) +
    expectedLoss * (lossBasis==="unit" ? quantity : 1) + advertising + fixed;
  return Number.isSafeInteger(reserve) ? { reserve, minimum, advertising } : null;
}

// Supplier contract only. Never infer a supplier fee from buyer-facing delivery terms.
export function supplierEconomics(product, settings, price, quantity, feeRate) {
  const policy=marginPolicy(product,settings,quantity);
  if (!policy || !product) return null;
  const step=settings.productMarginPolicy?.[`product-${product.id}`]?.shippingEvery;
  const interval=step==null || step==="" ? quantity : number(step);
  if (!Number.isSafeInteger(interval) || interval<1) return null;
  const shipping=number(product.shippingCost ?? 0)*Math.ceil(quantity/interval);
  if (!Number.isSafeInteger(shipping)) return null;
  const result=orderEconomics({price,quantity,cost:product.cost,shipping,feeRate,riskReserve:policy.reserve});
  return result && {...result,shipping,reserve:policy.reserve,minimum:policy.minimum};
}

export function capacityEstimate({ cash, landedCost, stock, dailyDemand = 0 }) {
  const [funds, cost, units, demand] = [cash,landedCost,stock,dailyDemand].map(number);
  if (![funds,cost,units].every(Number.isSafeInteger) || funds < 0 || cost <= 0 || units < 0 ||
      !Number.isFinite(demand) || demand < 0) return null;
  const cashLimit = Math.floor(funds / cost);
  return { cashLimit, capacity: Math.min(cashLimit, units), surgeShortfall: Math.max(0, Math.ceil(demand * 2) - Math.min(cashLimit, units)) };
}

export function supplierConfirmation(body) {
  const state = body?.availability;
  if (!["available","unavailable","delayed"].includes(state)) return null;
  if (state === "unavailable") return { availability:state };
  const cost = number(body.totalCost);
  const date = String(body.shipDate ?? "");
  if (!Number.isSafeInteger(cost) || cost <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0,10) !== date) return null;
  return { availability:state, totalCost:cost, shipDate:date };
}
