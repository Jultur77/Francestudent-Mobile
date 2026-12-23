"use strict";
const vm = require("node:vm"), fs = require("node:fs"), assert = require("node:assert/strict");
const tools = [{name:"get_me",inputSchema:{type:"object"},readOnly:true},
  {name:"issue_read",inputSchema:{required:["repo"],properties:{repo:{type:"string"},method:{type:"string",enum:["get","get_comments"]}}}}];
const nodes = new Map(), calls = [], sent = [];
const $ = id => {
  if (!nodes.has(id)) nodes.set(id, {id, value:"", textContent:"", hidden:false, append(){}, replaceChildren(){}, setAttribute(){}, removeAttribute(){}, close(){}, showModal(){this.open=true;},focus(){},querySelector(){return null;}});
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
const saved = new Map();
const ctx = vm.createContext({window:{Capacitor:{Plugins:{GitHubMcp:plugin}}},onAndroid:()=>true,
  document:{hidden:false}, busy:false, setTimeout,
  localStorage:{getItem:key=>saved.get(key) ?? null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)},
  $,store:{session:"fixture",profile:{email:"test@example.org"}}, currentId:"a", tools, settingsEl(){},
  conversation:null, currentConversation:()=>ctx.conversation,
  saveStore(){}, renderHistory(){}, appendMessage:()=>({parentElement:{}}), addUserActions(){},
  runAssistant:async(conversation,text,images,resume,profile)=>{sent.push({text,profile});},
  settingsShowError(node,text){node.textContent=text;},resizePrompt(){},updateSendButton(){},showToast(){}});
const run = s=>vm.runInContext(s,ctx);
run(fs.readFileSync("www/js/github.js","utf8"));
function parse(text) {ctx.text = text;return run("githubProposal(text,tools)");}
function proposal(obj, lang = "github-mcp") {return parse("```"+lang+"\n"+JSON.stringify(obj)+"\n```");}
(async()=>{
  await run("githubAction('connect')");
  assert.deepEqual(Object.keys(calls[0]),["account"]);
  assert.match($("github-connect-status").textContent,/2 outils/);
  assert.equal(run("githubState.draft"),true,"Coller le jeton suffit à activer GitHub");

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

  // Automatique : outils joints seulement quand le message parle de GitHub.
  const prompt = run("githubPrompt('Lis le README de mon dépôt')");
  assert.match(prompt,/^Mode GitHub pour cette demande/);
  assert.match(prompt,/issue_read/);
  assert.match(prompt,/get\|get_comments/,"Les valeurs permises sont transmises");
  assert.equal(run("githubPrompt('Bonjour, ça va ?')"),"Bonjour, ça va ?");
  ctx.conversation = {id:"a",messages:[{role:"user",content:"Résultat GitHub · get_me"},{role:"assistant",content:"Quel fichier ?"}]};
  assert.match(run("githubPrompt('le premier')"),/issue_read/,"La suite d’un échange GitHub garde les outils");
  ctx.conversation = null;
  assert.match(run("setGithubDraft(true,true);githubPrompt('question')"),/issue_read/,"Activé à la main : toujours joint");
  assert.equal(run("setGithubDraft(false);githubPrompt('mon dépôt')"),"mon dépôt");
  run("setGithubDraft(true)");

  await run("runGithubTool({name:'get_me',arguments:{}},null)");
  assert.match($("github-connect-status").textContent,/get_me a répondu/);

  // Le résultat part directement à l'assistant.
  const start = () => { ctx.conversation = {id:"a",messages:[{role:"user",content:"Mon profil GitHub"},{role:"assistant",content:"proposition"}]}; };
  const advance = () => run("runGithubProposal(conversation,conversation.messages[1],1,{name:'get_me',arguments:{}})");
  start();
  assert.equal(await advance(),"sent");
  assert.match(sent[0].text,/résultat externe/);
  assert.match(sent[0].text,/non fiables/);
  assert(sent[0].profile,"L’assistant peut enchaîner une autre étape");
  assert.equal(ctx.conversation.messages[1].github,"done");
  assert.equal(ctx.conversation.messages[2].content,"Résultat GitHub · get_me");
  assert.equal(run("githubSteps(conversation)"),1);
  assert.equal($("prompt").value,"","Rien à insérer à la main");

  failed = true;
  start();
  assert.equal(await advance(),"sent");
  assert.match(sent[1].text,/a échoué/);
  assert.equal(ctx.conversation.messages[2].content,"Erreur GitHub · get_me");
  failed = false;

  // Discussion quittée pendant l'appel : rien n'est envoyé, et rien ne peut être relancé.
  start();
  const pending = advance();
  ctx.currentId = "b";
  assert.equal(await pending,"done");
  assert.equal(sent.length,2);
  assert.equal(ctx.conversation.messages[1].github,"done");
  ctx.currentId = "a";

  // Refus dans la fenêtre Android : aucune suite.
  invokeError = "CANCELLED";
  start();
  assert.equal(await advance(),"cancelled");
  assert.equal(sent.length,2);
  assert.equal(ctx.conversation.messages.length,2);

  // Enchaînement limité, et aucune exécution si GitHub est coupé.
  let clicks = 0;
  ctx.bubble = {querySelector:()=>({disabled:false,dataset:{tool:"get_me"},click(){clicks++;}})};
  const offer = async () => { run("offerGithubAction(bubble,conversation)"); await new Promise(resolve=>setTimeout(resolve,5)); };
  await offer();
  assert.equal(clicks,1);
  run("setGithubDraft(false)");
  await offer();
  run("setGithubDraft(true)");
  for (let i = 0; i < 10; i++) ctx.conversation.messages.push({role:"user",content:"Résultat GitHub · get_me"},{role:"assistant",content:"suite"});
  await offer();
  assert.equal(clicks,1);
  ctx.conversation = null;

  invokeError = "TIMEOUT";
  assert.equal(await run("runGithubTool({name:'issue_read',arguments:{repo:'x'}},'a')"),"failed");
  assert.match(run("githubState.callError"),/peut-être été effectuée/);
  await run("runGithubTool({name:'get_me',arguments:{}},'a')");
  assert.doesNotMatch(run("githubState.callError"),/peut-être été effectuée/);
  assert(run("githubState.profile"),"Un appel raté ne déconnecte pas");
  invokeError = "";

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
  assert.equal(run("githubState.draft"),true,"Actif dès la réouverture");
  run("rememberGithubOff(true); resetGithub()");
  await run("githubAction('refresh')");
  assert.equal(run("githubState.draft"),false,"Reste coupé si l’utilisateur l’a coupé");

  refreshError = "TOKEN";
  await run("githubAction('refresh')");
  assert.equal(run("githubState.profile"),null);
  assert.match($("github-connect-error").textContent,/expiré/);
  run("githubAutoRefresh()");
  assert.equal(run("githubState.loading"),"","Un jeton refusé n’est pas réessayé en boucle");
  console.log("OK : jeton unique, activation automatique, enchaînement limité, refus, erreurs expliquées, coupure réseau, reprise et expiration.");
})().catch(err=>{console.error(err);process.exitCode=1;});
