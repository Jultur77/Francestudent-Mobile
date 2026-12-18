"use strict";

// Anciens indicateurs de recherche, conservés pour les autres scripts qui pourraient les utiliser.
const WEB_SEARCH_CARD = '<div class="web-search-card"><span class="sk sk-line"></span><span class="sk sk-line short"></span><span class="sk-row"><span class="sk sk-dot"></span><span class="sk sk-line tiny"></span></span></div>';
const WEB_SEARCH_HTML = '<div class="web-search-indicator" role="status" aria-live="polite">' +
  '<div class="web-search-pill"><span class="web-search-globe" aria-hidden="true">' +
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>' +
  '<span class="web-search-spinner"></span></span><span class="web-search-label">Recherche sur le web…</span></div>' +
  '<div class="web-search-grid" aria-hidden="true">' + WEB_SEARCH_CARD + WEB_SEARCH_CARD + WEB_SEARCH_CARD + WEB_SEARCH_CARD + '</div></div>';

const SOURCES_GLOBE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';

// Feuille de style des animations en direct (recherche web, image, mode étudiant), chargée après app.css.
(function loadLiveStyles() {
  if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function") return;
  if (typeof document.getElementById === "function" && document.getElementById("fs-live-css")) return;
  const link = document.createElement("link");
  link.id = "fs-live-css";
  link.rel = "stylesheet";
  link.href = "live.css";
  document.head.appendChild(link);
})();

function sourceLabel(host) {
  const parts = String(host || "").split(".");
  if (parts.length < 2) return host || "";
  let i = parts.length - 2;
  if (parts.length >= 3 && parts[i].length <= 3) i -= 1;
  return parts[i] || host;
}

function sourceIcon(host) {
  const letter = escapeHtml((sourceLabel(host)[0] || "?").toUpperCase());
  return '<span class="source-icon"><span>' + letter + '</span><img src="https://www.google.com/s2/favicons?domain=' +
    encodeURIComponent(host) + '&amp;sz=64" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span>';
}

// Bloc « N sites consultés » : pilule + grille de cartes (3 cartes + « N autres sources » au-delà de 4).
function sourcesHtml(sources, searching) {
  const list = Array.isArray(sources) ? sources : [];
  const n = list.length;
  const label = searching
    ? "Recherche sur le web… · " + n + (n > 1 ? " sites" : " site")
    : n + (n > 1 ? " sites consultés" : " site consulté");
  const collapsed = n > 4;
  const cards = list.map((s, i) =>
    '<a class="source-card' + (collapsed && i >= 3 ? " extra" : "") + '" href="' + escapeHtml(s.url) + '" target="_blank" rel="noopener noreferrer"' +
    (s.title ? ' title="' + escapeHtml(s.title) + '"' : "") + '>' +
    '<span class="source-url">' + escapeHtml(s.url) + '</span>' +
    '<span class="source-meta">' + sourceIcon(s.host) + '<span class="source-name">' + escapeHtml(sourceLabel(s.host)) +
    '</span><span class="source-num">' + (i + 1) + '</span></span></a>').join("");
  const more = collapsed
    ? '<button type="button" class="source-card sources-more"><span class="source-icons">' +
      list.slice(3, 7).map(s => sourceIcon(s.host)).join("") + '</span><span class="source-url">' + (n - 3) + ' autres sources</span></button>'
    : "";
  return '<div class="sources-block open' + (searching ? " searching" : "") + '" role="status" aria-live="polite">' +
    '<button type="button" class="sources-pill" aria-expanded="true"><span class="web-search-globe" aria-hidden="true">' + SOURCES_GLOBE_SVG +
    (searching ? '<span class="web-search-spinner"></span>' : "") + '</span>' +
    '<span class="sources-label' + (searching ? " web-search-label" : "") + '">' + label + '</span>' +
    '<span class="source-icons">' + list.slice(0, 4).map(s => sourceIcon(s.host)).join("") + '</span>' +
    '<span class="sources-chevron" aria-hidden="true"></span></button>' +
    '<div class="sources-grid">' + cards + more + '</div></div>';
}

document.addEventListener("click", event => {
  const target = event.target;
  if (!target || typeof target.closest !== "function") return;
  const more = target.closest(".sources-more");
  if (more) {
    more.closest(".sources-block").classList.add("all");
    return;
  }
  const pill = target.closest(".sources-pill");
  if (pill) {
    const block = pill.closest(".sources-block");
    const open = block.classList.toggle("open");
    pill.setAttribute("aria-expanded", open ? "true" : "false");
  }
});

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

// Affichage progressif mot par mot : le texte reçu est la cible, on en dévoile une partie croissante.
function createTypewriter(onRender) {
  let target = "";
  let shown = 0;
  let timer = null;
  let finished = false;
  let resolveDone = null;
  // L'option Android « Supprimer les animations » active prefers-reduced-motion dans le WebView :
  // on garde quand même l'affichage mot par mot, qui n'est pas une animation de mouvement.
  const reduced = false;
  const advance = (from, words) => {
    let i = from;
    for (let w = 0; w < words && i < target.length; w++) {
      while (i < target.length && /\s/.test(target[i])) i++;
      while (i < target.length && !/\s/.test(target[i])) i++;
    }
    return i;
  };
  const done = () => {
    if (resolveDone) {
      const resolve = resolveDone;
      resolveDone = null;
      resolve();
    }
  };
  const tick = () => {
    timer = null;
    if (stopRequested && shown < target.length) {
      shown = target.length;
      onRender(target);
    }
    if (shown >= target.length) {
      if (finished) done();
      return;
    }
    const backlog = target.length - shown;
    const words = backlog > 2000 ? 14 : backlog > 800 ? 6 : backlog > 300 ? 3 : backlog > 120 ? 2 : 1;
    shown = advance(shown, words);
    onRender(target.slice(0, shown));
    timer = setTimeout(tick, 30);
  };
  return {
    push(text) {
      target = typeof text === "string" ? text : "";
      if (reduced) {
        shown = target.length;
        onRender(target);
        return;
      }
      if (!timer) timer = setTimeout(tick, 0);
    },
    finish() {
      finished = true;
      if (reduced || shown >= target.length) return Promise.resolve();
      return new Promise(resolve => {
        resolveDone = resolve;
        if (!timer) timer = setTimeout(tick, 0);
      });
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      shown = target.length;
      done();
    }
  };
}

// ---------- Mise à jour du texte sans tout recréer ----------
// Avant, la bulle était entièrement recréée (innerHTML) toutes les 30 ms pendant l'écriture :
// les animations (création du quiz, cartes) redémarraient en boucle et une réponse cochée
// dans un quiz pendant l'écriture était effacée. On ne remplace plus que ce qui a changé.

function studyNodeKey(node) {
  if (!node || node.nodeType !== 1 || !node.classList) return "";
  if (node.classList.contains("fs-study-loading")) return "load:" + (node.getAttribute("data-kind") || "");
  if (node.classList.contains("quiz-block")) return "quiz:" + (node.getAttribute("data-quiz") || "");
  if (node.classList.contains("cards-block")) return "cards:" + (node.getAttribute("data-deck") || "");
  return "";
}

function sameAttributes(a, b) {
  if (a.attributes.length !== b.attributes.length) return false;
  for (const attribute of Array.from(a.attributes)) {
    if (b.getAttribute(attribute.name) !== attribute.value) return false;
  }
  return true;
}

// Écran « Création du quiz » conservé : on met seulement à jour le compteur et la barre.
function syncStudyLoading(current, fresh) {
  const count = current.querySelector(".fs-study-count");
  const nextCount = fresh.querySelector(".fs-study-count");
  if (count && nextCount && count.textContent !== nextCount.textContent) count.textContent = nextCount.textContent;
  const bar = current.querySelector(".fs-study-bar > span");
  const nextBar = fresh.querySelector(".fs-study-bar > span");
  const style = nextBar ? nextBar.getAttribute("style") || "" : "";
  if (bar && nextBar && (bar.getAttribute("style") || "") !== style) bar.setAttribute("style", style);
}

function morphChildren(target, source, depth) {
  const next = Array.from(source.childNodes);
  for (let i = 0; i < next.length; i++) {
    const fresh = next[i];
    const current = target.childNodes[i];
    if (!current) {
      target.appendChild(fresh);
      continue;
    }
    if ((current.nodeType === 3 || current.nodeType === 8) && current.nodeType === fresh.nodeType) {
      if (current.nodeValue !== fresh.nodeValue) current.nodeValue = fresh.nodeValue;
      continue;
    }
    if (current.nodeType === 1 && fresh.nodeType === 1 && current.nodeName === fresh.nodeName) {
      const currentKey = studyNodeKey(current);
      const freshKey = studyNodeKey(fresh);
      if (currentKey || freshKey) {
        if (currentKey === freshKey) {
          if (currentKey.startsWith("load:")) syncStudyLoading(current, fresh);
          continue;
        }
      } else if (depth < 40 && sameAttributes(current, fresh)) {
        morphChildren(current, fresh, depth + 1);
        continue;
      }
    }
    target.replaceChild(fresh, current);
  }
  while (target.childNodes.length > next.length) target.removeChild(target.lastChild);
}

function patchBubble(bubble, html) {
  const template = typeof document.createElement === "function" ? document.createElement("template") : null;
  if (!template || !("content" in template)) {
    bubble.innerHTML = html;
    return;
  }
  template.innerHTML = html;
  morphChildren(bubble, template.content, 0);
}

// ---------- Écoute des étapes du flux (recherche web, création d'image) ----------
// stream.js ne transmet à l'interface qu'une partie des événements. On écoute en plus
// le nom des événements bruts pour afficher les étapes réelles, sans rien modifier au flux.
let liveStreamListener = null;
const LIVE_EVENT_RE = /web_?search|image_generation|partial_image/;

function tapStreamEvent(name, payload) {
  const text = String(payload || "");
  const typeMatch = /"type"\s*:\s*"([^"]{1,80})"/.exec(text.slice(0, 400));
  const kind = (String(name || "") + " " + (typeMatch ? typeMatch[1] : "")).toLowerCase();
  if (!LIVE_EVENT_RE.test(kind) && kind.indexOf("output_item") < 0) return;
  let data = null;
  // Les gros événements (image finale en base64) ne sont pas relus ici, sauf les aperçus partiels.
  if (text.length < 60000 || kind.indexOf("partial_image") >= 0) {
    try { data = JSON.parse(text); } catch {}
  }
  const item = data && (data.item || data.output_item);
  const itemType = item && typeof item.type === "string" ? item.type.toLowerCase() : "";
  const full = kind + " " + itemType;
  if (!LIVE_EVENT_RE.test(full)) return;
  liveStreamListener(full, data);
}

function installStreamTap() {
  if (installStreamTap.done || typeof createSseParser !== "function") return;
  const original = createSseParser;
  createSseParser = function (onEvent) {
    return original(function (name, payload, eventId) {
      if (liveStreamListener) {
        try { tapStreamEvent(name, payload); } catch {}
      }
      return onEvent(name, payload, eventId);
    });
  };
  installStreamTap.done = true;
}

// ---------- Statut « Recherche sur le web » ----------
function createLiveStatus(bubble, receivedLength) {
  let el = null;
  let mark = 0;
  let query = "";
  let list = [];
  let reading = false;
  let favCount = -1;
  const paint = () => {
    if (!el) return;
    el.classList.toggle("is-reading", reading);
    el.querySelector(".fs-status-label").textContent = reading ? "Lecture des résultats" : "Recherche sur le web";
    const n = list.length;
    el.querySelector(".fs-status-detail").textContent = query
      ? "« " + query + " »"
      : n ? n + (n > 1 ? " sites trouvés" : " site trouvé") : "";
    const shown = Math.min(n, 4);
    if (favCount !== shown) {
      favCount = shown;
      el.querySelector(".fs-status-favs").innerHTML = list.slice(0, 4).map(s => sourceIcon(s.host)).join("");
    }
  };
  const open = () => {
    if (el || !bubble.parentElement) return;
    el = document.createElement("div");
    el.className = "fs-status";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.innerHTML = '<span class="fs-status-icon" aria-hidden="true">' + SOURCES_GLOBE_SVG + '<span class="fs-status-ring"></span></span>' +
      '<span class="fs-status-text"><span class="fs-status-label"></span><span class="fs-status-detail"></span></span>' +
      '<span class="fs-status-favs"></span>';
    favCount = -1;
    mark = receivedLength();
    if (bubble.classList.contains("pending")) {
      bubble.before(el);
      bubble.classList.add("fs-quiet");
    } else {
      // Recherche lancée au milieu de la réponse : le statut s'affiche sous le texte déjà écrit.
      bubble.after(el);
    }
  };
  return {
    searching(q) {
      open();
      reading = false;
      if (q) query = String(q).slice(0, 120);
      paint();
      scrollToBottom();
    },
    searchDone(q) {
      open();
      reading = true;
      if (q) query = String(q).slice(0, 120);
      paint();
    },
    sources(next) {
      list = Array.isArray(next) ? next : [];
      paint();
    },
    active() {
      return !!el;
    },
    textMark() {
      return mark;
    },
    hide() {
      bubble.classList.remove("fs-quiet");
      if (!el) return;
      const node = el;
      el = null;
      node.classList.add("is-leaving");
      setTimeout(() => node.remove(), 220);
    }
  };
}

// Repli : si le flux n'a fourni aucune source, on lit le dernier message assistant enregistré sur le serveur
// (parts, webSearchDomains) pour retrouver les sites consultés.
async function fetchMessageSources(chatId) {
  if (!chatId) return [];
  try {
    const response = await apiFetch("/chats/" + encodeURIComponent(chatId));
    if (!response.ok) return [];
    const detail = await response.json().catch(() => null);
    const list = detail && Array.isArray(detail.chatMessages) ? detail.chatMessages.slice() : [];
    list.sort((a, b) => serverTime(a.createdAt) - serverTime(b.createdAt));
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (String(item && item.role || "").toLowerCase() !== "assistant") continue;
      const found = [];
      collectSourceUrls({ parts: item.parts, webSearchDomains: item.webSearchDomains }, found, new Set());
      return found;
    }
  } catch (error) {
    console.warn("Lecture des sources impossible :", error && error.message);
  }
  return [];
}

// ---------- Création d'image avec pourcentage ----------
// Le serveur n'envoie pas de pourcentage : il est estimé à partir du temps écoulé, de la durée
// moyenne des dernières images (mémorisée sur le téléphone) et des étapes réelles du flux
// (en cours, génération, aperçus partiels). Il n'atteint 100 % que quand l'image est reçue.
const IMAGE_GEN_HTML =
  '<span class="fs-imggen-preview" aria-hidden="true"></span>' +
  '<span class="fs-imggen-shimmer" aria-hidden="true"></span>' +
  '<span class="fs-imggen-center" role="status" aria-live="polite">' +
  '<span class="fs-imggen-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 9"/></svg></span>' +
  '<span class="fs-imggen-label">Création de l\'image</span></span>' +
  '<span class="fs-imggen-pct" aria-hidden="true">0 %</span>' +
  '<span class="fs-imggen-track" role="progressbar" aria-label="Progression estimée de l\'image" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></span>';

const IMAGE_TIME_KEY = "fs-image-gen-ms";
const IMAGE_STAGE_FLOOR = { queued: 3, generating: 10, rendered: 97 };

function expectedImageMs() {
  let saved = 0;
  try { saved = Number(localStorage.getItem(IMAGE_TIME_KEY)) || 0; } catch {}
  return Math.min(180000, Math.max(12000, saved || 40000));
}

function rememberImageMs(ms) {
  if (!(ms > 3000 && ms < 600000)) return;
  try {
    const old = Number(localStorage.getItem(IMAGE_TIME_KEY)) || ms;
    localStorage.setItem(IMAGE_TIME_KEY, String(Math.round(old * 0.6 + ms * 0.4)));
  } catch {}
}

function imagePlaceholder(bubble) {
  return bubble && bubble.parentElement ? bubble.parentElement.querySelector(".fs-imggen") : null;
}

function paintImageProgress(figure) {
  const p = figure && figure._progress;
  if (!p) return;
  const t = (Date.now() - p.start) / p.expected;
  // Monte vite au début, ralentit, puis avance très lentement si l'image prend plus de temps que prévu.
  const estimate = 95 * (1 - Math.exp(-3 * t)) + 4 * (1 - Math.exp(-t / 3));
  p.value = Math.min(p.done ? 100 : 99, Math.max(p.value, p.floor, estimate));
  const shown = Math.floor(p.value);
  if (shown === p.shown) return;
  p.shown = shown;
  const pct = figure.querySelector(".fs-imggen-pct");
  if (pct) pct.textContent = shown + " %";
  const track = figure.querySelector(".fs-imggen-track");
  if (track) {
    track.setAttribute("aria-valuenow", String(shown));
    const bar = track.querySelector("span");
    if (bar) bar.style.width = shown + "%";
  }
}

function imageProgressStage(bubble, stage, data) {
  const figure = imagePlaceholder(bubble);
  if (!figure || !figure._progress) return;
  const p = figure._progress;
  if (stage === "partial") {
    const index = Number(data && data.partial_image_index) || 0;
    p.floor = Math.max(p.floor, Math.min(92, 45 + index * 20));
    const b64 = data && typeof data.partial_image_b64 === "string" ? data.partial_image_b64 : "";
    const preview = figure.querySelector(".fs-imggen-preview");
    if (preview && b64.length > 100) {
      const src = b64.startsWith("data:") ? b64 : typeof rawImageDataUrl === "function" ? rawImageDataUrl(b64) : "data:image/png;base64," + b64;
      preview.style.backgroundImage = 'url("' + src + '")';
      preview.style.setProperty("--blur", Math.max(4, 22 - index * 8) + "px");
      figure.classList.add("has-preview");
    }
  } else if (IMAGE_STAGE_FLOOR[stage]) {
    p.floor = Math.max(p.floor, IMAGE_STAGE_FLOOR[stage]);
  }
  paintImageProgress(figure);
}

// Passe la carte à 100 % ; renvoie true si une carte de progression était affichée.
function finishImageProgress(bubble) {
  const figure = imagePlaceholder(bubble);
  if (!figure || !figure._progress) return false;
  const p = figure._progress;
  if (!p.done) {
    p.done = true;
    p.floor = 100;
    rememberImageMs(Date.now() - p.start);
  }
  paintImageProgress(figure);
  figure.classList.add("is-done");
  return true;
}

function showImageGenPlaceholder(bubble) {
  if (!bubble || !bubble.parentElement) return;
  let box = bubble.parentElement.querySelector(".generated-images");
  if (!box) {
    box = document.createElement("div");
    box.className = "generated-images";
    box._keys = new Set();
    bubble.after(box);
  }
  if (box.querySelector(".image-gen-placeholder")) return;
  const placeholder = document.createElement("figure");
  placeholder.className = "generated-image image-gen-placeholder fs-imggen";
  placeholder.innerHTML = IMAGE_GEN_HTML;
  placeholder._progress = { start: Date.now(), expected: expectedImageMs(), floor: 0, value: 0, shown: -1, done: false };
  box.appendChild(placeholder);
  paintImageProgress(placeholder);
  placeholder._timer = setInterval(() => {
    if (!placeholder.isConnected) {
      clearInterval(placeholder._timer);
      return;
    }
    paintImageProgress(placeholder);
  }, 200);
  scrollToBottom();
}

// force = true : retire aussi une carte à 100 % qui attend l'affichage de l'image.
function hideImageGenPlaceholder(bubble, force = false) {
  if (!bubble || !bubble.parentElement) return;
  const box = bubble.parentElement.querySelector(".generated-images");
  if (!box) return;
  const placeholder = box.querySelector(".image-gen-placeholder");
  if (placeholder) {
    if (placeholder.classList.contains("is-done") && !force) return;
    if (placeholder._timer) clearInterval(placeholder._timer);
    placeholder.remove();
  }
  if (!box.children.length) box.remove();
}

// Heuristique FR/EN : le message ressemble-t-il à une demande de création d'image ?
function looksLikeImageRequest(text) {
  const t = String(text || "").toLowerCase();
  if (!t) return false;
  const verb = /\b(g[ée]n[èe]re[rz]?|cr[ée]+[ez]?r?|dessine[rz]?|fais|faire|produi[st]|r[ée]alise[rz]?|imagine[rz]?|montre|make|draw|generate|create|paint|design|render|show me)\b/;
  const noun = /\b(images?|photos?|illustrations?|logos?|dessins?|affiches?|portraits?|pictures?|wallpapers?|fonds? d'[ée]cran|avatars?|ic[ôo]nes?|icons?|posters?|sch[ée]mas?)\b/;
  return verb.test(t) && noun.test(t);
}

async function runAssistant(conversation, text, images = [], resume = false) {
  if (resume && conversation.pendingResponse) {
    const index = conversation.pendingResponse.userIndex;
    if (Number.isInteger(index)) conversation.messages = conversation.messages.slice(0, index + 1);
    if (currentId === conversation.id) renderMessages();
  }
  if (!resume) conversation.pendingResponse = { text, startedAt: Date.now(), output: '', lastEventId: '', userIndex: conversation.messages.length - 1, owner: store.profile?.email || '' };
  saveStore();
  const powerpoint = typeof isPowerPointPrompt === "function" && isPowerPointPrompt(text);
  const bubble = appendMessage("assistant", "");
  bubble.innerHTML = TYPING_HTML;
  bubble.classList.add("pending");

  installStreamTap();
  // Longueur du texte reçu du serveur (pas forcément encore affiché par l'effet machine à écrire).
  let receivedLength = 0;
  const live = createLiveStatus(bubble, () => receivedLength);
  if (store.webSearch === true) live.searching("");

  // L'animation démarre dès l'envoi : mode Image forcé, ou demande d'image détectée en mode automatique.
  let guessedImage = !powerpoint && store.imageMode !== true && store.imageTool !== false && looksLikeImageRequest(text);
  if ((!powerpoint && store.imageMode === true) || guessedImage) {
    bubble.classList.add("image-generating");
    showImageGenPlaceholder(bubble);
  }

  busy = true;
  stopRequested = false;
  activeConversation = conversation;
  updateSendButton();

  let imageStartSeen = false;
  const markImageStart = () => {
    if (conversation.pendingResponse) conversation.pendingResponse.imageStarted = true;
    imageStartSeen = true;
    bubble.classList.add("image-generating");
    showImageGenPlaceholder(bubble);
  };
  let sources = resume ? conversation.pendingResponse?.sources || [] : [];
  const generatedImages = resume && conversation.pendingResponse?.lastEventId ? [...(conversation.pendingResponse.images || [])] : [];
  if (generatedImages.length) renderGeneratedImages(bubble, generatedImages);
  let sourcesBox = null;
  const renderSources = searchingNow => {
    if (!sources.length) return;
    if (!sourcesBox) {
      sourcesBox = document.createElement("div");
      sourcesBox.className = "sources-container";
      bubble.parentElement.insertBefore(sourcesBox, bubble);
    }
    const old = sourcesBox.querySelector(".sources-block");
    const wasClosed = old && !old.classList.contains("open");
    const wasAll = old && old.classList.contains("all");
    sourcesBox.innerHTML = sourcesHtml(sources, searchingNow);
    const block = sourcesBox.querySelector(".sources-block");
    if (wasClosed) {
      block.classList.remove("open");
      block.querySelector(".sources-pill").setAttribute("aria-expanded", "false");
    }
    if (wasAll) block.classList.add("all");
  };

  // Étapes réelles lues dans le flux : recherche web et création d'image.
  const onLiveEvent = (kind, data) => {
    if (stopRequested) return;
    if (/web_?search/.test(kind)) {
      const item = data && (data.item || data.output_item || data);
      const action = item && item.action;
      const query = action && typeof action.query === "string" ? action.query
        : data && typeof data.query === "string" ? data.query : "";
      if (/completed|\.done\b/.test(kind)) live.searchDone(query);
      else live.searching(query);
      return;
    }
    if (/image_generation|partial_image/.test(kind)) {
      if (/output_item\.done|\.completed/.test(kind)) {
        imageProgressStage(bubble, "rendered");
        return;
      }
      if (!imagePlaceholder(bubble)) markImageStart();
      if (/partial_image/.test(kind)) imageProgressStage(bubble, "partial", data);
      else if (/generating/.test(kind)) imageProgressStage(bubble, "generating");
      else imageProgressStage(bubble, "queued");
    }
  };
  liveStreamListener = onLiveEvent;

  const typer = createTypewriter(partial => {
    if (bubble.classList.contains("pending") && sources.length) renderSources(false);
    bubble.classList.remove("pending", "searching");
    // Le statut de recherche disparaît dès que du nouveau texte arrive après lui.
    if (live.active() && partial.length > live.textMark()) live.hide();
    if (guessedImage && !imageStartSeen) {
      // Fausse alerte : le serveur répond en texte sans lancer d'image.
      guessedImage = false;
      bubble.classList.remove("image-generating");
      hideImageGenPlaceholder(bubble, true);
    }
    bubble.classList.add("streaming");
    patchBubble(bubble, renderMarkdown(partial, true));
    scrollToBottom();
  });

  try {
    const answer = await streamChat(conversation, text, images, partial => {
      receivedLength = typeof partial === "string" ? partial.length : 0;
      typer.push(partial);
    }, (event, data) => {
      if (event === "web_search" && !live.active() && !sources.length) {
        live.searching("");
      }
      if (event === "image_start") {
        markImageStart();
      }
      if (event === "image" && data) {
        if (generatedImages.some(image => generatedImageKey(image) === generatedImageKey(data))) return;
        generatedImages.push(data);
        if (conversation.pendingResponse) conversation.pendingResponse.images = generatedImages.filter(image => image.id || image.url || image.data?.length < 1500000);
        bubble.classList.remove("image-generating");
        if (finishImageProgress(bubble)) {
          // On laisse voir « 100 % » un court instant avant d'afficher l'image.
          setTimeout(() => {
            hideImageGenPlaceholder(bubble, true);
            renderGeneratedImages(bubble, [data]);
          }, 380);
        } else {
          hideImageGenPlaceholder(bubble, true);
          renderGeneratedImages(bubble, [data]);
        }
      }
      if (event === "sources" && Array.isArray(data)) {
        sources = data;
        if (conversation.pendingResponse) conversation.pendingResponse.sources = data;
        // Pendant l'attente, les sites trouvés s'affichent dans le statut ; le bloc complet arrive avec le texte.
        if (bubble.classList.contains("pending")) live.sources(sources);
        else renderSources(false);
        scrollToBottom();
      }
    }, resume);
    if (stopRequested) typer.stop();
    else await typer.finish();
    live.hide();
    bubble.classList.remove("pending", "streaming", "searching", "image-generating");
    hideImageGenPlaceholder(bubble);
    if (!sources.length && store.webSearch === true && !stopRequested) {
      const found = await fetchMessageSources(conversation.chatId);
      if (found.length) sources = found;
    }
    renderSources(false);
    // Le détail technique d'une réponse vide est écrit dans la console (stream.js),
    // pas dans la conversation.
    const emptyText = store.imageMode === true ? "*Aucune image reçue du serveur.*" : "*Réponse vide.*";
    const content = answer || (generatedImages.length ? "" : stopRequested ? "*Génération arrêtée.*" : emptyText);
    patchBubble(bubble, renderMarkdown(content));
    bubble.classList.toggle("image-only", !content && generatedImages.length > 0);
    const message = { role: "assistant", content };
    if (sources.length) message.sources = sources;
    if (generatedImages.length) {
      // On garde les identifiants ; le base64 seulement s'il est raisonnable (limite du stockage local).
      message.images = generatedImages
        .map(img => img.id && img.messageId ? { id: img.id, messageId: img.messageId, chatId: img.chatId } : img.data && img.data.length < 1500000 ? { data: img.data } : img.url ? { url: img.url } : null)
        .filter(Boolean);
    }
    conversation.messages.push(message);
    delete conversation.pendingResponse;
    if (typeof indexConversationFiles === 'function') indexConversationFiles(conversation, generatedImages).catch(console.warn);
    if (currentId === conversation.id) addMessageActions(bubble.parentElement, message, conversation.messages.length - 1);
  } catch (error) {
    if (stopRequested || error.auth || error.localPlugin || error.fromStream || (error.status && ![404, 409, 410].includes(error.status))) delete conversation.pendingResponse;
    else if (conversation.pendingResponse) conversation.pendingResponse.state = 'interrupted';
    typer.stop();
    live.hide();
    if (error.partialOutput) {
      bubble.classList.remove('pending', 'streaming', 'searching', 'image-generating');
      hideImageGenPlaceholder(bubble, true);
      patchBubble(bubble, renderMarkdown(error.partialOutput));
      conversation.messages.push({ role: 'assistant', content: error.partialOutput });
    } else bubble.parentElement.remove();
    const message = { role: "error", content: friendlyError(error) };
    conversation.messages.push(message);
    if (currentId === conversation.id) {
      const index = conversation.messages.length - 1;
      const errorBubble = appendMessage("error", message.content, index);
      addErrorActions(errorBubble.parentElement, index);
    }
    if (error.auth) {
      showLogin(error.message);
    }
  } finally {
    if (liveStreamListener === onLiveEvent) liveStreamListener = null;
    live.hide();
    busy = false;
    stopRequested = false;
    activeConversation = null;
    conversation.updatedAt = Date.now();
    saveStore();
    renderHistory();
    updateSendButton();
    scrollToBottom();
  }
}

function openSidebar() {
  document.activeElement?.blur();
  $("sidebar").classList.add("open");
  $("overlay").classList.remove("hidden");
  $("menu-toggle").setAttribute("aria-expanded", "true");
  clearSidebarDrag();
}

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("overlay").classList.add("hidden");
  $("menu-toggle").setAttribute("aria-expanded", "false");
  clearSidebarDrag();
}

function clearSidebarDrag() {
  $("app").classList.remove("sidebar-dragging");
  $("sidebar").style.removeProperty("transform");
  $("overlay").style.removeProperty("opacity");
}

function setupSidebarGestures() {
  const app = $("app");
  const sidebar = $("sidebar");
  const overlay = $("overlay");
  let gesture = null;
  let suppressClickUntil = 0;
  function move(touch) {
    const dx = touch.clientX - gesture.x;
    const dy = touch.clientY - gesture.y;
    if (!gesture.dragging) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { gesture = null; return; }
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (gesture.closing ? dx > 0 : dx < 0) { gesture = null; return; }
      gesture.dragging = true;
      closeMenus();
      document.activeElement?.blur();
      app.classList.add("sidebar-dragging");
      overlay.classList.remove("hidden");
    }
    const now = Date.now();
    const elapsed = now - gesture.lastTime;
    if (elapsed > 0 && touch.clientX !== gesture.lastX) {
      gesture.velocity = (touch.clientX - gesture.lastX) / elapsed;
      gesture.lastTime = now;
      gesture.lastX = touch.clientX;
    }
    gesture.position = Math.max(0, Math.min(gesture.width, (gesture.closing ? gesture.width : 0) + dx));
    sidebar.style.transform = `translateX(${gesture.position - gesture.width}px)`;
    overlay.style.opacity = String(gesture.position / gesture.width);
  }
  function finish(cancelled = false) {
    const start = gesture;
    gesture = null;
    if (!start?.dragging) return;
    suppressClickUntil = Date.now() + 400;
    const velocity = Date.now() - start.lastTime <= 100 ? start.velocity : 0;
    const travelled = Math.abs(start.position - (start.closing ? start.width : 0));
    const open = cancelled ? start.closing
      : travelled >= 18 && Math.abs(velocity) > 0.5 ? velocity > 0
      : start.position >= start.width / 2;
    // Restore transitions at the current position before snapping to an endpoint.
    app.classList.remove("sidebar-dragging");
    sidebar.getBoundingClientRect();
    if (open) openSidebar(); else closeSidebar();
  }
  app.addEventListener("touchstart", event => {
    finish(true);
    gesture = null;
    if (window.innerWidth > 768 || event.touches.length !== 1) return;
    const target = event.target;
    if (target.closest("input, textarea, select, [contenteditable], dialog, .popover, .settings-modal")) return;
    if (target.closest("button, a") && !sidebar.contains(target)) return;
    if (window.getSelection()?.toString()) return;
    // Preserve horizontal scrolling in tables and code blocks.
    for (let node = target; node && node !== app; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
    }
    const touch = event.touches[0];
    gesture = { x: touch.clientX, y: touch.clientY, lastX: touch.clientX, lastTime: Date.now(), velocity: 0,
      closing: sidebar.classList.contains("open"), width: sidebar.getBoundingClientRect().width,
      viewportWidth: window.innerWidth, dragging: false };
  }, { passive: true });
  app.addEventListener("touchmove", event => {
    if (!gesture) return;
    if (event.touches.length !== 1) { finish(true); return; }
    move(event.touches[0]);
    if (gesture?.dragging && event.cancelable) event.preventDefault();
  }, { passive: false });
  app.addEventListener("touchend", event => {
    if (gesture && event.changedTouches.length === 1) move(event.changedTouches[0]);
    finish();
  }, { passive: true });
  app.addEventListener("touchcancel", () => finish(true), { passive: true });
  app.addEventListener("click", event => {
    if (Date.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("resize", () => {
    if (gesture && window.innerWidth !== gesture.viewportWidth) finish(true);
  });
}
