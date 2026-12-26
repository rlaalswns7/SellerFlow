import {wingInteger} from './wing.js';

// A marketplace quantity is not a supplier commitment. Never modify stock or approvals.
export async function inventorySnapshot(products,wing,now,orders=[],previous=null){
  const counts=new Map(), rows=[];
  let unlinked=0, invalid=0;
  for(const p of products){
    if([p.market,p.channel,p.source].some(v=>v && !['쿠팡','coupang'].includes(v)))continue;
    if(p.vendorItemId==null||p.vendorItemId===''){unlinked++;continue;}
    try{
      const id=wingInteger(p.vendorItemId);
      counts.set(id,(counts.get(id)||0)+1);
    }catch{invalid++;}
  }
  for(const box of orders)for(const item of box.orderItems){
    const id=wingInteger(item.vendorItemId);
    if(!counts.has(id))counts.set(id,1);
  }
  const ids=[...counts.keys()].sort();
  const start=Math.max(0,ids.indexOf(previous?.cursor));
  let requests=0,failed=false,cursor=null;
  const deadline=Date.now()+8000;
  for(const id of [...ids.slice(start),...ids.slice(0,start)]){
    const count=counts.get(id);
    if(count!==1){rows.push({id,status:'중복 연결'});continue;}
    if(failed||requests>=5||Date.now()>=deadline){cursor??=id;rows.push({id,status:failed?'오류 후 보류':'조회 한도'});continue;}
    requests++;
    try{
      const {amountInStock,onSale}=await wing.readInventory(id);
      rows.push({id,amountInStock,onSale,checkedAt:now().toISOString(),
        status:!onSale?'판매 중지':amountInStock===0?'잔여 없음':'판매 중'});
    }catch{
      rows.push({id,status:'조회 실패'});
      // Do not hammer the provider when it is unavailable.
      failed=true;
    }
  }
  return {cursor,rows,unlinked,invalid,checkedAt:now().toISOString()};
}
