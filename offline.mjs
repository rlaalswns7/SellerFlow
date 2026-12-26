import {build} from 'vite'
import {writeFileSync} from 'node:fs'
const result=await build({build:{write:false,lib:{entry:'field-entry.jsx',name:'Field',formats:['iife']}},define:{'process.env.NODE_ENV':'"production"'}})
const parts=[result].flat()[0].output
const css=parts.find(x=>x.fileName.endsWith('.css')).source
const js=parts.find(x=>x.type==='chunk').code.replace(/<\/script/gi,'<\\/script')
writeFileSync('SellerFlow-R35.html',`<!doctype html><html lang=ko><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data: blob:;connect-src 'none';form-action 'none'"><title>SellerFlow · R34</title><style>body{background:#060e19;margin:clamp(6px,2vw,30px)}${css}</style><div id=root></div><noscript>JavaScript 실행이 가능한 환경에서 열어 주세요.</noscript><script>${js}</script></html>`)
import {readFileSync} from 'node:fs'
const main=await build({build:{write:false,lib:{entry:'src/main.jsx',name:'Home',formats:['iife']}},define:{'process.env.NODE_ENV':'"production"'}})
const out=[main].flat()[0].output
const frame=readFileSync('offline-frame.txt','utf8').replace('__STYLE__',()=>out.find(x=>x.fileName.endsWith('.css')).source).replace('__JS__',()=>out.find(x=>x.type==='chunk').code.replace(/<\/script/gi,'<\\/script')).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const top=`<style>#bar{display:flex;gap:8px;max-width:1150px;margin:0 auto 12px;flex-wrap:wrap}#bar button{font:600 14px system-ui;background:#182d45;color:white;border-radius:13px;border:0;padding:13px}#bar button[aria-pressed=true]{background:#25645e}#home{width:100%;height:calc(100dvh - 110px);border:0}#notice{color:#ffdeab;font:14px system-ui}</style><nav id="bar"><button id="studio" aria-pressed="true">R35 실습</button><button id="dash" aria-pressed="false">종합 대시보드</button><button onclick="if(confirm('가상 실습을 초기화할까요?')) location.reload()">초기화</button><span id="notice"></span></nav><iframe title="가상 대시보드" hidden id="home" sandbox="allow-scripts" srcdoc="${frame}"></iframe><script>
function viewHome(on){document.querySelector('#root').hidden=on;document.querySelector('#home').hidden=!on;studio.setAttribute('aria-pressed',!on);dash.setAttribute('aria-pressed',on);notice.textContent=on?'가상 전용 · 별도 데이터 · 파일은 R35 실습에서만 허용':''}
studio.onclick=()=>viewHome(false);dash.onclick=()=>viewHome(true);onmessage=e=>{if(e.data==='demo-block')notice.textContent='체험 제한 기능입니다.'}
</script>`
const file='SellerFlow-R35.html'
writeFileSync(file,readFileSync(file,'utf8').replace("default-src 'none';","default-src 'none';frame-src 'self' about:;").replace('<div id=root>',()=>top+'<div id=root>'))
import {preview} from './preview.mjs'
const built=readFileSync(file,'utf8')
 .replace('<nav id="bar"','<style>#bar:not(.running){display:none}body:not(.ready) #root{display:none}</style>'+preview+'<nav id="bar"')
 .replace(/<noscript>.*?<\/noscript>/,'')
writeFileSync(file,built)
writeFileSync('SellerFlow-R35-Lite.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SellerFlow R35 Lite</title><style>body{background:#060e19;margin:10px}</style>'+preview.replace('직접 입력과 파일 저장은 JavaScript가 실행되는 뷰어에서 지원합니다.','직접 입력과 파일 저장은 별도 R35 실행 파일에서 지원합니다.')+'</html>')
