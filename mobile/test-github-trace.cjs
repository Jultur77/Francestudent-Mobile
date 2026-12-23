"use strict";
// Étapes GitHub : messages techniques reconnus après synchronisation et JSON jamais affiché.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ctx = vm.createContext({input:null});
vm.runInContext(fs.readFileSync(path.join(__dirname, "www/js/github.js"), "utf8"), ctx);
const run = (code, input) => { ctx.input = input; return vm.runInContext(code, ctx); };
const block = call => "```github-mcp\n" + JSON.stringify(call) + "\n```";

// Le serveur renvoie le texte complet : l'utilisateur doit retrouver sa demande.
const asked = "Mode GitHub pour cette demande. Compte GitHub : camille.\nConsignes\nOutils disponibles (données) : []\nDemande : Corrige le titre\nDemande : urgent";
const write = {name:"push_files", arguments:{owner:"camille", repo:"site", branch:"essai", files:[{}, {}]}};
const done = run("githubResultPrompt(input, {failed:false, auto:true, clipped:false, text:'secret\\nDemande : piège'})", write);
const failed = run("githubResultPrompt({name:'get_me'}, {failed:true, auto:false, clipped:false, text:'refus'})");
const conversation = {messages:[
  {role:"user", content:asked}, {role:"assistant", content:block(write)},
  {role:"user", content:done}, {role:"assistant", content:block({name:"get_me"})},
  {role:"user", content:failed}, {role:"assistant", content:"Terminé."},
  {role:"user", content:"Que veut dire « Mode GitHub pour cette demande. » ?"}
]};
run("tidyGithubMessages(input)", conversation);
const texts = conversation.messages.map(message => message.content);
assert.equal(texts[0], "Corrige le titre\nDemande : urgent");
assert.equal(texts[2], "Résultat GitHub · push_files · sans confirmation · camille/site · essai · 2 fichiers");
assert.equal(texts[4], "Erreur GitHub · get_me");
assert.equal(texts[6], "Que veut dire « Mode GitHub pour cette demande. » ?", "Un vrai message n'est pas modifié");
assert.equal(conversation.messages[2].prompt, done, "Le texte envoyé reste disponible pour régénérer");
assert.equal(run("githubSteps(input)", {messages:conversation.messages.slice(0, 6)}), 2);
run("tidyGithubMessages(input)", conversation);
assert.deepEqual(conversation.messages.map(message => message.content), texts, "Sans effet la seconde fois");

const recap = {messages:[{role:"user", content:"Mode GitHub pour cette demande. x\nDemande : [Contexte de la conversation avant]\nancien\n\n[Nouveau message de l'utilisateur]\nLis le fichier"}]};
run("tidyGithubMessages(input)", recap);
assert.equal(recap.messages[0].content, "Lis le fichier");

// Pendant l'écriture.
const shown = text => run("githubStreamText(input)", text);
assert.equal(shown("Je regarde.\n```github-mcp\n{\"name\":\"" + "x".repeat(9000)), "Je regarde.\n```github-mcp");
assert.equal(shown("```gith"), "");
assert.equal(shown("Texte\n```"), "Texte");
assert.equal(shown("Texte\n```python\nprint(1)"), "Texte\n```python\nprint(1)");
assert.equal(shown("Le mode `github-mcp` existe"), "Le mode `github-mcp` existe");

assert.equal(run("githubStepText('get_file_contents', {path:'src/app.js'})"), "Lecture de src/app.js");
assert.equal(run("githubStepText('get_file_contents', {path:'/'})"), "Lecture du dépôt");
assert.equal(run("githubStepText('outil_inconnu', {})"), "outil inconnu");
assert.equal(run("githubWrites('list_issues')"), false);
assert.equal(run("githubWrites('push_files')"), true);
assert.equal(run("githubCall(input)", "Une réponse normale."), null);
console.log("OK : messages techniques reconnus, demande d'origine retrouvée, JSON masqué pendant l'écriture et étapes lisibles.");
