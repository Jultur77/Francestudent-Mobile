"use strict";

// Longs textes collés dans Chromium : vraie interface et vrai code d'envoi, serveur simulé.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");
const LONG = Array.from({length:600}, (_, i) => "Ligne " + i + " du très long texte.").join("\n");

async function scenario(browser, colorScheme) {
  const page = await browser.newPage({viewport:{width:320, height:630}, isMobile:true, hasTouch:true, colorScheme, serviceWorkers:"block"});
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
    window.server = {uploads:[], messages:[], uploadStatus:200, chatStatus:200};
    const reply = (status, text) => ({ok:status < 300, status, text:async () => text, json:async () => JSON.parse(text)});
    apiFetch = async (url, options = {}) => {
      if (url === "/filesv2") {
        const file = options.body.get("file");
        server.uploads.push({name:file.name, text:await file.text()});
        return reply(server.uploadStatus, server.uploadStatus < 300 ? JSON.stringify({id:"file_" + server.uploads.length}) : '{"message":"refusé"}');
      }
      if (url === "/chats/stream") {
        server.messages.push(JSON.parse(options.body));
        if (server.chatStatus >= 300) return reply(server.chatStatus, '{"message":"trop long"}');
        return reply(200, 'event: response.output_text.delta\ndata: {"delta":"Bien lu."}\n\nevent: completed\ndata: {"chat_id":"11111111-1111-4111-8111-111111111111","message":{"id":"m","role":"assistant","content":"Bien lu."}}\n\n');
      }
      return reply(200, "{}");
    };
  });
  const paste = text => page.evaluate(value => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    const event = new ClipboardEvent("paste", {clipboardData:data, bubbles:true, cancelable:true});
    $("prompt").dispatchEvent(event);
    return event.defaultPrevented;
  }, text);
  const send = async () => {
    await page.locator("#send").click();
    await page.waitForFunction(() => !busy);
  };
  const settle = () => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 30)));
  const server = () => page.evaluate(() => window.server);
  const card = page.locator("#attachments .long-text");

  // Un texte court reste un collage ordinaire.
  assert.equal(await paste("Bonjour"), false);
  assert.equal(await card.count(), 0);

  // Un long texte devient un fichier, lisible, sans remplir la zone de saisie.
  assert.equal(await paste(LONG), true);
  await card.waitFor();
  assert.equal(await page.inputValue("#prompt"), "");
  assert.match((await card.innerText()).replace(/\s/g, " "), /texte-long\.txt.*\d\d \d{3} caractères/);
  assert.equal(await page.locator("#send").isEnabled(), true);
  const outside = await page.evaluate(() => [...document.querySelectorAll("#attachments .long-text, #attachments button, #send")].filter(node => {
    const box = node.getBoundingClientRect();
    return box.left < 0 || box.right > innerWidth + 1 || box.top < 0 || box.bottom > innerHeight + 1 || box.height < 43;
  }).map(node => node.className));
  assert.deepEqual(outside, [], "Carte entière à l'écran, avec des boutons assez grands");
  await card.locator(".attachment-name").click();
  await page.waitForSelector(".document-preview pre");
  assert.equal(await page.evaluate(() => document.querySelector(".document-preview pre").textContent), LONG);
  assert.equal(await page.evaluate(() => handleAndroidBack()), true);
  assert.equal(await page.locator(".document-preview").count(), 0);

  // Remis dans le message : il y reste, même si on le modifie, puis repart en fichier à l'envoi.
  await card.locator(".long-text-restore").click();
  assert.equal(await card.count(), 0);
  assert.equal(await page.inputValue("#prompt"), LONG);
  await page.evaluate(() => {
    const prompt = $("prompt");
    prompt.setRangeText("!", prompt.value.length, prompt.value.length, "end");
    prompt.dispatchEvent(new InputEvent("input", {bubbles:true}));
  });
  await settle();
  assert.equal(await card.count(), 0, "Modifier le texte remis ne le transforme pas en fichier");
  assert.equal(await page.inputValue("#prompt"), LONG + "!");
  await send();
  let state = await server();
  assert.equal(state.uploads.length, 1);
  assert.equal(state.uploads[0].name, "texte-long.txt");
  assert.equal(state.uploads[0].text, LONG + "!", "Le texte complet est envoyé");
  assert.deepEqual(state.messages[0].files, ["file_1"]);
  assert.match(state.messages[0].initialContent, /Mon message .*texte-long\.txt/);
  assert.doesNotMatch(state.messages[0].initialContent, /Ligne 10 /, "Le long texte n'est pas recopié dans le message");
  assert.equal(await page.inputValue("#prompt"), "");
  assert.equal(await card.count(), 0);
  assert.match(await page.locator("#messages .message.user").innerText(), /texte-long\.txt/);
  assert.match(await page.locator("#messages .message.assistant .bubble").innerText(), /Bien lu\./);
  assert.match(await page.evaluate(() => currentConversation().title), /^Ligne 0 du très long texte/);

  // Presse-papiers d'un clavier Android : pas d'événement « paste », la question reste.
  const keyboards = {
    "saisie du clavier": () => page.keyboard.insertText(LONG),
    "commande d'insertion": () => page.evaluate(value => { document.execCommand("insertText", false, value); }, LONG),
    "ligne par ligne": () => page.evaluate(value => {
      const prompt = $("prompt");
      for (const part of value.split(/(?<=\n)/)) {
        prompt.setRangeText(part, prompt.value.length, prompt.value.length, "end");
        prompt.dispatchEvent(new InputEvent("input", {bubbles:true}));
      }
    }, LONG)
  };
  for (const [name, insert] of Object.entries(keyboards)) {
    if (await card.count()) await card.locator(".attachment-remove").click();
    await page.fill("#prompt", "Résume ce texte : ");
    await settle();
    await insert();
    await card.waitFor().catch(async () => {
      const length = (await page.inputValue("#prompt")).length;
      throw new Error("Long texte non détecté (" + name + "), " + length + " caractères dans le champ");
    });
    assert.equal(await card.count(), 1, name);
    assert.equal(await page.inputValue("#prompt"), "Résume ce texte : ", name);
    assert.equal(await page.evaluate(() => pendingFiles[0].data), LONG, name);
  }
  await send();
  state = await server();
  assert.equal(state.uploads[1].text, LONG);
  assert.deepEqual(state.messages[1].files, ["file_2"]);
  assert.match(state.messages[1].initialContent, /^Résume ce texte :\s+Le long texte que j’ai collé/);

  // Le fichier reste lisible après un nouvel affichage de la discussion.
  await page.evaluate(() => renderMessages());
  await page.locator("#messages .message.user .attachment-chip").last().click();
  await page.waitForSelector(".document-preview pre");
  await page.evaluate(() => handleAndroidBack());

  // Fichiers refusés pour ce compte : le texte complet part dans le message.
  await page.evaluate(() => { server.uploadStatus = 403; });
  await paste(LONG);
  await page.fill("#prompt", "Et celui-ci ?");
  await send();
  state = await server();
  assert.equal(state.messages[2].files, undefined);
  assert.ok(state.messages[2].initialContent.includes(LONG));
  assert.match(state.messages[2].initialContent, /Lis tout avant de répondre\.$/);

  // Les deux refusés : une explication claire, et le fichier n'est pas perdu.
  await page.evaluate(() => { server.chatStatus = 413; });
  await paste(LONG);
  await send();
  assert.match(await page.locator("#messages .message.error .bubble").innerText(), /trop long.*code 403.*code 413.*Découpe-le/s);
  assert.equal(await page.evaluate(() => currentConversation().messages.filter(message => message.role === "user").pop().attachments[0].data), LONG);

  assert.deepEqual(errors, []);
  console.log("OK longs textes : collage, clavier, aperçu, retour dans le message, envoi en fichier et refus du serveur", colorScheme);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--disable-gpu"]});
  try {
    await scenario(browser, "light");
    await scenario(browser, "dark");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
