"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function extractAsyncFunction(source, name) {
  const start = source.indexOf("async function " + name + "() {");
  if (start < 0) throw new Error("Fonction introuvable : " + name);
  const end = source.indexOf("\n}\n", start);
  if (end < 0) throw new Error("Fin de fonction introuvable : " + name);
  return source.slice(start, end + 2);
}

const login = fs.readFileSync("www/js/login.js", "utf8");
const core = fs.readFileSync("www/js/core.js", "utf8");
const loginCode = [
  "let profileRetryPending = false;",
  "let profileRetryInProgress = false;",
  extractAsyncFunction(login, "retryPendingProfile"),
  extractAsyncFunction(login, "showApp"),
  "globalThis.profileState = () => ({pending:profileRetryPending,retrying:profileRetryInProgress});"
].join("\n");

const classes = () => {
  const values = new Set();
  return { contains:value=>values.has(value), add:value=>values.add(value), remove:value=>values.delete(value) };
};
const elements = {
  "login-screen": {classList:classes()},
  app: {classList:classes()},
  "startup-screen": null
};
const calls = [];
const store = {
  session:"verified-session",
  profile:null,
  conversations:[{id:"old-account-chat"}]
};
const context = vm.createContext({
  store,
  $:id=>elements[id],
  loadProfile:async()=>{
    calls.push("loadProfile");
    if (!context.profileCanLoad) return false;
    store.profile={email:"current@example.test",name:"Current account"};
    store.conversations=[{id:"current-account-chat"}];
    return true;
  },
  selectUnverifiedAccountHistory:async()=>{
    calls.push("isolateHistory");
    store.conversations=[];
  },
  renderMessages:()=>calls.push("renderMessages"),
  renderHistory:()=>calls.push("renderHistory"),
  renderProfile:()=>calls.push("renderProfile"),
  updateSendButton:()=>calls.push("updateSendButton"),
  showToast:(message,error)=>calls.push(["toast",message,error]),
  syncConversationsFromServer:()=>calls.push("syncConversations"),
  loadAgents:async()=>calls.push("loadAgents"),
  onAndroid:()=>true,
  githubAction:()=>calls.push("githubAction"),
  openReplyNotification:async()=>calls.push("openReplyNotification"),
  console
});
vm.runInContext(loginCode, context);

(async()=>{
  await context.showApp();

  // A valid session must enter the app even when /user/me temporarily fails.
  assert.equal(elements["login-screen"].classList.contains("hidden"), true);
  assert.equal(elements.app.classList.contains("hidden"), false);
  assert.deepEqual(store.conversations, []);
  assert.equal(context.profileState().pending, true);
  assert.ok(calls.includes("isolateHistory"));
  assert.ok(calls.some(call=>Array.isArray(call) && call[0]==="toast"));

  // On the next app resume, a successful profile lookup restores the right history.
  context.profileCanLoad = true;
  await context.retryPendingProfile();
  assert.equal(context.profileState().pending, false);
  assert.equal(store.profile.email, "current@example.test");
  assert.deepEqual(store.conversations, [{id:"current-account-chat"}]);
  assert.ok(calls.includes("renderHistory"));
  assert.ok(calls.includes("renderMessages"));
  console.log("OK : la connexion reste accessible si /user/me échoue, l’historique est isolé puis rechargé.");
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
