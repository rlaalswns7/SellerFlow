import {demandWindows} from "./demand.js";
import {supplyCandidates} from "./operating-decisions.js";
import React, { useState } from "react";
import { supplierEconomics, capacityEstimate, cashFields, cashProjection, evaluateOpportunity, marginPolicy, opportunityCriteria, orderEconomics } from "./commerce.js";

const won = amount => `₩${amount.toLocaleString("ko-KR")}`;

export function OpportunityPanel({ products, settings, setSettings }) {
  const [selected, setSelected] = useState("");
  const product = products.find(row => String(row.id) === selected) ?? products[0];
  const key = product ? `product-${product.id}` : null;
  const evidence = settings.opportunityEvidence?.[key] ?? {};
  const result = evaluateOpportunity(product, evidence, marginPolicy(product,settings)?.reserve ?? NaN);
  const [message, setMessage] = useState("");
  const update = (field, value) => setSettings(prev => ({
    ...prev, opportunityEvidence: {
      ...prev.opportunityEvidence, [key]: { ...prev.opportunityEvidence?.[key], [field]: value },
    },
  }));

  function downloadDraft() {
    const draft = {
      productName: product.name,
      option: product.option ?? "",
      supplier: product.supplier,
      proposedPrice: Number(product.price),
      contribution: result.economics.contribution,
      score: result.score,
      status: "검토용 등록 초안",
      checklist: ["카탈로그 동일 상품 확인", "카테고리 및 필수 고시", "이미지와 표시 정보", "출고·반품지"],
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "SellerFlow-product-draft.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("검토용 초안을 만들었어요.");
  }

  return <details className="panel commerceStation">
    <summary>상품 기회 평가 · 등록 초안</summary>
    {!product ? <p>상품을 연결한 뒤 평가할 수 있어요.</p> : <>
      <label className="stationField">평가 상품
        <select value={String(product.id)} onChange={e => { setSelected(e.target.value); setMessage(""); }}>
          {products.map(row => <option key={row.id} value={String(row.id)}>{row.name}{row.option ? ` · ${row.option}` : ""}</option>)}
        </select>
      </label>
      <div className="stationReadout">
        <div><span>수익성 평가</span><strong>{result.score === null ? "근거 입력 대기" : `${result.score} / 100`}</strong></div>
        <div><span>설정 비용 반영 건당 기여이익</span><strong>{result.economics ? won(result.economics.contribution) : "원가 확인 필요"}</strong></div>
      </div>
      <p className="muted">확인한 자료를 기준으로 0~5점을 입력해요. 5점은 유리함을 뜻해요. 수익 항목은 현재 등록 비용으로 계산하며 기여이익률 20%에서 25점이에요.</p>
      <div className="formGrid">
        {opportunityCriteria.filter(([field]) => field !== "profit").map(([field, label, max]) =>
          <label className="stationField" key={field}>{label} · {max}점
            <select value={evidence[field] ?? ""} onChange={e => { update(field,e.target.value); setMessage(""); }}>
              <option value="">근거 없음</option>
              {[0,1,2,3,4,5].map(score => <option key={score} value={score}>{score}</option>)}
            </select>
          </label>)}
      </div>
      <p role="status">{message || (result.reasons.length ? result.reasons.join(" · ") : "상품 등록 검토 가능")}</p>
      <button className="secondary" disabled={result.reasons.length > 0} onClick={downloadDraft}>검토용 등록 초안 다운로드</button>
    </>}
  </details>;
}

export function CashPanel({ settings, setSettings }) {
  const amounts = settings.cashScenario ?? {};
  const projection = cashProjection(amounts);
  const expectedPayout = String(amounts.expectedPayout ?? "").trim() ? Number(amounts.expectedPayout) : NaN;
  const payoutReady = Number.isSafeInteger(expectedPayout) && expectedPayout >= 0 && Boolean(amounts.payoutDate);
  const afterPayout = payoutReady && projection ? cashProjection({...amounts,balance:Number(amounts.balance)+expectedPayout}) : null;
  return <details className="panel commerceStation">
    <summary>인출 여력 · 운전자금</summary>
    <div className="stationReadout">
      <div><span>입력 기준 인출 여력</span><strong>{projection ? won(projection.available) : "금액 입력 대기"}</strong></div>
      <div><span>{projection?.shortfall > 0 ? "자금 부족액" : "남겨 둘 금액"}</span><strong>{projection ? won(projection.shortfall || projection.reserved) : "—"}</strong></div>
    </div>
    <p className="muted">잔액에는 실제 들어온 금액만 입력해요. 이미 지급한 발주비는 잔액에 반영되어 있으므로 예정 발주비에 한 번 더 넣지 않아요. 해당 없는 항목에는 0을 입력해요.</p>
    <div className="formGrid">
      {cashFields.map(([field, label]) => <label className="stationField" key={field}>{label} (원)
        <input type="number" min="0" step="1" inputMode="numeric" value={amounts[field] ?? ""}
          onChange={e => {
            const value = e.target.value;
            setSettings(prev => ({ ...prev, cashScenario: { ...prev.cashScenario, [field]: value } }));
          }} />
      </label>)}
      {[["expectedPayout","정산 예정액 (원)","number"],["payoutDate","정산 예정일","date"]].map(([field,label,type])=>
        <label className="stationField" key={field}>{label}
          <input type={type} min={type==="number"?"0":undefined} value={amounts[field] ?? ""}
            onChange={e=>{
              const value=e.target.value;
              setSettings(prev=>({...prev,cashScenario:{...prev.cashScenario,[field]:value}}));
            }} />
        </label>)}
    </div>
    {afterPayout && <p>정산이 {amounts.payoutDate}에 실제 입금될 경우, 같은 예정 지출 기준 인출 여력 <strong>{won(afterPayout.available)}</strong></p>}
  </details>;
}

export function AutomationCheck() {
  const [check, setCheck] = useState({ busy: false });
  const runtime = window.SellerFlowRuntime;
  async function inspect() {
    setCheck({ busy: true });
    try {
      const result = await runtime.inspect();
      setCheck({ busy: false, result });
    } catch (error) {
      setCheck({ busy: false, error: error.message });
    }
  }
  return <section className="panel commerceStation" aria-labelledby="automation-inspection">
    <div className="panelHead"><h2 id="automation-inspection">서버 검증 미리보기</h2>
      <button className="primary" disabled={check.busy || !runtime?.enabled} onClick={inspect}>
        {check.busy ? "검증 중…" : "저장된 서버 데이터 점검"}
      </button>
    </div>
    {check.busy && <progress aria-label="자동화 검증 중" />}
    {!runtime?.enabled && <p>서버 연결 후 실제 작업 대기열을 검증할 수 있어요.</p>}
    {check.error && <p role="alert">{check.error}</p>}
    {check.result && <div role="status">
      {check.result.paused ? <p>{check.result.reason}</p> : <>
        <p>통과 {check.result.planned?.length ?? 0}건 · 보류 {check.result.blocked?.length ?? 0}건</p>
        <ul>{check.result.blocked?.slice(0, 8).map((row,index) =>
          <li key={`${row.id}-${index}`}>{row.id} · {row.issues.join(" · ")}</li>)}</ul>
      </>}
    </div>}
  </section>;
}

const marginFields = [
  ["packaging", "포장비"], ["advertising", "주문당 광고비"],
  ["expectedLoss", "반품·폐기 예상손실"], ["minimum", "자동발주 최소 기여이익"],
];

export function ProductMarginPanel({ products, orders, returnCases=[], purchaseBatches=[], suppliers=[], settings, setSettings }) {
  const [selected, setSelected] = useState("");
  const [scenario, setScenario] = useState({});
  const product = products.find(row => String(row.id) === selected) ?? products[0];
  const key = product ? `product-${product.id}` : "";
  const input = settings.productMarginPolicy?.[key] ?? {};
  const saveTerm=(field,value)=>setSettings(prev=>({...prev,productMarginPolicy:{
    ...prev.productMarginPolicy,[key]:{...prev.productMarginPolicy?.[key],[field]:value}
  }}));
  const simulate = (price,qty=1)=>supplierEconomics(product,settings,price,qty,product?.feeRate ?? 10);
  const multi=simulate(scenario.price ?? product?.price,3);
  const current = simulate(product?.price);
  const matches=product && !product.stockout ? supplyCandidates(product,suppliers,settings,new Date(),purchaseBatches)
    .filter(row=>row.supplier.name===product.supplier && row.cost===Number(product.cost) && row.shipping===Number(product.shippingCost ?? 0)) : [];
  const defaults={price:product?.price,stock:product?.stockout ? 0 : matches.length===1 ? matches[0].stock : undefined,
    funds:cashProjection(settings.cashScenario ?? {})?.available};
  const effective={...defaults,...scenario};
  const estimate = simulate(effective.price);
  const units = product ? demandWindows(products,orders,returnCases).get(product).current : 0;
  const capacity = capacityEstimate({
    stock:effective.stock, cash:effective.funds, landedCost:estimate?.purchaseCost, dailyDemand:units / 7,
  });

  return <details className="panel commerceStation">
    <summary>가격 시뮬레이션 · 발주 수용량</summary>
    {!product ? <p>평가할 상품이 없어요.</p> : <>
      <label className="stationField">수익 분석 상품
        <select value={String(product.id)} onChange={e => { setSelected(e.target.value); setScenario({}); }}>
          {products.map(row => <option value={String(row.id)} key={row.id}>{row.name} · {row.option || "기본 옵션"}</option>)}
        </select>
      </label>
      <p className="muted">현재 판매가와 단가·배송비가 일치하는 당일 농장 견적의 재고를 사용해요. 자금은 저장된 인출 여유 전액을 이 상품에만 쓴다고 가정해요. 비교 판매가·재고·자금 시뮬레이션은 실제 한도를 바꾸지 않아요.</p>
      <div className="formGrid">
        {marginFields.map(([field,label]) => <label className="stationField" key={field}>{label} (원)
          <input type="number" min="0" step="1" value={input[field] ?? ""} placeholder="0"
            onChange={e=>saveTerm(field,e.target.value)} />
        </label>)}
        {[["packagingBasis","포장비 기준"],["expectedLossBasis","예상손실 기준"]].map(([field,label])=>
          <label key={field} className="stationField">{label}
            <select value={input[field] ?? "order"} onChange={e=>saveTerm(field,e.target.value)}>
              <option value="order">주문당 한 번</option><option value="unit">상품 1개당</option>
            </select>
          </label>)}
        <label className="stationField">농장 배송비 부과 간격 (개)
          <input type="number" min="1" step="1" placeholder="빈칸은 주문당 한 번" value={input.shippingEvery ?? ""}
            onChange={e=>saveTerm("shippingEvery",e.target.value)} />
        </label>
        {[["price","비교 판매가 (원)"],["stock","농장 확인 재고 (개)"],["funds","이 상품에 쓸 발주 자금 (원)"]].map(([field,label]) =>
          <label className="stationField" key={field}>{label}
            <input type="number" min="0" step="1" value={effective[field] ?? ""} onChange={e => setScenario({...scenario,[field]:e.target.value})} />
          </label>)}
      </div>
      <div className="stationReadout">
        <div><span>현재가 → 비교가 건당 기여이익</span><strong>{current && estimate ? `${won(current.contribution)} → ${won(estimate.contribution)}` : "가격·비용 확인 필요"}</strong></div>
        <div><span>재고·발주 자금 기준 예상 수용량</span><strong>{capacity ? `${capacity.capacity}건` : "농장 재고와 자금 입력 필요"}</strong></div>
      </div>
      <p className="muted">비용 기준은 발주 검증에도 저장돼요. 농장 계약이 2개마다 배송비를 받으면 2를 입력하세요. 공급가에 포함된 비용은 별도로 더하지 마세요.</p>
      <p>비교가 3개 주문 예시 · {multi ? `배송비 ${won(multi.shipping)} · 포장·광고·손실·여유분 ${won(multi.reserve)} · 기여이익 ${won(multi.contribution)}` : "비용 기준 확인 필요"}</p>
      {current && current.contribution < 0 && <p role="status">현재 등록 비용 기준 손실 예상 · 가격 수정 또는 판매 중단을 검토하세요.</p>}
      <p className="muted">1개 주문 기준 · 최근 7일 같은 상품·옵션 쿠팡 수집 수량 {units}개{capacity && units > 0 ? ` · 하루 수요가 평균의 2배일 때 부족 ${capacity.surgeShortfall}건` : ""}</p>
    </>}
  </details>;
}

const reportDate = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
export function DailyOperations({ orders, invoices, purchaseBatches, inquiries, returnCases, suppliers, openPage, settings }) {
  const today = reportDate.format(new Date());
  const review = purchaseBatches.flatMap(batch => batch.suppliers.flatMap(supplierName => {
    const reply=batch.deliveries?.[supplierName]?.supplyConfirmation;
    return reply?.needsReview ? [{...reply,batchId:batch.id,supplierName}] : [];
  }));
  const unanswered = purchaseBatches.flatMap(batch => batch.serverCreated && batch.status === "발주완료"
    ? batch.suppliers.filter(name => {
      const delivery=batch.deliveries?.[name];
      const hours=Number(suppliers.find(s=>s.name===name)?.responseDeadlineHours || 24);
      return delivery?.status === "도매처확인대기" && Date.now()-Date.parse(batch.createdAt) >= hours*3600000;
    }).map(name => ({name,id:batch.id})) : []);
  const recent = orders.filter(order => {
    const date=new Date(order.createdAt || "");
    return order.source==="coupang" && !order.marketing && !order.cancelHold &&
      Number.isFinite(date.getTime()) && reportDate.format(date) === today;
  });
  const pending = invoices.filter(row=>row.status==="등록대기").length;
  const claims = returnCases.filter(row => !row.processed && ["품질문제","오배송","파손","수동검토"].includes(row.reason)).length;
  return <section className="panel commerceStation">
    <div className="panelHead"><div><h2>일일 운영 보고</h2><p>{today} · 한국 시간</p></div></div>
    <div className="stationReadout">
      <div><span>오늘 수집된 쿠팡 주문</span><strong>{new Set(recent.map(order=>order.coupangOrderId || order.id)).size}건</strong></div>
      <div><span>미답변 문의 / 검토할 클레임</span><strong>{inquiries.filter(row=>row.status==="답변대기").length} / {claims}건</strong></div>
    </div>
    {settings.apiOutage && <p role="status">API 장애 모드 · 자동화 중지</p>}
    <div className="formActions left">
      <button className="secondary" onClick={()=>openPage("발주 관리")}>농장 회신 검토 {review.length}건 · 응답 지연 {unanswered.length}건</button>
      <button className="secondary" onClick={()=>openPage("운송장 관리",{invoiceFilter:"ready"})}>송장 등록 대기 {pending}건</button>
      <button className="secondary" onClick={()=>openPage("CS 관리")}>문의·클레임 확인</button>
    </div>
    {unanswered.length>0 && <ul>{unanswered.slice(0,5).map(row=><li key={row.id+row.name}>{row.name} · {row.id} 응답 대기</li>)}</ul>}
  </section>;
}

export function SupplierReviews({ purchaseBatches, setPurchaseBatches, settings, pushActivity, products, suppliers }) {
  const rows=purchaseBatches.filter(batch => batch.status==="발주완료").flatMap(batch => batch.suppliers.flatMap(name => {
    const reply=batch.deliveries?.[name]?.supplyConfirmation;
    const original=batch.supplierExport?.order;
    const alternate=products.find(product=>product.name===original?.product && product.option===original?.option && product.supplier===name)?.alternateSupplier;
    const candidate=alternate && suppliers.find(supplier=>supplier.name===alternate && supplier.active);
    return reply?.needsReview ? [{batch,name,reply,candidate}] : [];
  }));
  if (!rows.length) return null;
  function review(batch,name,reply) {
    if (!window.confirm("농장과 확정 금액·출고일을 확인했나요? 승인하면 이 회신으로 생긴 송장 보류를 해제합니다.")) return;
    setPurchaseBatches(prev=>prev.map(row=>{
      const delivery=row.deliveries?.[name];
      if (row.id!==batch.id || row.status!=="발주완료" || delivery?.supplyConfirmation?.receivedAt!==reply.receivedAt) return row;
      return {...row,deliveries:{...row.deliveries,[name]:{...delivery,supplyConfirmation:{...reply,needsReview:false,reviewedAt:new Date().toISOString()}}}};
    }));
    pushActivity("공급 회신 검토 승인", `${name} · ${batch.id}`);
  }
  return <section className="panel commerceStation">
    <div className="panelHead"><h2>농장 확정 회신 검토</h2></div>
    <ul>{rows.map(({batch,name,reply,candidate})=><li key={batch.id+name}>
      <strong>{name} · {batch.id}</strong><p>{reply.availability==="unavailable" ? "공급 불가 · 도매처와 취소 또는 대체 발주 확인" :
        `기존 ${Number.isSafeInteger(batch.purchaseCost) ? won(batch.purchaseCost) : "미기록"} → 농장 회신 ${won(reply.totalCost)} · 출고 예정 ${reply.shipDate}`}</p>
      {candidate && <p className="muted">등록된 대체 농장 · {candidate.name} · 현재 단가·재고 확인 필요</p>}
      {reply.availability!=="unavailable" && (settings.currentRole || "관리자")==="관리자" &&
        <button className="secondary" onClick={()=>review(batch,name,reply)}>회신 검토 후 송장 보류 해제</button>}
    </li>)}</ul>
  </section>;
}
