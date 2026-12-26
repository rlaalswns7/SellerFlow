import {marketComparison} from "./commerce-observations.js";
import {skuBasis} from "./quote-basis.js";

const korea=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const day=86400000;
function time(s){
  if(typeof s!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
  const t=Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===s ? t : NaN;
}
const stamp=t=>new Date(t).toISOString().slice(0,10);
export function periods(endDate){
  const end=time(endDate);
  if(!Number.isFinite(end))return null;
  return {previousStart:stamp(end-13*day),previousEnd:stamp(end-7*day),currentStart:stamp(end-6*day),currentEnd:endDate};
}

const importedSource="네이버 데이터랩 · 단일 일별 응답";
const compact=s=>s.normalize("NFKC").toLowerCase().replace(/\s+/gu,"");
export function keywordIssue(words,p){
  if(!Array.isArray(words)||!words.length||words.length>20||
    words.some(w=>typeof w!=="string"||!w.trim()||w.length>100))return "검색어 목록이 없거나 형식이 맞지 않아요";
  const basis=skuBasis(p);
  const name=compact(basis.name).replace(/\d+(?:[.]\d+)?(?:kg|g|킬로그램|그램)$/u,"");
  const variety=compact(basis.variety);
  const expected=variety&&!name.startsWith(variety)?variety+name:name;
  if(!name||words.some(w=>compact(w)!==expected))
    return "상품명·품종과 다른 검색어가 있어요. 한 품종의 자료만 비교하세요";
  return null;
}

// Confirm two weeks as a pair; an edit to either week invalidates the pair.
export function searchBasis(o,p){
  const values=[skuBasis(p),o.source,o.date,o.previous,o.current,periods(o.currentEnd)];
  if(o.searchWords!==undefined)values.push(o.searchWords);
  if(o.pastWeeks!=null)values.push(o.pastWeeks);
  return JSON.stringify(values);
}
const clickSource="네이버 쇼핑인사이트 · 키워드별 클릭";
export function searchReview(o,p,now=new Date()){
  if(o?.source===clickSource || o?.metric==="shoppingClick")
    return {reason:"쇼핑 클릭은 통합검색과 따로 확인하세요",trend:null};
  return reviewWeeks(o,p,now);
}
export function clickReview(o,p,now=new Date()){
  if(o?.source!==clickSource || o.metric!=="shoppingClick" ||
    !Array.isArray(o.searchWords)||o.searchWords.length!==1||
    ![o.previous,o.current].every(v=>Number.isFinite(v)&&v>=0&&v<=700))
    return {reason:"쇼핑 클릭 자료 재확인 필요",trend:null};
  return reviewWeeks(o,p,now);
}
function reviewWeeks(o,p,now){
  const hold=reason=>({reason,trend:null});
  if(typeof o?.source!=="string" || !o.source.trim())return hold("출처 확인 필요");
  if(o.source.trim()===importedSource || o.searchWords!==undefined){
    const issue=keywordIssue(o.searchWords,p);
    if(issue)return hold(issue);
  }
  const today=time(korea.format(now)), checked=time(o.date), end=time(o.currentEnd);
  if(!Number.isFinite(checked) || checked>today || checked<today-7*day)return hold("최근 7일 이내 확인한 자료 필요");
  if(!Number.isFinite(end) || end>=today || end>checked || end<today-7*day)
    return hold("최근 7일 내 마감된 비교 기간 필요");
  const windows=periods(o.currentEnd);
  if(Object.keys(windows).some(k=>o[k]!==windows[k]) || o.confirmation!==searchBasis(o,p))
    return hold("같은 조회 결과의 연속된 두 주인지 확인 필요");
  const trend=marketComparison(o,p.price);
  if(!Number.isFinite(trend.demand))return hold("직전 지표는 0보다 커야 하며 두 값이 모두 필요해요");
  return {reason:null,trend,windows};
}

// Use just one response and one keyword group to keep both windows on the same scale.
export function importDailySearch(data,p,now=new Date()){
  return importWeeks(data,p,now,false);
}
export function importDailyClicks(data,p,now=new Date()){
  return importWeeks(data,p,now,true);
}
function importWeeks(data,p,now,click){
  const group=data?.results?.[0];
  if(!group || typeof group!=="object" || Object.hasOwn(group,click?"keywords":"keyword"))return null;
  const words=click?group.keyword:group.keywords;
  if(keywordIssue(words,p) || (click && words.length!==1))return null;
  const rows=group.data;
  if(data?.timeUnit!=="date" || !Array.isArray(data.results) || data.results.length!==1 ||
    !Array.isArray(rows) || rows.length<14 || rows.length>1100 ||
    time(data.endDate)-time(data.startDate)!==(rows.length-1)*day) return null;
  let previous=0,current=0;
  for(let i=0;i<rows.length;i++){
    const {period,ratio}=rows[i]??{};
    if(click && (typeof ratio!=="number" || Object.hasOwn(rows[i]??{},"group")))return null;
    if(time(period)!==time(data.startDate)+i*day ||
      !(typeof ratio==="number" || typeof ratio==="string" && /^\d+(\.\d+)?$/.test(ratio)) ||
      !Number.isFinite(Number(ratio)) || Number(ratio)<0 || Number(ratio)>100)return null;
    if(i>=rows.length-7)current+=Number(ratio);
    else if(i>=rows.length-14)previous+=Number(ratio);
  }
  const record={source:click?clickSource:importedSource,searchWords:words,date:korea.format(now),
    previous,current,...periods(data.endDate)};
  if(click)record.metric="shoppingClick";
  else record.pastWeeks=pastWeeks(rows,data.endDate);
  // The operator must still verify that the keyword group matches this SKU.
  const trial={...record,confirmation:searchBasis(record,p)};
  const check=(click?clickReview:searchReview)(trial,p,now);
  return Number.isFinite(check.trend?.demand) ? record : null;
}

// Calendar-aligned, within a single validated response. No extrapolated rows.
function pastWeeks(rows,endDate){
  const byDate=new Map(rows.map(r=>[r.period,Number(r.ratio)]));
  const history=[];
  for(const offset of [1,2]){
    const end=String(Number(endDate.slice(0,4))-offset)+endDate.slice(4);
    const t=time(end);
    if(!Number.isFinite(t))return null;
    const week=start=>{
      let total=0;
      for(let i=0;i<7;i++)total+=byDate.get(stamp(start+i*day));
      return total;
    };
    const same=week(t-6*day),next=week(t+day);
    if(!Number.isFinite(same+next))return null;
    history.push({end,same,next});
  }
  return history;
}

export function seasonComparison(record){
  const history=record?.pastWeeks;
  if(!Array.isArray(history)||history.length!==2||!Number.isFinite(time(record.currentEnd)))return null;
  const rows=[];
  for(const [i,row] of history.entries()){
    const t=time(row?.end);
    const expected=String(Number(record.currentEnd.slice(0,4))-i-1)+record.currentEnd.slice(4);
    if(!Number.isFinite(t)||row.end!==expected||
      ![row.same,row.next].every(n=>Number.isFinite(n)&&n>=0&&n<=700))return null;
    const delta=row.next-row.same;
    rows.push({...row,start:stamp(t-6*day),nextEnd:stamp(t+7*day),
      direction:row.same===0?"기준 부족":Math.abs(delta)<1e-8?"보합":delta>0?"상승":"하락"});
  }
  const [a,b]=rows.map(r=>r.direction);
  const label=[a,b].includes("기준 부족")?"비교 보류":a===b?"두 해 모두 "+a:"두 해 흐름 다름";
  return {rows,label};
}
