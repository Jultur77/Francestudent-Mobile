"use strict";

// Un très long texte collé devient un fichier joint, au lieu de remplir la zone de saisie.
// Il part comme un vrai fichier : les pièces jointes de type "text" sont recopiées dans le
// message (buildMessageText), ce qui ne contournerait pas la limite de longueur.
// Si le serveur refuse les fichiers pour ce compte, le texte est remis dans le message.

const LONG_TEXT_MIN = 8000;
const LONG_TEXT_ID = "long-text-";

// L'identifiant est conservé avec le message envoyé, contrairement à un champ ajouté.
function isLongText(file) {
  return String(file?.id || "").startsWith(LONG_TEXT_ID);
}

function longTextName(files) {
  const names = new Set(files.map(file => file.name));
  let name = "texte-long.txt";
  for (let n = 2; names.has(name); n++) name = "texte-long-" + n + ".txt";
  return name;
}

function longTextFile(text, files) {
  // Un contenu qui commence par « data: » serait pris pour un fichier encodé.
  const data = /^data:/.test(text) ? "\n" + text : text;
  return {id:LONG_TEXT_ID + makeId(), name:longTextName(files), kind:"file", mime:"text/plain", size:new Blob([data]).size, data};
}

function longTextDetail(file) {
  return String(file.data || "").length.toLocaleString("fr-FR") + " caractères";
}

// Phrase envoyée au modèle avec le fichier (jamais affichée).
function longTextNote(names, hasText) {
  const list = names.map(name => "« " + name + " »").join(", ");
  const many = names.length > 1;
  if (hasText) return (many ? "Les longs textes que j’ai collés sont dans les fichiers joints " : "Le long texte que j’ai collé est dans le fichier joint ") + list + ". Lis tout avant de répondre.";
  return "Mon message est trop long pour être écrit ici : il est dans " + (many ? "les fichiers joints " : "le fichier joint ") + list + ". Lis tout, puis réponds-y directement.";
}

// Partie ajoutée entre deux états du champ, et texte qui reste sans elle.
function insertedText(before, after) {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return {text:after.slice(start, after.length - end), rest:before.slice(0, start) + before.slice(before.length - end)};
}

function attachLongText(text) {
  pendingFiles.push(longTextFile(text, pendingFiles));
  renderAttachments();
  updateSendButton();
}

function restoreLongText(id) {
  const file = pendingFiles.find(item => item.id === id);
  if (!file) return;
  removeAttachment(id);
  const prompt = $("prompt");
  prompt.value = (prompt.value.trim() ? prompt.value.trimEnd() + "\n\n" : "") + file.data;
  resizePrompt();
  updateSendButton();
  prompt.focus();
  showToast("Modifie ton texte. S’il est encore très long, il partira en fichier joint.");
}

function longTextBlob(file) {
  return new Blob([file.data || ""], {type:"text/plain"});
}

function setupLongTextInput() {
  const prompt = $("prompt");
  const joined = text => {
    attachLongText(text);
    resizePrompt();
    showToast("Long texte joint en fichier. Ajoute ta question si tu veux.");
  };
  prompt.addEventListener("paste", event => {
    const data = event.clipboardData;
    // Une image copiée garde son traitement habituel.
    if (!data || Array.from(data.files || []).some(file => String(file.type || "").startsWith("image/"))) return;
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    if (text.length <= LONG_TEXT_MIN || !text.trim()) return;
    event.preventDefault();
    joined(text);
  });

  // Certains claviers Android insèrent leur presse-papiers sans événement « paste », parfois
  // ligne par ligne : on compare le champ avant et après toute la rafale, pas à chaque morceau.
  let known = prompt.value;
  let timer = 0;
  // Un texte écrit par l'application (dictée, « Remettre dans le message ») n'est pas un collage.
  const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(prompt), "value");
  Object.defineProperty(prompt, "value", {
    configurable:true,
    enumerable:true,
    get() { return native.get.call(this); },
    set(text) {
      native.set.call(this, text);
      known = native.get.call(this);
    }
  });
  prompt.addEventListener("input", () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      const old = known;
      const now = prompt.value;
      known = now;
      if (now.length - old.length <= LONG_TEXT_MIN) return;
      const {text, rest} = insertedText(old, now);
      if (!text.trim()) return;
      prompt.value = rest;
      joined(text);
    }, 0);
  });
}

function setupLongTexts() {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "pastes.css";
  document.head.appendChild(link);
  setupLongTextInput();

  // ---------- Affichage ----------
  const originalAttachments = renderAttachments;
  renderAttachments = function () {
    originalAttachments();
    const chips = $("attachments").children;
    pendingFiles.forEach((file, index) => {
      const chip = chips[index];
      if (!chip || !isLongText(file)) return;
      chip.classList.add("long-text");
      const info = document.createElement("span");
      info.className = "attachment-info";
      const detail = document.createElement("span");
      detail.className = "long-text-detail";
      detail.textContent = longTextDetail(file) + " · toucher pour lire";
      const name = chip.querySelector(".attachment-name");
      name.replaceWith(info);
      info.append(name, detail);
      const restore = document.createElement("button");
      restore.type = "button";
      restore.className = "long-text-restore";
      restore.textContent = "Remettre dans le message";
      restore.addEventListener("click", event => {
        event.stopPropagation();
        restoreLongText(file.id);
      });
      chip.appendChild(restore);
    });
  };
  const originalSent = renderMessageAttachments;
  renderMessageAttachments = function (bubble, attachments) {
    originalSent(bubble, attachments);
    if (!bubble || !Array.isArray(attachments)) return;
    const chips = bubble.querySelectorAll(".message-attachments .attachment-chip");
    attachments.forEach((file, index) => {
      const info = isLongText(file) && chips[index]?.querySelector(".attachment-info");
      if (!info) return;
      const detail = document.createElement("span");
      detail.className = "long-text-detail";
      detail.textContent = longTextDetail(file);
      info.appendChild(detail);
    });
  };
  const originalPreview = previewAttachment;
  previewAttachment = async function (file) {
    if (!isLongText(file)) return originalPreview(file);
    try { await previewBlob(file.name, longTextBlob(file)); }
    catch (error) { showToast("Aperçu impossible : " + error.message, true); }
  };
  const originalLibrary = libraryBlob;
  libraryBlob = async record => isLongText(record.file) ? {name:record.name, blob:longTextBlob(record.file)} : originalLibrary(record);

  // ---------- Envoi ----------
  const originalText = buildMessageText;
  buildMessageText = function (text, files) {
    const base = originalText(text, files);
    const names = files.filter(isLongText).map(file => file.name);
    if (!names.length) return base;
    return (base ? base + "\n\n" : "") + longTextNote(names, Boolean(text));
  };
  const originalSend = sendMessage;
  sendMessage = function () {
    const prompt = $("prompt");
    const text = prompt.value.trim();
    const fresh = !currentConversation();
    if (!busy && !currentConversation()?.pendingResponse && text.length > LONG_TEXT_MIN) {
      // Texte long tapé, dicté ou remis dans le message.
      stopDictation();
      prompt.value = "";
      attachLongText(text);
    }
    const files = pendingFiles;
    const sent = originalSend();
    // Un titre lisible plutôt que « texte-long.txt ».
    const conversation = fresh ? currentConversation() : null;
    const file = conversation && files.find(item => isLongText(item) && item.name === conversation.title);
    if (file) {
      const line = file.data.trim().split("\n")[0].trim();
      conversation.title = line.length > 40 ? line.slice(0, 40) + "…" : line;
      saveStore();
      renderHistory();
    }
    return sent;
  };
  const originalRequest = streamChatRequest;
  streamChatRequest = async function (conversation, text, attachments, onDelta, onEvent, resume = false) {
    if (resume || !Array.isArray(attachments) || !attachments.some(isLongText)) {
      return originalRequest(conversation, text, attachments, onDelta, onEvent, resume);
    }
    const kept = [];
    const refused = [];
    let status = 0;
    for (const file of attachments) {
      if (stopRequested) return "";
      if (isLongText(file)) {
        try { await uploadAttachment(file); }
        catch (error) {
          // Réseau coupé ou session expirée : ce n'est pas un refus du fichier.
          if (!error.httpStatus || error.httpStatus === 401) throw error;
          status = error.httpStatus;
          refused.push(file);
          continue;
        }
      }
      kept.push(file);
    }
    if (!refused.length) return originalRequest(conversation, text, kept, onDelta, onEvent, false);
    // La demande reste à la fin : la reprise après coupure la recherche à cet endroit.
    const body = refused.map(file => "--- Début du fichier joint " + file.name + " ---\n" + file.data + "\n--- Fin du fichier joint " + file.name + " ---\n\n").join("") + text;
    try {
      return await originalRequest(conversation, body, kept, onDelta, onEvent, false);
    } catch (error) {
      if ([400, 413, 422].includes(error.status)) {
        error.message = "Ce texte est trop long. Le serveur a refusé le fichier joint (code " + status + "), puis le texte complet dans le message (code " + error.status + "). Découpe-le en plusieurs messages.";
        error.upload = true;
      }
      throw error;
    }
  };
}

// Les tests sans page chargent seulement les fonctions.
if (typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById("attach-menu")) setupLongTexts();
