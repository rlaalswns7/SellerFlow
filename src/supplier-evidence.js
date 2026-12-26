import {skuBasis} from "./quote-basis.js";
const valid=d=>typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
const label=s=>typeof s==="string" && !!s.trim();
export function evidenceFor(...args){return inspectEvidence(...args).label;}
export function inspectEvidence(rows,p,supplier,today){
  const key="product-"+p.id;
  const matches=rows.filter(r=>r?.productKey===key && r.supplierId===String(supplier.id));
  if(matches.length!==1)return {label:matches.length?"중복 자료 · 재확인":"공급 근거 미등록",ok:false};
  const r=matches[0];
  if(!valid(today)||r.date!==today)return {label:"당일 자료 재확인",ok:false};
  if(r.supplierName!==supplier.name || Object.entries(skuBasis(p)).some(([k,v])=>r.basis?.[k]!==v))
    return {label:"공급처 또는 상품 규격 불일치",ok:false};
  const items=[];
  for(const [k,title] of Object.entries({parcel:"택배 출고",inspection:"산지 검수",notice:"지연 통보",claims:"보상 조건"}))
    if(r[k]!==true)items.push(title+(r[k]===false?" 미충족":" 미확인"));
  const g=r.gap;
  let gapOk=g==null;
  let status="GAP 자료 없음";
  if(g){
    status="GAP 근거 재확인";
    if(label(g.number)&&label(g.producer)&&label(r.producer)&&g.producer===r.producer &&
       label(r.item)&&g.item===r.item && g.scopeChecked===true &&
       valid(g.start)&&valid(g.end)&&g.start<=g.end){
      gapOk=today>=g.start&&today<=g.end;
      status=today<g.start?"GAP 기간 전":today>g.end?"GAP 기간 만료":"GAP 입력 자료 일치";
    }
  }
  return {ok:gapOk&&!items.length,label:[status,...(items.length?items:["운영 4항목 확인으로 입력됨"])].join(" · ")};
}
