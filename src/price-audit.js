import {grams} from "./quote-basis.js";
import {orderEconomics} from "./commerce.js";

function won(s){
  if(!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)원?$/.test(s))return null;
  const n=Number(s.replace(/[,원]/g,""));
  return Number.isSafeInteger(n)?n:null;
}

// One sale pack and one supply pack. Never infer a missing price or unit.
export function auditPack(line){
  const cells=line.trim().split(/\s+/);
  if(![4,5,8].includes(cells.length))return {issue:"열 개수 확인"};
  const [saleUnit,priceText,costUnit,costText,claimText="-",rateText,shipText,reserveText]=cells;
  const weight=grams(saleUnit);
  if(!weight||!grams(costUnit))return {issue:"중량 단위 확인 · g 또는 kg"};
  if(weight!==grams(costUnit))return {issue:"판매·공급 중량 불일치"};
  const price=won(priceText),cost=won(costText),claim=claimText==="-"?null:won(claimText);
  if(!price||!cost||(claimText!=="-"&&claim===null))return {issue:"원 단위 금액 확인"};
  const spread=price-cost;
  const base={weight,spread};
  if(claim!==null&&claim>spread)return {...base,issue:"주장 이익이 판매가와 공급가 차액 초과"};
  if(cells.length!==8)return {...base,issue:spread<=0?"비용 차감 전부터 이익 없음":"비용 자료 부족"};
  const shipping=won(shipText),riskReserve=won(reserveText);
  if(shipping===null||riskReserve===null||!/^\d{1,2}(?:\.\d{1,4})?%?$/.test(rateText))
    return {...base,issue:"수수료율·배송비·기타 비용 확인"};
  const result=orderEconomics({price,cost,quantity:1,feeRate:Number(rateText.replace("%","")),shipping,riskReserve});
  if(!result)return {...base,issue:"계산 범위 초과"};
  const profit=result.contribution;
  const issue=claim!==null&&claim!==profit?"주장 이익과 계산값 불일치":profit<=0?"기여이익 0원 이하":"입력 비용 기준 계산";
  return {...base,profit,percent:profit/price*100,issue};
}
