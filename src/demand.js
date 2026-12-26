// Rolling 7-day windows. Conflicting versions of an order contribute no units.
export function demandWindows(products,orders=[],returnCases=[],now=new Date()){
  const rows=new Map(), byId=new Map(), byTitle=new Map(), unique=new Map();
  const index=(map,key,row)=>map.set(key,map.has(key)?null:row);
  const title=(name,option)=>JSON.stringify([name,option||""]);
  for(const p of products){
    const row={current:0,previous:0,claims:0};
    rows.set(p,row);
    if(p.active===false)continue;
    if(p.vendorItemId)index(byId,String(p.vendorItemId),row);
    else index(byTitle,title(p.name,p.option),row);
  }
  const claims=new Set(returnCases.filter(c=>!c.processed || /반품|환불|취소|교환/.test(c.status||""))
    .flatMap(c=>[c.orderId,...(c.linkedOrderIds||[])]).filter(Boolean).map(id=>String(id).trim()));
  for(const o of orders){
    if(o.source!=="coupang" || !o.id)continue;
    const id=String(o.id).trim();
    if(!id)continue;
    const vendor=String(o.coupangVendorItemId);
    const row=byId.has(vendor)?byId.get(vendor):byTitle.get(title(o.product,o.option));
    const age=(now-Date.parse(o.createdAt))/86400000;
    const qty=typeof o.qty==="number"||typeof o.qty==="string"?Number(o.qty):NaN;
    const blocked=o.marketing || o.cancelHold || o.hold ||
      /취소|환불|반품|CANCEL|RETURN|REFUND/i.test([o.purchaseStatus,o.channelStatus].join(" "));
    const window=age<7?"current":"previous";
    const prev=unique.get(id);
    if(!row || !(age>=0 && age<14) || o.marketing || (unique.has(id) && prev?.row!==row)){
      unique.set(id,null);
    }else if(claims.has(id)){
      unique.set(id,{row,window:"claims",qty:1});
    }else if(blocked || !Number.isSafeInteger(qty) || qty<1 ||
      (prev && (prev.window!==window || prev.qty!==qty || prev.vendor!==vendor))){
      unique.set(id,null);
    }else unique.set(id,{row,window,qty,vendor});
  }
  for(const entry of unique.values())if(entry)entry.row[entry.window]+=entry.qty;
  return rows;
}
