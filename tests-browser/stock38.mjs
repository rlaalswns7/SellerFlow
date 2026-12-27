import {checkPet} from "./pet-check.mjs";
import {chromium} from 'playwright-core';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4179'],{stdio:'ignore'});
let browser;
try{
 const deadline=Date.now()+30000;while(true){try{const r=await fetch('http://127.0.0.1:4179');if(r.ok)break;}catch{}if(Date.now()>deadline)throw Error('Vite startup timeout');await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1180,height:820},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(30000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const state={version:7,orders:[{id:'CP-1-2-3',source:'coupang',coupangOrderId:'1',shipmentBoxId:'2',coupangVendorItemId:'3',product:'토마토 2kg',option:'2kg',qty:1,saleAmount:21900,supplier:'A농장',customer:'서버 데모고객',phone:'01000000000',address:'서울 테스트로 123',createdAt:new Date().toISOString(),date:'11/14',purchaseStatus:'발주완료',purchaseBatchId:'AUTO-1',invoiceStatus:'등록완료',channelStatus:'DEPARTURE'}],products:[{id:1,name:'토마토 2kg',option:'2kg',supplier:'A농장',cost:9000,shippingCost:3000,price:21900,active:true}],suppliers:[{id:1,name:'A농장',active:true}],invoices:[{id:'CP-1-2-3',supplier:'A농장',product:'토마토 2kg',carrier:'CJ대한통운',invoice:'123456789012',status:'등록완료',source:'도매처'}],purchaseBatches:[],purchaseDispatches:[],inquiries:[],returnCases:[],settings:{systemMode:'실운영',theme:'dark',serverAutomationEnabled:false,serverDailyCostLimit:0}};
 state.settings.coupangInventory={checkedAt:"2026-12-20T00:00:00Z",unlinked:0,invalid:0,rows:[{id:"3",status:"잔여 없음",amountInStock:0},{id:"4",status:"조회 실패"}]};
 let revision=1,cloud=state,runCalls=0,putCalls=0,runningJob=false;
 await page.route('**/*',async route=>{
  const target=new URL(route.request().url());
  if(target.origin!=='http://127.0.0.1:4179'){errors.push('외부 요청 차단 '+target.hostname);return route.abort();}
  if(!target.pathname.startsWith('/api/'))return route.continue();
  const url=target;let data={},status=200;
  if(url.pathname==='/api/automation'){
   const action=url.searchParams.get('action');
   if(action==='market-read-config')data={ok:true,channels:{temu:'configured',auction:'disabled'}};
   else if(action==='market-product')data={ok:true,product:{...route.request().postDataJSON(),name:'가상 토마토'}};
   else if(action==='health')data={ok:true,runtimeEnabled:true,liveEnabled:false,naverConfigured:true};
   else if(action==='workspace-ai')data={ok:true,analysis:{assessment:'주문 보류부터 확인',risks:[],nextChecks:[]},review:{assessment:'검토 완료',risks:[],nextChecks:[]}};
   else if(action==='fulfillment-rehearsal')data={ok:true,mode:'sandbox',stages:[{label:'재고 부족 시 발주 차단',passed:true}]};
   else if(action==='naver-customer-inquiries')data={ok:true,questions:[{id:'7001',title:'환불 요청',question:'환불 절차 문의',category:'환불'}]};
   else if(action==='naver-questions')data={ok:true,questions:[{id:'9000000001',createdAt:'2026-12-13T01:00:00Z',product:'토마토 2kg',question:'배송 언제 도착하나요?'}]};
   else if(action==='naver-order-changes')data={ok:true,changes:[{id:'9000000002',type:'PAYED'}]};
   else if(action==='state'&&route.request().method()==='GET')data={ok:true,exists:true,state:cloud,revision};
   else if(action==='state'){
    const body=route.request().postDataJSON();if(body.revision!==revision){status=409;data={ok:false,code:'REVISION_CONFLICT',message:'버전 충돌'};}else{cloud=body.data;revision++;putCalls++;data={ok:true,revision};}
   }else if(action==='status')data={ok:true,jobs:[...(runningJob?[{id:"mock-running",kind:"purchase",status:"running",updated_at:new Date().toISOString()}]:[]),{id:"mock-purchase",kind:"purchase",status:"succeeded",targetId:"CP-PORTAL",result:{receiptId:"portal:mock"},updated_at:new Date().toISOString()},{id:"mock-invoice",kind:"invoice",status:"needs_review",targetId:"CP-CHECK",result:{message:"쿠팡 재확인 필요"},updated_at:new Date().toISOString()}],revision,exists:true,enabled:true,liveEnabled:true,lastSyncAt:new Date().toISOString(),summary:{blockedCount:1,blocked:[{id:'CP-test',issues:['자동발주 최소 이익 미달']}]}};
   else if(action==='inspect-saved'&&route.request().method()==='GET')data={ok:true,scope:'stored',revision,dryRun:true,planned:[],blocked:[]};
   else if(action==='run'){runCalls++;data={ok:true,dryRun:true,planned:[],blocked:[]};}
   else data={ok:true};
  }else data={ok:true,exists:false};
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto('http://127.0.0.1:4179');
 const go = name=>page.locator('aside').getByRole('button',{name,exact:true}).tap();
 const dashboard = async()=>{await go('AI 판매 성장 연구소');await page.getByRole('button',{name:'성과 대시보드',exact:true}).tap();};
 const workbench = async(department,label)=>{await go(department);await page.locator('.departmentTools summary').getByText(label,{exact:true}).tap();};

 await page.getByRole('heading',{name:'예외·승인 큐',exact:true}).waitFor();
 await workbench('AI 농장 발주 센터','주문 원장');
 await page.locator('summary').filter({hasText:'쿠팡 옵션 재고'}).tap();
 await page.getByText('옵션 3 · 잔여 없음 · 잔여 0',{exact:true}).waitFor();
 await page.getByText('옵션 4 · 조회 실패 · 잔여 미확인',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS zero vs unavailable');
}finally{if(browser)await browser.close();server.kill('SIGTERM');}
