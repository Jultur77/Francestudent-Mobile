"use strict";
const vm = require("node:vm"), fs = require("node:fs"), assert = require("node:assert/strict");
const composer = fs.readFileSync("www/js/composer.js","utf8");
const prompt = {value:"Début"};
const messages = [], listeners = new Map(), handles = new Set();
let granted = true, starts = 0, stops = 0, recording = false;
const plugin = {
  available:async()=>({available:true}),
  checkPermissions:async()=>({speechRecognition:granted?"granted":"prompt"}),
  requestPermissions:async()=>({speechRecognition:"denied"}),
  addListener(name,fn) {
    listeners.set(name,fn);
    handles.add(fn);
    return {remove:async()=>{handles.delete(fn);}};
  },
  start:async()=>{starts++;},
  stop:async()=>{stops++;}
};
const ctx = vm.createContext({document:{hidden:false},window:{},recognition:null,plugin,
  setTimeout,clearTimeout, $:()=>prompt, setMicState:v=>{recording=v;}, showToast:s=>messages.push(s),
  resizePrompt(){},updateSendButton(){}});
const run = s=>vm.runInContext(s,ctx);
run(composer.slice(composer.indexOf("let nativeDictation"),composer.indexOf("function toggleWebDictation")));
(async()=>{
  const start = ()=>run("startNativeDictation(plugin)");
  granted=false;
  await start();
  assert.equal(starts,0);
  assert.match(messages.pop(),/micro/);
  assert.equal(run("nativeDictation"),null);

  granted=true;
  const waiting=start();
  run("stopDictation()");
  await waiting;
  assert.equal(starts,0,"a cancelled permission flow must not start recording");

  await start();
  assert.equal(recording,true);
  const old= listeners.get("partialResults");
  old({matches:["de réponse"]});
  listeners.get("listeningState")({status:"stopped"});
  assert.equal(recording,false);
  old({matches:["de réponse finale"]});
  assert.equal(prompt.value,"Début de réponse finale");
  await run("stopNativeDictation(false)");
  assert.equal(handles.size,0);

  await start();
  old({matches:["ancien texte"]});
  assert.equal(prompt.value,"Début de réponse finale");
  prompt.value="Relu au clavier";
  listeners.get("partialResults")({matches:["fragment tardif"]});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(prompt.value,"Relu au clavier");
  assert.equal(stops,1);
  assert.equal(handles.size,0);
  assert.equal(recording,false);
  plugin.start=async()=>{throw new Error("unavailable");};
  await start();
  assert.equal(handles.size,0);
  assert.equal(recording,false);
  assert.match(messages.pop(),/indisponible/);
  console.log("OK : refus du micro, annulation, derniers mots, saisie clavier, erreur et retrait des écouteurs.");
})().catch(err=>{console.error(err);process.exit(1);});
