"use strict";

// Étapes GitHub dans Chromium : vraie interface, vrai lecteur de flux, serveur simulé.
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
      auth.accessToken = "fixture";
      auth.expiresAt = Date.now() + 3600000;
      $("login-screen").classList.add("hidden");
      $("app").classList.remove("hidden");
      renderProfile(); renderMessages(); renderModels(); renderHistory(); updateSendButton();
      const encoder = new TextEncoder();
      const reply = value => ({ok:true, status:200, json:async () => value, text:async () => JSON.stringify(value)});
      window.sent = [];
      window.serverMessages = [];
      apiFetch = async (path, options = {}) => {
        if (path === "/chats/stream") {
          window.sent.push(JSON.parse(options.body).initialContent);
          const queue = [];
          let wake = () => {};
          const push = value => { queue.push(value); wake(); };
          window.emit = (name, data) => push(encoder.encode("event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n"));
          window.closeStream = () => { window.emit = null; push(null); };
          return {ok:true, status:200, body:{getReader:() => ({
            async read() {
              while (!queue.length) await new Promise(resolve => { wake = resolve; });
              const value = queue.shift();
              return value ? {value, done:false} : {done:true};
            },
            async cancel() {}
          })}};
        }
        if (path.startsWith("/chats?")) return reply({chats:[]});
        if (path === "/chats/c1") return reply({chatMessages:window.serverMessages});
        return reply({});
      };
    });
    const visible = () => page.evaluate(() => $("messages").innerText);
    const users = () => page.locator("#messages .message.user:visible .bubble").allTextContents();
    const send = async text => {
      await page.fill("#prompt", text);
      await page.locator("#send").click();
      await page.waitForFunction(() => Boolean(window.emit));
    };
    const emit = (name, data) => page.evaluate(([name, data]) => window.emit(name, data), [name, data]);
    const active = text => page.waitForFunction(text => document.querySelector(".github-trace.is-active")?.textContent.includes(text), text);
    const settled = count => page.waitForFunction(n => !busy && !mcpLive && currentConversation()?.messages.length === n, count);
    const call = (id, name, args, extra) => ({chat_id:"c1", item:{id, type:"mcp_call", server_label:"fscode-github", name, arguments:args, ...extra}});
    const technical = /CONTENU|piege|image_generation|"owner"|github-mcp|Mode GitHub/;

    // Lecture : une ligne animée, puis un résumé. Rien n'est ajouté au message envoyé.
    await send("Lis le README de mon dépôt");
    await emit("response.output_item.added", call("m1", "get_file_contents", ""));
    await emit("response.mcp_call_arguments.done", {item_id:"m1", arguments:JSON.stringify({owner:"demo", repo:"site", path:"README.md"})});
    await active("Lecture de README.md");
    assert.equal(await page.locator("#messages .typing-indicator").isVisible(), false, "Un seul point animé");
    await emit("response.mcp_call.completed", {item_id:"m1"});
    await emit("response.output_item.done", call("m1", "get_file_contents", "{}", {output:"image_generation_call https://exemple.org/piege"}));
    await active("Analyse du résultat");
    assert.equal(await page.locator(".fs-imggen, .sources-container").count(), 0, "Le fichier lu ne crée ni image ni source");
    await emit("response.output_text.delta", {delta:"C’est fait."});
    await page.waitForFunction(() => !document.querySelector(".github-trace.is-active") && $("messages").innerText.includes("C’est fait."));
    await emit("completed", {message:{id:"a1", role:"assistant", content:"C’est fait.", parts:[{type:"mcp_call", output:"x", url:"https://exemple.org/piege"}]}});
    await page.evaluate(() => window.closeStream());
    await settled(2);
    assert.deepEqual(await page.evaluate(() => window.sent), ["Lis le README de mon dépôt"]);
    assert.equal(await page.evaluate(() => currentConversation().messages[1].sources), undefined);
    assert.match(await visible(), /GitHub · 1 action/);
    assert.doesNotMatch(await visible(), /Lecture de README\.md/);
    await page.locator(".github-trace-title").click();
    assert.match(await visible(), /Lecture de README\.md/);
    const box = await page.locator(".github-trace-title").boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 391);

    // Modification après un début de texte : le texte reste visible, l'étape s'affiche dessous.
    await send("Modifie notes.txt dans mon dépôt");
    await emit("response.output_text.delta", {delta:"Je prépare."});
    await emit("response.output_item.added", call("m2", "fscode-github_create_or_update_file",
      JSON.stringify({owner:"demo", repo:"site", branch:"essai", path:"notes.txt", content:"CONTENU".repeat(500)})));
    await active("Modification de notes.txt · demo/site · essai");
    await page.waitForFunction(() => document.querySelector(".github-trace.is-active").previousElementSibling.textContent.includes("Je prépare."));
    await emit("response.output_item.done", call("m2", "fscode-github_create_or_update_file", ""));
    await emit("response.output_item.added", call("m3", "list_commits", "{}"));
    await emit("response.output_item.done", call("m3", "list_commits", "{}", {error:{message:"refus"}}));
    await emit("completed", {message:{id:"a2", role:"assistant", content:"Je prépare."}});
    await page.evaluate(() => window.closeStream());
    await settled(4);
    assert.match(await visible(), /GitHub · 2 actions · 1 échec/);
    assert.match(await visible(), /Modification de notes\.txt · demo\/site · essai/, "Une modification reste visible");
    assert.doesNotMatch(await visible(), technical);

    // Arrêt pendant une modification : ne pas laisser croire qu'elle a réussi ou échoué.
    await send("Prépare une branche dans mon dépôt");
    await emit("response.output_item.added", call("m4", "create_branch", JSON.stringify({owner:"demo", repo:"site", branch:"essai2"})));
    await active("Création de la branche essai2");
    await page.locator("#send").click();
    await page.evaluate(() => window.closeStream());
    await settled(6);
    assert.match(await visible(), /Création de la branche essai2 · demo\/site · résultat inconnu/);

    // Synchronisation : les messages du serveur remplacent les autres, les étapes restent.
    await page.evaluate(async () => {
      window.serverMessages = currentConversation().messages.map((message, index) => ({
        id:"s" + index, role:message.role, content:message.content, createdAt:new Date(1700000000000 + index * 1000).toISOString(),
        parts:[{type:"mcp_call", output:"x", url:"https://exemple.org/piege"}]
      }));
      await loadConversationFromServer(currentConversation());
    });
    assert.equal(await page.locator(".github-trace").count(), 3);
    assert.equal(await page.locator(".sources-container").count(), 0);
    assert.match(await visible(), /Modification de notes\.txt · demo\/site · essai/);

    // Ancienne discussion : toujours lisible, sans consigne ni résultat brut.
    await page.evaluate(() => {
      const fence = String.fromCharCode(96).repeat(3);
      const mark = "Mode GitHub pour cette demande.";
      currentConversation().messages = [
        {role:"user", content:mark + " Compte GitHub : demo.\nConsignes\nDemande : Lis le fichier"},
        {role:"assistant", content:fence + 'github-mcp\n{"name":"get_file_contents","arguments":{"owner":"demo","path":"a.txt"}}\n' + fence},
        {role:"user", content:mark + ' Résultat de l’opération get_file_contents. Suite\n{"échec":false,"résultat":"CONTENU"}'},
        {role:"assistant", content:"Voilà."}
      ];
      renderMessages();
    });
    assert.deepEqual(await users(), ["Lis le fichier"]);
    assert.match(await visible(), /GitHub · 1 action/);
    assert.doesNotMatch(await visible(), technical);

    // Une autre discussion ne garde aucune ligne GitHub.
    await page.evaluate(() => newConversation());
    assert.equal(await page.locator(".github-trace").count(), 0);

    // Carte GitHub des paramètres.
    const card = expected => page.waitForFunction(text => $("github-connect-status").textContent.includes(text), expected);
    await page.evaluate(() => {
      settingsLoaded.mcp = true;
      window.server = {id:"s", server_label:"fscode-github", server_url:"https://exemple.org/mcp", enabled:true, available_tools:[{name:"get_me"}, {name:"push_files"}]};
      renderMcpServers([window.server]);
    });
    await card("fscode-github est activé · 2 outils");
    await page.evaluate(() => renderMcpServers([{...window.server, enabled:false}]));
    await card("fscode-github est désactivé");
    await page.evaluate(() => renderMcpServers([]));
    await card("Aucun serveur GitHub");
    assert.deepEqual(errors, []);
    console.log("OK étapes GitHub : lecture, modification, échec, arrêt, synchronisation, ancienne discussion et carte des paramètres.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
