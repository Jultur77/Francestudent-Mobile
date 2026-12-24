"use strict";

// Animation affichée quand le modèle réfléchit : avant le premier mot, et quand le texte
// s'arrête au milieu d'une réponse. Elle laisse la place aux statuts plus précis
// (recherche web, image, quiz, étapes GitHub). Le temps affiché est le vrai temps écoulé.

const THINKING_STALL_MS = 2500;
const THINKING_TICK_MS = 250;
const THINKING_HTML = '<span class="fs-orb" aria-hidden="true"><i class="fs-orb-halo"></i><i class="fs-orb-core"></i><i class="fs-orb-ring"></i></span>' +
  '<span class="fs-thinking-text"><span class="fs-thinking-line"><span class="fs-thinking-label" role="status"></span>' +
  '<span class="fs-thinking-time" aria-hidden="true"></span></span><span class="fs-thinking-detail"></span></span>';

// Réponse en cours : {startedAt, lastText, bubble, el}. null en dehors d'une réponse.
let thinkingRun = null;

function thinkingTime(seconds) {
  if (seconds < 60) return seconds + " s";
  return Math.floor(seconds / 60) + " min " + String(seconds % 60).padStart(2, "0") + " s";
}

// Rester honnête : après un long silence, on attend une réponse, rien de plus.
function thinkingWords(seconds, stopping) {
  if (stopping) return {label:"Arrêt en cours", detail:""};
  if (seconds < 20) return {label:"Réflexion en cours", detail:""};
  if (seconds < 90) return {label:"Réflexion approfondie", detail:"Une demande difficile peut prendre plusieurs minutes."};
  return {label:"Toujours en attente", detail:"Tu peux patienter, ou arrêter avec le bouton rouge."};
}

function hideThinking(run) {
  if (!run?.el) return;
  run.el.parentElement?.classList.remove("is-thinking");
  run.el.remove();
  run.el = null;
}

function thinkingVisible(run, now) {
  const {bubble} = run;
  const row = bubble?.parentElement;
  if (!row?.isConnected) return false;
  const pending = bubble.classList.contains("pending");
  if (!pending && !(bubble.classList.contains("streaming") && now - run.lastText >= THINKING_STALL_MS)) return false;
  if (bubble.classList.contains("fs-quiet") || bubble.classList.contains("image-generating")) return false;
  return !row.querySelector(".fs-status, .fs-imggen, .fs-study-loading") && !$("messages").querySelector(".github-trace.is-active");
}

function updateThinking() {
  const run = thinkingRun;
  if (!run) return;
  const now = Date.now();
  if (!thinkingVisible(run, now)) return hideThinking(run);
  const box = $("messages");
  const following = box.scrollHeight - box.clientHeight - box.scrollTop < 96;
  const created = !run.el;
  if (created) {
    run.el = document.createElement("div");
    run.el.className = "fs-thinking";
    run.el.innerHTML = THINKING_HTML;
  }
  const since = run.bubble.classList.contains("pending") ? run.startedAt : run.lastText;
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const words = thinkingWords(seconds, stopRequested);
  let changed = created;
  for (const [name, text] of [["label", words.label], ["detail", words.detail], ["time", thinkingTime(seconds)]]) {
    const node = run.el.querySelector(".fs-thinking-" + name);
    if (node.textContent === text) continue;
    node.textContent = text;
    if (name === "detail") changed = true;
  }
  if (created) {
    run.bubble.after(run.el);
    run.bubble.parentElement.classList.add("is-thinking");
  }
  if (changed && following) scrollToBottom();
}

function setupThinking() {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "thinking.css";
  document.head.appendChild(link);

  // Appelée par runAssistant juste après la création de la bulle d'attente.
  const originalStatus = createLiveStatus;
  createLiveStatus = function (bubble, receivedLength) {
    if (thinkingRun) thinkingRun.bubble = bubble;
    updateThinking();
    return originalStatus(bubble, receivedLength);
  };
  const originalTypewriter = createTypewriter;
  createTypewriter = function (onRender) {
    return originalTypewriter(text => {
      onRender(text);
      if (!thinkingRun) return;
      thinkingRun.lastText = Date.now();
      updateThinking();
    });
  };
  const originalRun = runAssistant;
  runAssistant = async function (conversation, text, images, resume, ...rest) {
    const now = Date.now();
    const run = {startedAt:resume && Number(conversation.pendingResponse?.startedAt) || now, lastText:now, bubble:null, el:null};
    thinkingRun = run;
    const timer = setInterval(updateThinking, THINKING_TICK_MS);
    try {
      return await originalRun(conversation, text, images, resume, ...rest);
    } finally {
      clearInterval(timer);
      hideThinking(run);
      if (thinkingRun === run) thinkingRun = null;
    }
  };
}

// Les tests sans page chargent seulement les fonctions.
if (typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById("attach-menu")) setupThinking();
