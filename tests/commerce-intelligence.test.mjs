import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateUnitEconomics,
  evaluateProductOpportunity,
  rankProductOpportunities,
  calculateWithdrawableCash
} from "../src/commerce-intelligence.js";

test("unit economics includes fee, delivery, ads and refund reserve", () => {
  const r = calculateUnitEconomics({
    sellingPrice: 20000, supplierCost: 9000, outboundShippingCost: 3000,
    packagingCost: 500, adCostPerOrder: 1000, otherCost: 500,
    feeRate: 10, expectedRefundRate: 2
  });
  assert.equal(r.fee, 2000);
  assert.equal(r.expectedRefundReserve, 400);
  assert.equal(r.expectedContribution, 3600);
});

test("zero selling price is never profitable", () => {
  const r = calculateUnitEconomics({ sellingPrice: 0, supplierCost: 0 });
  assert.equal(r.isProfitable, false);
  assert.ok(r.warnings.includes("판매가격을 입력해야 합니다"));
});

test("negative costs and excessive rates cannot inflate profit", () => {
  const r = calculateUnitEconomics({
    sellingPrice: 10000, supplierCost: -5000,
    feeRate: 140, expectedRefundRate: -10, outboundShippingCost: 1000
  });
  assert.equal(r.fee, 10000);
  assert.equal(r.expectedRefundReserve, 0);
  assert.equal(r.expectedContribution, -1000);
});

test("missing product evidence results in hold", () => {
  const r = evaluateProductOpportunity({
    sellingPrice: 20000, supplierCost: 9000, feeRate: 10,
    demandScore: 90, competitionScore: 80, supplierReliability: 90,
    seasonFit: 90, shippingRisk: 10,
    supplierAvailable: true, complianceVerified: true
  });
  assert.equal(r.recommendation, "보류");
  assert.ok(r.blockers.includes("수요 데이터 출처 미기재"));
});

test("complete profitable candidate receives explainable score", () => {
  const r = evaluateProductOpportunity({
    id: "apple-1", name: "사과",
    economics: { sellingPrice: 20000, supplierCost: 9000, outboundShippingCost: 2500, feeRate: 10, expectedRefundRate: 1 },
    demandScore: 90, competitionScore: 75, supplierReliability: 95,
    seasonFit: 90, shippingRisk: 10,
    supplierAvailable: true, complianceVerified: true,
    evidence: { demand: { source: "판매 데이터" }, competition: { source: "검색 결과" } }
  });
  assert.equal(r.recommendation, "검토 우선");
  assert.equal(r.dataCompleteness, 100);
  assert.equal(r.blockers.length, 0);
});

test("ranking sorts candidates by recommendation tier and score", () => {
  const base = {
    economics: { sellingPrice: 20000, supplierCost: 9000, feeRate: 10 },
    demandScore: 80, competitionScore: 80, supplierReliability: 80,
    seasonFit: 80, shippingRisk: 10, supplierAvailable: true,
    complianceVerified: true,
    evidence: { demand: { source: "a" }, competition: { source: "b" } }
  };
  const rows = rankProductOpportunities([
    { ...base, id: "low", demandScore: 55 },
    { ...base, id: "high", demandScore: 95 }
  ]);
  assert.equal(rows[0].id, "high");
  assert.equal(rows.length, 2);
});

test("expected unsettled payout is not counted as withdrawable cash", () => {
  const r = calculateWithdrawableCash({
    confirmedCash: 100000, settledPayouts: 20000, expectedSettlement: 500000,
    committedPurchaseCosts: 10000, unrecoveredPurchaseCosts: 15000,
    refundReserve: 5000, taxReserve: 5000, operatingReserve: 5000,
    minimumWorkingCapital: 30000
  });
  assert.equal(r.confirmedFunds, 120000);
  assert.equal(r.expectedSettlement, 500000);
  assert.equal(r.withdrawableNow, 50000);
});

test("cash below working capital floor permits no withdrawal", () => {
  const r = calculateWithdrawableCash({
    confirmedCash: 20000, settledPayouts: 0, expectedSettlement: 100000,
    committedPurchaseCosts: 5000, unrecoveredPurchaseCosts: 5000,
    refundReserve: 5000, taxReserve: 0, operatingReserve: 0,
    minimumWorkingCapital: 20000
  });
  assert.equal(r.withdrawableNow, 0);
  assert.equal(r.workingCapitalShortfall, 15000);
});

test("missing financial inputs require manual review", () => {
  const r = calculateWithdrawableCash({ confirmedCash: 100000, minimumWorkingCapital: 10000 });
  assert.equal(r.withdrawableNow, 90000);
  assert.equal(r.requiresReview, true);
});
