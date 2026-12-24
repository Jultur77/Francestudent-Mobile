"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const login = fs.readFileSync("www/js/login.js", "utf8");
const start = login.indexOf("const PROFILE_QUICK_RETRIES");
const end = login.indexOf('document.addEventListener("visibilitychange"');
assert.ok(start >= 0 && end > start, "Bloc du profil introuvable");
const loginCode = login.slice(start, end) +
  "\nglobalThis.profileState = () => ({pending:profileRetryPending,retrying:profileRetryInProgress});";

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
const delays = [];
const toasts = () => calls.filter(call=>Array.isArray(call) && call[0]==="toast");
const jwt = claims => "entete." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".signature";
const store = {
  session:"verified-session",
  profile:null,
  conversations:[{id:"old-account-chat"}]
};
const context = vm.createContext({
  store,
  busy:false,
  atob, TextDecoder,
  // Jeton illisible au départ : le profil dépend alors de /user/me.
  accessToken:"jeton-opaque",
  getAccessToken:async()=>context.accessToken,
  selectAccountHistory:async email=>{
    calls.push(["history",email]);
    store.conversations=[{id:"chat-" + email}];
  },
  saveStore:()=>calls.push("saveStore"),
  setTimeout:(callback,delay)=>{ delays.push(delay); return delays.length; },
  clearTimeout:()=>{},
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

  // A valid session must enter the app even when the profile lookup fails.
  assert.equal(elements["login-screen"].classList.contains("hidden"), true);
  assert.equal(elements.app.classList.contains("hidden"), false);
  assert.deepEqual(store.conversations, []);
  assert.equal(context.profileState().pending, true);
  assert.ok(calls.includes("isolateHistory"));
  assert.equal(toasts().length, 0, "Aucune alerte au premier échec");
  assert.deepEqual(delays, [2000]);

  // Une réponse en cours n'est jamais redessinée.
  const before = calls.length;
  context.busy = true;
  await context.retryPendingProfile();
  assert.equal(calls.length, before);
  context.busy = false;

  // Un seul message neutre après plusieurs échecs.
  await context.retryPendingProfile();
  await context.retryPendingProfile();
  assert.equal(toasts().length, 0);
  await context.retryPendingProfile();
  await context.retryPendingProfile();
  assert.equal(toasts().length, 1);
  assert.ok(!toasts()[0][2], "Pas d'alerte rouge");
  assert.deepEqual(delays, [2000, 2000, 5000, 10000]);

  // A later successful profile lookup restores the right history.
  context.profileCanLoad = true;
  await context.retryPendingProfile();
  assert.equal(context.profileState().pending, false);
  assert.equal(store.profile.email, "current@example.test");
  assert.deepEqual(store.conversations, [{id:"current-account-chat"}]);
  assert.ok(calls.includes("renderHistory"));
  assert.ok(calls.includes("renderMessages"));
  assert.equal(toasts().length, 2);

  // Compte déjà connu sur le téléphone : rien à signaler.
  context.profileCanLoad = false;
  await context.showApp();
  for (let i = 0; i < 5; i++) await context.retryPendingProfile();
  assert.equal(toasts().length, 2);
  context.profileCanLoad = true;
  await context.retryPendingProfile();
  assert.equal(toasts().length, 2);

  // /user/me absent de l'API : le jeton de connexion suffit à identifier le
  // compte, donc à débloquer GitHub.
  context.profileCanLoad = false;
  store.profile = null;
  calls.length = 0;
  context.accessToken = jwt({email:"elodie@example.test", name:"Élodie Noël"});
  await context.showApp();
  assert.equal(context.profileState().pending, false);
  assert.equal(store.profile.email, "elodie@example.test");
  assert.equal(store.profile.name, "Élodie Noël", "Les accents sont conservés");
  assert.ok(!calls.includes("loadProfile"), "Aucune requête inutile");
  assert.ok(!calls.includes("isolateHistory"));
  assert.ok(calls.includes("githubAction"));
  assert.deepEqual(store.conversations, [{id:"chat-elodie@example.test"}]);

  // Même compte écrit autrement : l'adresse associée au jeton GitHub ne change pas.
  store.avatar = "photo";
  context.accessToken = jwt({email:"Elodie@Example.test"});
  assert.equal(await context.loadAccount(), true);
  assert.equal(store.profile.email, "elodie@example.test");
  assert.equal(store.profile.name, "Élodie Noël");
  assert.equal(store.avatar, "photo");

  // Autre compte : la photo du précédent n'est pas reprise.
  context.accessToken = jwt({email:"autre@example.test", name:"Autre"});
  assert.equal(await context.loadAccount(), true);
  assert.equal(store.profile.email, "autre@example.test");
  assert.equal(store.avatar, "");

  // Jeton sans e-mail ou connexion coupée : échec propre, sans changer de compte.
  context.accessToken = jwt({name:"Sans adresse"});
  assert.equal(await context.loadAccount(), false);
  context.getAccessToken = async()=>{ throw new Error("Réseau indisponible"); };
  assert.equal(await context.loadAccount(), false);
  assert.equal(store.profile.email, "autre@example.test");
  console.log("OK : compte identifié par le jeton de connexion, secours par /user/me, aucun blocage ni alerte rouge en cas d’échec, historique isolé puis rechargé.");
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
