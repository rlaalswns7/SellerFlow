import React,{useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import Field from './src/Field.jsx'
function Boot(){
 useEffect(()=>{
  document.getElementById('lite').hidden=true
  document.body.classList.add('ready')
  document.getElementById('bar').classList.add('running')
 },[])
 return <Field/>
}
createRoot(document.getElementById('root'),{onUncaughtError:()=>{
 document.body.classList.remove('ready')
 document.getElementById('bar').classList.remove('running')
 document.getElementById('lite').hidden=false
 document.getElementById('home').hidden=true
}}).render(<Boot/>)
