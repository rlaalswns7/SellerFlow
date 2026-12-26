import {growthPlan} from "../src/growth-plan.js";
import {analyzeEvidence} from "./commerce-analysis.js";
import {AutomationError} from "./wing.js";
import {operationsReview} from "../src/operating-decisions.js";
import {inquiryDraft} from "../src/commerce.js";

const tasks={
  operations:"최근 운영 병목과 운영자가 먼저 확인할 일을 알려주세요.",
  catalog:"등록용 상품 데이터와 판매 후보가 충분한지 검토하고, 누락된 데이터의 우선순위를 설명하세요.",
  fulfillment:"발주 대기와 공급 여력, 승인·비용 한도를 검토하고 자동 처리 차단이 필요한 이유를 설명하세요.",
  shipping:"송장 대기·임박·지연이 있는지 확인하고 먼저 처리할 항목을 설명하세요.",
  support:"문의 분류와 미처리 클레임 집계를 바탕으로 대응 순서와 예방 조치를 제안하세요.",
  finance:"사용 가능 자금과 실제 입력 정산, 예상 기여이익을 구분하고 자금 또는 수익 위험을 검토하세요.",
  growth:"판매 성장 후보와 수요 변화 지표를 보면서 다음 판매 실험을 제안하세요. 광고·경쟁 데이터가 없으면 자료 부족으로 표시하세요.",
  audit:"자동화 정지와 검증·보류 집계를 점검하고 우선 복구 항목을 제안하세요. 작업 실행이 끝났다고 단정하지 마세요.",
};
const countBy=(rows,key)=>Object.fromEntries([...new Set(rows.map(key))].map(label=>[label,rows.filter(row=>key(row)===label).length]));

export function workspaceEvidence(scope,state,now=new Date()) {
  if(!Object.hasOwn(tasks,scope))throw new AutomationError("AI_UNKNOWN_WORKSPACE","지원되는 AI 분석 화면을 선택하세요");
  const {orders=[],invoices=[],purchaseBatches=[],products=[],suppliers=[],returnCases=[],inquiries=[],settings={}}=state;
  const review=operationsReview({orders,invoices,purchaseBatches,products,suppliers,returnCases,settings},now);
  const decisions=countBy(review.reviewed,row=>row.action);
  const overview={decisions,activeProducts:review.reviewed.length};
  const blocked={blockedCount:Number(settings.serverAutomationSummary?.blockedCount ?? 0),
    runtimeEnabled:settings.serverAutomationEnabled===true,paused:settings.apiOutage===true,
    checkedAt:settings.serverAutomationSummary?.checkedAt ? String(settings.serverAutomationSummary.checkedAt).slice(0,30):null};
  const fulfillment={ordersWaiting:orders.filter(row=>row.purchaseStatus==="발주대기").length,
    farmersAwaitingReceipt:purchaseBatches.filter(row=>Object.values(row.deliveries ?? {}).some(item=>item?.status==="도매처확인대기")).length,
    supplyWithQuotes:review.reviewed.filter(row=>row.quotes.length).length,blocked};
  const shipping={shipmentErrors:orders.filter(row=>row.shippingCheckFailed===true).length,
    invoiceWaiting:invoices.filter(row=>row.status==="송장대기").length,overdueDispatches:review.late.length,
    invoiceReady:invoices.filter(row=>row.status==="등록대기").length};
  const support={unanswered:countBy(inquiries.filter(row=>row.status!=="답변완료"),row=>inquiryDraft(row.content).category),
    unresolvedClaims:returnCases.filter(row=>!row.processed).length,repeatedClaimGroups:review.claims.length};
  const finance={cashProjection:review.cash,recentProductsWithLoss:review.reviewed.filter(row=>row.actual?.net<0).length,
    estimatedContribution:review.reviewed.filter(row=>row.economics).slice(0,12).map(row=>({amount:row.economics.contribution,minimum:row.minimum}))};
  const growth={...overview,observedTrends:review.reviewed.filter(row=>row.trend?.demand!=null)
    .slice(0,12).map(row=>({demandChange:row.trend.demand,score:row.opportunity.score}))};
  if(scope==="growth" || scope==="operations"){
    growth.experiments=growthPlan(state,now).slice(0,5).map(({id,name,option,backup,...metrics})=>({...metrics,alternativeGain:backup?.gain??null}));
    const result=settings.serverAutomationSummary?.pilot?.outcome;
    if(result && result.matched>0 && [result.matched,result.unitDelta,result.stillAtRisk].every(Number.isSafeInteger))
      growth.followUp={matched:result.matched,unitDelta:result.unitDelta,stillAtRisk:result.stillAtRisk};
  }
  return {operations:{...overview,fulfillment,shipping,support,growth,finance},catalog:overview,fulfillment,shipping,support,finance,growth,audit:{blocked,shipping}}[scope];
}

export function analyzeWorkspace(scope,state,env,send=fetch) {
  const evidence=workspaceEvidence(scope,state);
  const brief=scope==="operations" || scope==="growth" ?
    " adMeetsFloor가 true인 경우에만 광고 후 최소 기여이익을 충족합니다. false 또는 자료 부족 시 광고 확대를 제안하지 마세요. followUp은 7일 전 관찰 대상 중 재확인한 상품 수, 판매 수량 차이, 위험 지속 상품 수입니다. 인과관계를 추정하지 말고 위험 지속 시 확대보다 원인 점검을 우선하세요. alternativeGain은 당일 대체 공급처의 예상 건당 개선액으로 승인 전 전환하지 마세요. current와 previous는 최근·직전 7일 판매 수량, claims는 14일 주문 중 클레임 건수, stress는 판매가 5% 하락 및 원가 10% 상승 가정의 건당 기여이익, net은 최근 30일 내 종료된 정산 손익, adNet은 별도 리포트 기간의 주문당 1개 가정 광고 기여이익 추정입니다. 기간이 다른 지표는 합산하지 마세요. 위험부터 점검하고 근거가 충분하면 변경 변수 한 개, 측정 지표, 중단 조건을 갖춘 7일 실험 하나만 제안하세요.": "";
  return analyzeEvidence(evidence,tasks[scope]+brief+" 화면에는 집계만 제공되므로 특정 주문, 고객, 상품 또는 농장을 지목하지 마세요.",env,send);
}
