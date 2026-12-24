"use strict";
// Niveau de réflexion choisi dans le chat, et image non jointe à une demande GitHub. Aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const source = name => fs.readFileSync(path.join(__dirname, "www/js", name + ".js"), "utf8");

async function reasoning() {
  const calls = [], toasts = [];
  let failure = "", level = "low";
  const ctx = vm.createContext({
    $: () => null, console: {warn() {}}, URL,
    store: {session: "a"}, settingsLoaded: {}, saveStore() {}, renderModels() {},
    showToast: text => toasts.push(text),
    settingsApi: async (url, options) => {
      calls.push(options ? JSON.parse(options.body) : "GET " + url);
      if (failure) throw new Error(failure);
      return options ? {} : {gptReasoning: level, customInstructions: "Mon style"};
    }
  });
  const run = code => vm.runInContext(code, ctx);
  run(source("general-settings"));

  assert.equal(run("chatReasoningLevel()"), "", "Inconnu avant la lecture du compte");
  await run("setChatReasoning('high')");
  assert.equal(calls.length, 0, "Rien n'est modifié sans connaître le niveau actuel");
  await run("Promise.all([loadChatReasoning(), loadChatReasoning()])");
  await run("loadChatReasoning()");
  assert.deepEqual(calls, ["GET /user/instructions"]);
  assert.equal(run("chatReasoningLevel()"), "low");

  await run("setChatReasoning('high')");
  assert.deepEqual(calls.at(-1), {gptReasoning: "high"}, "Seul le niveau est envoyé");
  assert.equal(run("chatReasoningLevel()"), "high");
  assert.equal(run("generalPersonalization.customInstructions"), "Mon style");
  const count = calls.length;
  await run("setChatReasoning('high')");
  await run("setChatReasoning('invalide')");
  assert.equal(calls.length, count);

  failure = "hors ligne";
  await run("setChatReasoning('xhigh')");
  assert.equal(run("chatReasoningLevel()"), "high", "L'ancien niveau revient après un échec");
  assert.match(toasts[0], /hors ligne/);

  run("store.session = 'b'");
  assert.equal(run("chatReasoningLevel()"), "", "Le niveau d'un autre compte n'est pas affiché");
  await run("loadChatReasoning()");
  const failed = calls.length;
  await run("loadChatReasoning()");
  assert.equal(calls.length, failed, "Pas de nouvel essai en boucle");
  failure = ""; level = "medium";
  await run("chatReasoning.failed = ''; loadChatReasoning()");
  assert.equal(run("chatReasoningLevel()"), "medium");
}

function githubKeepsImagesOut() {
  const ctx = vm.createContext({
    localStorage: {getItem: () => "{}"},
    document: {addEventListener() {}, getElementById: () => null},
    window: {addEventListener() {}}, console, setTimeout, clearTimeout, URL
  });
  const run = code => vm.runInContext(code, ctx);
  for (const name of ["core", "stream", "github"]) run(source(name));
  run("setupMcpStream()");
  assert.equal(run("needsPreviousImage('Remplace cette image')"), true);
  assert.equal(run("needsPreviousImage('Remplace cette image dans le README de mon dépôt')"), false, "Demande GitHub : aucune image jointe");
  assert.notEqual(run("filePromptPrefix('Crée un fichier notes.txt')"), "");
  assert.equal(run("filePromptPrefix('Crée un fichier notes.txt dans mon dépôt')"), "", "Le fichier est créé dans le dépôt, pas dans la discussion");
}

(async () => {
  await reasoning();
  githubKeepsImagesOut();
  console.log("OK : niveau de réflexion par compte, enregistrement, échec, et demande GitHub sans image.");
})().catch(error => { console.error(error); process.exitCode = 1; });
