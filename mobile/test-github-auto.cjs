"use strict";
// Option « Modifier sans me demander » : affichage et consignes. La décision elle-même
// est prise par le module Android et testée dans GitHubAutoWriteTest.java.
const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const nodes = new Map(), changes = [], sent = [];
const $ = id => {
  if (!nodes.has(id)) nodes.set(id, {id, value:"", textContent:"", hidden:false, checked:false, append(){}, replaceChildren(){}, setAttribute(){}, removeAttribute(){}, querySelector(){return null;}});
  return nodes.get(id);
};
let failure = "", auto = true;
const tools = [{name:"push_files",inputSchema:{type:"object"},readOnly:false}];
const plugin = {
  async connect() {return {login:"camille",version:"2025-11-25",tools,autoWrite:false};},
  async setAutoWrite(args) {
    changes.push({...args});
    if (failure) throw {code:failure};
    return {autoWrite:args.enabled};
  },
  async invoke() {return {text:"ok",failed:false,auto};}
};
const ctx = vm.createContext({window:{Capacitor:{Plugins:{GitHubMcp:plugin}}},onAndroid:()=>true,document:{hidden:false},busy:false,setTimeout,
  localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
  $,store:{session:"fixture",profile:{email:"test@example.org"}},currentId:"a",settingsEl(){},
  conversation:null,currentConversation:()=>ctx.conversation,
  saveStore(){},renderHistory(){},appendMessage:()=>({parentElement:{}}),addUserActions(){},
  runAssistant:async(_conversation,text)=>{sent.push(text);},
  settingsShowError(node,text){node.textContent=text;},showToast(){}});
const run = code => vm.runInContext(code, ctx);
run(fs.readFileSync(path.join(__dirname, "www/js/github.js"), "utf8"));
const enabled = () => run("githubState.profile.autoWrite === true");
const set = value => run("setGithubAutoWrite(" + value + ")");

(async () => {
  await run("githubAction('connect')");
  assert.equal(enabled(), false, "Désactivée au départ");
  assert.equal($("github-auto-write").checked, false);
  assert.doesNotMatch(run("githubPrompt('mon dépôt')"), /branche de travail/);

  // Annuler la fenêtre Android laisse l'option coupée, sans message d'erreur.
  failure = "CANCELLED";
  await set(true);
  assert.equal(enabled(), false);
  assert.equal($("github-auto-write").checked, false);
  assert.equal($("github-connect-error").textContent, "");
  failure = "";

  await set(true);
  assert.deepEqual(changes.at(-1), {account:"test@example.org",enabled:true});
  assert.equal(enabled(), true);
  assert.equal($("github-auto-write").checked, true);
  assert.match(run("githubPrompt('mon dépôt')"), /branche de travail/);

  // Une modification faite sans confirmation est visible dans la discussion.
  const advance = async () => {
    ctx.conversation = {id:"a",messages:[{role:"user",content:"Corrige"},{role:"assistant",content:"proposition"}]};
    await run("runGithubProposal(conversation,conversation.messages[1],1,{name:'push_files',arguments:{owner:'camille',repo:'site',branch:'essai',files:[{},{}]}})");
    return ctx.conversation.messages[2].content;
  };
  assert.equal(await advance(), "Résultat GitHub · push_files · sans confirmation · camille/site · essai · 2 fichiers");
  assert.equal(run("githubSteps(conversation)"), 1, "L'enchaînement reste limité");
  auto = false;
  assert.equal(await advance(), "Résultat GitHub · push_files");
  ctx.conversation = null;

  // Couper reste possible pendant un appel, activer non.
  run("githubState.invoking = true");
  const count = changes.length;
  await set(true);
  assert.equal(changes.length, count);
  await set(false);
  assert.equal(enabled(), false);
  run("githubState.invoking = false");

  // Coffre en panne : l'option est quand même coupée tout de suite.
  await set(true);
  failure = "VAULT";
  await set(false);
  assert.equal(enabled(), false);
  assert.match($("github-connect-error").textContent, /Coffre/);
  console.log("OK : option sans confirmation désactivée au départ, annulation, activation, trace dans la discussion et coupure.");
})().catch(error => {console.error(error);process.exitCode = 1;});
