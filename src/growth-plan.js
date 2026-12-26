import {marginPolicy,orderEconomics} from "./commerce.js";

import {operationsReview} from "./operating-decisions.js";

// Compare equal rolling windows. Never count an ambiguous order twice.
export function growthPlan({products=[],orders=[],returnCases=[],settings={},suppliers=[],purchaseBatches=[],invoices=[]},now=new Date()){
  const {reviewed}=operationsReview({products,orders,returnCases,settings,suppliers,purchaseBatches,invoices},now);
  return reviewed.map(review=>{
    const {current,previous,claims}=review.demand;
    const {product:p,economics,minimum,action,capacity,actual}=review;
    const policy=marginPolicy(p,settings);
    const ad=review.ad;
    const stress=economics && orderEconomics({price:Math.floor(p.price*95/100),quantity:1,cost:Math.ceil(p.cost*110/100),
      shipping:p.shippingCost??0,feeRate:p.feeRate,riskReserve:policy.reserve});
    const settledAge=actual?(now-Date.parse(actual.end+"T00:00:00+09:00"))/86400000:Infinity;
    const net=settledAge>=0 && settledAge<30?actual.net:null;
    let rank=6,step="기준 자료 확보 전 확대 보류";
    if(action==="품절 검토" || action==="중단 검토" || net<0){rank=0;step="판매 확대 보류 · 재고와 손익 확인";}
    else if(claims>=2){rank=1;step="클레임 반복 · 포장과 상품 규격 대조";}
    else if(ad?.result<0){rank=2;step="광고 기여이익 적자 · 집행 기간과 키워드 검토";}
    else if(ad && !ad.meetsFloor){rank=2;step="광고 후 최소 이익 미달 · 확대 보류";}
    else if(capacity?.surgeShortfall>0){rank=3;step="주문 2배 시 공급 부족 · 재고와 자금 확인";}
    else if(stress && stress.contribution<minimum){rank=4;step="가격 충격에 취약 · 할인 전 원가 재확인";}
    else if(previous>=5 && current<previous*.7){rank=5;step="판매량 감소 · 대표 이미지 한 가지만 교체 실험";}
    else if(action==="소량 확대 검토" && current>=5 && !claims && stress && net>0 && ad?.meetsFloor){
      rank=5;step="소량 확대 실험 · 7일 뒤 기여이익과 반품 비교";
    }
    const quotes=review.quotes;
    const primary=quotes.filter(q=>q.supplier.name===p.supplier);
    const alternate=primary.length===1 && quotes.find(q=>q.supplier.name!==p.supplier &&
      quotes.filter(other=>other.supplier.id===q.supplier.id).length===1 &&
      q.days<=primary[0].days && q.stock>=Math.max(1,Math.ceil(current/7)) &&
      q.contribution>=minimum && q.contribution>primary[0].contribution);
    const backup=alternate?{supplier:alternate.supplier.name,gain:alternate.contribution-primary[0].contribution}:null;
    return {id:p.id,backup,name:p.name,option:p.option,rank,step,current,previous,claims,net,adMeetsFloor:ad?.meetsFloor??null,adNet:ad?.result??null,
      contribution:economics?.contribution??null,stress:stress?.contribution??null};
  }).sort((a,b)=>a.rank-b.rank || b.current-a.current);
}
