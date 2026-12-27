import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import login from '../api/auth-login.js'
import logout from '../api/auth-logout.js'
import health from '../api/coupang-health.js'
const base='http://127.0.0.1:4191'
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4191','--strictPort'],{stdio:'ignore'})
const fixture='mock-admin-r41'
Object.assign(process.env,{SELLERFLOW_ADMIN_PASSWORD:fixture,SELLERFLOW_SESSION_SECRET:'offline-test',SELLERFLOW_COUPANG_READ_APPROVED:'false',COUPANG_VENDOR_ID:'',COUPANG_ACCESS_KEY:'',COUPANG_SECRET_KEY:''})
let browser
try{
 for(let k=0;k<100;k++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 const page=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820},serviceWorkers:'block'})
 page.setDefaultTimeout(15000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==base||url.pathname==='/api/coupang-orders'){errors.push(url.pathname);return r.abort()}
   if(!url.pathname.startsWith('/api/'))return r.continue()
   const handler=new Map([['/api/auth-login',login],['/api/auth-logout',logout],['/api/coupang-health',health]]).get(url.pathname)
   if(!handler)return r.fulfill({status:503,json:{ok:false}})
   const headers={}
   let status=200,json
   await handler({headers:{...await req.allHeaders(),host:'localhost:4191'},method:req.method(),body:req.postDataJSON()},{setHeader(k,v){headers[k]=v},status(n){status=n;return this},json(data){json=data}})
   return r.fulfill({status,headers,json})
 })
 await page.goto(base)
 const btn=name=>page.getByRole('button',{name,exact:true})
 await btn('연결·권한 설정').tap()
 await page.getByText('쿠팡 Open API',{exact:true}).tap()
 await btn('쿠팡 API 설정 확인').tap()
 const input=page.getByLabel('SellerFlow 관리자 비밀번호')
 for(const pass of ['wrong',fixture]){
   await input.fill(pass)
   await btn('인증하고 설정 확인').tap()
   if(pass!==fixture)await page.getByText('관리자 비밀번호를 다시 확인하세요.').waitFor()
 }
 await page.getByText(/미설정 · COUPANG_VENDOR_ID/).waitFor()
 const audit=page.getByRole("region",{name:"판매 준비 점검"})
 await audit.waitFor()
 assert.equal(await audit.locator("dt").count(),8)
 assert.ok(!(await audit.innerText()).includes(fixture))
 assert.ok(await btn('읽기 전용 조회').isDisabled())
 assert.ok(!await page.evaluate(s=>JSON.stringify([localStorage,sessionStorage]).includes(s),fixture))
 await btn('관리자 로그아웃').tap()
 await page.getByText('로그아웃했습니다.').waitFor()
 assert.equal(await audit.count(),0)
 await btn('쿠팡 API 설정 확인').tap()
 await input.waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS R41 password retry, cookie, missing keys, read lock and logout')
}finally{await browser?.close();server.kill()}
