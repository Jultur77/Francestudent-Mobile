"use strict";

// Animations en direct dans Chromium, avec un flux simulé. Aucun appel à FranceStudent.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");

async function scenario(browser, colorScheme) {
  const page = await browser.newPage({
    viewport:{width:390, height:844}, isMobile:true, hasTouch:true, reducedMotion:"reduce", colorScheme, serviceWorkers:"block"
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === "https://localhost") {
      const file = path.resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
      if (file === path.join(root, "index.html")) {
        return route.fulfill({contentType:"text/html", body:androidIndex(fs.readFileSync(file, "utf8"))});
      }
      if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
    }
    return route.fulfill({json:{data:[]}, headers:{"access-control-allow-origin":"*"}});
  });
  await page.addInitScript(() => {
    window.Capacitor = {getPlatform:() => "android", isNativePlatform:() => true, Plugins:{
      SessionVault:{read:async () => ({})},
      ReplyNotifications:{addListener:() => ({remove:async () => {}})},
      GitHubMcp:{refresh:async () => ({})}
    }};
  });
  await page.goto("https://localhost/");
  await page.waitForSelector("#login-screen:not(.hidden)");

  await page.evaluate(() => {
    store.profile = {name:"Camille", email:"demo@example.org"};
    agents = [{id:-1002, name:"FranceStudent", available:true}];
    store.agentId = -1002;
    store.session = "fixture";
    store.webSearch = true;
    auth.accessToken = "fixture";
    auth.expiresAt = Date.now() + 3600000;
    $("login-screen").classList.add("hidden");
    $("app").classList.remove("hidden");
    renderProfile(); renderMessages(); renderModels(); renderHistory(); updateSendButton();

    const gate = () => new Promise(resolve => { window.nextStep = resolve; });
    const FENCE = String.fromCharCode(96).repeat(3);
    const quiz = JSON.stringify({title:"Test", questions:[
      {type:"qcm", question:"Un ?", choices:["A","B"], answer:0},
      {type:"vf", question:"Deux ?", answer:true}
    ]});
    const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    streamChat = async (_conversation, text, _images, onDelta, onEvent) => {
      if (/Dessine/.test(text)) {
        onEvent("image_start", null);
        await gate();
        onEvent("image", {data:pixel});
        return "";
      }
      await gate();
      const intro = "Voici.\n\n" + FENCE + "quiz\n";
      onDelta(intro + quiz.slice(0, 60));
      await gate();
      onDelta(intro + quiz + "\n" + FENCE + "\n\nBon");
      await gate();
      const answer = intro + quiz + "\n" + FENCE + "\n\nBon courage !";
      onDelta(answer);
      return answer;
    };
  });
  const next = () => page.evaluate(() => window.nextStep());

  await page.fill("#prompt", "Bonjour");
  await page.locator("#send").click();
  await page.waitForSelector(".fs-status");
  assert.equal(await page.textContent(".fs-status-label"), "Recherche sur le web");
  await next();
  await page.waitForSelector(".fs-study-loading");
  assert.equal(await page.textContent(".fs-study-count"), "1 question");
  await page.waitForSelector(".fs-status", {state:"detached"});
  await next();
  await page.waitForSelector(".quiz-block");
  await page.locator('.quiz-q[data-i="0"] .quiz-choice').first().click();
  assert.equal(await page.textContent(".quiz-score"), "1 / 2");
  await next();
  await page.waitForFunction(() => !busy);
  assert.match(await page.textContent("#messages .message.assistant"), /Bon courage !/);
  assert.equal(await page.locator(".quiz-q.answered").count(), 1, "La réponse cochée pendant l'écriture est conservée");
  assert.equal(await page.textContent(".quiz-score"), "1 / 2");

  await page.evaluate(() => { store.webSearch = false; });
  await page.fill("#prompt", "Dessine une image de chat");
  await page.locator("#send").click();
  await page.waitForSelector(".fs-imggen");
  assert.match(await page.textContent(".fs-imggen-pct"), /^\d+ %$/);
  const card = await page.locator(".fs-imggen").boundingBox();
  assert.ok(card.width >= 200 && card.x >= 0 && card.x + card.width <= 391, "Carte de création hors écran");
  await next();
  await page.waitForSelector('.generated-image img[src^="data:image/png"]', {state:"attached"});
  await page.waitForSelector(".fs-imggen", {state:"detached"});
  await page.waitForFunction(() => !busy);
  assert.equal(await page.evaluate(() => currentConversation().messages.at(-1).images.length), 1);

  // Attente : un seul point visible.
  await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.id = "typing-probe";
    probe.innerHTML = TYPING_HTML;
    $("messages").appendChild(probe);
  });
  await page.waitForFunction(() => [...document.querySelectorAll("#typing-probe .typing-indicator span")]
    .filter(dot => dot.getBoundingClientRect().width > 0).length === 1);
  await page.evaluate(() => $("typing-probe").remove());

  // Niveau de réflexion : visible pour GPT, enregistré en une touche, absent ailleurs.
  await page.evaluate(() => {
    window.saved = [];
    settingsApi = async (_path, options) => {
      if (!options) return {gptReasoning:"low"};
      window.saved.push(JSON.parse(options.body));
      return {};
    };
    agents = [{id:-1002, name:"GPT 6 Luna", provider:"OpenAI", available:true}];
    renderModels();
  });
  await page.waitForFunction(() => document.querySelector(".model-effort")?.textContent === "Faible");
  await page.locator("#model-button").click();
  await page.waitForSelector("#model-menu:not(.hidden) .chat-reasoning");
  assert.equal(await page.locator("[data-chat-reasoning]").count(), 6);
  const menu = await page.locator("#model-menu").boundingBox();
  assert.ok(menu.x >= 0 && menu.x + menu.width <= 391, "Menu du modèle hors écran");
  await page.locator('[data-chat-reasoning="high"]').click();
  await page.waitForFunction(() => document.querySelector(".model-effort")?.textContent === "Élevé" && !chatReasoning.saving);
  assert.deepEqual(await page.evaluate(() => window.saved), [{gptReasoning:"high"}]);
  assert.equal(await page.locator("#model-menu").isVisible(), false);
  await page.evaluate(() => {
    agents = [{id:-1002, name:"Claude", provider:"Anthropic", available:true}];
    renderModels();
  });
  assert.equal(await page.locator(".model-effort, [data-chat-reasoning]").count(), 0);

  assert.deepEqual(errors, []);
  console.log("OK : recherche, quiz, image, attente et niveau de réflexion", colorScheme);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--disable-gpu"]});
  try {
    for (const scheme of ["light", "dark"]) await scenario(browser, scheme);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
