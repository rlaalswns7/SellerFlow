// A reference is never a fallback for a missing supplier price.
const clean = v => typeof v==="string" ? v.normalize("NFC").trim() : "";
export function skuBasis(p){
  return Object.fromEntries(["name","option","variety","grade","weight","origin"].map(k=>[k,clean(p[k])]));
}
// The quantity is the number of equal inner packs in one sellable unit.
export function packSpec(value){
  const m=/^(\d{1,6}(?:\.\d{1,3})?\s*(?:kg|g))(?:\s*[×x*]\s*([1-9]\d{0,3})\s*(?:팩|봉|포장)?)?$/i.exec(clean(value));
  if(!m)return null;
  const each=grams(m[1]),count=Number(m[2]??1);
  return each && Number.isSafeInteger(each*count)?{each,count,total:each*count}:null;
}
export function needsPack(p){
  return [p.option,p.weight].some(x=>/\d\s*(?:kg|g|킬로그램|그램)/i.test(clean(x)));
}
function packIssue(p,q){
  const option=packSpec(p.option);
  const weight=packSpec(p.weight);
  const multi=[p.option,p.weight].some(x=>/\d\s*(?:kg|g|그램)\s*(?:[×x*]|\d+\s*(?:팩|봉|포장))/i.test(clean(x)));
  // Keep historical single-unit quotes readable. Never infer a multipack.
  if(!Object.hasOwn(q,"supplierPack") && !multi)return "";
  const offer=packSpec(q.supplierPack);
  if(!offer)return "공급처 포장 구성 확인 필요 · 예시 500g × 4팩";
  if(!option || (clean(p.weight) && (!weight || weight.total!==option.total ||
    (/[×x*]/i.test(p.weight) && weight.count!==option.count))))
    return "상품 옵션과 중량의 포장 구성 확인 필요";
  if(offer.total!==option.total)return "공급처와 상품의 총중량 불일치";
  if(offer.count!==option.count)return "총중량은 같지만 포장 수량이 달라요";
  return "";
}
export function quoteIssue(p,q){
  if(!q)return "농장 견적 누락";
  const issue=packIssue(p,q);
  if(issue)return issue;
  // Old manual observations have no provenance or frozen SKU.
  if(!["supplierPack","source","basis","shippingIncluded","unit","grade","variety","weight","priceType"].some(k=>Object.hasOwn(q,k)))return "";
  if(q.source!=="supplier" || ["unit","grade","variety","weight","priceType"].some(k=>Object.hasOwn(q,k)))
    return "시세 또는 출처·규격 미확인 자료";
  const expected=skuBasis(p);
  if(!expected.name || !expected.option || Object.keys(expected).some(k=>q.basis?.[k]!==expected[k]))
    return "상품 규격 변경 · 농장 견적 재확인";
  if(typeof q.shippingIncluded!=="boolean" || (q.shippingIncluded && ![0,"0"].includes(q.shipping)))
    return "배송비 포함 여부와 별도 운임 불일치";
  return "";
}

export function grams(unit){
  const m=/^(\d{1,6})(?:\.(\d{1,3}))?\s*(kg|g)$/i.exec(clean(unit));
  if(!m)return null;
  const mg=Number(m[1])*1000+Number((m[2]||"").padEnd(3,"0"));
  const g=m[3].toLowerCase()==="kg"?mg:mg/1000;
  return Number.isSafeInteger(g)&&g>0?g:null;
}

// Manual observations only. A market reference never supplies order costs.
export function referencePreview(p,ref,day){
  const hold=reason=>({reason});
  if(!ref || ref.source!=="KAMIS" || (ref.kind!==undefined && ref.kind!=="wholesale"))
    return hold("중도매가격 출처 확인 필요");
  if(typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || ref.date!==day ||
     !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)
    return hold("당일 조사일 확인 필요");
  const basis=skuBasis(p);
  for(const [k,label] of Object.entries({name:"상품명",variety:"품종",grade:"등급",origin:"원산지"})){
    if(!basis[k] || basis[k]!==clean(ref[k]))return hold(label+" 누락 또는 불일치");
  }
  const pack=packSpec(basis.option),unit=grams(ref.unit);
  if(!pack || !unit || (basis.weight && grams(basis.weight)!==pack.total && clean(basis.weight)!==basis.option))
    return hold("상품 중량과 시세 단위 확인 필요 · g 또는 kg");
  if(![ref.price,ref.price*pack.total].every(n=>Number.isSafeInteger(n)&&n>0))
    return hold("조사 가격 확인 필요");
  const reference=Math.round(ref.price*pack.total/unit);
  if(!reference)return hold("환산 금액 확인 필요");
  return {reference,bundle:pack.count>1};
}
export function referenceComparison(p,q,ref){
  if(q?.source!=="supplier" || quoteIssue(p,q))return null;
  const {reference,bundle}=referencePreview(p,ref,q.date);
  if(!reference)return null;
  const cost=typeof q.cost==="string" && /^\d+$/.test(q.cost)?Number(q.cost):q.cost;
  if(!Number.isSafeInteger(cost)||cost<=0)return null;
  return {reference,difference:q.shippingIncluded||bundle?null:cost-reference};
}
