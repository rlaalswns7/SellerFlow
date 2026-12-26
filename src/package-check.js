// Compare one net mass, or an explicit mass × pack count. Never infer
// piece counts from size, or a total for a range or an assortment.
function mass(value){
  const text=String(value??"").normalize("NFKC").toLowerCase()
    .replace(/(\d),(?=\d{3}(?!\d))/g,"$1").replace(/킬로그램|키로그램/g,"kg").replace(/그램/g,"g");
  const hits=[...text.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g)(?![a-wyz])/g)];
  if(!hits.length)return null;
  const totals=hits.map(hit=>{
    const before=text.slice(0,hit.index);
    const after=text.slice(hit.index+hit[0].length);
    if(/\d\s*[.,~～–\-+×*x]\s*$/.test(before) ||
       /^\s*[~～–\-+]\s*\d/.test(after) || /\.\d{4}/.test(hit[1]))return NaN;
    const count=/^\s*[x×*]\s*(\d+)(?![\d.,])/.exec(after);
    if((!count && /^\s*[x×*]/.test(after)) || (count && /^\s*(?:[x×*]|kg|g)/.test(after.slice(count[0].length))))return NaN;
    const mg=Math.round(Number(hit[1])*1000)*(hit[2]==="kg"?1000:1)*Number(count?.[1]??1);
    return Number.isSafeInteger(mg) && mg>0?mg:NaN;
  });
  return totals.every(x=>x===totals[0])?totals[0]:NaN;
}

export function packageIssues(product,facts={},notice){
  const food=notice?.food;
  const agricultural=notice?.productInfoProvidedNoticeType==="FOOD" || food!==undefined;
  const issues=[];
  if(agricultural){
    if(notice.productInfoProvidedNoticeType!=="FOOD" || !food || typeof food!=="object" || Array.isArray(food))
      issues.push("농수축산물 고시 유형 확인");
    for(const [key,label,max] of [["foodItem","품목",200],["weight","중량",50],["amount","수량",200],["size","크기",200],["producer","생산자",200]]){
      const v=food?.[key];
      if(typeof v!=="string" || !v.trim() || Array.from(v).length>max)issues.push("고시 "+label+" 확인");
    }
  }
  const fields=[product?.option,facts.weight,product?.name,product?.weight,facts.description,food?.weight,food?.foodItem];
  const values=fields.map(mass);
  const counts=fields.flatMap(v=>Array.from(String(v??"").normalize("NFKC").matchAll(/\d\s*(?:kg|g|킬로그램|그램)\s*[x×*]\s*(\d+)/gi),m=>Number(m[1])));
  const amount=/^(\d+)\s*(?:팩|봉|박스|포장)$/.exec(String(food?.amount??"").trim());
  if(counts.length && amount)counts.push(Number(amount[1]));
  if(new Set(counts).size>1)issues.push("묶음 포장 수량 불일치");
  if(values.some(Number.isNaN))issues.push("중량 범위·묶음 구성 검토 필요");
  else if(new Set(values.filter(v=>v!==null)).size>1)issues.push("상품·옵션·소개·고시 중량 불일치");
  if(agricultural && (!values[1] || !values[5]))issues.push("상세정보와 고시에 비교 가능한 중량 필요");
  return issues;
}
