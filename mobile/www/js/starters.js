"use strict";

// Everyday life, writing and learning. Different list lengths mix the three topics on each turn.
const starterGroups = [
  [
    ["Trouver une idée de repas", "Propose-moi un repas simple avec "],
    ["Organiser ma journée", "Aide-moi à organiser ma journée. Voici ce que je dois faire.\n\n"],
    ["Choisir un cadeau", "Donne-moi trois idées de cadeaux pour "],
    ["Préparer une sortie", "Propose-moi une sortie près de "],
    ["Faire ma valise", "Que dois-je emporter pour un voyage à "],
    ["Trouver une activité", "Trouve une activité sympa à faire avec "]
  ],
  [
    ["Rédiger un message", "Aide-moi à écrire un message pour "],
    ["Résumer un texte", "Résume ce texte en trois points.\n\n"],
    ["Inventer une histoire", "Imagine une courte histoire qui commence par "],
    ["Améliorer mon texte", "Rends ce texte plus clair en gardant mon ton.\n\n"],
    ["Traduire en français", "Traduis ce texte en français en gardant le ton d’origine.\n\n"]
  ],
  [
    ["Comprendre une notion", "Explique-moi avec un exemple concret "],
    ["M’entraîner avec un quiz", "Pose-moi cinq questions, une par une, pour réviser "],
    ["Comparer deux options", "Aide-moi à comparer les avantages et les inconvénients de "],
    ["Préparer une fiche", "Prépare une fiche de révision claire et concise sur "],
    ["Résoudre un problème", "Aide-moi à résoudre ce problème étape par étape.\n\n"],
    ["Découvrir un sujet", "Présente-moi les bases de "],
    ["Tester mon raisonnement", "Vérifie mon raisonnement et explique-moi les éventuelles erreurs.\n\n"]
  ]
];

const starterKey = "fs-starters-next";
const starterCycle = starterGroups.reduce((length, group) => length * group.length, 1);
let starterIndex = 0;

function rotateStarters() {
  const buttons = $("starter-list").querySelectorAll("[data-starter]");
  starterGroups.forEach((group, i) => {
    const [label, prompt] = group[starterIndex % group.length];
    buttons[i].querySelector("span").textContent = label;
    buttons[i].dataset.starter = prompt;
  });
  starterIndex = (starterIndex + 1) % starterCycle;
  // Only the next position is saved. Suggestions do not depend on chat history.
  try { localStorage.setItem(starterKey, String(starterIndex)); }
  catch { /* The in-memory rotation still works without storage. */ }
}

function setupStarters() {
  try {
    const saved = Number(localStorage.getItem(starterKey));
    if (Number.isSafeInteger(saved) && saved >= 0) starterIndex = saved % starterCycle;
  } catch { /* Start with the first trio. */ }
  rotateStarters();
  $("more-starters").addEventListener("click", rotateStarters);
  const field = $("prompt");
  let inserted = "";
  field.addEventListener("input", () => {
    if (inserted && !field.value.startsWith(inserted)) inserted = "";
  });
  for (const button of $("starter-list").querySelectorAll("[data-starter]")) {
    button.addEventListener("click", () => {
      // Changing the selected idea should keep the user's own text once.
      const draft = field.value.startsWith(inserted) ? field.value.slice(inserted.length) : field.value;
      inserted = button.dataset.starter;
      field.value = inserted + draft;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      resizePrompt();
      updateSendButton();
    });
  }
}
