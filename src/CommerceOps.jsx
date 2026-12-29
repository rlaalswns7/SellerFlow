import React,{useEffect,useRef,useState} from "react";
import {cashProjection,inquiryDraft,visibleSales} from "./commerce.js";
import {operationSnapshot,operationChanges} from "./operation-feed.js";
import {settledResult} from "./operating-decisions.js";

const dateKst = value=>new Date(value).toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"});

export function OperationsSummary({focusMode,toggleFocus,monitor,tasks,followTask,settings,orders,invoices,purchaseBatches,returnCases,openPage}) {
  const {status,refresh}=monitor;
  const previous=useRef(null);
  const [activity,setActivity]=useState([]);
  useEffect(()=>{
    const next=operationSnapshot({orders,invoices,purchaseBatches});
    const changes=operationChanges(previous.current,next);
    previous.current=next;
    if(changes.length)setActivity(old=>[...(changes.map(row=>({...row,observedAt:Date.now()}))),...old].slice(0,6));
  },[orders,invoices,purchaseBatches]);
  const today=dateKst(Date.now());
  const jobs=(status?.jobs ?? []).filter(job=>dateKst(job.updated_at)===today);
  const count=kind=>jobs.filter(job=>job.kind===kind && job.status==="succeeded").length;
  const sales=visibleSales(orders,returnCases,1)[0];
  const available=cashProjection(settings.cashScenario ?? {});
  const aiReady=window.SellerFlowRuntime?.getStatus()?.health?.aiConfigured===true;
  const active=Boolean(status?.liveEnabled && status.enabled && !status.paused && !status.unavailable);
  const running=(status?.jobs ?? []).filter(job=>job.status==="running");
  const busy=running.length>0 && !status?.unavailable;
  const quiet=status && !status.unavailable;
  const completed=jobs.filter(job=>job.status==="succeeded").length;
  const settled=Object.values(settings.productSettlements ?? {}).map(settledResult)
    .filter(row=>row?.start===today && row.end===today);
  const won=value=>value.toLocaleString("ko-KR")+"원";
  return <section className="opsHero">
    <div className="opsHeroHead"><div><p className="opsEyebrow">FLOW OS　 /　 COMMAND</p><h1>AI 운영 센터</h1></div>
      <span className="opsSignal" data-active={active} data-busy={busy} role="status">
        {busy ? "작업 처리 중" : active ? "자동화 활성" : status?.unavailable ? "상태 조회 지연" : "자동화 대기"}
      </span></div>
    <div className="modeRail"><p className="opsAIStatus">{aiReady ? "AI 분석 연결됨" : "AI 분석 설정 대기"}</p>
      <button className="secondary" aria-pressed={focusMode} onClick={toggleFocus}>{focusMode?"전체 메뉴 보기":"집중 모드"}</button></div>
    <div className="focusBand" data-work={tasks.length?(tasks[0].priority===0?"urgent":"review"):undefined}>
      <div><small className="workBadge">{tasks.length?(tasks[0].priority===0?"우선 처리":"확인 필요"):"오늘 할 일"}</small><strong>{tasks[0]?.label ?? (quiet?"현재 확인 요청이 없어요":"자동화 상태 확인 대기")}</strong>
      <button className="workSummary" onClick={()=>openPage("운영 센터")}>
        <span data-work="urgent">우선 처리 {tasks.filter(t=>!t.priority).length}</span>
        <span data-work="review">확인 필요 {tasks.filter(t=>t.priority).length}</span>전체 보기 ↗</button></div>
      {tasks[0] && <button className="primary" onClick={()=>followTask(tasks[0])}>확인하러 가기 ↗</button>}
    </div>
    <div className="opsMetrics">
      <div><span>오늘 쿠팡 주문액</span><strong key={sales.revenue}>{won(sales.revenue)}</strong></div>
      <div><span>오늘 쿠팡 주문</span><strong key={sales.orderCount}>{sales.orderCount}건</strong></div>
      <div><span>오늘 입력 정산 손익</span><strong>{settled.length ? won(settled.reduce((sum,row)=>sum+row.net,0)) : "미입력"}</strong><small>{settled.length ? `${settled.length}개 상품 정산 자료` : "당일 정산 자료 기준"}</small></div>
      <div><span>인출 여유 추정</span><strong>{available ? won(available.available) : "미입력"}</strong></div>
    </div>
    <div className="opsPipeline">
      <div className="opsPipelineHead"><strong>오늘 자동 처리 {quiet ? completed+"건" : "—"}</strong>
        <span>{busy ? `서버에서 ${running.length}건 처리 중` : quiet ? "최근 서버 작업 기준" : "서버 상태 확인 필요"}</span></div>
      {busy && <progress className="opsRunning" aria-label="서버 작업 진행 중" />}
      <dl>{[["자동발주","purchase"],["송장 등록","invoice"],["문의 답변","reply"]].map(([label,kind])=>
        <div key={kind}><dt>{label}</dt><dd key={count(kind)}>{quiet ? count(kind)+"건" : "—"}</dd></div>)}</dl>
    </div>
    <div className="opsHeroFoot">
      <small>농장 회신 대기 {purchaseBatches.filter(row=>Object.values(row.deliveries ?? {}).some(item=>item?.status==="도매처확인대기")).length}건 · 등록 대기 송장 {invoices.filter(row=>row.status==="등록대기").length}건</small>
      <div className="opsHeroActions"><button className="secondary" onClick={refresh}>상태 새로고침</button>
        <button className="secondary" onClick={()=>openPage("자동 처리 현황")}>작업 흐름 보기 ↗</button></div>
    </div>
    <div className="opsChange" aria-live="polite" aria-atomic="true">
      {activity[0] && <p key={`${activity[0].key}-${activity[0].observedAt}`}><strong>최근 변경</strong> {activity[0].type} {activity[0].id} · {activity[0].from ? `${activity[0].from} → ` : ""}{activity[0].value}</p>}
    </div>
    {activity.length>1 && <details className="opsActivity"><summary>최근 변경 더 보기 · {activity.length}건</summary>
      <ul>{activity.map((row,index)=><li key={`${row.key}-${index}`}>{row.type} {row.id} · {row.from ? `${row.from} → ` : ""}{row.value}</li>)}</ul>
    </details>}
  </section>;
}

export function DiscoveryLab({timing=false}={}) {
  const [name,setName]=useState("");
  const [option,setOption]=useState("");
  const [state,setState]=useState({});
  async function research(event){
    event.preventDefault();
    setState({loading:true});
    try{
      const response=await fetch("/api/automation?action=catalog-research",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,option,focus:timing?"timing":"catalog"}),signal:AbortSignal.timeout(25000)});
      const result=await response.json();
      if(!response.ok || !result.ok)throw Error(result.message || "시장 조사 결과를 받을 수 없어요.");
      setState({result});
    }catch(error){setState({error:error.message});}
  }
  return <details className="panel commerceStation">
    <summary>{timing ? "제철·등록 시기 조사" : "AI 상품 발굴·등록 시기 연구소"}</summary>
    <form className="studioForm" onSubmit={research}>
      <label className="stationField">품목<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="사과, 감자, 건미역 등" /></label>
      <label className="stationField">규격·산지 조건<input maxLength={80} value={option} onChange={e=>setOption(e.target.value)} placeholder="2kg, 국내산 등" /></label>
      <button className="primary" disabled={state.loading || !name.trim()}>{state.loading?"공개 자료 검색 중…":"후보와 등록 시기 조사"}</button>
    </form>
    {(state.loading || state.error) && <p role="status">{state.error || "공개 가격과 제철 자료를 확인하고 있어요."}</p>}
    {state.result && <div className="opsResearch"><p>{state.result.text}</p><ul>{state.result.sources.map((source,i)=>
      <li key={i}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul></div>}
  </details>;
}

function useNaverReadout(action) {
  const [state,setState]=useState({});
  useEffect(()=>{
    let controller;
    async function update(){
      if(!window.SellerFlowRuntime?.getStatus()?.health?.naverConfigured)return;
      controller?.abort();
      const current=new AbortController();
      controller=current;
      try{
        const response=await fetch("/api/automation?action="+action,{signal:current.signal});
        const data=await response.json();
        if(!response.ok || !data.ok)throw Error(data.message || "스마트스토어 연결을 확인하세요.");
        if(!current.signal.aborted)setState(data);
      }catch(error){
        if(!current.signal.aborted)setState(previous=>({...previous,error:error.message}));
      }
    }
    update();
    const timer=setInterval(update,60000);
    return ()=>{clearInterval(timer);controller?.abort();};
  },[action]);
  return state;
}

const changeLabels={PAYED:"결제 완료", CLAIM_REQUESTED:"클레임 접수", DISPATCHED:"발송 처리", DELIVERY_ADDRESS_CHANGED:"배송지 변경", PAY_WAITING:"결제 대기", CLAIM_REJECTED:"클레임 철회"};

export function NaverInbox() {
  const state=useNaverReadout("naver-questions");
  const customer=useNaverReadout("naver-customer-inquiries");
  const orders=useNaverReadout("naver-order-changes");
  return <>
    <details className="panel commerceStation">
      <summary>스마트스토어 고객 문의 {customer.questions ? `· ${customer.questions.length}${customer.more?"+":""}건` : ""}</summary>
      {customer.error && <p role="status">{customer.error}</p>}
      <p className="muted">{customer.questions ? "최근 7일 미답변 · 1분마다 갱신" : "스마트스토어 연결 후 구매자 문의를 조회해요."}</p>
      {customer.questions?.map(row=>{
        const answer=inquiryDraft([row.category,row.title,row.question].filter(Boolean).join(" "));
        return <details key={row.id}><summary>{row.title || row.product || "고객 문의"} · {answer.category}</summary>
          <p>{row.question}</p><p className="muted">답변 초안 · {answer.draft}</p></details>;
      })}
    </details>
    <details className="panel commerceStation">
      <summary>스마트스토어 상품 문의 {state.questions ? `· ${state.questions.length}${state.more?"+":""}건` : ""}</summary>
      {state.error && <p role="status">{state.error}</p>}
      <p className="muted">{state.questions ? "최근 7일 미답변 · 1분마다 갱신" : "서버에 스마트스토어를 연결하면 문의를 조회해요."}</p>
      {state.questions?.map(row=>{
        const answer=inquiryDraft(row.question);
        return <details key={row.id}><summary>{row.product || "상품 문의"} · {dateKst(row.createdAt)} · {answer.category}</summary>
          <p>{row.question}</p><p className="muted">답변 초안 · {answer.draft}</p></details>;
      })}
    </details>
    <details className="panel commerceStation">
      <summary>스마트스토어 주문 알림 {orders.changes ? `· ${orders.changes.length}${orders.more?"+":""}건` : ""}</summary>
      {orders.error && <p role="status">{orders.error}</p>}
      <p className="muted">최근 1시간 주문 변경 조회 · 1분마다 갱신 · 자동발주 연동 준비 중</p>
      {orders.more && <p role="status">추가 변경분은 스마트스토어에서 확인하세요.</p>}
      {!!orders.changes?.length && <ul>{orders.changes.slice().reverse().map((row,index)=>
        <li key={`${row.id}-${index}`}>{changeLabels[row.type] ?? row.type} · 상품주문 {row.id}</li>
      )}</ul>}
    </details>
  </>;
}
