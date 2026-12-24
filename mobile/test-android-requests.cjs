"use strict";
const fs = require("node:fs"), vm = require("node:vm"), assert = require("node:assert/strict");
const requests = [];
let uploads = 0;
const ctx = vm.createContext({
  localStorage:{getItem:()=>JSON.stringify({deviceId:"device",session:"fixture"})},
  document:{addEventListener(){}},window:{addEventListener(){},Capacitor:{getPlatform:()=>"android",Plugins:{ChatStream:{async upload(){uploads++;return {status:401};}}}}},
  fetch:()=>new Promise(resolve=>requests.push(resolve)),console,setTimeout,clearTimeout,URL
});
const run = code => vm.runInContext(code,ctx);
for (const name of ["core","stream"]) run(fs.readFileSync("www/js/"+name+".js","utf8"));
const reply = value => ({status:200,text:async()=>JSON.stringify({accessToken:value,expiresIn:300})});
(async()=>{
  const results = run("Promise.all(Array.from({length:10},()=>getAccessToken()))");
  assert.equal(requests.length,1);
  requests.shift()(reply("first"));
  assert.equal((await results).filter(v=>v==="first").length,10);
  const stale = run("getAccessToken(true)");
  const fresh = run("store.session='second'; getAccessToken(true)");
  assert.equal(requests.length,2);
  requests.pop()(reply("current"));
  await fresh;
  requests.shift()(reply("stale"));
  await assert.rejects(stale,/Compte modifié/);
  assert.equal(run("auth.accessToken"),"current");
  const upload = run("nativeUpload('/filesv2',{})");
  await new Promise(resolve=>setImmediate(resolve));
  requests.shift()(reply("retry"));
  run("store.session='third'");
  await assert.rejects(upload,/Compte modifié/);
  assert.equal(uploads,1);
  assert.equal(run("needsPreviousImage('Bonjour')"),false);
  assert.equal(run("needsPreviousImage('Ajoute un fichier au dépôt')"),false);
  assert.equal(run("needsPreviousImage('Remplace le ciel par un coucher de soleil')"),true);
  assert.equal(run("needsPreviousImage('Décris cette image')"),true);
  await run("syncImageTool('Bonjour')");
  assert.equal(requests.length,0);
  assert.equal(run("filePromptPrefix('Résume ce PDF')"),"");
  assert.match(run("filePromptPrefix('Crée un fichier CSV')"),/FranceStudent-fichiers/);
  assert.equal(run("store.customInstructionsManaged=true; filePromptPrefix('Crée un fichier CSV')"),"");
  console.log("OK : requêtes groupées, changement de compte, transfert et consignes par message.");
})().catch(err=>{console.error(err);process.exitCode=1;});
