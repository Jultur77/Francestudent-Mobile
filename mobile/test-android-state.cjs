"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm");
const source = name => fs.readFileSync("www/js/" + name + ".js","utf8");
const fixture = {session:"legacy-fixture",deviceId:"device",profile:{email:"one@example.org"}};
let stored = JSON.stringify(fixture), secure = "", cancelled, stops = 0;
const ctx = vm.createContext({
  window:{Capacitor:{getPlatform:()=>"android",Plugins:{
    SessionVault:{save: async ({value}) => { secure = value; },read:async()=>({value:secure})},
    ChatStream:{cancel:async ({id})=>{cancelled=id;}}
  }}},
  localStorage:{getItem:()=>stored,setItem:(key,value)=>{stored=value;}},
  setTimeout,clearTimeout,console,cancelStream:()=>{stops++}
});
const run = code => vm.runInContext(code,ctx);
run(source("core"));
run(source("composer").slice(source("composer").indexOf("function stopGeneration()")));
run(source("assistant").slice(source("assistant").indexOf("function createTypewriter"),source("assistant").indexOf("// Repli :")));
(async()=>{
  await run("restoreAndroidSession()");
  run("saveStore()");
  assert.equal(secure,fixture.session);
  assert.equal(run("store.session"),fixture.session);
  assert(!stored.includes(fixture.session));
  run("store.conversations=[{id:'one'}]; historyKey=accountHistoryKey(store.profile.email)");
  await run("selectAccountHistory('two@example.org')");
  assert.equal(run("store.conversations.length"),0);
  run("globalThis.currentConversation=()=>({pendingResponse:{}}); busy=true;activeConversation={chatId:'123'};nativeStreamingFetch.activeId='abc'");
  await run("sendMessage()");await run("sendMessage()");
  assert.equal(cancelled,"abc");assert.equal(stops,1);
  run("globalThis.calls=[];globalThis.typer=createTypewriter(x=>calls.push(x));for(let i=0;i<1000;i++)typer.push('message '+i)");
  await run("typer.finish()");
  assert.deepEqual([...ctx.calls],["message 999"]);
  console.log("OK : migration Android, isolation des comptes, arrêt avant le premier octet, regroupement des deltas.");
})().catch(err=>{console.error(err);process.exitCode=1;});
