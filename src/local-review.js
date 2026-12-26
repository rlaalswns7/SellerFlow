import {searchReview,clickReview,seasonComparison} from "./search-evidence.js";
import {catalogEvidence} from "./pilot.js";
import {packageIssues} from "./package-check.js";
import {coldProfile} from "./cold-chain.js";

// Review only. Relative interest never becomes an order or unit estimate.
export function interestReview(p,observation,demand,now=new Date()){
 const search=searchReview(observation,p,now).trend;
 const clicks=clickReview(observation?.shoppingClicks,p,now).trend;
 const season=search?seasonComparison(observation):null;
 const current=demand?.current,previous=demand?.previous;
 const baseline=[current,previous].every(n=>Number.isSafeInteger(n)&&n>0)&&Number.isSafeInteger(current+previous)
   ?Math.round((current+previous)/2):null;
 const result={baseline,season:season?.label,search:search?.demand,clicks:clicks?.demand};
 const report=reason=>({...result,reason});
 if(!search||!clicks)return report("통합검색과 쇼핑 클릭 자료를 모두 확인하세요.");
 if(observation.currentEnd!==observation.shoppingClicks.currentEnd)return report("두 지표의 마감일을 맞춰 주세요.");
 if(demand?.claims)return report("최근 클레임을 먼저 확인하세요.");
 if(Math.sign(search.demand)!==Math.sign(clicks.demand))return report("검색과 클릭 방향이 달라요. 판매량과 경쟁가를 확인하세요.");
 if(!baseline)return report("두 주의 주문 근거가 부족해요. 관심 지표만으로 판매량을 추정하지 않아요.");
 if(search.demand<=0||current<=previous)return report("검색·클릭·주문이 함께 늘지 않았어요.");
 if(!season||!season.rows.every(r=>r.direction==="상승"))return report("최근 세 지표는 상승했지만 지난 두 해의 다음 주 상승은 확인되지 않았어요.");
 return report("최근 세 지표와 과거 두 해가 함께 상승했어요. 출하 시기와 공급 여력을 검토하세요.");
}
export function localCopy(p,settings){
 const source=catalogEvidence(p,settings);
 if(!source||coldProfile(p,settings).mode==="확인 필요")return "";
 const {facts,name}=source;
 if(!facts.storage||!facts.shipping||p.origin&&p.origin.trim()!==facts.origin)return "";
 const raw=settings.catalogFacts["product-"+p.id];
 if(Object.keys(facts).some(k=>raw[k].trim()!==facts[k]))return "";
 const text=[name,"원산지 · "+facts.origin,"구성 · "+facts.weight,"보관 · "+facts.storage,"배송 · "+facts.shipping].join("\n");
 return packageIssues(p,{...facts,description:text}).length?"":text;
}
