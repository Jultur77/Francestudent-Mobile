"use strict";

const PROFILE_RETRY_MS = 20000;

function bindEvents() {
  const password = $("password-input"), reveal = $("password-reveal");
  const revealPassword = visible => {
    password.type = visible ? "text" : "password";
    reveal.setAttribute("aria-label",visible ? "Masquer le mot de passe" : "Afficher le mot de passe");
    reveal.setAttribute("aria-pressed",String(visible));
  };
  reveal.onclick = () => revealPassword(password.type === "password");
  document.addEventListener("visibilitychange", () => { if (document.hidden) revealPassword(false); });
  $("login-form").addEventListener("submit", () => revealPassword(false));
  $("quick-new").onclick = () => busy ? showToast("Arrête la réponse en cours avant de changer de discussion.") : newConversation();
  setupStarters();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
  if (onAndroid()) {
    document.documentElement.classList.add("native-android");
    // The injected bridge returns a listener handle. The npm proxy returns a promise.
    // A notification failure must not block binding the login form.
    const notificationError = () => {
      $("completion-notifications-status").textContent = "Ouverture depuis les notifications indisponible.";
    };
    try {
      const listener = replyNotifications()?.addListener("openReply", openReplyNotification);
      Promise.resolve(listener).catch(notificationError);
    } catch { notificationError(); }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && nativeDictation?.started) stopDictation();
    });
    const viewport = window.visualViewport;
    const updateViewport = () => {
      const height = Math.min(innerHeight, viewport?.height || innerHeight);
      document.documentElement.style.setProperty("--app-height", Math.round(height) + "px");
      document.documentElement.style.setProperty("--app-top", Math.round(viewport?.offsetTop || 0) + "px");
      resizePrompt();
    };
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    updateViewport();
  }
  $("library-open").addEventListener("click", openLibrary);
  const layouts=Array.from(document.querySelectorAll('[data-library-columns]'));
  for(const button of layouts){
    button.addEventListener('click',()=>setLibraryColumns(Number(button.dataset.libraryColumns)));
    button.addEventListener('keydown',event=>{
      const key=event.key;if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(key))return;
      event.preventDefault();const index=layouts.indexOf(button);
      const next=key==='Home'?0:key==='End'?layouts.length-1:(index+(['ArrowLeft','ArrowUp'].includes(key)?-1:1)+layouts.length)%layouts.length;
      setLibraryColumns(Number(layouts[next].dataset.libraryColumns));layouts[next].focus();
    });
  }
  $('completion-notifications').addEventListener('click',toggleCompletionNotifications);
  renderLibrarySettings();
  setupSidebarGestures();
  $("login-form").addEventListener("submit", login);
  if (onAndroid()) document.querySelector(".cookie-login").remove();
  else $("cookie-form").addEventListener("submit", cookieLogin);
  $("logout").addEventListener("click", logout);
  $("new-chat").addEventListener("click", () => {
    if (busy) return showToast("Arrête la réponse en cours avant de changer de discussion.");
    newConversation();
  });
  $("menu-toggle").addEventListener("click", () => {
    if (window.innerWidth > 768) $("app").classList.remove("sidebar-collapsed");
    else openSidebar();
  });
  $("sidebar-collapse").addEventListener("click", () => {
    closeMenus();
    if (window.innerWidth > 768) $("app").classList.add("sidebar-collapsed");
    else closeSidebar();
  });
  $("overlay").addEventListener("click", () => {
    closeMenus();
    closeSidebar();
  });

  const search = $("search-input");
  const refreshHistory = () => {
    historyQuery = search.value;
    closeMenus();
    renderHistory();
    $("history").scrollTop = 0;
  };
  search.addEventListener("input", refreshHistory);
  $("search-clear").onclick = () => {
    search.value = "";
    refreshHistory();
    search.focus();
  };
  $("history-pinned").onclick = () => {
    historyPinnedOnly = !historyPinnedOnly;
    refreshHistory();
  };
  $("sidebar").addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (search.value) {
      event.preventDefault();
      search.value = "";
      refreshHistory();
    } else if (historyPinnedOnly) {
      historyPinnedOnly = false;
      refreshHistory();
    } else if ($("sidebar").classList.contains("open")) {
      closeSidebar();
      $("menu-toggle").focus();
    }
  });
  $("conv-menu").addEventListener("keydown", event => {
    const buttons = [...$("conv-menu").querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === "Escape" || event.key === "Tab") {
      const trigger = document.querySelector(".history-item.menu-open .history-more");
      closeMenus();
      trigger?.focus({preventScroll:true});
      event.stopPropagation();
      return;
    }
    if (!["ArrowDown","ArrowUp","Home","End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next].focus();
  });
  $("history").addEventListener("scroll", () => {
    if (menuConversationId !== null) closeMenus();
  });

  $("conv-menu").addEventListener("click", event => event.stopPropagation());
  $("conv-rename").addEventListener("click", () => {
    const id = menuConversationId;
    closeMenus();
    if (id) renameConversation(id);
  });
  $("conv-pin").addEventListener("click", () => {
    const id = menuConversationId;
    closeMenus();
    if (id) togglePin(id);
  });
  $("conv-delete").addEventListener("click", () => {
    const id = menuConversationId;
    closeMenus();
    if (id) deleteConversation(id);
  });

  $("user-button").addEventListener("click", toggleSettingsMenu);
  setupSettings();
  $("settings-menu").addEventListener("click", event => {
    event.stopPropagation();
    if (!event.target.closest(".default-model-field")) closeDefaultModelMenu();
    if (!event.target.closest(".reasoning-field")) closeReasoningMenu();
    if (!event.target.closest("#settings-image-models") && !event.target.closest("#settings-image-model-button")) closeSettingsImageModelMenu();
  });
  $("default-model-button").addEventListener("click", toggleDefaultModelMenu);
  $("default-model-menu").addEventListener("click", event => {
    event.stopPropagation();
    const option = event.target.closest(".model-option");
    if (!option || option.getAttribute("aria-disabled") === "true") return;
    setDefaultModel(option.dataset.id || "");
    closeDefaultModelMenu();
    renderDefaultModelSelect();
    $("default-model-button").focus();
  });
  $("default-model-menu").addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeDefaultModelMenu();
      $("default-model-button").focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const options = [...$("default-model-menu").querySelectorAll(".model-option:not([aria-disabled=\"true\"])")];
    if (!options.length) return;
    const index = options.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    options[(index + step + options.length) % options.length].focus();
  });
  $("quota-refresh").addEventListener("click", () => loadQuota());
  for (const button of document.querySelectorAll("[data-theme-choice]")) {
    button.addEventListener("click", () => {
      store.theme = button.dataset.themeChoice;
      saveStore();
      applyTheme();
    });
  }
  document.addEventListener("click", closeMenus);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      const composerMenuOpen = !$("attach-menu").classList.contains("hidden") || !$("study-menu").classList.contains("hidden");
      closeMenus();
      if (composerMenuOpen) $("attach").focus();
    }
  });
  window.addEventListener("resize", closeMenus);
  applyTheme();
  renderProfile();
  const messages = $("messages");
  messages.addEventListener("click", handleMessageClick);
  const jump = $("scroll-bottom");
  jump.onclick = () => { scrollToBottom(); jump.classList.add("hidden"); };
  const updateJump = () => jump.classList.toggle("hidden",
    !currentConversation() || messages.scrollHeight - messages.clientHeight - messages.scrollTop < 120);
  messages.addEventListener("scroll", updateJump, {passive:true});
  window.addEventListener("resize", updateJump);

  $("model-select").addEventListener("change", event => selectModel(Number(event.target.value)));
  $("model-button").addEventListener("click", toggleModelMenu);
  $("model-menu").addEventListener("click", event => {
    event.stopPropagation();
    const option = event.target.closest(".model-option");
    if (!option || option.getAttribute("aria-disabled") === "true") return;
    selectModel(Number(option.dataset.id));
    $("model-button").focus();
  });
  $("model-menu").addEventListener("keydown", event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const options = [...$("model-menu").querySelectorAll(".model-option")];
    if (!options.length) return;
    const index = options.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    options[(index + step + options.length) % options.length].focus();
  });

  $("composer").addEventListener("submit", event => {
    event.preventDefault();
    sendMessage();
  });

  $("attach").addEventListener("click", event => {
    event.stopPropagation();
    const menu = $("attach-menu");
    const opening = menu.classList.contains("hidden");
    closeMenus();
    if (!opening) return;
    menu.classList.remove("hidden");
    $("attach").setAttribute("aria-expanded", "true");
  });
  $("attach").addEventListener("keydown", event => {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    if ($("attach-menu").classList.contains("hidden")) $("attach").click();
    $("attach-menu").querySelector("button:not(:disabled)")?.focus();
  });
  $("attach-menu").addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMenus();
      $("attach").focus();
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = [...$("attach-menu").querySelectorAll("button:not(:disabled)")];
    const index = options.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + options.length) % options.length;
    options[next]?.focus();
  });
  $("attach-menu").addEventListener("click", event => {
    event.stopPropagation();
    const option = event.target.closest(".attach-option");
    if (!option?.dataset.target) return;
    closeMenus();
    openAttachmentPicker(option.dataset.target);
  });
  for (const inputId of ["photo-input", "file-input", "camera-input"]) {
    $(inputId).addEventListener("change", async event => {
      const input = event.target;
      // Toujours vider le sélecteur : sinon, après une erreur, choisir de
      // nouveau le même fichier ne déclenche plus rien.
      try {
        await addFiles(input.files);
      } catch (error) {
        console.warn("Ajout de fichier impossible", error);
        showToast("Impossible d’ajouter ce fichier. Réessaie.", true);
      } finally {
        input.value = "";
      }
    });
  }
  $("attachments").addEventListener("click", event => {
    const button = event.target.closest(".attachment-remove");
    if (button) removeAttachment(button.dataset.id);
  });
  const mic = $("mic");
  if (!speechRecognitionClass() && !nativeSpeechPlugin()) mic.classList.add("unsupported");
  mic.addEventListener("click", toggleDictation);

  renderToggles();
  $("toggle-web").addEventListener("click", () => {
    store.webSearch = !store.webSearch;
    saveStore();
    renderToggles();
  });
  $("toggle-image").addEventListener("click", () => {
    store.imageMode = !store.imageMode;
    if (store.imageMode) store.powerpointMode = false;
    saveStore();
    renderToggles();
  });
  setupStudyMenu();
  setupImageModelMenu();
  renderImageModel();
  if (typeof setupDropZone === "function") setupDropZone();

  const prompt = $("prompt");
  prompt.addEventListener("input", () => {
    resizePrompt();
    updateSendButton();
  });
  prompt.addEventListener("paste", event => {
    const items = event.clipboardData ? Array.from(event.clipboardData.files || []) : [];
    const pastedImages = items.filter(file => String(file.type || "").startsWith("image/"));
    if (pastedImages.length) {
      event.preventDefault();
      addFiles(pastedImages);
    }
  });
  prompt.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && (!onAndroid() || event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!busy) sendMessage();
    }
  });
}

function handleAndroidBack() {
  const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (dialog) {
    if (dialog.id === "mcp-wizard") closeMcpWizard();
    else if (dialog.dispatchEvent(new Event("cancel",{cancelable:true}))) dialog.close();
    return true;
  }
  if (document.querySelector(".image-viewer:not(.hidden)")) { closeImageViewer(); return true; }
  const preview = document.querySelector(".document-preview header button");
  if (preview) { preview.click(); return true; }
  if (document.querySelector(".popover:not(.hidden)")) { closeMenus(); closeImageModelMenu(); return true; }
  if (settingsOpen()) { closeSettings(); return true; }
  if ($("sidebar").classList.contains("open")) { closeSidebar(); return true; }
  if (currentId && !busy) {
    stopDictation();
    currentId = null;
    renderMessages();
    renderHistory();
    return true;
  }
  if (currentProject && !busy) { leaveProject(); return true; }
  return false;
}

async function startApp() {
  let sessionError = "";
  try { await restoreAndroidSession(); }
  catch { sessionError = "Session indisponible sur cet appareil. Reconnecte-toi."; }
  await initializeConversationStorage();
  saveStore();
  bindEvents();
  // Sans effet dès que le profil est chargé (voir retryPendingProfile).
  setInterval(() => {
    if (!document.hidden && !busy) retryPendingProfile();
  }, PROFILE_RETRY_MS);
  if (!store.session) {
    showLogin(sessionError);
    return;
  }
  try {
    await getAccessToken(true);
    await showApp();
  } catch (error) {
    if (error.auth) showLogin(error.message);
    else await showApp();
  }
}

async function init() {
  try {
    await startApp();
  } catch {
    showLogin("Démarrage interrompu. Relance l’application ou reconnecte-toi.");
  } finally {
    const screen = $("startup-screen");
    if (screen) screen.remove();
  }
}

document.addEventListener("DOMContentLoaded", init);
