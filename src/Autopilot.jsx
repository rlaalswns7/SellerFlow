import React from "react";
import { useAutomationStatus } from "./useAutomationStatus.js";
import { marginPolicy, orderEconomics } from "./commerce.js";

const won = value => new Intl.NumberFormat("ko-KR", {
  style: "currency", currency: "KRW", maximumFractionDigits: 0,
}).format(value);

const jobNames = {
  purchase: "발주", invoice: "쿠팡 송장 등록", inbox: "도매처 송장 회신",
  receipt: "도매처 수신 확인", reply: "문의 답변", refund: "반품 환불",
};

export default function Autopilot({ settings, products, setPage }) {
  const { status } = useAutomationStatus();
  const summary = status?.summary ?? settings.serverAutomationSummary;
  const jobs = status?.jobs ?? [];
  const failedJobs = jobs.filter(job => ["needs_review", "failed"].includes(job.status));
  const ready = status?.enabled && status.liveEnabled && !status.paused && status.exists;
  const checked = status?.lastSyncAt;
  const fresh = checked && Date.now() - Date.parse(checked) < 30 * 60_000;
  let health = "서버 연결 확인 중";
  if (!window.SellerFlowRuntime?.enabled) health = "서버 연결 필요";
  else if (status?.unavailable) health = "서버 상태 확인 불가";
  else if (status) health = ready ? (fresh ? "최근 주문 수집 확인" : "최근 수집 기록 확인 필요") : "실운영 자동화 꺼짐";

  const candidates = products.filter(p => p.active !== false && !p.stockout && p.supplier && p.supplier !== "미연결")
    .map(product => {
      const policy=marginPolicy(product, settings);
      return {product,economics:policy && orderEconomics({
        price:product.price,quantity:1,cost:product.cost,shipping:product.shippingCost ?? 0,
        feeRate:product.feeRate ?? 10,riskReserve:policy.reserve-policy.advertising,
      })};
    })
    .filter(entry => entry.economics)
    .sort((a, b) => b.economics.contribution - a.economics.contribution)
    .slice(0, 3);

  return <div className="autopilot">
    <section className="autopilotHero" aria-labelledby="autopilot-title" data-active={Boolean(ready && fresh)}>
      <div className="coreReadout">
        <span className="autopilotStatus"><span className={ready && fresh ? "healthy" : ""} />{health}</span>
        <h2 id="autopilot-title">자동 운영</h2>
        {checked && <p>최근 수집 {new Date(checked).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</p>}
      </div>
      <div className="autopilotMetrics">
        <div><span>처리 보류</span><strong>{summary?.blockedCount ?? "—"}</strong></div>
        <div><span>최근 실패·확인 필요</span><strong>{status?.jobs ? failedJobs.length : "—"}</strong></div>
        <button type="button" className="autopilotAction" onClick={() => setPage("설정")}>자동화 설정</button>
      </div>
    </section>

    <section className="panel autopilotReview" aria-labelledby="autopilot-review-title">
        <div className="panelHead"><h2 id="autopilot-review-title">확인이 필요한 건</h2><button className="secondary" onClick={() => setPage("운영 센터")}>운영 센터</button></div>
        {failedJobs.length === 0 && !summary?.blocked?.length && <p className="overviewEmpty">{summary || status?.jobs ? "최근 보고된 보류·실패 없음" : "아직 서버 처리 결과가 없어요"}</p>}
        <ul>
          {failedJobs.slice(0, 2).map(job => <li key={job.id}>
            <strong>{jobNames[job.kind] || "서버 작업"}</strong>
            <span>{job.result?.message || (job.status === "needs_review" ? "외부 처리 결과 확인 필요" : "작업 실패")}</span>
          </li>)}
          {(summary?.blocked ?? []).slice(0, Math.max(0, 3 - Math.min(failedJobs.length, 2))).map((row, i) => <li key={row.id + "-" + i}>
            <strong>{row.id}</strong><span>{row.issues.join(" · ")}</span>
          </li>)}
        </ul>
      </section>

    {candidates.length > 0 && <section className="panel autopilotProfit" aria-labelledby="autopilot-profit-title">
      <div className="panelHead">
        <div><h2 id="autopilot-profit-title">상품별 광고비 여력</h2><p>현재 설정 기준 1건당 추정치 · 광고비, 세금, 고정비 차감 전</p></div>
        <button className="secondary" onClick={() => setPage("상품 연결")}>상품 원가 보기</button>
      </div>
      <ul>{candidates.map(({ product, economics }) => <li key={product.id}>
        <strong>{product.name}{product.option && <small>{product.option}</small>}</strong>
        <span>건당 기여이익 <b>{won(economics.contribution)}</b></span>
        <span>{economics.breakEvenRoas === null ? "광고 여력 없음" : `손익분기 ROAS ${Math.ceil(economics.breakEvenRoas).toLocaleString("ko-KR")}%`}</span>
      </li>)}</ul>
    </section>}
  </div>;
}
