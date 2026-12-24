"use strict";

// Canvas : un espace plein écran pour les pages, jeux et dessins écrits par l'assistant.
// Onglet Code (écrit en direct) et onglet Aperçu (la page fonctionne vraiment).
// L'aperçu tourne dans une iframe isolée : origine opaque, aucun accès au compte,
// aux discussions ni aux modules natifs. Ne jamais ajouter allow-same-origin (accès à
// l'application) ni allow-modals (prompt() est un canal du pont Capacitor).

const CANVAS_SANDBOX = "allow-scripts allow-forms allow-pointer-lock";
const CANVAS_TAG = "[Canvas FranceStudent]";
const CANVAS_REQUEST = "\n\n[Demande]\n";
const CANVAS_LIVE = "canvas-live";
const CANVAS_CDN = "https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com";
const CANVAS_DATA_MAX = 50000;
const CANVAS_HIGHLIGHT_MAX = 150000;

const CANVAS_INSTRUCTION = CANVAS_TAG + ` L’application ouvre ton code dans un canvas sur téléphone : un onglet Code et un aperçu interactif. Si la demande porte sur un jeu, un site, une appli ou autre chose à afficher, réponds par une phrase courte, puis UN SEUL bloc de code html avec la page complète, puis deux phrases au maximum. Sinon, réponds normalement, sans ce bloc.
Règles du bloc :
- Première ligne : <!-- nom-court.html -->, puis <!DOCTYPE html> et un <title> clair. Pour une modification, garde le même nom et redonne toujours le code entier, jamais un extrait ni « … ».
- Tout tient dans cette page : CSS dans <style>, JavaScript dans <script>. N’utilise une bibliothèque que si elle est indispensable, depuis cdn.jsdelivr.net, unpkg.com ou cdnjs.cloudflare.com.
- Écran tactile d’abord : adapté dès 320 px de large, en portrait et en paysage, boutons d’au moins 44 px. Pour un jeu, ajoute des commandes tactiles visibles en plus du clavier, touch-action: none sur la zone de jeu, un score, une pause et un bouton Rejouer.
- Pour recommencer, remets l’état à zéro sans recharger la page. N’utilise pas alert, confirm ni prompt : affiche les messages dans la page. localStorage est disponible pour un meilleur score.
- Le code doit fonctionner du premier coup : vérifie l’initialisation, la boucle, les collisions et la fin de partie. Soigne l’apparence et écris les textes dans la langue de la demande.`;

// Canvas demandé depuis le menu + (jusqu'à sa désactivation ou la fermeture de l'application).
let canvasMode = false;
// Demande envoyée depuis le canvas : {item}. Sert uniquement pendant l'envoi.
let canvasForced = null;
// Canvas affiché, ou null.
let canvasView = null;
// Réponse en cours : {conversation, wanted, dismissed}.
let canvasLive = null;
let canvasSaveTimer = null;

// ---------- Reconnaître une demande ----------

const CANVAS_VERB_RE = /\b(?:cree[rsz]?|genere[rsz]?|fais|faire|fait|fabrique[rsz]?|developpe[rsz]?|code[rsz]?|programme[rsz]?|realise[rsz]?|construi[st]|construire|imagine[rsz]?|invente[rsz]?|veux|voudrais|aimerais|make|build|create|generate)\b/;
const CANVAS_THING_RE = /\b(?:un|une|mon|ma|notre|le|la|an?)\s+(?:\S+\s+){0,2}?(?:mini[- ]?jeu|jeu|game|site|page web|landing page|appli|application|web ?app|simulateur|calculatrice|minuteur|chronometre|animation|tableau de bord|dashboard|to-?do ?list|horloge|canvas)\b|\bpage html\b|\ben html\b/;
const CANVAS_GAME_RE = /\b(?:snake|tetris|pong|morpion|flappy bird|pac-?man|2048|casse-briques?|demineur|space invaders|puissance 4)\b/;
const CANVAS_OTHER_RE = /\b(?:python|pygame|java|kotlin|swift|unity|godot|scratch|arduino|php|flutter|react native|jeu de (?:mots?|societe|role|plateau))\b|c\+\+|c#/;
const CANVAS_QUESTION_RE = /^\W*(?:comment|pourquoi|c.est quoi|qu.est|est-ce|explique|quel)/;
const CANVAS_CHANGE_RE = /\b(?:ajoute|modifie|change|corrige|ameliore|remplace|enleve|retire|supprime|mets|met|rends|fais|augmente|reduis|agrandis|continue|refais|recommence|remets|plus|moins|bug|marche|fonctionne|couleurs?|niveaux?)\b/;

function canvasNorm(text) {
  return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function detectsCanvasRequest(text) {
  const value = canvasNorm(text);
  return !CANVAS_QUESTION_RE.test(value) && !CANVAS_OTHER_RE.test(value) && CANVAS_VERB_RE.test(value) &&
    (CANVAS_THING_RE.test(value) || CANVAS_GAME_RE.test(value));
}

function isCanvasFollowup(text, conversation) {
  const value = canvasNorm(text);
  if (CANVAS_QUESTION_RE.test(value) || !CANVAS_CHANGE_RE.test(value)) return false;
  const messages = conversation?.messages || [];
  let index = messages.length - 1;
  while (index >= 0 && messages[index].role !== "assistant") index--;
  return index >= 0 && listCanvases({messages:[messages[index]]}).length > 0;
}

function isCanvasPrompt(text) {
  return String(text || "").startsWith(CANVAS_TAG);
}

function canvasWanted(text) {
  if (canvasForced) return true;
  if (store.imageMode === true) return false;
  return canvasMode || detectsCanvasRequest(text) || isCanvasFollowup(text, currentConversation());
}

// Consigne placée devant le message envoyé. Le message affiché reste celui de l'utilisateur.
function canvasPrefix() {
  const conversation = currentConversation();
  const items = listCanvases(conversation);
  const latest = items[items.length - 1];
  const base = canvasForced?.item || latest;
  // L'assistant connaît déjà la dernière version, sauf après un changement de modèle
  // ou une modification de message, qui ouvrent une nouvelle discussion sur le serveur.
  const known = Boolean(conversation?.chatId) && sameCanvas(base, latest);
  const code = base && !known ? "\n\nVersion à modifier :\n```" + base.kind + "\n" + base.code + "\n```" : "";
  return CANVAS_INSTRUCTION + code + CANVAS_REQUEST;
}

// Une discussion rechargée depuis le serveur contient la consigne : ne montrer que la demande.
function tidyCanvasMessages(conversation) {
  for (const message of conversation?.messages || []) {
    if (message.role !== "user" || !isCanvasPrompt(message.content)) continue;
    const start = message.content.indexOf(CANVAS_REQUEST);
    if (start < 0) continue;
    const recap = "[Nouveau message de l'utilisateur]\n";
    let shown = message.content.slice(start + CANVAS_REQUEST.length);
    if (shown.startsWith("[Contexte de la conversation") && shown.includes(recap)) {
      shown = shown.slice(shown.lastIndexOf(recap) + recap.length);
    }
    if (!message.prompt) message.prompt = message.content;
    message.content = shown;
  }
}

// ---------- Lire le code dans une réponse ----------

// Même découpage que renderMarkdown : {text} ou {lang, fence, code, open}.
function canvasSegments(source) {
  const segments = [];
  let text = [];
  let code = null;
  const flush = () => {
    if (text.length) segments.push({text:text.join("\n")});
    text = [];
  };
  for (const line of String(source || "").replace(/\r\n?/g, "\n").split("\n")) {
    if (code) {
      const trimmed = line.trim();
      if (trimmed.length >= code.fence.length && trimmed === code.fence[0].repeat(trimmed.length)) {
        segments.push({lang:code.lang, fence:code.fence, code:code.lines.join("\n"), open:false});
        code = null;
      } else code.lines.push(line);
      continue;
    }
    const fence = /^\s*(`{3,}|~{3,})\s*([\w#+.-]*)/.exec(line);
    if (fence) {
      flush();
      code = {fence:fence[1], lang:fence[2], lines:[]};
    } else text.push(line);
  }
  flush();
  if (code) segments.push({lang:code.lang, fence:code.fence, code:code.lines.join("\n"), open:true});
  return segments;
}

// "html", "svg" ou "" : un court extrait de cours reste un bloc de code ordinaire.
function canvasKind(lang, code) {
  const language = String(lang || "").toLowerCase();
  if (!/^(?:html?|xhtml|svg|xml|)$/.test(language)) return "";
  if (language === "svg" || /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(code)) {
    return /<svg[\s>]/i.test(code) ? "svg" : "";
  }
  if (/<(?:!doctype\s+html|html[\s>])/i.test(code.slice(0, 600))) return "html";
  return /^x?html?$/.test(language) && /<(?:script|style|canvas)[\s>]/i.test(code) ? "html" : "";
}

function canvasTitle(code, kind, name) {
  const found = /<title[^>]*>([^<]{1,120})/i.exec(code);
  const title = found ? found[1].replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;|&apos;/g, "’").replace(/\s+/g, " ").trim() : "";
  if (title) return title;
  const base = String(name || "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  return base ? base[0].toUpperCase() + base.slice(1) : kind === "svg" ? "Dessin" : "Page web";
}

function listCanvases(conversation) {
  const items = [];
  (conversation?.messages || []).forEach((message, messageIndex) => {
    if (message.role !== "assistant" || !/`{3}|~{3}/.test(message.content || "")) return;
    const files = [];
    let pos = 0;
    for (const segment of canvasSegments(message.content)) {
      if (segment.code === undefined) continue;
      const kind = canvasKind(segment.lang, segment.code);
      const name = fileNameFromCode(segment.code, kind || segment.lang);
      if (kind) {
        items.push({messageIndex, pos:pos++, kind, code:segment.code, open:segment.open, name, files,
          key:(name || "canvas." + kind).toLowerCase(), title:canvasTitle(segment.code, kind, name)});
      } else if (/^(?:css|js|javascript)$/i.test(segment.lang)) {
        files.push({kind:segment.lang.toLowerCase() === "css" ? "css" : "js", name, code:segment.code});
      }
    }
  });
  return items;
}

function sameCanvas(a, b) {
  return Boolean(a && b) && a.messageIndex === b.messageIndex && a.pos === b.pos;
}

function canvasFileName(item) {
  if (item.name) return item.name;
  const base = canvasNorm(item.title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return (base || "page") + "." + item.kind;
}

// Certains modèles séparent quand même CSS et JavaScript : les réunir dans la page.
function canvasSource(item) {
  let code = item.code;
  if (item.kind !== "html" || !item.files.length) return code;
  const local = url => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);
  const pick = (kind, url) => {
    const list = item.files.filter(file => file.kind === kind);
    const base = url.split(/[?#]/)[0].split("/").pop().toLowerCase();
    return list.find(file => file.name.toLowerCase() === base) || (list.length === 1 ? list[0] : null);
  };
  code = code.replace(/<link\b[^>]*>/gi, tag => {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const css = href && /stylesheet/i.test(tag) && local(href) ? pick("css", href) : null;
    return css ? "<style>\n" + css.code + "\n</style>" : tag;
  });
  const scripts = [];
  code = code.replace(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi, (tag, src) => {
    const js = local(src) ? pick("js", src) : null;
    if (!js) return tag;
    const type = /type\s*=\s*["']module/i.test(tag) ? ' type="module"' : "";
    scripts.push("<script" + type + ">\n" + js.code.replace(/<\/script/gi, "<\\/script") + "\n</script>");
    return "";
  });
  if (!scripts.length) return code;
  const end = code.toLowerCase().lastIndexOf("</body>");
  return end < 0 ? code + scripts.join("\n") : code.slice(0, end) + scripts.join("\n") + code.slice(end);
}

// ---------- Aperçu isolé ----------

// Exécutée dans l'iframe avant la page. Son texte est mis sur une seule ligne :
// pas de commentaire // ici, et un point-virgule après chaque instruction.
function canvasRuntime(token, saved) {
  const host = window.parent;
  const tell = (type, data) => { try { host.postMessage({canvas:token, type:type, data:data}, "*"); } catch (error) { return; } };
  const define = (target, name, descriptor) => { try { Object.defineProperty(target, name, Object.assign({configurable:true}, descriptor)); } catch (error) { return; } };
  const words = value => {
    try { return value instanceof Error ? value.name + ": " + value.message : value && typeof value === "object" ? JSON.stringify(value) : String(value); }
    catch (error) { return "Erreur"; }
  };
  for (const name of ["androidBridge", "CapacitorCookiesAndroidInterface", "CapacitorHttpAndroidInterface"]) {
    if (name in window) define(window, name, {value:undefined});
  }
  window.addEventListener("error", event => {
    const target = event.target;
    if (target && target !== window && target.tagName) return tell("error", "Ressource introuvable : " + String(target.src || target.href || target.tagName).slice(0, 200));
    if (/ResizeObserver loop/.test(event.message)) return;
    tell("error", event.message + (event.lineno ? " (ligne " + event.lineno + ")" : ""));
  }, true);
  window.addEventListener("unhandledrejection", event => tell("error", words(event.reason)));
  const consoleError = console.error;
  console.error = (...args) => { tell("error", args.map(words).join(" ")); consoleError.apply(console, args); };
  const storage = (initial, changed) => {
    const values = Object.assign(Object.create(null), initial);
    const api = {
      getItem:key => String(key) in values ? values[String(key)] : null,
      setItem:(key, value) => { values[String(key)] = String(value); changed(values); },
      removeItem:key => { delete values[String(key)]; changed(values); },
      clear:() => { for (const key of Object.keys(values)) delete values[key]; changed(values); },
      key:index => { const key = Object.keys(values)[index]; return key === undefined ? null : key; }
    };
    return new Proxy(api, {
      get:(target, key) => key === "length" ? Object.keys(values).length : Object.prototype.hasOwnProperty.call(target, key) ? target[key] : typeof key === "string" ? values[key] : undefined,
      set:(target, key, value) => { target.setItem(key, value); return true; },
      has:(target, key) => key in target || key in values,
      deleteProperty:(target, key) => { target.removeItem(key); return true; },
      ownKeys:() => Object.keys(values),
      getOwnPropertyDescriptor:(target, key) => key in values ? {value:values[key], writable:true, enumerable:true, configurable:true} : undefined
    });
  };
  let timer = 0;
  const save = values => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; tell("store", Object.assign({}, values)); }, 250);
  };
  define(window, "localStorage", {value:storage(saved, save)});
  define(window, "sessionStorage", {value:storage({}, () => {})});
  define(document, "cookie", {get:() => "", set:() => {}});
  const notice = text => {
    const box = document.createElement("div");
    box.setAttribute("role", "alert");
    box.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;padding:14px 16px;border-radius:14px;background:#152341;color:#fff;font:16px/1.4 system-ui,sans-serif;white-space:pre-wrap;box-shadow:0 8px 30px #0006";
    box.textContent = String(text);
    box.onclick = () => box.remove();
    const show = () => { document.body.appendChild(box); setTimeout(() => box.remove(), 4000); };
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
  };
  window.alert = text => notice(text === undefined ? "" : text);
  window.confirm = () => true;
  window.prompt = (text, fallback) => fallback === undefined ? "" : String(fallback);
  window.addEventListener("click", event => {
    const link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (!link || event.defaultPrevented) return;
    const href = link.getAttribute("href") || "";
    if (/^javascript:/i.test(href)) return;
    event.preventDefault();
    if (href[0] !== "#") return notice("Lien désactivé dans l’aperçu : " + href.slice(0, 200));
    const target = href.length > 1 ? document.getElementById(href.slice(1)) : null;
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
  });
  window.addEventListener("load", () => tell("ready", null));
}

function canvasDocument(source, kind, token, data) {
  const csp = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data: " + CANVAS_CDN +
    "; style-src 'unsafe-inline' https:; img-src data: blob: https:; media-src data: blob: https:; font-src data: https:" +
    "; connect-src data: blob: " + CANVAS_CDN + "; worker-src blob: data:; form-action 'none'; base-uri 'none'";
  const script = "(" + canvasRuntime.toString().replace(/\r?\n\s*/g, " ") + ")(" + JSON.stringify(token) + "," +
    JSON.stringify(data || {}).replace(/</g, "\\u003c") + ");";
  const style = kind === "svg" ? "<style>body{margin:0;min-height:100vh;display:grid;place-items:center}svg{max-width:100%;max-height:100vh}</style>" : "";
  const head = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype[^>]*>)?/i.exec(source)[0];
  // Mêmes numéros de ligne que dans l'onglet Code, pour que les erreurs soient justes.
  return '<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><script>' + script + "</script>" + style +
    head.replace(/[^\n]/g, "") + source.slice(head.length);
}

function loadCanvasPreview() {
  const view = canvasView;
  view.errors = [];
  view.token = makeId();
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", CANVAS_SANDBOX);
  frame.setAttribute("allow", "autoplay; gamepad; accelerometer; gyroscope");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = "Aperçu : " + view.item.title;
  frame.srcdoc = canvasDocument(canvasSource(view.item), view.item.kind, view.token, view.conversation.canvasData?.[view.item.key]);
  view.frame = frame;
  $("canvas-preview").replaceChildren(frame);
}

function receiveCanvasMessage(event) {
  const view = canvasView;
  const data = event.data;
  if (!view?.frame || event.source !== view.frame.contentWindow || !data || data.canvas !== view.token) return;
  if (data.type === "ready") view.frame.dataset.ready = "true";
  if (data.type === "error" && view.errors.length < 20) {
    const text = String(data.data || "").replace(/\s+/g, " ").trim().slice(0, 400);
    if (text && !view.errors.includes(text)) view.errors.push(text);
    paintCanvas();
  }
  if (data.type === "store") keepCanvasData(view, data.data);
}

// Meilleur score, réglages… : conservés avec la discussion, sur ce téléphone.
function keepCanvasData(view, data) {
  const clean = Object.fromEntries(Object.entries(data && typeof data === "object" ? data : {})
    .filter(entry => typeof entry[1] === "string").slice(0, 200));
  if (JSON.stringify(clean).length > CANVAS_DATA_MAX) return;
  view.conversation.canvasData = {...view.conversation.canvasData, [view.item.key]:clean};
  clearTimeout(canvasSaveTimer);
  canvasSaveTimer = setTimeout(saveCanvasData, 800);
}

function saveCanvasData() {
  clearTimeout(canvasSaveTimer);
  canvasSaveTimer = null;
  saveStore();
}

// ---------- Panneau ----------

function canvasIcon(path) {
  return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>";
}

const CANVAS_ICONS = {
  close:'<path d="M18 6 6 18M6 6l12 12"/>',
  previous:'<path d="m15 6-6 6 6 6"/>',
  next:'<path d="m9 6 6 6-6 6"/>',
  full:'<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  reload:'<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  copy:'<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  save:'<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  share:'<path d="M12 15V3m-4 4 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  send:'<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
  stop:'<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  canvas:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18m-11 3-2 2.5 2 2.5m4-5 2 2.5-2 2.5"/>'
};

function buildCanvasPanel() {
  const button = (id, icon, label) => '<button type="button" id="' + id + '" class="canvas-btn icon-only" title="' + label + '" aria-label="' + label + '">' + canvasIcon(CANVAS_ICONS[icon]) + "</button>";
  const panel = document.createElement("section");
  panel.id = "canvas-panel";
  panel.className = "canvas-panel";
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "canvas-title");
  panel.innerHTML = '<header class="canvas-top"><div class="canvas-head">' + button("canvas-close", "close", "Fermer le canvas") +
    '<div class="canvas-name"><strong id="canvas-title"></strong><span id="canvas-status" role="status"></span></div>' +
    button("canvas-previous", "previous", "Version précédente") + button("canvas-next", "next", "Version suivante") +
    button("canvas-full", "full", "Plein écran") + '</div><div class="canvas-bar">' +
    '<div class="canvas-tabs" role="tablist" aria-label="Affichage"><button type="button" id="canvas-tab-preview" role="tab" aria-controls="canvas-preview">Aperçu</button>' +
    '<button type="button" id="canvas-tab-code" role="tab" aria-controls="canvas-code">Code</button></div><div class="canvas-tools">' +
    button("canvas-reload", "reload", "Relancer l’aperçu") + button("canvas-copy", "copy", "Copier le code") +
    button("canvas-save", "save", "Enregistrer la page") + button("canvas-share", "share", "Partager la page") + '</div></div></header>' +
    '<div class="canvas-view"><div id="canvas-preview" role="tabpanel" aria-labelledby="canvas-tab-preview"></div>' +
    '<pre id="canvas-code" role="tabpanel" aria-labelledby="canvas-tab-code" tabindex="0" hidden><code></code></pre></div>' +
    '<div id="canvas-problem" class="canvas-problem" role="alert" hidden><span></span><button type="button"></button></div>' +
    '<form id="canvas-form" class="canvas-form"><input id="canvas-input" type="text" autocomplete="off" enterkeyhint="send" aria-label="Modification à demander" placeholder="Demander une modification…">' +
    '<button type="submit" id="canvas-send" class="canvas-btn"></button></form>' +
    '<button type="button" id="canvas-exit" class="canvas-btn" title="Quitter le plein écran" aria-label="Quitter le plein écran" hidden>' + canvasIcon(CANVAS_ICONS.close) + "</button>";
  document.body.appendChild(panel);

  $("canvas-close").onclick = closeCanvas;
  $("canvas-previous").onclick = () => stepCanvas(-1);
  $("canvas-next").onclick = () => stepCanvas(1);
  $("canvas-full").onclick = () => setCanvasFull(true);
  $("canvas-exit").onclick = () => setCanvasFull(false);
  $("canvas-tab-preview").onclick = () => setCanvasTab("preview");
  $("canvas-tab-code").onclick = () => setCanvasTab("code");
  $("canvas-reload").onclick = () => {
    setCanvasTab("preview");
    loadCanvasPreview();
    paintCanvas();
  };
  $("canvas-copy").onclick = event => copyText(canvasSource(canvasView.item), event.currentTarget);
  $("canvas-save").onclick = event => exportCanvas(event.currentTarget, async (name, source) => {
    await saveFile(name, new TextEncoder().encode(source));
    showToast("Page enregistrée.");
  });
  $("canvas-share").onclick = event => exportCanvas(event.currentTarget, (name, source) =>
    shareBlob(name, new Blob([source], {type:canvasView.item.kind === "svg" ? "image/svg+xml" : "text/html"})));
  $("canvas-problem").querySelector("button").onclick = () => {
    const problem = canvasProblem();
    if (problem) canvasAsk(problem.request);
  };
  $("canvas-form").addEventListener("submit", event => {
    event.preventDefault();
    if (busy) return stopGeneration();
    const input = $("canvas-input");
    const text = input.value.trim();
    if (!text || !canvasAsk(text)) return;
    input.value = "";
    input.blur();
  });
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    leaveCanvas();
  });
  window.addEventListener("message", receiveCanvasMessage);
}

async function exportCanvas(button, action) {
  const item = canvasView?.item;
  if (!item) return;
  button.disabled = true;
  try { await action(canvasFileName(item), canvasSource(item)); }
  catch (error) {
    if (error?.name !== "AbortError" && !/annulé/i.test(error?.message || "")) showToast(error?.message || "Action impossible.", true);
  } finally { button.disabled = false; }
}

function showCanvasPanel(conversation) {
  if (canvasView) {
    canvasView.conversation = conversation;
    return;
  }
  const focused = document.activeElement;
  canvasView = {conversation, item:null, versions:[], tab:"preview", title:"Nouveau canvas", errors:[], frame:null, token:"",
    writing:false, waiting:false, full:false, lines:0, back:focused?.closest?.(".canvas-card") ? focused : null};
  closeMenus();
  focused?.blur?.();
  $("canvas-panel").hidden = false;
  $("app").inert = true;
  $("canvas-panel").focus({preventScroll:true});
}

function closeCanvas() {
  if (!canvasView) return;
  const {back} = canvasView;
  // Fermé pendant l'écriture : ne pas le rouvrir tout seul au fragment suivant.
  if (canvasLive) canvasLive.dismissed = true;
  if (canvasSaveTimer) saveCanvasData();
  setCanvasFull(false);
  canvasView = null;
  $("canvas-preview").replaceChildren();
  $("canvas-code").firstChild.textContent = "";
  $("canvas-panel").hidden = true;
  $("app").inert = false;
  if (back?.isConnected) back.focus({preventScroll:true});
}

// Bouton Retour : quitter d'abord le plein écran, puis le canvas.
function leaveCanvas() {
  if (canvasView?.full) setCanvasFull(false);
  else closeCanvas();
}

function setCanvasFull(on) {
  if (canvasView) canvasView.full = on;
  if (on) setCanvasTab("preview");
  $("canvas-panel").classList.toggle("is-full", on);
  $("canvas-exit").hidden = !on;
}

function setCanvasTab(tab) {
  if (!canvasView) return;
  canvasView.tab = tab;
  const code = tab === "code";
  // Le code recouvre l'aperçu sans le masquer : une taille nulle dérèglerait certains jeux.
  $("canvas-code").hidden = !code;
  $("canvas-preview").inert = code;
  $("canvas-tab-code").setAttribute("aria-selected", String(code));
  $("canvas-tab-preview").setAttribute("aria-selected", String(!code));
}

function openCanvas(conversation, messageIndex, pos, tab) {
  const items = listCanvases(conversation);
  const item = items.find(entry => sameCanvas(entry, {messageIndex, pos}));
  if (!item) return false;
  showCanvasPanel(conversation);
  const view = canvasView;
  view.item = item;
  view.title = item.title;
  view.versions = items.filter(entry => entry.key === item.key);
  view.writing = false;
  const code = $("canvas-code").firstChild;
  if (item.code.length > CANVAS_HIGHLIGHT_MAX) code.textContent = item.code;
  else code.innerHTML = highlightCode(item.code, item.kind);
  $("canvas-code").scrollTop = 0;
  setCanvasTab(tab || (item.open ? "code" : "preview"));
  loadCanvasPreview();
  paintCanvas();
  return true;
}

function stepCanvas(step) {
  const view = canvasView;
  const next = view?.versions[view.versions.findIndex(item => sameCanvas(item, view.item)) + step];
  if (next) openCanvas(view.conversation, next.messageIndex, next.pos, view.tab);
}

function canvasProblem() {
  const view = canvasView;
  if (!view?.item || view.writing || view.waiting) return null;
  if (view.item.open) return {text:"Le code s’arrête avant la fin.", action:"Terminer",
    request:"Le code s’est arrêté avant la fin. Redonne la page complète, en plus court si nécessaire."};
  if (!view.errors.length) return null;
  return {text:view.errors[0], action:"Corriger",
    request:"Corrige ces erreurs signalées par l’aperçu, puis redonne la page complète :\n- " + view.errors.slice(0, 3).join("\n- ")};
}

function paintCanvas() {
  const view = canvasView;
  if (!view) return;
  const working = view.writing || view.waiting;
  const total = view.versions.length;
  const index = view.versions.findIndex(item => sameCanvas(item, view.item));
  const status = view.writing ? "Écriture du code · " + view.lines + (view.lines > 1 ? " lignes" : " ligne")
    : view.waiting ? "L’assistant réfléchit…" : total > 1 ? "Version " + (index + 1) + " sur " + total : "Aperçu et code";
  $("canvas-title").textContent = view.title;
  // Ne pas faire relire chaque ligne écrite par un lecteur d'écran.
  $("canvas-status").setAttribute("aria-live", view.writing ? "off" : "polite");
  if ($("canvas-status").textContent !== status) $("canvas-status").textContent = status;
  $("canvas-panel").classList.toggle("is-working", working);
  for (const [id, disabled] of [["canvas-previous", index <= 0], ["canvas-next", index >= total - 1]]) {
    $(id).hidden = working || total < 2;
    $(id).disabled = disabled;
  }
  for (const id of ["canvas-tab-preview", "canvas-full", "canvas-reload", "canvas-copy", "canvas-save", "canvas-share"]) {
    $(id).disabled = view.writing || !view.item;
  }
  const problem = canvasProblem();
  const bar = $("canvas-problem");
  bar.hidden = !problem;
  if (problem) {
    bar.querySelector("span").textContent = problem.text;
    bar.querySelector("button").textContent = problem.action;
  }
  const send = $("canvas-send");
  const label = working ? "Arrêter la génération" : "Envoyer la demande";
  if (send.title !== label) {
    send.title = label;
    send.setAttribute("aria-label", label);
    send.innerHTML = canvasIcon(working ? CANVAS_ICONS.stop : CANVAS_ICONS.send);
  }
}

// ---------- Demander une modification depuis le canvas ----------

function canvasAsk(text) {
  const view = canvasView;
  if (!view || busy) return false;
  if (currentConversation() !== view.conversation || view.conversation.pendingResponse) {
    showToast("Reprends d’abord la réponse en cours dans la discussion.");
    return false;
  }
  if (store.imageMode || store.studyMode) {
    store.imageMode = false;
    store.studyMode = "";
    renderToggles();
  }
  // Même envoi que la discussion. Le brouillon et les pièces jointes en attente sont remis ensuite.
  const prompt = $("prompt");
  const draft = prompt.value;
  const files = pendingFiles;
  canvasForced = {item:view.item};
  pendingFiles = [];
  prompt.value = text;
  try {
    sendMessage().catch(error => showToast(friendlyError(error), true));
  } finally {
    canvasForced = null;
    prompt.value = draft;
    pendingFiles = files;
    renderAttachments();
    resizePrompt();
    updateSendButton();
  }
  return true;
}

// ---------- Suivre une réponse en cours ----------

// Montre le code dans le canvas et renvoie un texte court pour la discussion :
// une carte remplace les centaines de lignes, sans ralentir l'affichage.
function followCanvas(live, text) {
  let last = null;
  const shown = canvasSegments(text).map(segment => {
    if (segment.code === undefined) return segment.text;
    const kind = canvasKind(segment.lang, segment.code);
    if (!kind) return segment.fence + segment.lang + "\n" + segment.code + (segment.open ? "" : "\n" + segment.fence);
    const name = fileNameFromCode(segment.code, kind);
    last = {code:segment.code, title:canvasTitle(segment.code, kind, name), lines:segment.code.split("\n").length, open:segment.open};
    return "```" + CANVAS_LIVE + "\n" + JSON.stringify({title:last.title, lines:last.lines, open:last.open}) + "\n```";
  });
  if (!last) return text;
  showCanvasWriting(live, last);
  return shown.join("\n");
}

function showCanvasWriting(live, writing) {
  if (!canvasView) {
    if (!live.wanted || live.dismissed || currentId !== live.conversation.id) return;
    showCanvasPanel(live.conversation);
  } else if (canvasView.conversation !== live.conversation) return;
  const view = canvasView;
  if (!view.writing) {
    setCanvasFull(false);
    setCanvasTab("code");
  }
  view.writing = true;
  view.waiting = false;
  view.title = writing.title;
  view.lines = writing.lines;
  const box = $("canvas-code");
  const following = box.scrollHeight - box.clientHeight - box.scrollTop < 120;
  box.firstChild.textContent = writing.code;
  if (following) box.scrollTop = box.scrollHeight;
  paintCanvas();
}

function finishCanvas(conversation) {
  const view = canvasView;
  if (!view || view.conversation !== conversation) return;
  view.writing = view.waiting = false;
  if (currentId !== conversation.id) return closeCanvas();
  const last = conversation.messages.length - 1;
  const items = listCanvases(conversation);
  const fresh = items.filter(item => item.messageIndex === last).pop();
  if (fresh) {
    openCanvas(conversation, last, fresh.pos);
    return;
  }
  const kept = items.find(item => sameCanvas(item, view.item) && item.code === view.item.code) || items[items.length - 1];
  if (!kept) return closeCanvas();
  if (view.frame && sameCanvas(kept, view.item) && kept.code === view.item.code && view.title === kept.title) paintCanvas();
  else openCanvas(conversation, kept.messageIndex, kept.pos);
  showToast(conversation.messages[last]?.role === "error"
    ? "La demande n’a pas abouti. Le détail est dans la discussion."
    : "L’assistant a répondu dans la discussion, sans nouvelle version.");
}

// ---------- Carte dans la discussion ----------

function canvasCardHtml(title, detail, writing) {
  return '<button type="button" class="canvas-card' + (writing ? " is-writing" : "") + '"><span class="canvas-card-icon">' + canvasIcon(CANVAS_ICONS.canvas) +
    '</span><span class="canvas-card-text"><strong>' + escapeHtml(title) + "</strong><span>" + escapeHtml(detail) + "</span></span></button>";
}

function canvasBlockHtml(code, lang, open) {
  if (lang === CANVAS_LIVE) {
    try {
      const {title, lines, open:writing} = JSON.parse(code);
      return canvasCardHtml(String(title), writing ? "Écriture du code · " + Number(lines) + (lines > 1 ? " lignes" : " ligne") : "Ouvrir l’aperçu et le code", writing);
    } catch { return ""; }
  }
  const kind = canvasKind(lang, code);
  if (!kind) return "";
  return canvasCardHtml(canvasTitle(code, kind, fileNameFromCode(code, kind)), open ? "Code incomplet · ouvrir" : "Ouvrir l’aperçu et le code", false);
}

function clickCanvasCard(event) {
  const card = event.target.closest?.(".canvas-card");
  if (!card) return;
  const conversation = currentConversation();
  const row = card.closest(".message");
  if (!conversation || !row) return;
  if (row.dataset.index === undefined) {
    // Réponse encore en cours d'écriture.
    if (canvasLive?.conversation !== conversation) return;
    canvasLive.dismissed = false;
    canvasLive.wanted = true;
    canvasLive.refresh?.();
    return;
  }
  const cards = Array.from(row.querySelectorAll(".bubble .canvas-card"));
  if (!busy) openCanvas(conversation, Number(row.dataset.index), cards.indexOf(card));
  else showToast("Attends la fin de la réponse pour ouvrir ce canvas.");
}

// ---------- Branchement sur l'application ----------

function paintCanvasToggle() {
  const button = $("toggle-canvas");
  if (!button) return;
  button.setAttribute("aria-pressed", String(canvasMode));
  button.setAttribute("aria-checked", String(canvasMode));
  button.title = canvasMode ? "Désactiver le canvas" : "Créer un jeu, un site ou une appli avec aperçu";
  if (!canvasMode) return;
  const attach = $("attach");
  attach.classList.add("has-active-tools");
  const label = attach.title + (attach.title.includes("Actifs") ? ", Canvas" : ". Actifs : Canvas");
  attach.title = label;
  attach.setAttribute("aria-label", label);
}

function setupCanvasToggle() {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "toggle-canvas";
  button.className = "tool-button toggle";
  button.setAttribute("role", "menuitemcheckbox");
  button.innerHTML = canvasIcon(CANVAS_ICONS.canvas) + "<span>Canvas</span>";
  button.addEventListener("click", () => {
    canvasMode = !canvasMode;
    if (canvasMode) {
      store.imageMode = false;
      store.studyMode = "";
      saveStore();
    }
    renderToggles();
    if (!canvasMode) return;
    closeMenus();
    $("prompt").focus();
    showToast("Canvas activé : décris le jeu, le site ou l’appli à créer.");
  });
  $("toggle-web").before(button);
}

function setupCanvas() {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "canvas.css";
  document.head.appendChild(link);
  buildCanvasPanel();
  setupCanvasToggle();
  $("messages").addEventListener("click", clickCanvasCard);

  // Menu + : image, mode étudiant et canvas s'excluent.
  const originalToggles = renderToggles;
  renderToggles = function () {
    if (store.imageMode === true || STUDY_MODES[store.studyMode]) canvasMode = false;
    originalToggles();
  };
  const originalTools = renderComposerTools;
  renderComposerTools = function () {
    originalTools();
    paintCanvasToggle();
  };

  // Envoi : la consigne accompagne seulement les demandes concernées.
  const chosen = () => canvasMode || Boolean(canvasForced);
  const originalPrefix = filePromptPrefix;
  filePromptPrefix = text => canvasWanted(text) ? canvasPrefix() : originalPrefix(text);
  const originalStudy = detectStudyIntent;
  detectStudyIntent = text => chosen() ? "" : originalStudy(text);
  const originalPowerPoint = detectsPowerPointRequest;
  detectsPowerPointRequest = text => !chosen() && !/\b(?:site|page(?: web)?|appli(?:cation)?) de presentation\b/.test(canvasNorm(text)) && originalPowerPoint(text);
  const originalFollowup = isPowerPointFollowup;
  isPowerPointFollowup = (text, conversation) => !chosen() && originalFollowup(text, conversation);
  // Un jeu « avec des images » n'est pas une demande de création d'image.
  const originalImage = looksLikeImageRequest;
  looksLikeImageRequest = text => !isCanvasPrompt(text) && originalImage(text);
  const originalPrevious = needsPreviousImage;
  needsPreviousImage = text => !isCanvasPrompt(text) && originalPrevious(text);
  const originalImagePrefix = imagePromptPrefix;
  imagePromptPrefix = text => isCanvasPrompt(text) ? "" : originalImagePrefix(text);

  // Affichage.
  const originalCodeBlock = renderCodeBlock;
  renderCodeBlock = (code, lang, open, downloads) => canvasBlockHtml(code, lang, open) || originalCodeBlock(code, lang, open, downloads);
  const originalMessages = renderMessages;
  renderMessages = function () {
    tidyCanvasMessages(currentConversation());
    originalMessages();
    if (canvasView && currentConversation() !== canvasView.conversation) closeCanvas();
  };
  const originalLogin = showLogin;
  showLogin = function (message) {
    closeCanvas();
    originalLogin(message);
  };
  const originalBack = handleAndroidBack;
  handleAndroidBack = function () {
    if (!canvasView) return originalBack();
    leaveCanvas();
    return true;
  };

  // Réponse en cours.
  const originalTypewriter = createTypewriter;
  createTypewriter = function (onRender) {
    const live = canvasLive;
    if (!live) return originalTypewriter(onRender);
    let latest = "";
    live.refresh = () => followCanvas(live, latest);
    return originalTypewriter(text => {
      latest = text;
      let shown = text;
      try { shown = followCanvas(live, text); }
      catch (error) { console.warn("Canvas indisponible", error); }
      onRender(shown);
    });
  };
  const originalRun = runAssistant;
  runAssistant = async function (conversation, text, ...rest) {
    const live = {conversation, wanted:isCanvasPrompt(text || conversation.pendingResponse?.text), dismissed:false};
    canvasLive = live;
    if (canvasView?.conversation === conversation) {
      canvasView.waiting = true;
      paintCanvas();
    }
    try {
      return await originalRun(conversation, text, ...rest);
    } finally {
      if (canvasLive === live) canvasLive = null;
      finishCanvas(conversation);
    }
  };
}

// Les tests sans page chargent seulement les fonctions.
if (typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById("attach-menu")) {
  if (typeof handleAndroidBack === "function") setupCanvas();
  else document.addEventListener("DOMContentLoaded", setupCanvas);
}
