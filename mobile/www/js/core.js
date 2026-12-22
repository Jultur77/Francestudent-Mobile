"use strict";

// Compatibilité avec les anciens WebView Android (Chrome < 97) : sans ces
// fonctions, la reprise d'une réponse ou le bouton Retour plantaient.
(function addPolyfills() {
  const define = (target, name, value) => {
    if (!target[name]) Object.defineProperty(target, name, { value, configurable: true, writable: true });
  };
  define(Array.prototype, "findLastIndex", function (predicate, thisArg) {
    for (let i = this.length - 1; i >= 0; i--) if (predicate.call(thisArg, this[i], i, this)) return i;
    return -1;
  });
  define(Array.prototype, "at", function (n) {
    const index = Math.trunc(Number(n)) || 0;
    return this[index < 0 ? index + this.length : index];
  });
  define(Object, "hasOwn", (object, key) => Object.prototype.hasOwnProperty.call(object, key));
})();

const API_URL = "https://api.francestudent.ai";
const ORIGIN = "https://ia.francestudent.org";
const CLIENT_PLATFORM = "web_fs_ai";
const CLIENT_VERSION = "4005601";
const DEFAULT_AGENT_ID = -1002;
const SESSION_COOKIE = "next-auth.session-token";
// Noms possibles du cookie de session selon la version d'Auth.js du site.
// L'ancien nom reste prioritaire : rien ne change s'il est toujours utilisé.
const SESSION_COOKIES = [
  SESSION_COOKIE,
  "__Secure-next-auth.session-token",
  "__Secure-authjs.session-token",
  "authjs.session-token"
];
const STORE_KEY = "fs-chat-state";
const TOKEN_MARGIN_MS = 60000;

const $ = id => document.getElementById(id);

const auth = { accessToken: "", expiresAt: 0 };
const store = loadStore();
let agents = [];
let currentId = null;
let busy = false;
let stopRequested = false;
let activeConversation = null;

function makeId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function onAndroid() {
  return window.Capacitor?.getPlatform?.() === "android";
}

function storedPreferences() {
  const snapshot = { ...store, conversations: conversationDatabase ? [] : store.conversations };
  if (onAndroid()) delete snapshot.session;
  return JSON.stringify(snapshot);
}

async function restoreAndroidSession() {
  if (!onAndroid()) return;
  const vault = window.Capacitor.Plugins?.SessionVault;
  const previous = store.session;
  store.session = "";
  // Remove the old plaintext field even if the device keystore is unavailable.
  localStorage.setItem(STORE_KEY, storedPreferences());
  if (!vault) throw new Error("Stockage sécurisé indisponible. Mets à jour l’application.");
  if (previous) await vault.save({value: previous});
  store.session = (await vault.read()).value || "";
}

function loadStore() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {};
  } catch {
    saved = {};
  }
  return {
    session: typeof saved.session === "string" ? saved.session : "",
    // Nom du cookie seulement (jamais sa valeur) : il doit être renvoyé à l'identique.
    sessionCookie: SESSION_COOKIES.includes(saved.sessionCookie) ? saved.sessionCookie : SESSION_COOKIE,
    deviceId: saved.deviceId || makeId(),
    agentId: Number.isInteger(saved.agentId) ? saved.agentId : Number.isInteger(saved.defaultAgentId) ? saved.defaultAgentId : DEFAULT_AGENT_ID,
    defaultAgentId: Number.isInteger(saved.defaultAgentId) ? saved.defaultAgentId : null,
    webSearch: saved.webSearch === true,
    webSearchMode: ["open", "filtered", "disabled"].includes(saved.webSearchMode) ? saved.webSearchMode : "open",
    customInstructionsManaged: saved.customInstructionsManaged === true,
    libraryColumns: [1,2,3,4].includes(saved.libraryColumns) ? saved.libraryColumns : 3,
    completionNotifications: saved.completionNotifications === true,
    imageMode: saved.imageMode === true,
    powerpointMode: false,
    imageTool: saved.imageTool !== false,
    imageSettingsPending: saved.imageSettingsPending === true,
    studyMode: ["fiches", "quiz", "cartes"].includes(saved.studyMode) ? saved.studyMode : "",
    imageModel: typeof saved.imageModel === "string" && saved.imageModel ? saved.imageModel : "gpt-image-2.5-flare",
    // L'ancien cache pouvait contenir de faux modèles (URL d'images, etc.) : on le vide.
    imageModelsCache: [],
    // Suppressions pas encore confirmées par le serveur : la synchronisation
    // ne doit pas faire revenir ces conversations.
    deletedChatIds: Array.isArray(saved.deletedChatIds)
      ? saved.deletedChatIds.filter(id => typeof id === "string" || typeof id === "number").slice(-200)
      : [],
    theme: ["light", "dark"].includes(saved.theme) ? saved.theme : "system",
    profile: saved.profile && typeof saved.profile === "object" ? saved.profile : null,
    avatar: typeof saved.avatar === "string" && /^data:image\//i.test(saved.avatar) ? saved.avatar : "",
    conversations: Array.isArray(saved.conversations) ? saved.conversations : []
  };
}

// Conversations can contain images; IndexedDB avoids localStorage's small per-origin limit.
// The old copy remains untouched until the first IndexedDB transaction commits.
let conversationDatabase = null;
let conversationWrite = null;
let historyKey = "conversations";
const pendingConversations = new Map();
// Clé provisoire : l'historique du compte n'est pas encore lu. Rien n'est
// enregistré tant qu'elle est active, pour ne jamais écraser les vraies discussions.
const PENDING_HISTORY = "pending:";

function accountHistoryKey(email) {
  return "history:" + String(email || "").trim().toLowerCase();
}

async function selectAccountHistory(email) {
  const next = accountHistoryKey(email);
  if (!email || next === historyKey) return;
  // Les discussions commencées avant l'identification du compte sont conservées ;
  // celles d'un autre compte disparaissent tout de suite.
  if (!historyKey.startsWith(PENDING_HISTORY)) {
    currentId = null;
    store.conversations = [];
  }
  const staging = PENDING_HISTORY + makeId();
  historyKey = staging;
  let saved = null;
  if (conversationDatabase) {
    try {
      await conversationWrite;
      saved = await conversationTransaction("readonly", db => db.get(next));
    } catch {
      // La clé reste provisoire : enregistrer maintenant viderait l'historique existant.
      storageWarning("Historique local indisponible. Relance l’application.");
      return;
    }
  }
  if (historyKey !== staging) return;
  const started = store.conversations.filter(c => (c.messages || []).length > 0);
  const known = new Set(started.map(c => c.chatId).filter(Boolean));
  store.conversations = started.concat((Array.isArray(saved) ? saved : []).filter(c => !known.has(c.chatId)));
  if (!store.conversations.some(c => c.id === currentId)) currentId = null;
  historyKey = next;
}

async function selectUnverifiedAccountHistory() {
  if (conversationWrite) await conversationWrite;
  currentId = null;
  store.conversations = [];
  // A fresh in-memory key prevents one account's history being reused by another.
  historyKey = PENDING_HISTORY + makeId();
}
let storageWarningAt = 0;
function storageWarning(message) {
  if (Date.now() - storageWarningAt < 30000) return;
  storageWarningAt = Date.now();
  if (typeof showToast === "function") showToast(message, true);
  else console.error(message);
}
function openConversationDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("francestudent-conversations", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("state");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Stockage indisponible"));
    request.onblocked = () => reject(new Error("Stockage bloqué par une autre fenêtre"));
  });
}
function conversationTransaction(mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = conversationDatabase.transaction("state", mode);
    const request = operation(tx.objectStore("state"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error || request.error);
    tx.onabort = () => reject(tx.error || new Error("Enregistrement interrompu"));
  });
}
async function initializeConversationStorage() {
  try {
    conversationDatabase = await openConversationDatabase();
    if (store.profile?.email) historyKey = accountHistoryKey(store.profile.email);
    let saved = await conversationTransaction("readonly", db => db.get(historyKey));
    if (!saved && historyKey !== "conversations") {
      // Only a known legacy owner can claim the unpartitioned archive.
      const legacy = await conversationTransaction("readonly", db => db.get("conversations"));
      if (Array.isArray(legacy)) {
        await conversationTransaction("readwrite", db => {
          db.put(legacy, historyKey);
          return db.delete("conversations");
        });
        saved = legacy;
      }
    }
    if (Array.isArray(saved)) store.conversations = saved;
    else await conversationTransaction("readwrite", objectStore => objectStore.put(store.conversations, historyKey));
    // Only now is it safe to remove the legacy copy from localStorage.
    localStorage.setItem(STORE_KEY, storedPreferences());
  } catch (error) {
    if (conversationDatabase) conversationDatabase.close();
    conversationDatabase = null;
    storageWarning("Stockage des discussions indisponible. Les données existantes sont conservées ; vérifie l’espace disponible sur le téléphone.");
  }
}
function saveStore() {
  let saved = true;
  try {
    localStorage.setItem(STORE_KEY, storedPreferences());
  } catch (error) {
    saved = false;
    storageWarning("Impossible d’enregistrer les réglages sur ce téléphone. Vérifie le stockage disponible.");
  }
  if (conversationDatabase && !historyKey.startsWith(PENDING_HISTORY)) {
    // IndexedDB snapshots at put(). Coalesce only writes belonging to the same account.
    pendingConversations.set(historyKey, store.conversations);
    if (!conversationWrite) conversationWrite = drainConversationWrites();
  }
  return saved;
}

async function drainConversationWrites() {
  while (pendingConversations.size) {
    const [key, items] = pendingConversations.entries().next().value;
    pendingConversations.delete(key);
    try { await conversationTransaction("readwrite", db => db.put(items, key)); }
    catch { storageWarning("Impossible d’enregistrer les discussions. Vérifie le stockage disponible."); }
  }
  conversationWrite = null;
}

function cleanSession(raw) {
  return String(raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^[\w.-]*session-token=/i, "")
    .trim();
}

function authError(message) {
  const error = new Error(message);
  error.auth = true;
  return error;
}

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:157.0) Gecko/20100101 Firefox/157.0";

function clientHeaders() {
  return {
    "User-Agent": USER_AGENT,
    "francestudent-client-platform": CLIENT_PLATFORM,
    "francestudent-client-version": CLIENT_VERSION,
    "francestudent-device-id": store.deviceId,
    Referer: ORIGIN + "/"
  };
}

let refreshingAccess = null;
async function getAccessToken(force = false) {
  if (refreshingAccess && refreshingAccess.session === store.session) return refreshingAccess.request;
  if (!force && auth.accessToken && auth.expiresAt - Date.now() > TOKEN_MARGIN_MS) {
    return auth.accessToken;
  }
  if (!store.session) throw authError("Reconnecte-toi pour continuer.");
  const entry = {session:store.session, request:requestAccessToken(store.session)};
  refreshingAccess = entry;
  try { return await entry.request; }
  finally { if (refreshingAccess === entry) refreshingAccess = null; }
}

async function requestAccessToken(session) {
  const headers = {
    Accept: "*/*",
    Cookie: (store.sessionCookie || SESSION_COOKIE) + "=" + session + "; francestudent-device-id=" + store.deviceId,
    ...clientHeaders()
  };
  let status;
  let body;
  try {
    const cap = window.Capacitor;
    const http = cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform() && cap.Plugins && cap.Plugins.CapacitorHttp;
    if (http) {
      const response = await http.request({
        url: ORIGIN + "/api/auth/api-token",
        method: "GET",
        headers,
        responseType: "text",
        connectTimeout: 30000,
        readTimeout: 30000
      });
      status = Number(response.status) || 0;
      body = typeof response.data === "string" ? response.data : JSON.stringify(response.data ?? "");
    } else {
      const response = await fetch(ORIGIN + "/api/auth/api-token", { headers });
      status = response.status;
      body = await response.text();
    }
  } catch (error) {
    throw new Error("Réseau indisponible : " + (error && error.message ? error.message : error));
  }

  if (status < 200 || status >= 300) {
    if (/just a moment|cf-chl|attention required/i.test(body)) {
      throw authError("Cloudflare bloque l'application (HTTP " + status + ").");
    }
    // Une panne ou une surcharge du serveur ne veut pas dire que la session a
    // expiré : ne pas renvoyer l'utilisateur à l'écran de connexion.
    if (status === 0 || status === 408 || status === 429 || status >= 500) {
      throw new Error("Réseau indisponible : le service de connexion ne répond pas (HTTP " + status + ").");
    }
    throw authError("Session refusée. Reconnecte-toi (HTTP " + status + ").");
  }

  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw authError("Réponse illisible : session invalide ?");
  }
  if (!data || typeof data.accessToken !== "string" || !data.accessToken) {
    throw authError("Aucun jeton reçu : session expirée ?");
  }

  if (session !== store.session) throw authError("Compte modifié. Reconnecte-toi.");
  auth.accessToken = data.accessToken;
  auth.expiresAt = data.expiresAt
    ? Number(data.expiresAt) * 1000
    : Date.now() + (Number(data.expiresIn) || 300) * 1000;
  return auth.accessToken;
}

// CapacitorHttp remplace window.fetch par un appel natif qui renvoie toute la réponse d'un coup.
// Pour le flux SSE, passer par le plugin natif ChatStream (iPhone et Android) :
// le fetch WebView part de l'origine https://localhost, que l'API refuse en
// CORS (403 sur le préflight), donc il échouait à chaque message sur Android.
async function streamingFetch(url, options) {
  const platform = window.Capacitor?.getPlatform?.();
  if (platform === 'ios' || platform === 'android') return nativeStreamingFetch(url, options);
  const webFetch = window.CapacitorWebFetch;
  if (typeof webFetch === "function" && webFetch !== window.fetch) {
    const headers = { ...options.headers };
    for (const name of ["User-Agent", "Origin", "Referer", "Cookie"]) delete headers[name];
    // Un POST peut déjà avoir été accepté : en cas d'échec, ne pas lancer une seconde génération.
    const response = await webFetch(url, { ...options, headers });
    if (response.status === 0) throw new TypeError("Flux direct interrompu.");
    return response;
  }
  return fetch(url, options);
}

async function nativeStreamingFetch(url, options) {
  const plugin = window.Capacitor.Plugins?.ChatStream;
  if (!plugin || typeof plugin.start !== 'function' || typeof plugin.read !== 'function' || typeof plugin.cancel !== 'function') {
    throw Object.assign(new Error('Le module de réponse natif est indisponible. Ferme puis rouvre l’app après sa mise à jour.'), {localPlugin:true});
  }
  const failure = result => Object.assign(new TypeError(result.error || 'Connexion interrompue.'), { backgrounded: result.backgrounded === true });
  const android = window.Capacitor.getPlatform?.() === "android";
  const requestId = android && typeof makeId === "function" ? makeId() : null;
  if (requestId) nativeStreamingFetch.activeId = requestId;
  let result;
  try {
    result = await plugin.start({url, method:options.method || 'POST', headers:options.headers, body:options.body, ...(requestId ? {requestId} : {})});
  } catch (error) {
    if (nativeStreamingFetch.activeId === requestId) nativeStreamingFetch.activeId = null;
    throw error;
  }
  const release = () => {
    if (nativeStreamingFetch.activeId === requestId) nativeStreamingFetch.activeId = null;
  };
  if (!result.status) release();
  if (!result.status) throw failure(result);
  const reader = {
    async read() {
      const chunk = await plugin.read({id:result.id});
      if (chunk.done || chunk.error) release();
      if (chunk.error) throw failure(chunk);
      if (chunk.done) return {done:true};
      return {done:false, value:Uint8Array.from(atob(chunk.data), c=>c.charCodeAt(0))};
    },
    async cancel() { release(); await plugin.cancel({id:result.id}); }
  };
  return {status:result.status, ok:result.status>=200 && result.status<300,
    body:{getReader:()=>reader},
    async text() {
      const decoder=new TextDecoder(); let text='';
      while(true) { const chunk=await reader.read(); if(chunk.done) break; text+=decoder.decode(chunk.value,{stream:true}); }
      return text+decoder.decode();
    }
  };
}

// Envoi de pièce jointe en natif sur Android : le multipart reconstruit par
// CapacitorHttp à partir du FormData se faisait refuser (HTTP 405) par le
// serveur. Le plugin natif écrit le multipart directement, comme un
// navigateur. Renvoie {status, body} ; null si le plugin est absent.
// fieldName : nom du champ multipart (« file », ou « files » pour les skills).
async function nativeUpload(path, { fileName, mime, dataBase64, fieldName = "file" }, retried = false) {
  const plugin = window.Capacitor?.Plugins?.ChatStream;
  if (window.Capacitor?.getPlatform?.() !== "android" || !plugin || typeof plugin.upload !== "function") return null;
  const session = store.session;
  const token = await getAccessToken(retried);
  if (session !== store.session) throw authError("Compte modifié.");
  const result = await plugin.upload({
    url: API_URL + path,
    headers: {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      Authorization: "Bearer " + token,
      Origin: ORIGIN,
      ...clientHeaders()
    },
    fileName,
    mime,
    dataBase64,
    fieldName
  });
  if (session !== store.session) throw authError("Compte modifié.");
  if (Number(result.status) === 401 && !retried) {
    return nativeUpload(path, { fileName, mime, dataBase64, fieldName }, true);
  }
  return { status: Number(result.status) || 0, body: String(result.body || "") };
}

// Même contournement pour un formulaire contenant un seul fichier (import de
// skills). Renvoie null si le formulaire doit suivre le chemin habituel.
async function nativeFormResponse(path, form) {
  if (!onAndroid() || typeof blobToBase64 !== "function") return null;
  const entries = [...form.entries()];
  if (entries.length !== 1 || !(entries[0][1] instanceof Blob)) return null;
  const [fieldName, file] = entries[0];
  const fileName = file.name || "fichier";
  const result = await nativeUpload(path, {
    fileName,
    mime: file.type || (/\.md$/i.test(fileName) ? "text/markdown" : "application/octet-stream"),
    dataBase64: await blobToBase64(file),
    fieldName
  });
  if (!result) return null;
  return {
    status: result.status,
    ok: result.status >= 200 && result.status < 300,
    text: async () => result.body,
    json: async () => JSON.parse(result.body)
  };
}

async function apiFetch(path, { method = "GET", body, accept = "application/json", stream = false, signal } = {}, retried = false) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (isForm && method === "POST") {
    const native = await nativeFormResponse(path, body);
    if (native) return native;
  }
  const session = store.session;
  const token = await getAccessToken(retried);
  if (session !== store.session) throw authError("Compte modifié.");
  if (stream && stopRequested) throw new Error("Génération arrêtée.");
  const headers = {
    Accept: accept,
    Authorization: "Bearer " + token,
    Origin: ORIGIN,
    ...clientHeaders()
  };
  if (!isForm) headers["Content-Type"] = "application/json";
  const options = { method, body, headers, signal };
  const response = stream ? await streamingFetch(API_URL + path, options) : await fetch(API_URL + path, options);
  if (session !== store.session) throw authError("Compte modifié.");
  if (response.status === 401 && !retried) {
    if (stream && response.body?.getReader) await response.body.getReader().cancel().catch(()=>{});
    return apiFetch(path, { method, body, accept, stream, signal }, true);
  }
  return response;
}
