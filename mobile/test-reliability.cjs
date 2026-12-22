"use strict";
// Régressions corrigées en 1.6.0. Services simulés, aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");

const uploads = [];
const ctx = vm.createContext({
  localStorage: {getItem:() => JSON.stringify({deviceId:"device", session:"fixture"}), setItem() {}},
  document: {addEventListener() {}, getElementById:() => null},
  window: {addEventListener() {}, Capacitor: {getPlatform:() => "android", Plugins: {ChatStream: {
    async upload(call) { uploads.push(call); return {status:201, body:'{"id":"skill"}'}; }
  }}}},
  navigator: {onLine:true},
  console: {warn() {}, error() {}, log() {}},
  setTimeout, clearTimeout, URL, Blob, File, FormData, Uint8Array, btoa, atob
});
const run = code => vm.runInContext(code, ctx);
for (const name of ["core", "stream", "conversations", "composer", "login", "quiz"]) {
  run(fs.readFileSync(path.join(__dirname, "www/js", name + ".js"), "utf8"));
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const json = code => JSON.parse(run("JSON.stringify(" + code + ")"));

async function serverFailureKeepsSession() {
  const answer = (status, body = "") => { ctx.fetch = async () => ({status, text:async () => body}); };
  for (const status of [500, 502, 503, 429]) {
    answer(status, "<title>cloudflare</title>");
    await assert.rejects(run("getAccessToken(true)"), error => !error.auth && /Réseau indisponible/.test(error.message), "HTTP " + status);
  }
  answer(401);
  await assert.rejects(run("getAccessToken(true)"), error => error.auth === true);
}

function sessionCookies() {
  const read = entries => { ctx.entries = entries; return json("sessionFromCookies(new Map(entries))"); };
  assert.deepEqual(read([["next-auth.session-token", "ancien"]]), {name:"next-auth.session-token", value:"ancien"});
  assert.deepEqual(read([["__Secure-authjs.session-token", "nouveau"]]), {name:"__Secure-authjs.session-token", value:"nouveau"});
  assert.deepEqual(read([["__Secure-authjs.session-token.1", "B"], ["__Secure-authjs.session-token.0", "A"]]),
    {name:"__Secure-authjs.session-token", value:"AB"});
  assert.equal(read([["__Host-authjs.csrf-token", "x"]]), null);
}

async function historyIsNeverOverwritten() {
  run(`
    globalThis.disk = {"history:b@example.org":[{id:"ancienne", chatId:"c0", messages:[{role:"user"}]}]};
    globalThis.failRead = true;
    conversationDatabase = {};
    conversationTransaction = async (mode, operation) => {
      if (mode === "readonly" && failRead) throw new Error("lecture impossible");
      return operation({get:key => disk[key], put:(value, key) => { disk[key] = value; }});
    };
    historyKey = "history:a@example.org";
    store.conversations = [{id:"autre-compte", messages:[{role:"user"}]}];
  `);
  await run("selectAccountHistory('b@example.org')");
  assert.equal(run("store.conversations.length"), 0, "L'autre compte n'est plus affiché");
  run("saveStore()");
  await run("conversationWrite");
  assert.equal(run("disk['history:b@example.org'].length"), 1, "Une lecture ratée ne vide pas l'historique");

  run("failRead = false; store.conversations.push({id:'nouvelle', messages:[{role:'user'}]}); currentId = 'nouvelle'");
  await run("selectAccountHistory('b@example.org')");
  assert.deepEqual(json("store.conversations.map(c => c.id)"), ["nouvelle", "ancienne"]);
  assert.equal(run("currentId"), "nouvelle", "La discussion en cours reste ouverte");
  run("saveStore()");
  await run("conversationWrite");
  assert.equal(run("disk['history:b@example.org'].length"), 2);
}

async function deletedChatsStayDeleted() {
  run(`
    globalThis.realApiFetch = apiFetch;
    globalThis.deletes = 0;
    globalThis.deleteStatus = 503;
    apiFetch = async (path, options = {}) => {
      if (options.method === "DELETE") { deletes++; return {ok:deleteStatus < 300, status:deleteStatus}; }
      return {ok:true, status:200, json:async () => ({chats:[{id:"c1", title:"Supprimée"}]})};
    };
    renderHistory = () => {}; renderMessages = () => {}; confirm = () => true;
    currentId = null;
    store.conversations = [{id:"locale", chatId:"c1", messages:[]}];
  `);
  await run("deleteConversation('locale')");
  assert.deepEqual(json("store.deletedChatIds"), ["c1"]);
  await run("syncConversationsFromServer()");
  await tick();
  assert.equal(run("store.conversations.length"), 0);
  assert.equal(run("deletes"), 2, "La suppression est retentée");
  run("deleteStatus = 200");
  await run("syncConversationsFromServer()");
  await tick();
  assert.deepEqual(json("store.deletedChatIds"), []);
  await run("syncConversationsFromServer()");
  assert.equal(run("store.conversations.length"), 0, "Une liste périmée ne ramène rien");
}

async function imageModelsUseOneRequest() {
  run(`
    globalThis.calls = [];
    renderImageModel = () => {};
    apiFetch = async path => { calls.push(path); return {ok:true, json:async () => ({imageGenerationModel:"gpt-image-test"})}; };
  `);
  await run("Promise.all([loadImageModelsFromAccount(), loadImageModelsFromAccount()])");
  await run("loadImageModelsFromAccount()");
  assert.deepEqual(json("calls"), ["/user/instructions"]);
  assert.equal(run("IMAGE_MODELS['gpt-image-test'].name"), "gpt-image-test");
}

async function skillsUseNativeUpload() {
  run("apiFetch = realApiFetch; auth.accessToken = 'jeton'; auth.expiresAt = Date.now() + 3600000");
  ctx.form = new FormData();
  ctx.form.append("files", new Blob(["# Skill"]), "SKILL.md");
  const response = await run("apiFetch('/skills', {method:'POST', body:form})");
  assert.equal(response.status, 201);
  assert.equal(response.ok, true);
  assert.equal(JSON.parse(await response.text()).id, "skill");
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].fieldName, "files");
  assert.equal(uploads[0].fileName, "SKILL.md");
  assert.equal(uploads[0].mime, "text/markdown");
  assert.equal(atob(uploads[0].dataBase64), "# Skill");
  const plugin = fs.readFileSync(path.join(__dirname, "android-native/ChatStreamPlugin.java"), "utf8");
  assert.match(plugin, /"\/skills"\.equals\(path\)/);
}

function studyLoading() {
  ctx.partial = '{"questions":[{"question":"a"},{"question":"b"';
  assert.match(run("renderStudyBlock(partial, 'quiz', true)"), /2 questions/);
  assert.equal(run("renderStudyBlock(partial, 'quiz', false)"), "");
}

(async () => {
  await serverFailureKeepsSession();
  sessionCookies();
  await historyIsNeverOverwritten();
  await deletedChatsStayDeleted();
  await imageModelsUseOneRequest();
  await skillsUseNativeUpload();
  studyLoading();
  console.log("OK : panne serveur, cookies, historique, suppressions, modèles d'image, import de skills et création de quiz.");
})().catch(error => { console.error(error); process.exitCode = 1; });
