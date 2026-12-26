import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import * as X from 'xlsx-js-style'
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
try{
const errors=[]
for(const width of [1180,820,390]){
 const p=await b.newPage({hasTouch:true,isMobile:true,viewport:{width,height:900}})
 p.setDefaultTimeout(3500)
 p.on('pageerror',e=>errors.push(e.message))
 await p.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()})
 await p.goto(new URL('../SellerFlow-R35.html',import.meta.url).href)
 const tap=s=>p.getByRole('button',{name:s}).first().tap()
 const check=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await check()
 await tap('가상 가격표');await tap('경쟁 분석');await check()
 await tap('상세페이지');await check()
 const [img]=await Promise.all([p.waitForEvent('download'),tap('PNG')])
 assert.match(img.suggestedFilename(),/png$/)
 await tap('발주 검토');await tap('초안 생성');await check()
 assert.match(await p.locator('body').innerText(),/11건/)
 await tap('두 공급처');await tap('초안 생성')
 const [file]=await Promise.all([p.waitForEvent('download'),tap('엑셀 저장')])
 const x=X.default.readFile(await file.path())
 assert.equal(x.SheetNames.length,2)
 assert.equal(x.SheetNames.reduce((a,t)=>a+X.default.utils.sheet_to_json(x.Sheets[t]).length,0),11)
 await p.locator('input[type=file]').setInputFiles({name:'mock.csv',mimeType:'text/csv',buffer:Buffer.from('line,sku,qty,state\nD01,V0,2,대기')})
 await tap('초안 생성 · 1건')
 await tap("종합 대시보드");await p.frameLocator("#home").getByText("AI 운영 센터",{exact:true}).first().waitFor();await tap("R35 실습");await check()
 await p.close()
 console.log('PASS',width)
}
assert.deepEqual(errors,[])
}finally{await b.close()}
