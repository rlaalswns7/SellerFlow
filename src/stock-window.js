const kst=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const clock=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Seoul",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const valid=t=>typeof t==="string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
export const timed=q=>!!q && ["confirmedAt","validUntil","cutoff"].some(k=>Object.hasOwn(q,k));

export function windowError(q,now){
  if(!timed(q))return "";
  if(q.date!==kst.format(now))return "당일 재고 재확인 필요";
  if(![q.confirmedAt,q.validUntil,q.cutoff].every(valid) || q.confirmedAt>=q.validUntil)
    return "재고 확인·만료·마감 시각 오류";
  if(q.confirmedAt>clock.format(now))return "재고 확인 시각이 미래입니다";
  return "";
}
export function windowIssue(q,now){
  if(!timed(q))return "";
  const error=windowError(q,now);
  if(error)return error;
  const time=clock.format(now);
  if(time>=q.cutoff)return "공급처 주문 마감";
  if(time>=q.validUntil)return "재고 확인 유효시간 만료";
  return "";
}

// Only a newer, same-day allocation ceiling may reduce the existing total.
// Never interpret channel remaining stock as the daily supplier allocation.
export function reduceStock(q,row,now){
  if(!timed(q) || windowError(q,now) || q.source!=="supplier" ||
    !row || row.kind!=="dailyAllocation" || row.date!==q.date ||
    row.productKey!==q.productKey || !/^product-.+/.test(q.productKey) ||
    row.supplierId!==String(q.supplierId) || !valid(row.at) ||
    row.at<=(q.reducedAt??q.confirmedAt) || row.at>clock.format(now) ||
    !Number.isSafeInteger(row.total) || row.total<0 ||
    !/^\d+$/.test(String(q.stock)) || row.total>Number(q.stock))
    throw new Error("당일 배정량·상품·공급처·시각 확인 필요");
  return {...q,stock:row.total,reducedAt:row.at};
}
