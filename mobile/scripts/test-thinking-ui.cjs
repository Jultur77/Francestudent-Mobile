"use strict";

// Animation de réflexion dans Chromium : vraie interface, réponses simulées.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");

async function scenario(browser, colorScheme, reducedMotion) {
  const page = await browser.newPage({viewport:{width:320, height:630}, isMobile:true, hasTouch:true, reducedMotion, colorScheme, serviceWorkers:"block"});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === "https://localhost") {
      const file = path.resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
      if (file === path.join(root, "index.html")) return route.fulfill({contentType:"text/html", body:androidIndex(fs.readFileSync(file, "utf8"))});
      if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
    }
    return route.fulfill({json:{data:[]}, headers:{"access-control-allow-origin":"*"}});
  });
  await page.addInitScript(() => {
    window.Capacitor = {getPlatform:() => "android", isNativePlatform:() => true, Plugins:{
      SessionVault:{read:async () => ({})},
      ReplyNotifications:{addListener:() => ({remove:async () => {}})}
    }};
  });
  await page.goto("https://localhost/");
  await page.waitForSelector("#login-screen:not(.hidden)");
  await page.evaluate(() => {
    store.profile = {name:"Camille", email:"demo@example.org"};
    agents = [{id:-1002, name:"FranceStudent", available:true}];
    store.agentId = -1002;
    store.session = "fixture";
    store.webSearch = false;
    auth.accessToken = "fixture";
    auth.expiresAt = Date.now() + 3600000;
    $("login-screen").classList.add("hidden");
    $("app").classList.remove("hidden");
    renderProfile(); renderMessages(); renderModels(); renderHistory(); updateSendButton();
    const gate = () => new Promise(resolve => { window.nextStep = () => { window.nextStep = null; resolve(); }; });
    streamChat = async (_conversation, _text, _images, onDelta) => {
      await gate();
      if (stopRequested) return "";
      onDelta("Premier texte.");
      await gate();
      onDelta("Premier texte. Suite.");
      return "Premier texte. Suite.";
    };
  });
  const next = async () => {
    await page.waitForFunction(() => Boolean(window.nextStep));
    await page.evaluate(() => window.nextStep());
  };
  const send = async text => {
    await page.fill("#prompt", text);
    await page.locator("#send").click();
  };
  const thinking = page.locator("#messages .fs-thinking");
  const fits = async step => {
    const box = await thinking.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 321, "Animation hors écran : " + step);
  };

  // Avant le premier mot : l'animation remplace le point, et le temps avance.
  await send("Bonjour");
  await thinking.waitFor();
  assert.equal(await page.textContent(".fs-thinking-label"), "Réflexion en cours");
  assert.equal(await page.locator("#messages .typing-indicator").isVisible(), false, "Le point seul ne s'affiche plus");
  await page.waitForFunction(() => document.querySelector(".fs-orb-core")?.getBoundingClientRect().width > 15);
  await page.waitForFunction(() => /^[1-9]\d* s$/.test(document.querySelector(".fs-thinking-time")?.textContent));
  const moving = await page.evaluate(() => document.querySelector(".fs-thinking").getAnimations({subtree:true}).filter(a => a.playState === "running").length);
  if (reducedMotion === "reduce") assert.equal(moving, 0);
  else assert.ok(moving >= 5, "L'orbe et le texte sont animés : " + moving);
  await fits("début");
  await page.evaluate(() => { thinkingRun.startedAt = Date.now() - 95000; });
  await page.waitForFunction(() => document.querySelector(".fs-thinking-label")?.textContent === "Toujours en attente");
  assert.match(await page.textContent(".fs-thinking-time"), /^1 min \d\d s$/);
  await fits("attente longue");

  // Le texte arrive : l'animation part, puis revient si le modèle s'arrête pour réfléchir.
  await next();
  await page.waitForFunction(() => $("messages").innerText.includes("Premier texte.") && !document.querySelector(".fs-thinking"));
  await thinking.waitFor();
  assert.equal(await page.textContent(".fs-thinking-label"), "Réflexion en cours");
  assert.equal(await page.locator("#messages .message.assistant .bubble").isVisible(), true, "Le texte déjà écrit reste visible");

  // Une étape GitHub en cours a sa propre animation : jamais deux à la fois.
  await page.evaluate(() => {
    const trace = document.createElement("div");
    trace.id = "fake-trace";
    trace.className = "message github-trace is-active";
    $("messages").appendChild(trace);
  });
  await thinking.waitFor({state:"detached"});
  await page.evaluate(() => $("fake-trace").remove());
  await thinking.waitFor();
  await next();
  await page.waitForFunction(() => !busy);
  assert.equal(await thinking.count(), 0);
  assert.equal(await page.locator(".is-thinking").count(), 0);
  assert.equal(await page.evaluate(() => thinkingRun), null);
  assert.match(await page.locator("#messages .message.assistant .bubble").innerText(), /Premier texte\. Suite\./);

  // Arrêt pendant la réflexion.
  await send("Encore");
  await thinking.waitFor();
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector(".fs-thinking-label")?.textContent === "Arrêt en cours");
  await next();
  await page.waitForFunction(() => !busy);
  assert.equal(await thinking.count(), 0);

  // La recherche web garde son propre statut.
  await page.evaluate(() => { store.webSearch = true; });
  await send("Actualités");
  await page.waitForSelector(".fs-status");
  assert.equal(await thinking.isVisible(), false);
  await next();
  await next();
  await page.waitForFunction(() => !busy);
  assert.equal(await thinking.count(), 0);

  assert.deepEqual(errors, []);
  console.log("OK réflexion : orbe, temps, pause au milieu du texte, GitHub, arrêt et recherche", colorScheme, reducedMotion);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--disable-gpu"]});
  try {
    await scenario(browser, "dark", "no-preference");
    await scenario(browser, "light", "reduce");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
