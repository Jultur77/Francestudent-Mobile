"use strict";
// Canvas : demandes reconnues, code retrouvé dans les réponses, aperçu isolé. Aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ctx = vm.createContext({
  input:null, console, setTimeout, clearTimeout, URL,
  localStorage:{getItem:() => "{}", setItem() {}},
  document:{addEventListener() {}, getElementById:() => null},
  window:{addEventListener() {}}
});
const run = (code, input) => { ctx.input = input; return vm.runInContext(code, ctx); };
for (const name of ["core", "render", "conversations", "canvas"]) run(fs.readFileSync(path.join(__dirname, "www/js", name + ".js"), "utf8"));
const json = (code, input) => JSON.parse(run("JSON.stringify(" + code + ")", input));
const fence = "```";
const block = (lang, code) => fence + lang + "\n" + code + "\n" + fence;

// Demandes.
for (const text of ["Crée un jeu de snake", "Fais-moi un petit site pour mon club", "Code une calculatrice", "fais moi un tetris",
  "Je voudrais un jeu de voitures", "Génère une page web sur les volcans", "Peux-tu créer une appli de révision ?"]) {
  assert.equal(run("detectsCanvasRequest(input)", text), true, text);
}
for (const text of ["Explique la photosynthèse", "Comment créer un jeu ?", "Crée un jeu en Python", "Fais un jeu de mots",
  "Fais une liste de jeux", "Écris une lettre de motivation", "Fais une description de ce site", "Crée une image de chat"]) {
  assert.equal(run("detectsCanvasRequest(input)", text), false, text);
}

// Code retrouvé dans les réponses.
const page = "<!-- jeu.html -->\n<!DOCTYPE html>\n<html>\n<head><title>Mon jeu &amp; moi</title></head>\n<body>Un</body>\n</html>";
assert.equal(run("canvasKind('html', input)", page), "html");
assert.equal(run("canvasKind('', input)", page), "html");
assert.equal(run("canvasKind('svg', input)", "<svg viewBox='0 0 1 1'></svg>"), "svg");
assert.equal(run("canvasKind('html', input)", '<a href="x">lien</a>'), "", "Un court extrait reste un bloc de code");
assert.equal(run("canvasKind('js', input)", "const x = '<html>'"), "");
const conversation = {id:"c", chatId:"s", messages:[
  {role:"user", content:"Crée un jeu"},
  {role:"assistant", content:"Voici.\n\n" + block("html", page) + "\n\nBon jeu."},
  {role:"user", content:block("html", page)},
  {role:"assistant", content:block("python", "print(1)") + "\n" + block("html", page.replace("Un<", "Deux<"))},
  {role:"assistant", content:fence + "html\n" + page.slice(0, 90)}
]};
const items = json("listCanvases(input)", conversation);
assert.deepEqual(items.map(item => [item.messageIndex, item.pos, item.key, item.open]),
  [[1, 0, "jeu.html", false], [3, 0, "jeu.html", false], [4, 0, "jeu.html", true]]);
assert.equal(items[0].title, "Mon jeu & moi");
assert.equal(items[0].code, page);
assert.equal(run("canvasFileName(input)", {name:"", title:"Été à Paris !", kind:"html"}), "ete-a-paris.html");
assert.equal(run("canvasSegments(input).map(s => s.code === undefined ? s.text : 'CODE').join('|')", conversation.messages[1].content), "Voici.\n|CODE|\nBon jeu.");

// Suite d'une demande.
assert.equal(run("isCanvasFollowup('Ajoute un score', input)", conversation), true);
assert.equal(run("isCanvasFollowup('Explique le code', input)", conversation), false);
assert.equal(run("isCanvasFollowup('Ajoute un score', input)", {messages:[{role:"assistant", content:"Bonjour"}]}), false);

// Consigne : le code n'est renvoyé que si l'assistant ne le connaît pas.
const prefix = (extra = "") => run("store.conversations = [input]; currentId = 'c'; " + extra + "; canvasPrefix()", conversation);
assert.doesNotMatch(prefix("canvasForced = null"), /Version à modifier/);
assert.match(prefix("canvasForced = {item:listCanvases(input)[0]}"), /Version à modifier :\n```html\n<!-- jeu\.html -->/);
conversation.chatId = null;
assert.match(prefix("canvasForced = null"), /Version à modifier/);
const sent = prefix() + "Ajoute un score";
const reloaded = {messages:[{role:"user", content:sent}, {role:"user", content:"Que veut dire [Canvas FranceStudent] ?"}]};
run("tidyCanvasMessages(input); tidyCanvasMessages(input)", reloaded);
assert.equal(reloaded.messages[0].content, "Ajoute un score");
assert.equal(reloaded.messages[0].prompt, sent);
assert.equal(reloaded.messages[1].content, "Que veut dire [Canvas FranceStudent] ?");

// CSS et JavaScript donnés à part : réunis dans la page.
const split = json("listCanvases(input)", {messages:[{role:"assistant", content:[
  block("html", '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"><script src="app.js" defer></script><script src="https://unpkg.com/x.js"></script></head><body><p></p></body></html>'),
  block("css", "p { color: red }"), block("js", "const a = '$&';")].join("\n")}]})[0];
const joined = run("canvasSource(input)", split);
assert.match(joined, /<style>\np \{ color: red \}\n<\/style>/);
assert.match(joined, /<p><\/p><script>\nconst a = '\$&';\n<\/script><\/body>/, "Le script s'exécute après la page");
assert.match(joined, /src="https:\/\/unpkg\.com\/x\.js"/);

// Aperçu isolé.
const sandbox = run("CANVAS_SANDBOX");
assert.match(sandbox, /allow-scripts/);
assert.doesNotMatch(sandbox, /same-origin|modals|top-navigation|popups/, "L'aperçu ne doit jamais accéder à l'application");
const doc = run("canvasDocument(input, 'html', 'jeton', {score:'</script><b>'})", page);
assert.match(doc, /^<!DOCTYPE html>/);
assert.match(doc, /Content-Security-Policy" content="default-src 'none'/);
assert.match(doc, /form-action 'none'/);
assert.equal(doc.split("</script>").length, 2, "Les données ne peuvent pas fermer le script");
assert.deepEqual(doc.split("\n").slice(2), page.split("\n").slice(2), "Les numéros de ligne restent justes");
assert.doesNotThrow(() => new vm.Script(/<script>([\s\S]*?)<\/script>/.exec(doc)[1]), "Le script de l'aperçu tient sur une ligne");
assert.doesNotMatch(run("canvasDocument(input, 'svg', 'j')", '<?xml version="1.0"?>\n<svg></svg>'), /<\?xml/);

// Carte.
assert.match(run("canvasBlockHtml(input, 'html', false)", page), /canvas-card.*Mon jeu &amp; moi/);
assert.equal(run("canvasBlockHtml('print(1)', 'python', false)"), "");
assert.doesNotMatch(run("canvasBlockHtml(input, 'canvas-live', false)", JSON.stringify({title:"<img src=x>", lines:2, open:true})), /<img/);
console.log("OK : demandes reconnues, code et versions retrouvés, consigne masquée, aperçu isolé.");
