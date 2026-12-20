"use strict";
const vm = require("node:vm"), fs = require("node:fs"), assert = require("node:assert/strict");
const tools = [{name:"get_me",inputSchema:{type:"object"}},{name:"issue_read",inputSchema:{required:["repo"]}}];
const nodes = new Map(), calls = [];
const $ = id => {
  if (!nodes.has(id)) nodes.set(id, {id, value:"", textContent:"", hidden:false, append(){}, replaceChildren(){}, setAttribute(){}, removeAttribute(){}, close(){}, showModal(){this.open=true;},focus(){}});
  return nodes.get(id);
};
const plugin = {
  async connect(args) {calls.push(args);return {login:"camille",version:"2025-11-25",tools};},
  async invoke(args) {calls.push(args);return {text:"résultat externe"};},
  async refresh(){throw {code:"TOKEN"};}
};
const ctx = vm.createContext({window:{Capacitor:{Plugins:{GitHubMcp:plugin}}},onAndroid:()=>true,
  $,store:{profile:{email:"test@example.org"}}, currentId:"a", tools, settingsEl(){},
  settingsShowError(node,text){node.textContent=text;},resizePrompt(){},updateSendButton(){},showToast(){}});
const run = s=>vm.runInContext(s,ctx);
run(fs.readFileSync("www/js/github.js","utf8"));
function proposal(obj) {ctx.text = "```github-mcp\n"+JSON.stringify(obj)+"\n```";return run("githubProposal(text,tools)");}
(async()=>{
  await run("githubAction('connect')");
  assert.deepEqual(Object.keys(calls[0]),["account"]);
  assert.match($("github-connect-status").textContent,/2 outils/);
  assert(!proposal({name:"absent",arguments:{}}));
  assert(!proposal({name:"issue_read",arguments:{}}));
  assert(!proposal({name:"get_me",arguments:[]}));
  assert(proposal({name:"issue_read",arguments:{repo:"sample"}}));
  assert.equal(calls.length,1,"Une proposition n’exécute rien");
  assert.match(run("setGithubDraft(true);githubPrompt('question')"),/issue_read/);
  assert.equal(run("githubPrompt('message suivant')"),"message suivant");
  await run("runGithubTool({name:'get_me',arguments:{}},null)");
  assert.match($("github-connect-status").textContent,/get_me a répondu/);
  await run("runGithubTool({name:'get_me',arguments:{}},'a')");
  assert.equal($("prompt").value,"");
  $("github-share").onclick();
  assert.match($("prompt").value,/résultat externe/);
  await run("githubAction('refresh')");
  assert.equal(run("githubState.profile"),null);
  assert.match($("github-connect-error").textContent,/expiré/);
  console.log("OK : outils découverts, proposition sans exécution, test explicite, résultat privé et expiration.");
})().catch(err=>{console.error(err);process.exitCode=1;});
