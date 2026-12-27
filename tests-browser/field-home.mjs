import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4186','--strictPort'],{stdio:'ignore'})
const url='http://127.0.0.1:4186'
let browser
try{
 for(let k=0;k<50;k++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,200))}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 const p=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
 p.setDefaultTimeout(30000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',r=>{
 const u=new URL(r.request().url())
 if(u.origin!==url){errors.push(u.hostname);return r.abort()}
 if(u.pathname.startsWith('/api/'))return r.fulfill({status:503,json:{ok:false}})
 return r.continue()
 })
 await p.goto(url)
 await p.locator('summary').filter({hasText:'R34'}).tap()
 const f=p.locator('.sf34')
 await f.getByRole('button',{name:'발주 검토'}).tap()
 await f.getByRole('button',{name:/초안 생성/}).tap()
 await f.getByText('11건',{exact:true}).waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS R34 integrated')
}finally{await browser?.close();server.kill()}
