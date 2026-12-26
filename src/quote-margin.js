import {orderEconomics} from "./commerce.js";

// Read-only simulation for one unit. Reuse the same KRW rounding as the planner.
export function quoteMargin({price,cost,shipping,shippingIncluded,feeRate,reserve,minimum}) {
  if (![price,cost,shipping,reserve,minimum].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      !price || !cost || !minimum || !Number.isFinite(feeRate) || feeRate<0 || feeRate>=100 ||
      typeof shippingIncluded!=="boolean" || (shippingIncluded && shipping!==0)) return null;
  const at=value=>orderEconomics({price:value,quantity:1,cost,shipping,feeRate,riskReserve:reserve});
  const current=at(price);
  if (!current || !Number.isSafeInteger(current.purchaseCost+reserve)) return null;
  const result={price,cost,shipping,shippingIncluded,reserve,feeRate,
    fee:price-current.purchaseCost-reserve-current.contribution,
    percent:current.contribution/price*100,minimum,floor:null,discount:null};
  if(current.contribution<minimum)return result;
  let low=1,high=price;
  while(low<high){
    const mid=low+Math.floor((high-low)/2);
    if(at(mid)?.contribution>=minimum)high=mid;
    else low=mid+1;
  }
  return {...result,floor:low,discount:price-low};
}
