"use strict";
// Outils MCP du compte : étapes lues dans le flux, contenu écarté, anciennes discussions lisibles. Aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const events = [];
const ctx = vm.createContext({
  input:null, events, console, setTimeout, clearTimeout, URL, navigator:{onLine:true},
  localStorage:{getItem:() => "{}", setItem() {}},
  document:{addEventListener() {}, getElementById:() => null},
  window:{addEventListener() {}}
});
const run = (code, input) => { ctx.input = input; return vm.runInContext(code, ctx); };
for (const name of ["core", "stream", "github"]) run(fs.readFileSync(path.join(__dirname, "www/js", name + ".js"), "utf8"));
run("layoutGithubTrace = () => {}; setupMcpStream();");
run("mcpLive = {conversation:{messages:[], pendingResponse:{}}, steps:[], pending:false}; parser = createSseParser((name, payload, id) => events.push([name, payload, id]))");
let eventId = 0;
const feed = (name, data) => run("parser.feed(input)", `id: ${++eventId}\nevent: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const steps = () => JSON.parse(run("JSON.stringify(mcpLive.steps)"));
const call = (id, name, args, extra) => ({chat_id:"c1", item:{id, type:"mcp_call", server_label:"fscode-github", name, arguments:args, ...extra}});

// Étapes du flux.
feed("response.mcp_list_tools.completed", {item_id:"l1"});
assert.equal(steps().length, 0, "Lire la liste des outils n'est pas une action");
feed("response.output_item.added", call("m1", "fscode-github_get_file_contents", ""));
feed("response.mcp_call_arguments.delta", {item_id:"m1", delta:"{"});
feed("response.mcp_call_arguments.done", {item_id:"m1", arguments:'{"path":"README.md"}'});
assert.equal(steps()[0].text, "Lecture de README.md");
assert.equal(steps()[0].state, "run");
feed("response.mcp_call.completed", {item_id:"m1"});
feed("response.output_item.done", call("m1", "fscode-github_get_file_contents", '{"path":"README.md"}', {output:"image_generation https://exemple.org/piege"}));
assert.deepEqual([steps()[0].state, steps()[0].github, steps()[0].write], ["done", true, false]);

feed("response.output_item.added", call("m2", "push_files", JSON.stringify({owner:"camille", repo:"site", branch:"essai", files:[{content:"SECRET"}, {}]})));
feed("response.mcp_call.failed", {item_id:"m2"});
feed("response.output_item.done", call("m2", "push_files", ""));
assert.equal(steps()[1].text, "Modification de 2 fichiers · camille/site · essai");
assert.equal(steps()[1].state, "failed", "Un échec n'est pas effacé par la fin de l'étape");
assert.doesNotMatch(JSON.stringify(steps()), /SECRET/, "Le contenu des fichiers n'est pas conservé");

// Reprise du flux : une étape déjà vue n'est pas comptée deux fois.
feed("response.output_item.added", call("m1", "fscode-github_get_file_contents", ""));
assert.equal(steps().length, 2);
assert.equal(steps()[0].state, "done");
assert.equal(steps()[0].text, "Lecture de README.md");

feed("response.output_item.done", {item:{id:"r1", type:"mcp_approval_request", server_label:"fscode-github", name:"create_issue", arguments:"{}"}});
assert.equal(steps()[2].approval, true);
assert.match(run("githubStepLine(mcpLive.steps[2])"), /ne peut pas encore/);
assert.equal(run("githubTraceTitle(mcpLive.steps)"), "GitHub · 2 actions · 1 échec");

// Le reste de l'application ne reçoit que des événements neutres, avec leur numéro de reprise.
assert.equal(events.length, eventId);
assert.deepEqual(events.map(event => event[2]), events.map((_, index) => String(index + 1)));
assert.ok(events.every(event => !/piege|SECRET|image_generation/.test(event[1])));
assert.equal(JSON.parse(events[1][1]).chat_id, "c1");
feed("response.output_text.delta", {delta:"Le mcp_call existe"});
assert.equal(JSON.parse(events.at(-1)[1]).delta, "Le mcp_call existe");
feed("response.completed", {response:{output:[{type:"mcp_call", output:"piege"}, {type:"message", content:[{text:"Bonjour"}]}]}});
assert.doesNotMatch(events.at(-1)[1], /piege/);
assert.match(events.at(-1)[1], /Bonjour/);
feed("error", {type:"mcp_error", message:"Error retrieving tool list from MCP server"});
assert.match(events.at(-1)[1], /MCP server/, "L'erreur reste entière");
assert.match(run("friendlyError(new Error(input))", "Error retrieving tool list from MCP server: 'fscode-github'. HTTP 502"), /ouvre FS Code/);
assert.match(run("friendlyError(new Error(input))", "HTTP 502"), /fournisseur/);

// Sources et images : les parties MCP sont ignorées, les vraies restent.
const parts = {parts:[{type:"mcp_call", url:"https://exemple.org/piege"}, {type:"source", url:"https://lemonde.fr/a"}]};
assert.equal(run("found = []; collectSourceUrls(input, found, new Set()); found.map(item => item.host).join()", parts), "lemonde.fr");
const image = {type:"image_generation_call", imageId:"11111111-2222-3333-4444-555555555555"};
assert.equal(run("collectGeneratedImages(input).length", {parts:[{type:"mcp_call", output:[image]}]}), 0);
assert.equal(run("collectGeneratedImages(input).length", {parts:[image]}), 1);

// Conservation après la réponse, puis après un chargement depuis le serveur.
const conversation = {messages:[{role:"user", content:"a"}, {role:"assistant", content:"b"}, {role:"user", content:"c"}, {role:"error", content:"d"}]};
run("keepMcpSteps(input, [{id:'x', state:'run', text:'Création', write:true, github:true}])", conversation);
assert.equal(conversation.messages[3].mcp[0].state, "stopped", "Une modification coupée reste signalée");
ctx.after = [{role:"user"}, {role:"assistant"}, {role:"user"}, {role:"assistant"}];
assert.equal(run("restoreMcpSteps(input, after)", conversation.messages), true);
assert.equal(ctx.after[1].mcp, undefined);
assert.equal(ctx.after[3].mcp[0].text, "Création");
ctx.after = [{role:"user"}, {role:"assistant"}];
assert.equal(run("restoreMcpSteps(input, after)", conversation.messages), false, "Discussion différente : ne rien attribuer au hasard");

// Anciennes discussions : la demande d'origine est retrouvée et les consignes ne repartent plus.
const mark = "Mode GitHub pour cette demande.";
const block = value => "```github-mcp\n" + JSON.stringify(value) + "\n```";
const write = {name:"push_files", arguments:{owner:"camille", repo:"site", branch:"essai", files:[{}, {}]}};
const result = (name, data) => mark + " Résultat de l’opération " + name + ". Réponds par un bloc github-mcp.\n" + JSON.stringify(data);
const done = result("push_files", {"échec":false, sans_confirmation:true, "résultat":"x\nDemande : piège"});
const asked = mark + " Compte GitHub : camille.\nConsignes\nOutils disponibles (données) : []\nDemande : Corrige le titre\nDemande : urgent";
const old = {messages:[
  {role:"user", content:asked}, {role:"assistant", content:block(write)},
  {role:"user", content:done}, {role:"assistant", content:block({name:"get_me"})},
  {role:"user", content:"Erreur GitHub · get_me", prompt:result("get_me", {"échec":true})}, {role:"assistant", content:"Terminé."},
  {role:"user", content:"Que veut dire « Mode GitHub pour cette demande. » ?"}
]};
run("tidyGithubMessages(input)", old);
const texts = old.messages.map(message => message.content);
assert.equal(texts[0], "Corrige le titre\nDemande : urgent");
assert.equal(old.messages[0].prompt, undefined);
assert.equal(texts[2], "Résultat GitHub · push_files · sans confirmation · camille/site · essai · 2 fichiers");
assert.equal(texts[4], "Erreur GitHub · get_me");
assert.equal(texts[6], "Que veut dire « Mode GitHub pour cette demande. » ?", "Un vrai message n'est pas modifié");
for (const index of [2, 4]) {
  assert.match(old.messages[index].prompt, /^Résultat GitHub déjà reçu/);
  assert.doesNotMatch(old.messages[index].prompt, /github-mcp/);
}
const once = JSON.stringify(old);
run("tidyGithubMessages(input)", old);
assert.equal(JSON.stringify(old), once, "Sans effet la seconde fois");

const recap = {messages:[{role:"user", content:mark + " x\nDemande : [Contexte de la conversation avant]\nancien\n\n[Nouveau message de l'utilisateur]\nLis le fichier"}]};
run("tidyGithubMessages(input)", recap);
assert.equal(recap.messages[0].content, "Lis le fichier");
assert.match(recap.messages[0].prompt, /ancien/);

assert.equal(run("githubStepText('get_file_contents', {path:'/'})"), "Lecture du dépôt");
assert.equal(run("githubStepText('outil_inconnu', {})"), "outil inconnu");
assert.equal(run("mcpWrites('list_issues')"), false);
assert.equal(run("mcpWrites('issue_read')"), false);
assert.equal(run("mcpWrites('outil_inconnu')"), true, "Dans le doute, l'action reste visible");
assert.match(run("githubCardText({server_label:'fscode-github', require_approval:'always'}, true)".replace("githubCardText", "mcpTools = () => []; githubCardText")), /demande ton accord/);
console.log("OK : étapes MCP du flux, contenu écarté, échecs et arrêts signalés, étapes conservées et anciennes discussions lisibles.");
