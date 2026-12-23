"use strict";

// Étapes GitHub dans Chromium, avec la vraie interface et des services simulés.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--disable-gpu"]});
  try {
    const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true, reducedMotion:"reduce", serviceWorkers:"block"});
    page.setDefaultTimeout(25000);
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
        ReplyNotifications:{addListener:() => ({remove:async () => {}})},
        GitHubMcp:{
          refresh:async () => ({}),
          connect:async () => ({login:"demo", version:"2025-11-25", tools:[
            {name:"get_file_contents", inputSchema:{type:"object"}, readOnly:true},
            {name:"create_or_update_file", inputSchema:{type:"object"}, readOnly:false}]}),
          invoke:async () => ({text:"contenu externe"})
        }
      }};
    });
    await page.goto("https://localhost/");
    await page.waitForSelector("#login-screen:not(.hidden)");
    await page.evaluate(async () => {
      store.profile = {name:"Camille", email:"demo@example.org"};
      agents = [{id:-1002, name:"FranceStudent", available:true}];
      store.agentId = -1002;
      store.session = "fixture";
      auth.accessToken = "fixture";
      auth.expiresAt = Date.now() + 3600000;
      $("login-screen").classList.add("hidden");
      $("app").classList.remove("hidden");
      renderProfile(); renderMessages(); renderModels(); renderHistory(); updateSendButton();
      window.hold = () => { window.gate = new Promise(resolve => { window.release = resolve; }); };
      streamChat = async (_conversation, text, _images, onDelta) => {
        if (text.startsWith("Mode GitHub pour cette demande. Résultat")) {
          await window.gate;
          onDelta("C’est fait.");
          return "C’est fait.";
        }
        const fence = String.fromCharCode(96).repeat(3);
        const write = text.includes("Demande : Modifie");
        const start = fence + "github-mcp\n" + JSON.stringify(write
          ? {name:"create_or_update_file", arguments:{owner:"demo", repo:"site", branch:"essai", path:"notes.txt", content:"CONTENU".repeat(1500)}}
          : {name:"get_file_contents", arguments:{owner:"demo", repo:"site", path:"README.md"}});
        if (write) { onDelta(start); await window.gate; }
        onDelta(start + "\n" + fence);
        return start + "\n" + fence;
      };
      await githubAction("connect");
    });
    const visible = () => page.evaluate(() => $("messages").innerText);
    const users = () => page.locator("#messages .message.user:visible .bubble").allTextContents();
    const send = async text => { await page.fill("#prompt", text); await page.locator("#send").click(); };
    const settled = count => page.waitForFunction(n => !busy && !githubState.activity && currentConversation()?.messages.length === n, count);
    const technical = /github-mcp|Résultat GitHub|Mode GitHub|contenu externe|CONTENU|"arguments"/;

    // Lecture : une seule ligne animée pendant le travail, aucun faux message.
    await page.evaluate(() => window.hold());
    await send("Lis le README de mon dépôt");
    await page.waitForFunction(() => document.querySelector(".github-trace.is-active")?.textContent.includes("Analyse du résultat"));
    assert.deepEqual(await users(), ["Lis le README de mon dépôt"]);
    assert.equal(await page.locator("#messages .message.assistant:visible").count(), 1, "Seule la ligne d'étape est affichée");
    assert.doesNotMatch(await visible(), technical);
    await page.evaluate(() => window.release());
    await settled(4);
    assert.equal(await page.locator(".github-trace.is-active").count(), 0);
    assert.match(await visible(), /GitHub · 1 action/);
    assert.match(await visible(), /C’est fait\./);
    assert.doesNotMatch(await visible(), /Lecture de README\.md/);
    await page.locator(".github-trace-title").click();
    assert.match(await visible(), /Lecture de README\.md/);
    const box = await page.locator(".github-trace-title").boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 391);

    // Modification longue : le JSON reste caché, la modification reste visible ensuite.
    await page.evaluate(() => window.hold());
    await send("Modifie notes.txt dans mon dépôt");
    await page.waitForSelector("#messages .github-call.is-open:visible");
    assert.doesNotMatch(await visible(), technical);
    await page.evaluate(() => window.release());
    await settled(8);
    assert.match(await visible(), /Modification de notes\.txt · demo\/site · essai/);
    assert.doesNotMatch(await visible(), technical);

    // Synchronisation : le serveur renvoie les textes techniques complets.
    await page.evaluate(() => {
      for (const message of currentConversation().messages) {
        if (message.prompt) message.content = message.prompt;
        delete message.prompt;
      }
      renderMessages();
    });
    assert.deepEqual(await users(), ["Lis le README de mon dépôt", "Modifie notes.txt dans mon dépôt"]);
    assert.equal(await page.locator(".github-trace").count(), 2);
    assert.doesNotMatch(await visible(), technical);

    // Une autre discussion ne garde aucune ligne GitHub.
    await page.evaluate(() => newConversation());
    assert.equal(await page.locator(".github-trace").count(), 0);
    assert.deepEqual(errors, []);
    console.log("OK étapes GitHub : une ligne animée, détail à la demande, aucun message technique.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
