import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
try {
for(const width of [1180,820,390]){
 const p=await b.newPage({javaScriptEnabled:false,hasTouch:true,isMobile:true,viewport:{width,height:820}})
 p.setDefaultTimeout(2300)
 if(process.env.OLD){
 await p.goto(new URL(process.env.OLD,import.meta.url).href)
 assert.equal(await p.locator('#root').innerText(),'')
 assert(await p.locator('#bar').isVisible())
 }
 await p.goto(new URL(`../SellerFlow-R35${process.env.LITE?"-Lite":""}.html`,import.meta.url).href)
 assert(await p.getByText('4,260원',{exact:true}).isVisible())
 assert(!await p.locator('#bar').isVisible())
 for(const [i,s] of ['고구마','고등어','사과'].entries()){
 await p.getByText(s,{exact:true}).first().tap()
 await p.locator('article:visible label').last().tap()
 const v=await p.locator('article:visible section:visible').innerText()
 assert(v.includes('발주 요약 · 가상 유통 B')&&v.includes('11건'))
 assert((await p.locator('article:visible h2').innerText()).includes(['호박고구마','손질 냉동','부사'][i]))
 }
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 console.log('PASS lite',width)
 await p.close()
}
}finally{await b.close()}
