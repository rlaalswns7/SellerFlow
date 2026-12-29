import WorkspaceAI from "./WorkspaceAI.jsx";
import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import EnergyCore from "./EnergyCore.jsx";

const positionKey="sellerflow-pet-position";
const viewport=()=>({width:window.innerWidth,height:window.innerHeight});
function clampPosition(point,element) {
  const {width,height}=viewport();
  const padding=8;
  return {
    x:Math.max(padding,Math.min(width-element.offsetWidth-padding,point.x)),
    y:Math.max(padding,Math.min(height-element.offsetHeight-padding,point.y)),
  };
}
function restorePosition(){
  try{
    const point=JSON.parse(localStorage.getItem(positionKey));
    return Number.isFinite(point?.x) && Number.isFinite(point?.y)? point : null;
  }catch{return null;}
}

export default function OperationsPet({resolvedTheme,settings,openPage,canAccess,tasks,followTask,monitor}) {
  const [open,setOpen]=useState(false);
  const trigger=useRef(null);
  const closeButton=useRef(null);
  useEffect(()=>{
    if(open)closeButton.current?.focus({preventScroll:true});
  },[open]);
  const [position,setPosition]=useState(restorePosition);
  const [dragging,setDragging]=useState(false);
  const [dismissed,setDismissed]=useState(null);
  const gesture=useRef(null);
  const preventClick=useRef(false);
  useEffect(()=>{
    function fit(){
      if(trigger.current)setPosition(point=>point ? clampPosition(point,trigger.current) : null);
    }
    fit();
    window.addEventListener("resize",fit);
    return ()=>window.removeEventListener("resize",fit);
  },[]);
  function save(point){
    setPosition(point);
    try{
      if(point)localStorage.setItem(positionKey,JSON.stringify(point));
      else localStorage.removeItem(positionKey);
    }catch{}
  }
  function startDrag(event){
    if(gesture.current || !event.isPrimary || event.button!==0)return;
    const target=event.currentTarget;
    const rect=target.getBoundingClientRect();
    gesture.current={previous:position,id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
    preventClick.current=false;
    target.setPointerCapture(event.pointerId);
  }
  function moveDrag(event){
    const start=gesture.current;
    if(!start || start.id!==event.pointerId)return;
    const dx=event.clientX-start.x,dy=event.clientY-start.y;
    if(!start.moved && Math.hypot(dx,dy)<6)return;
    if(!start.moved){start.moved=true;setDragging(true);setOpen(false);}
    start.point=clampPosition({x:start.left+dx,y:start.top+dy},event.currentTarget);
    setPosition(start.point);
  }
  function endDrag(event){
    const start=gesture.current;
    if(!start || start.id!==event.pointerId)return;
    gesture.current=null;
    if(!start.moved)return;
    preventClick.current=true;
    save(event.type==="pointerup"?start.point:start.previous);
    setDragging(false);
  }

  const {status}=monitor;
  const running=(status?.jobs ?? []).filter(job=>job.status==="running").length;
  const failures=(status?.jobs ?? []).some(job=>job.status==="failed" || job.status==="needs_review");
  const blocked=status?.summary?.blockedCount ?? settings.serverAutomationSummary?.blockedCount ?? 0;
  const configured=window.SellerFlowRuntime?.getStatus()?.health?.aiConfigured===true;
  const report=Array.isArray(settings.scheduledResearchReports) ?
    settings.scheduledResearchReports.find(row=>row?.brief?.analysis?.assessment) : null;
  const tone=failures || blocked || tasks[0]?.priority===0 ? "review" : status?.unavailable ? "offline" :
    running ? "working" : configured ? "ready" : "offline";
  const label=status?.unavailable ? "서버 상태 확인 필요" : tone==="review" ? "확인할 작업 있어요" :
    tone==="working" ? `서버 작업 ${running}건 진행 중` : tone==="ready" ? "AI 연결됨" : "AI 연결 대기";

  const summary=status?.summary??settings.serverAutomationSummary;
  const pilot=summary?.pilot;
  const admin=settings.currentRole==="관리자";
  const alert=tasks[0];
  const alertKey=alert?.key ?? null;
  useEffect(()=>{if(!alertKey)setDismissed(null);},[alertKey]);
  const below=position && position.y<window.innerHeight/2;
  const side=position && position.x<window.innerWidth/2 ? "left" : "right";
  const width=trigger.current?.offsetWidth ?? 68;
  const panelSpace=position ? (side==="left"?window.innerWidth-position.x:position.x+width)-8 : null;
  const anchor=position ? {left:position.x,top:position.y,right:"auto",bottom:"auto","--pet-space":panelSpace+"px"} : undefined;

  function follow(task){
    if(task.key===alertKey)setDismissed(alertKey);
    if(!canAccess(task.target) || (task.anchor==="core-approvals" && !admin))return;
    setOpen(false);
    followTask(task);
  }
  return createPortal(<div className="operationPet" data-tone={tone} data-positioned={Boolean(position)} data-side={side} data-below={Boolean(below)} data-dragging={dragging} style={anchor}
    onKeyDown={event=>{
      if(event.key==="Escape" && open){event.stopPropagation();setOpen(false);trigger.current?.focus();}
    }}>
    <section hidden={!open} className="petPanel" id="operation-pet-panel" aria-label="통합 운영 코어">
      <div className="petPanelHead"><div><strong>FLOW　/　CORE</strong><small>전 부서 통합 브리핑</small></div>
        <button ref={closeButton} type="button" className="secondary" aria-label="통합 코어 닫기" onClick={()=>{setOpen(false);trigger.current?.focus();}}>×</button></div>
      <p className="petStatus" role="status">{label}</p>
      {(blocked>0 || running>0) && <p className="muted">보류 집계 {blocked}건 · 조회된 진행 작업 {running}건</p>}
      <div className="coreTasks">
        {tasks.map(task=><button data-work={task.priority===0?"urgent":"review"} key={task.key} type="button" onClick={()=>follow(task)}>
          <small className="workBadge">{task.priority===0?"우선 처리":"확인 필요"}</small>{task.label} ↗</button>)}
        {!tasks.length && <p>{!status || status.unavailable?"서버 상태를 확인할 수 없어요.":"현재 확인 요청이 없어요."}</p>}
      </div>
      {admin && summary && <div className="petBrief">
        <small>마지막 예약 점검 · {summary.lastWorkerAt?new Date(summary.lastWorkerAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}):"기록 없음"}</small>
        {alert?.priority===0?<p>먼저 ‘{alert.label}’을 열어 마지막 처리 기록을 확인하세요. 전송 결과가 불분명하면 재발주를 보류하세요.</p>:
          pilot?.lead && <><p>{pilot.lead.name} · {pilot.lead.step}</p>
          <small>주간 판매 {pilot.lead.previous}개 → {pilot.lead.current}개</small>
          {pilot.outcome?.matched>0 && <p>지난주 관찰 상품 {pilot.outcome.matched}개 중 {pilot.outcome.stillAtRisk}개에서 위험이 계속돼요.</p>}
          {canAccess("AI 판매 성장 연구소") && <button className="secondary" onClick={()=>{setOpen(false);openPage("AI 판매 성장 연구소");}}>근거 확인 ↗</button>}</>}
      </div>}
      {admin && report && <div className="petBrief"><small>운영 브리핑 · {report.date}</small><p>{report.brief.analysis.assessment}</p>
        {report.brief.review && <details><summary>독립 검토와 다음 단계</summary><p>{report.brief.review.assessment}</p>
        {report.brief.review.nextChecks?.map((item,i)=><p key={i}>{item}</p>)}</details>}</div>}
      {settings.currentRole==="관리자" && <WorkspaceAI scope="operations" global />}
      <div className="petActions">
        {canAccess("커머스 센터") && <button className="primary" onClick={()=>{setOpen(false);openPage("커머스 센터");}}>운영 홈</button>}
        <button type="button" className="secondary" onClick={()=>save(null)}>위치 초기화</button>
      </div>
    </section>
    {!open && !dragging && alert && dismissed!==alertKey && <div className="petBubble" data-work={alert.priority===0?"urgent":"review"}>
      <button type="button" onClick={()=>{setDismissed(alertKey);follow(alert);}}>{alert.label} ↗</button>
      <button type="button" aria-label="말풍선 닫기" onClick={()=>{setDismissed(alertKey);trigger.current?.focus();}}>×</button>
    </div>}
    <span hidden id="pet-instructions">{label}. 방향키로 위치 이동, Enter로 열기, Esc로 닫기</span>
    <button aria-describedby="pet-instructions" ref={trigger} className="petTrigger" type="button" aria-label="통합 코어 플로우"
      aria-expanded={open} aria-controls={open?"operation-pet-panel":undefined} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
      onKeyDown={event=>{
        const move={ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowUp:[0,-24],ArrowDown:[0,24]}[event.key];
        if(!move)return;
        event.preventDefault();
        const rect=event.currentTarget.getBoundingClientRect();
        save(clampPosition({x:rect.left+move[0],y:rect.top+move[1]},event.currentTarget));
      }}
      onClick={event=>{
        if((event.detail || event.nativeEvent.pointerType) && preventClick.current){preventClick.current=false;return;}
        setOpen(value=>!value);
      }}>
      <EnergyCore light={resolvedTheme==="light"} tone={tone} expanded={open} dragging={dragging}/>
    </button>
  </div>,document.body);
}
