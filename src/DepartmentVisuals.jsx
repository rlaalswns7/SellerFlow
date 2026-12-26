import React,{useMemo} from "react";
import {cashProjection,inquiryDraft,visibleSales} from "./commerce.js";
import {overdueDispatches} from "./commerce-observations.js";
import {operationsReview} from "./operating-decisions.js";
import {registrationCapacity} from "./catalog-studio.js";

const won=value=>value.toLocaleString("ko-KR")+"원";
const count=items=>items.length;
const reportsOf=settings=>Array.isArray(settings?.scheduledResearchReports) ? settings.scheduledResearchReports.filter(Boolean) : [];
const pair=(label,value)=>({label,value});

export function operatingVisuals(name,data) {
  const {orders=[],products=[],suppliers=[],invoices=[],purchaseBatches=[],inquiries=[],returnCases=[],settings={}}=data;
  const active=products.filter(row=>row.active!==false);
  const chart=(title,rows,format=countLabel)=>({title,rows,format});
  const sales=()=>({title:"최근 7일 쿠팡 주문액",series:visibleSales(orders,returnCases,7)});
  const stages=()=>chart("작업 상태",[
    pair("발주 대기",count(orders.filter(row=>row.purchaseStatus==="발주대기" && !row.marketing))),
    pair("농장 회신 대기",count(purchaseBatches.filter(row=>Object.values(row.deliveries ?? {}).some(item=>item?.status==="도매처확인대기")))),
    pair("송장 대기",count(invoices.filter(row=>row.status==="송장대기"))),
    pair("송장 등록 대기",count(invoices.filter(row=>row.status==="등록대기"))),
  ]);
  if(name==="커머스 센터")return [sales(),stages()];
  if(name==="AI 상품 발굴 센터" || name==="AI 수익화 센터"){
    const {reviewed}=operationsReview({products,suppliers,orders,invoices,purchaseBatches,returnCases,settings});
    const ranked=reviewed.filter(row=>row.economics).sort((a,b)=>b.economics.contribution-a.economics.contribution).slice(0,5);
    const margin=chart("상품별 예상 건당 기여이익",ranked.map(row=>pair(row.product.name,row.economics.contribution)),won);
    if(name==="AI 상품 발굴 센터")return [margin,chart("상품 운영 판단",["소량 확대 검토","판매량 유지","근거 보충","중단 검토","품절 검토"].map(label=>pair(label,count(reviewed.filter(row=>row.action===label)))))];
    const cash=cashProjection(settings.cashScenario ?? {});
    return [margin,chart("운전자금 시나리오",cash ? [pair("인출 여유",cash.available),pair("남겨 둘 금액",cash.reserved),pair("부족액",cash.shortfall)] : [],won)];
  }
  if(name==="AI 등록 시기 연구소"){
    const reports=reportsOf(settings).filter(row=>row.discovery || row.market).slice(0,7).reverse();
    return [chart("조사일별 확보한 공개 출처",reports.map(row=>pair(row.date,count((row.discovery ?? row.market).sources ?? [])))),sales()];
  }
  if(name==="AI 농장 발주 센터")return [stages(),chart("농장별 발주 묶음",suppliers.filter(row=>row.active).slice(0,5).map(row=>pair(row.name,count(purchaseBatches.filter(batch=>batch.suppliers?.includes(row.name))))))];
  if(name==="AI 물류 관제 센터")return [chart("송장 상태",["송장대기","등록대기","등록완료"].map(label=>pair(label,count(invoices.filter(row=>row.status===label))))),chart("배송 확인 필요",[
    pair("확정 출고일 경과",overdueDispatches(orders,invoices,purchaseBatches).length),pair("배송 상태 재확인",count(orders.filter(row=>row.shippingCheckFailed))),
  ])];
  if(name==="AI 고객 응대 센터")return [chart("미답변 문의 분류",["배송","취소·반품","품질·오배송","일반 문의"].map(label=>pair(label,count(inquiries.filter(row=>row.status!=="답변완료" && inquiryDraft(row.content).category===label))))),
    chart("클레임 처리", [pair("검토 대기",count(returnCases.filter(row=>!row.processed))),pair("처리 완료",count(returnCases.filter(row=>row.processed)))])];
  if(name==="AI 판매 성장 연구소")return [sales(),chart("판매 가능 상품",[
    pair("공급처 연결",count(active.filter(row=>row.supplier && row.supplier!=="미연결"))),pair("공급처 확인",count(active.filter(row=>!row.supplier || row.supplier==="미연결"))),
  ])];
  if(name==="AI 감사·품질관리 센터")return [chart("검증 확인 항목",[
    pair("최근 서버 작업 보류",settings.serverAutomationSummary?.blockedCount ?? null),
    pair("주문 보류·취소",count(orders.filter(row=>row.hold || row.cancelHold))),
    pair("배송 상태 재확인",count(orders.filter(row=>row.shippingCheckFailed))),
  ])];
  const capacity=registrationCapacity(settings.channelListings);
  const listings=Object.values(settings.channelListings ?? {}).filter(row=>row?.channel==="naver");
  return [chart("스마트스토어 등록 기록",[
    pair("슬롯 사용",capacity.used),pair("등록 응답",count(listings.filter(row=>row.status==="registered"))),
    pair("결과 확인 필요",count(listings.filter(row=>["submitting","needs_review"].includes(row.status)))),
  ]),chart("공통 상품", [pair("활성 상품",active.length),pair("전체 상품",products.length)])];
}

const countLabel=value=>value.toLocaleString("ko-KR");

function SalesTrend({title,series}) {
  const [index,select]=React.useState(6);
  const day=series[index];
  const peak=Math.max(1,...series.map(row=>row.revenue));
  const points=series.map((row,i)=>[25+50*i,104-94*row.revenue/peak]);
  return <figure className="visualChart salesTrend">
    <figcaption>{title}</figcaption>
    <div aria-live="polite">{day.date} · {day.orderCount}건　<strong>{won(day.revenue)}</strong></div>
    <svg viewBox="0 0 350 114" aria-hidden="true">
      {[10,57,104].map(y=><path key={y} d={`M0 ${y}h350`} stroke="currentColor" opacity=".13" strokeDasharray="3 4"/>)}
      <polygon points={`25,104 ${points.join(" ")} 325,104`} fill="currentColor" opacity=".13"/>
      <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/>
      {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={index===i?5:3} fill="currentColor"/>)}
    </svg>
    <div className="trendDays">{series.map((row,i)=><button type="button" key={row.date} aria-pressed={index===i}
      aria-label={row.date+" 주문 "+row.orderCount+"건 "+won(row.revenue)} onClick={()=>select(i)}>{row.date}</button>)}</div>
  </figure>;
}

export default function DepartmentVisuals({name,data}) {
  const charts=useMemo(()=>operatingVisuals(name,data),[name,data]);
  const brief=reportsOf(data.settings).find(row=>row.brief?.analysis?.assessment);
  return <section className="departmentVisuals" aria-label="운영 데이터 시각화">
    {charts.map(({title,rows,format,series})=>{
      if(series)return <SalesTrend key={title} title={title} series={series}/>;
      const max=Math.max(1,...rows.map(row=>Number.isFinite(row.value)?Math.abs(row.value):0));
      return <figure className="visualChart" key={title}>
        <figcaption>{title}</figcaption>
        {rows.length ? <ul>{rows.map((row,index)=><li key={index}>
          <span>{row.label}</span><strong>{Number.isFinite(row.value)?format(row.value):"미수집"}</strong>
          <div className="visualTrack" aria-hidden="true">{Number.isFinite(row.value) && <i data-negative={row.value<0} style={{"--fill":Math.abs(row.value)/max*100+"%"}} />}</div>
        </li>)}</ul> : <p className="muted">연결되거나 저장된 자료가 아직 없어요.</p>}
      </figure>;
    })}
    {brief && (name==="커머스 센터" || name==="AI 감사·품질관리 센터") && <aside className="visualBrief"><strong>최근 AI 운영 브리핑</strong><small>{brief.date}</small><p>{brief.brief.analysis.assessment}</p></aside>}
  </section>;
}
