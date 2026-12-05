const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const nonNegative = v => Math.max(0, num(v));
const clamp = (v, min = 0, max = 100) => Math.min(max, Math.max(min, num(v, min)));
const round = v => Math.round((v + Number.EPSILON) * 100) / 100;

export function calculateUnitEconomics(input = {}) {
  const price = nonNegative(input.sellingPrice);
  const supplier = nonNegative(input.supplierCost);
  const inbound = nonNegative(input.inboundShippingCost);
  const outbound = nonNegative(input.outboundShippingCost);
  const packaging = nonNegative(input.packagingCost);
  const ads = nonNegative(input.adCostPerOrder);
  const other = nonNegative(input.otherCost);
  const feeRate = clamp(input.feeRate) / 100;
  const refundRate = clamp(input.expectedRefundRate) / 100;
  const refundLoss = input.refundLossPerOrder == null
    ? price
    : nonNegative(input.refundLossPerOrder);

  const fee = price * feeRate;
  const refundReserve = refundRate * refundLoss;
  const totalCost = supplier + inbound + outbound + packaging + ads + other + fee + refundReserve;
  const contribution = price - totalCost;

  return {
    sellingPrice: round(price),
    fee: round(fee),
    expectedRefundReserve: round(refundReserve),
    totalVariableCost: round(totalCost),
    expectedContribution: round(contribution),
    expectedMarginRate: price > 0 ? round(contribution / price * 100) : 0,
    breakEvenAdCost: round(Math.max(0, price - supplier - inbound - outbound - packaging - other - fee - refundReserve)),
    isProfitable: price > 0 && contribution > 0,
    warnings: [
      ...(price <= 0 ? ["판매가격을 입력해야 합니다"] : []),
      ...(input.sellingPrice == null ? ["판매가격 근거 확인 필요"] : []),
      ...(input.supplierCost == null ? ["공급 원가 확인 필요"] : []),
      ...(input.feeRate == null ? ["플랫폼 수수료율 확인 필요"] : []),
      ...(input.expectedRefundRate == null ? ["반품·환불률 근거 확인 필요"] : [])
    ]
  };
}

export function evaluateProductOpportunity(candidate = {}) {
  const economics = calculateUnitEconomics(candidate.economics || candidate);
  const evidence = candidate.evidence || {};
  const demand = clamp(candidate.demandScore);
  const competition = clamp(candidate.competitionScore);
  const supplier = clamp(candidate.supplierReliability);
  const season = clamp(candidate.seasonFit);
  const shippingRisk = clamp(candidate.shippingRisk);

  const rawInputs = [
    candidate.demandScore,
    candidate.competitionScore,
    candidate.supplierReliability,
    candidate.seasonFit,
    candidate.shippingRisk,
    candidate.economics?.sellingPrice ?? candidate.sellingPrice,
    candidate.economics?.supplierCost ?? candidate.supplierCost
  ];
  const completeness = rawInputs.filter(v => v != null && Number.isFinite(Number(v))).length / 7;
  const marginScore = clamp((economics.expectedMarginRate + 10) * 2.5);

  const breakdown = {
    demand: round(demand * 0.25),
    competition: round(competition * 0.15),
    supplierReliability: round(supplier * 0.15),
    seasonFit: round(season * 0.10),
    shippingSafety: round((100 - shippingRisk) * 0.10),
    margin: round(marginScore * 0.25)
  };
  const score = round(Object.values(breakdown).reduce((a, b) => a + b, 0));

  const blockers = [];
  if (!economics.isProfitable) blockers.push("예상 주문당 이익이 0원 이하");
  if (candidate.supplierAvailable !== true) blockers.push("공급 가능 여부 확인 필요");
  if (candidate.complianceVerified !== true) blockers.push("상품 표시·판매 요건 확인 필요");
  if (completeness < 1) blockers.push("분석 입력 데이터가 불완전함");
  if (!evidence.demand?.source) blockers.push("수요 데이터 출처 미기재");
  if (!evidence.competition?.source) blockers.push("경쟁 데이터 출처 미기재");

  let recommendation = "보류";
  if (blockers.length === 0 && score >= 70) recommendation = "검토 우선";
  else if (blockers.length === 0 && score >= 50) recommendation = "추가 조사";

  return {
    id: candidate.id ?? null,
    name: String(candidate.name ?? "이름 없는 상품"),
    score,
    recommendation,
    economics,
    dataCompleteness: Math.round(completeness * 100),
    blockers,
    breakdown
  };
}

export function rankProductOpportunities(candidates = []) {
  return candidates.map(evaluateProductOpportunity).sort((a, b) =>
    Number(b.recommendation !== "보류") - Number(a.recommendation !== "보류")
    || b.score - a.score
  );
}

export function calculateWithdrawableCash(input = {}) {
  const confirmedCash = nonNegative(input.confirmedCash);
  const settledPayouts = nonNegative(input.settledPayouts);
  const deductions = {
    committedPurchaseCosts: nonNegative(input.committedPurchaseCosts),
    unrecoveredPurchaseCosts: nonNegative(input.unrecoveredPurchaseCosts),
    refundReserve: nonNegative(input.refundReserve),
    taxReserve: nonNegative(input.taxReserve),
    operatingReserve: nonNegative(input.operatingReserve)
  };
  const workingCapital = nonNegative(input.minimumWorkingCapital);
  const expectedSettlement = nonNegative(input.expectedSettlement);

  const available = confirmedCash + settledPayouts
    - Object.values(deductions).reduce((a, b) => a + b, 0);

  return {
    confirmedFunds: round(confirmedCash + settledPayouts),
    expectedSettlement: round(expectedSettlement),
    deductions: Object.fromEntries(Object.entries(deductions).map(([k, v]) => [k, round(v)])),
    availableBeforeWorkingCapital: round(available),
    withdrawableNow: round(Math.max(0, available - workingCapital)),
    workingCapitalShortfall: round(Math.max(0, workingCapital - available)),
    requiresReview: [
      "confirmedCash", "settledPayouts", "minimumWorkingCapital",
      "committedPurchaseCosts", "unrecoveredPurchaseCosts",
      "refundReserve", "taxReserve", "operatingReserve"
    ].some(key => input[key] == null)
  };
}
