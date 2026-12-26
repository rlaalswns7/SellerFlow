import React, { useState } from "react";
import { useAutomationStatus } from "./useAutomationStatus.js";

const kinds = {
  purchase:"발주", receipt:"농장 회신", inbox:"송장 수집", invoice:"쿠팡 송장 등록",
  reply:"고객 문의 답변", refund:"반품 환불",
};
const statuses = {
  queued:"대기", running:"처리 중", succeeded:"처리 완료", failed:"실패",
  needs_review:"결과 확인 필요", cancelled:"취소",
};
const formatTime = new Intl.DateTimeFormat("ko-KR",{
  timeZone:"Asia/Seoul", month:"numeric", day:"numeric", hour:"numeric", minute:"numeric",
});

function time(value) {
  const stamp=Date.parse(value ?? "");
  return Number.isFinite(stamp) ? formatTime.format(stamp) : "—";
}

function jobOutcome(job,batch) {
  if (job.status!=="succeeded") return job.result?.message || "";
  if (job.kind==="purchase") {
    const deliveries=Object.values(batch?.deliveries ?? {});
    if (deliveries.some(row=>row.status==="도매처확인대기")) return "포털에 게시 · 농장 확인 대기";
    if (deliveries.some(row=>row.status==="자동전송완료" || row.status==="전달완료")) return "농장 전달 확인";
    if (String(job.result?.receiptId ?? "").startsWith("portal:")) return "포털에 게시 · 농장 확인 기록 미수신";
    return "서버 작업 완료";
  }
  if (job.kind==="inbox" && job.result) {
    return `매칭 ${job.result.matched ?? 0}건 · 확인 필요 ${job.result.failed ?? 0}건`;
  }
  return "";
}

export default function AutomationMonitor({ settings, purchaseBatches, openPage }) {
  const {status,refresh}=useAutomationStatus();
  const [filter,setFilter]=useState("all");
  const jobs=status?.jobs ?? [];
  const hasJobs=Array.isArray(status?.jobs);
  const summary=status?.summary ?? settings.serverAutomationSummary;
  const batches=new Map(purchaseBatches.map(row=>[row.id,row]));
  const recent=jobs.filter(job=>filter==="all" || (filter==="exception" ? ["failed","needs_review"].includes(job.status) : job.status===filter));
  const ring=[
    ["queued","대기"],["running","처리 중"],["succeeded","완료"],["exception","확인·실패"],
  ];
  const connection=!window.SellerFlowRuntime?.enabled ? "미리보기 또는 서버 연결 전" :
    status?.unavailable ? "서버 기록 조회 실패" : !status ? "서버 연결 확인 중" :
    !status.exists ? "서버 초기 설정 필요" : status.paused || !status.enabled || !status.liveEnabled ? "자동 실행 꺼짐 또는 일시 중지" :
    status.lastSyncAt && Date.now()-Date.parse(status.lastSyncAt)<30*60000 ? "최근 주문 수집 확인" : "최근 예약 수집 기록 확인 필요";
  return <>
    <header className="head">
      <div><h1>자동 처리 현황</h1><p role="status">{connection} · 마지막 주문 수집 {time(status?.lastSyncAt)}</p></div>
      <div className="headActions"><button className="secondary" disabled={!window.SellerFlowRuntime?.enabled} onClick={refresh}>새로고침</button>
        <button className="primary" onClick={()=>openPage("커머스 센터")}>예외·승인 큐</button></div>
    </header>
    <div className="monitorCounts" role="group" aria-label="작업 상태 필터">
      {ring.map(([key,label])=>{
        const count=jobs.filter(job=>key==="exception" ? ["failed","needs_review"].includes(job.status) : job.status===key).length;
        return <button className="panel" key={key} type="button" aria-pressed={filter===key}
          onClick={()=>setFilter(filter===key?"all":key)}><span>{label}</span><strong>{hasJobs ? count : "—"}</strong></button>;
      })}
    </div>
    <section className="panel monitorLog" aria-labelledby="monitor-log">
      <div className="panelHead"><div><h2 id="monitor-log">최근 서버 처리 기록</h2><p>최근 작업 최대 50건 · 화면이 열려 있으면 자동 갱신</p></div>
        {filter!=="all" && <button className="secondary" onClick={()=>setFilter("all")}>전체 작업</button>}</div>
      {!recent.length ? <p className="muted">{hasJobs ? "표시할 서버 작업 기록이 없어요." : "서버 기록을 불러오면 여기에 표시돼요."}</p> :
        <ul>{recent.map(job=><li key={job.id}>
          <div><strong>{kinds[job.kind] || "서버 작업"}</strong><small>{job.targetId || job.result?.orderId || job.result?.batchId || "—"}</small></div>
          <div><span className={`monitorState ${job.status}`}>{statuses[job.status] || job.status}</span>
            <small>{jobOutcome(job,batches.get(job.result?.batchId))}</small></div>
          <time dateTime={job.updated_at}>{time(job.updated_at)}</time>
        </li>)}</ul>}
    </section>
    <section className="panel monitorLog">
      <div className="panelHead"><div><h2>실행 전 보류</h2><p>최근 서버 검증 {time(summary?.checkedAt)}</p></div>
        <strong>{summary?.blockedCount ?? "—"}건</strong></div>
      {summary?.blocked?.length ? <ul>{summary.blocked.map((row,index)=><li key={row.id+"-"+index}><strong>{row.id}</strong><span>{row.issues.join(" · ")}</span></li>)}</ul> :
        <p className="muted">{summary ? "최근 검증에서 보고된 보류가 없어요." : "아직 서버 검증 기록이 없어요."}</p>}
    </section>
  </>;
}
