import test from "node:test";
import assert from "node:assert/strict";
import {runScheduledResearch} from "../server/research-schedule.js";

function fixture(){
  let time=Date.parse("2026-12-16T14:40Z"),revision=0,calls=0,owner;
  let state={products:[{id:1,name:"가상 품목",price:25000,cost:10000}],
    settings:{scheduledResearchEnabled:true}};
  const store={
    async rpc(action,args){
      if(action==="lease"){assert.equal(owner,undefined);owner=args.owner;}
      else{assert.equal(action,"release");assert.equal(owner,args.owner);owner=undefined;}
    },
    async load(){return {exists:true,state:structuredClone(state),revision};},
    async save(value,version,writer){
      assert.ok(owner);assert.equal(owner,writer);assert.equal(version,revision);
      state=structuredClone(value);return {revision:++revision};
    }
  };
  const env={SELLERFLOW_AI_KEY:"mock",SELLERFLOW_AI_MODEL:"a",SELLERFLOW_AI_REVIEW_MODEL:"b"};
  return {store,get settings(){return state.settings;},get calls(){return calls;},
    advance(minutes){time+=minutes*60000;},
    run:(fn=()=>({analysis:{assessment:"fixture"}}),research=()=>({text:"fixture"}))=>
      runScheduledResearch({env,store,now:()=>new Date(time),research,analyze:()=>{calls++;return fn();}})};
}

test("R3 interrupted save remains fenced until next KST day",async()=>{
  const h=fixture(),save=h.store.save;
  h.store.save=async(...args)=>{
    if(args[1]===1)throw Error("fixture persistence failure");
    return save(...args);
  };
  await assert.rejects(h.run(),/persistence failure/);
  h.store.save=save;
  h.advance(9);
  assert.equal((await h.run()).paused,true);
  assert.equal(h.settings.lastResearchRun.status,"running");
  h.advance(1);
  await h.run();await h.run();
  assert.equal(h.settings.lastResearchRun.status,"interrupted");
  assert.equal(h.calls,1);
  h.advance(10);
  assert.equal((await h.run()).status,"complete");
  assert.equal(h.calls,2);
  assert.deepEqual(h.settings.scheduledResearchReports.map(x=>[x.date,x.status]),
    [["2026-12-17","complete"],["2026-12-16","interrupted"]]);
});

test("R3 a late worker cannot overwrite interruption or newer report",async()=>{
  const h=fixture();
  const entered=Promise.withResolvers(),pending=Promise.withResolvers();
  const old=h.run(()=>{entered.resolve();return pending.promise;});
  await entered.promise;
  await h.run();
  assert.equal(h.calls,1);
  h.advance(21);
  await h.run();
  const before=structuredClone(h.settings);
  pending.resolve({analysis:{assessment:"obsolete"}});
  assert.equal((await old).paused,true);
  assert.deepEqual(h.settings,before);
  assert.equal(h.calls,2);
  assert.equal(h.settings.scheduledResearchReports[1].status,"interrupted");
});

test("R3 disabled research discards results and re-enabling cannot replay today",async()=>{
  const h=fixture();
  await h.run(()=>{h.settings.scheduledResearchEnabled=false;return {text:"discard"};});
  assert.equal(h.settings.lastResearchRun.status,"interrupted");
  assert.equal(h.settings.scheduledResearchReports,undefined);
  h.settings.scheduledResearchEnabled=true;
  assert.equal((await h.run()).paused,true);
  assert.equal(h.calls,1);
});

for(const variant of ["failed","partial","revoked"])test("R3 bounded research outcome "+variant,async()=>{
  const h=fixture();
  h.settings.scheduledPublicResearch=variant!=="failed";
  const fail=()=>{throw Error("private fixture exception");};
  const result=await h.run(variant==="failed"?fail:undefined,variant==="revoked"?()=>{
    h.settings.scheduledPublicResearch=false;return {text:"discard"};
  }:fail);
  assert.equal(result.status,variant==="failed"?"failed":"partial");
  assert.equal((await h.run()).paused,true);
  assert.equal(h.calls,1);
  assert.equal(h.settings.scheduledResearchReports.length,1);
  assert.doesNotMatch(JSON.stringify(h.settings),/private fixture exception|discard/);
});
