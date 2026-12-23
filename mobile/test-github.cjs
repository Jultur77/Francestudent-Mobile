"use strict";
const vm = require("node:vm"), fs = require("node:fs"), assert = require("node:assert/strict");
const tools = [{name:"get_me",inputSchema:{type:"object"},readOnly:true},
  {name:"issue_read",inputSchema:{required:["repo"],properties:{repo:{type:"string"},method:{type:"string",enum:["get","get_comments"]}}}}];
const nodes = new Map(), calls = [];
const $ = id => {
  if (!nodes.has(id)) nodes.set(id, {id, value:"", textContent:"", hidden:false, append(){}, replaceChildren(){}, setAttribute(){}, removeAttribute(){}, close(){}, showModal(){this.open=true;},focus(){}});
  return nodes.get(id);
};
let refreshError = "NETWORK", invokeError = "", failed = false;
const plugin = {
  async connect(args) {calls.push(args);return {login:"camille",version:"2025-11-25",tools};},
  async invoke(args) {
    calls.push(args);
    if (invokeError) throw {code:invokeError};
    return {text:"résultat externe",failed};
  },
  async refresh(){
    if (refreshError) throw {code:refreshError};
    return {login:"camille",version:"2025-11-25",tools};
  }
};
const ctx = vm.createContext({window:{Capacitor:{Plugins:{GitHubMcp:plugin}}},onAndroid:()=>true,
  document:{hidden:false}, busy:false,
  $,store:{session:"fixture",profile:{email:"test@example.org"}}, currentId:"a", tools, settingsEl(){},
  settingsShowError(node,text){node.textContent=text;},resizePrompt(){},updateSendButton(){},showToast(){}});
const run = s=>vm.runInContext(s,ctx);
run(fs.readFileSync("www/js/github.js","utf8"));
function parse(text) {ctx.text = text;return run("githubProposal(text,tools)");}
function proposal(obj, lang = "github-mcp") {return parse("```"+lang+"\n"+JSON.stringify(obj)+"\n```");}
(async()=>{
  await run("githubAction('connect')");
  assert.deepEqual(Object.keys(calls[0]),["account"]);
  assert.match($("github-connect-status").textContent,/2 outils/);

  assert(!proposal({name:"absent",arguments:{}}));
  assert(!proposal({name:"issue_read",arguments:{}}));
  assert.match(run("readGithubProposal('```github-mcp\\n{\"name\":\"issue_read\",\"arguments\":{}}\\n```',tools).error"),/repo/);
  assert(!proposal({name:"get_me",arguments:[]}));
  assert(proposal({name:"issue_read",arguments:{repo:"sample"}}));
  assert(parse('Voici ma proposition :\n\n```github-mcp\n{"name":"get_me","arguments":{}}\n```\n\nValide-la.'),"Du texte autour du bloc est accepté");
  assert(proposal({name:"get_me",arguments:{}},"json"));
  assert(!proposal({name:"mon-paquet",version:"1.0.0"},"json"));
  assert(!parse("Une réponse sans opération."));
  assert.equal(calls.length,1,"Une proposition n’exécute rien");

  const prompt = run("setGithubDraft(true);githubPrompt('question')");
  assert.match(prompt,/issue_read/);
  assert.match(prompt,/get\|get_comments/,"Les valeurs permises sont transmises");
  assert.match(run("githubPrompt('message suivant')"),/issue_read/,"Le mode reste actif");
  assert.equal(run("setGithubDraft(false);githubPrompt('sans GitHub')"),"sans GitHub");

  await run("runGithubTool({name:'get_me',arguments:{}},null)");
  assert.match($("github-connect-status").textContent,/get_me a répondu/);
  assert.equal(await run("runGithubTool({name:'get_me',arguments:{}},'a')"),"done");
  assert.equal($("prompt").value,"");
  $("github-share").onclick();
  assert.match($("prompt").value,/résultat externe/);

  failed = true;
  assert.equal(await run("runGithubTool({name:'get_me',arguments:{}},'a')"),"refused");
  $("prompt").value = "";
  $("github-share").onclick();
  assert.match($("prompt").value,/a échoué/);
  failed = false;

  invokeError = "TIMEOUT";
  assert.equal(await run("runGithubTool({name:'issue_read',arguments:{repo:'x'}},'a')"),"failed");
  assert.match(run("githubState.callError"),/peut-être été effectuée/);
  await run("runGithubTool({name:'get_me',arguments:{}},'a')");
  assert.doesNotMatch(run("githubState.callError"),/peut-être été effectuée/);
  assert(run("githubState.profile"),"Un appel raté ne déconnecte pas");
  invokeError = "";

  run("setGithubDraft(true)");
  await run("githubAction('refresh')");
  assert(run("githubState.profile"),"Une coupure réseau ne déconnecte pas");
  assert.equal(run("githubState.draft"),true);

  // Démarrage hors ligne, puis reprise automatique.
  run("resetGithub()");
  await run("githubAction('refresh', true)");
  assert.equal(run("githubState.saved"),true);
  assert.match($("github-connect-status").textContent,/Jeton enregistré/);
  assert.equal($("github-connect-error").textContent,"");
  refreshError = "";
  run("githubAutoRefresh()");
  assert.equal(run("githubState.loading"),"","Attend avant de réessayer");
  run("githubState.nextTry = 0; githubAutoRefresh()");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(run("githubState.profile.login"),"camille");

  refreshError = "TOKEN";
  await run("githubAction('refresh')");
  assert.equal(run("githubState.profile"),null);
  assert.match($("github-connect-error").textContent,/expiré/);
  run("githubAutoRefresh()");
  assert.equal(run("githubState.loading"),"","Un jeton refusé n’est pas réessayé en boucle");
  console.log("OK : outils, propositions, mode persistant, erreurs expliquées, coupure réseau, reprise et expiration.");
})().catch(err=>{console.error(err);process.exitCode=1;});
