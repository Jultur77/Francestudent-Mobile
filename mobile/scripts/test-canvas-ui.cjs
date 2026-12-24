"use strict";

// Canvas dans Chromium : vraie interface, vraie iframe isolée, réponses simulées.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");
const fence = "```";

const game = (extra = "") => `<!-- clics.html -->
<!DOCTYPE html>
<html lang="fr">
<head><title>Jeu de clics</title><style>button { width: 200px; height: 80px }</style></head>
<body>
<!-- ${"remplissage ".repeat(900)} -->
<button id="jouer">Jouer</button><p id="score"></p><p id="isole"></p><a id="lien" href="https://exemple.org">Lien</a>
<script>
let score = Number(localStorage.getItem("score") || 0);
const paint = () => { document.getElementById("score").textContent = "Score " + score; };
document.getElementById("jouer").onclick = () => { localStorage.setItem("score", ++score); paint(); };
let acces = "ouvert";
try { parent.document.title; } catch { acces = "isolé"; }
document.getElementById("isole").textContent = acces + " " + origin + " " + typeof window.Capacitor;
paint();
${extra}
</script>
</body>
</html>`;

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--disable-gpu"]});
  try {
    // Pas de serviceWorkers:"block" ici : Playwright 1.62 lit alors navigator.serviceWorker dans
    // chaque iframe, ce qui lève une SecurityError dans l'aperçu isolé (absente sur un téléphone).
    const page = await browser.newPage({viewport:{width:390, height:844}, isMobile:true, hasTouch:true, reducedMotion:"reduce"});
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on("pageerror", error => { if (!/boum/.test(error.message)) errors.push(error.message); });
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
      if (window !== window.top) return;
      window.Capacitor = {getPlatform:() => "android", isNativePlatform:() => true, Plugins:{
        SessionVault:{read:async () => ({})},
        ReplyNotifications:{addListener:() => ({remove:async () => {}})},
        FileSaver:{save:async file => { window.savedFile = file; return {path:file.name}; }}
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
    const started = () => page.waitForFunction(() => Boolean(window.emit));
    const emit = (name, data) => page.evaluate(([name, data]) => window.emit(name, data), [name, data]);
    const write = text => emit("response.output_text.delta", {delta:text});
    const finish = async (count, chat = "c1") => {
      await emit("completed", {chat_id:chat, message:{role:"assistant", content:""}});
      await page.evaluate(() => window.closeStream());
      await page.waitForFunction(n => !busy && !canvasLive && currentConversation()?.messages.length === n, count);
    };
    const status = text => page.waitForFunction(text => $("canvas-status").textContent.includes(text), text);
    const open = () => page.locator("#canvas-panel").isVisible();
    // Les messages exacts, pour qu'un échec dise tout de suite ce que l'aperçu a signalé.
    const noProblem = async step => {
      assert.deepEqual(await page.evaluate(() => canvasView.errors), [], "Erreur signalée par l'aperçu : " + step);
      assert.equal(await page.locator("#canvas-problem").isVisible(), false, "Bandeau d'erreur affiché : " + step);
    };
    const frame = page.frameLocator("#canvas-preview iframe");
    const frameText = (selector, text) => frame.locator(selector).filter({hasText:text}).waitFor();
    const lastSent = () => page.evaluate(() => window.sent[window.sent.length - 1]);

    // Création : le code s'écrit en direct, puis le jeu fonctionne.
    await page.fill("#prompt", "Crée un jeu avec des images");
    await page.locator("#send").click();
    await started();
    assert.match(await lastSent(), /^\[Canvas FranceStudent\][\s\S]*\[Demande\]\nCrée un jeu avec des images$/);
    assert.equal(await page.locator("#messages .message.user .bubble").textContent(), "Crée un jeu avec des images");
    assert.equal(await page.locator(".fs-imggen").count(), 0, "Un jeu n'est pas une image à générer");
    assert.equal(await open(), false);
    const first = game();
    await write("Voici ton jeu.\n\n" + fence + "html\n" + first.slice(0, -200));
    await status("Écriture du code");
    assert.equal(await page.locator("#canvas-tab-preview").isDisabled(), true);
    assert.match(await page.locator("#canvas-code").textContent(), /remplissage/);
    assert.match(await page.locator("#messages .canvas-card").textContent(), /Jeu de clics.*Écriture du code/);
    assert.doesNotMatch(await page.locator("#messages").textContent(), /remplissage|DOCTYPE/, "Le code long n'envahit pas la discussion");
    await write(first.slice(-200) + "\n" + fence + "\n\nBon jeu !");
    await finish(2);
    await status("Aperçu et code");
    assert.equal(await page.textContent("#canvas-title"), "Jeu de clics");
    await frameText("#score", "Score 0");
    await noProblem("ouverture");
    await frame.locator("#jouer").click();
    await frame.locator("#jouer").click();
    await frameText("#score", "Score 2");
    assert.equal(await frame.locator("#isole").textContent(), "isolé null undefined", "L'aperçu ne voit ni l'application ni les modules natifs");
    await frame.locator("#lien").click();
    await frameText("[role=alert]", "Lien désactivé");
    await noProblem("jeu et lien");

    // Le meilleur score survit à un redémarrage de l'aperçu.
    await page.waitForFunction(() => currentConversation().canvasData?.["clics.html"]?.score === "2");
    await page.locator("#canvas-reload").click();
    await frameText("#score", "Score 2");

    // Code, enregistrement, tailles d'écran.
    await page.locator("#canvas-tab-code").click();
    assert.equal(await page.locator("#canvas-code").isVisible(), true);
    assert.ok(await page.locator("#canvas-code .tok-keyword").count() > 0);
    await page.locator("#canvas-save").click();
    await page.waitForFunction(() => window.savedFile?.name === "clics.html");
    await page.locator("#canvas-tab-preview").click();
    for (const [width, height] of [[320, 630], [720, 380], [390, 844]]) {
      await page.setViewportSize({width, height});
      // La hauteur suit l'événement resize : attendre qu'elle soit appliquée avant de mesurer.
      await page.waitForFunction(([width, height]) => innerWidth === width && innerHeight === height &&
        Math.abs($("canvas-panel").getBoundingClientRect().height - height) < 2, [width, height]);
      const bad = await page.evaluate(() => [...$("canvas-panel").querySelectorAll("button, input, .canvas-view")].filter(node => {
        const box = node.getBoundingClientRect();
        return box.width && (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1 || box.height < 43.5);
      }).map(node => node.id || node.className));
      assert.deepEqual(bad, [], "Commandes hors écran en " + width + " × " + height);
      const view = await page.locator(".canvas-view").boundingBox();
      assert.ok(view.height > height * 0.5, "Aperçu trop petit en " + width + " × " + height);
    }

    // Plein écran, puis bouton Retour en deux temps.
    await page.locator("#canvas-full").click();
    assert.equal(await page.locator("#canvas-form").isVisible(), false);
    assert.equal(await page.evaluate(() => handleAndroidBack()), true);
    assert.equal(await page.locator("#canvas-form").isVisible(), true);

    // Modification depuis le canvas : le brouillon de la discussion est conservé.
    await page.evaluate(() => { $("prompt").value = "mon brouillon"; });
    await page.fill("#canvas-input", "Ajoute un chronomètre");
    await page.locator("#canvas-send").click();
    await started();
    assert.match(await lastSent(), /\[Demande\]\nAjoute un chronomètre$/);
    assert.doesNotMatch(await lastSent(), /Version à modifier/);
    assert.equal(await page.inputValue("#prompt"), "mon brouillon");
    await status("réfléchit");
    await write(fence + "html\n" + game("throw new Error('boum');") + "\n" + fence);
    await finish(4);
    await status("Version 2 sur 2");
    await page.waitForFunction(() => !$("canvas-problem").hidden);
    const problem = await page.textContent("#canvas-problem");
    assert.match(problem, /boum \(ligne \d+\)/);
    const line = Number(/ligne (\d+)/.exec(problem)[1]);
    assert.match(game("throw new Error('boum');").split("\n")[line - 1], /boum/, "La ligne signalée est celle du code affiché");
    await page.locator("#canvas-previous").click();
    await status("Version 1 sur 2");
    await frameText("#score", "Score 2");
    await noProblem("retour à la version 1");
    await page.locator("#canvas-next").click();
    await page.waitForFunction(() => !$("canvas-problem").hidden);

    // Correction demandée en un toucher, mais réponse sans code : la version reste ouverte.
    await page.locator("#canvas-problem button").click();
    await started();
    assert.match(await lastSent(), /Corrige ces erreurs[\s\S]*boum/);
    await write("Peux-tu préciser ?");
    await finish(6);
    await status("Version 2 sur 2");
    assert.equal(await open(), true);

    // Fermeture pendant l'écriture : le canvas ne revient pas tout seul.
    await page.fill("#canvas-input", "Change la couleur");
    await page.locator("#canvas-send").click();
    await started();
    await write(fence + "html\n" + game().slice(0, 400));
    await status("Écriture du code");
    await page.locator("#canvas-close").click();
    await write("suite");
    await page.waitForTimeout(300);
    assert.equal(await open(), false);
    await finish(8);
    assert.equal(await open(), false);
    assert.equal(await page.evaluate(() => $("app").inert), false);
    assert.match(await page.locator("#messages .canvas-card").last().textContent(), /Code incomplet/);
    await page.locator("#messages .canvas-card").first().click();
    await status("Version 1 sur 3");
    await frameText("#score", "Score 2");
    assert.equal(await page.evaluate(() => handleAndroidBack()), true);
    assert.equal(await open(), false);
    assert.equal(await page.locator("#canvas-preview iframe").count(), 0, "Le jeu et son bruit s'arrêtent");

    // Synchronisation : la consigne n'apparaît jamais comme un message de l'utilisateur.
    await page.evaluate(async () => {
      window.serverMessages = currentConversation().messages.map((message, index) => ({
        id:"s" + index, role:message.role, content:message.prompt || message.content, createdAt:new Date(1700000000000 + index * 1000).toISOString()
      }));
      currentConversation().messages = [];
      await loadConversationFromServer(currentConversation());
    });
    assert.equal(await page.locator("#messages .message.user .bubble").first().textContent(), "Crée un jeu avec des images");
    assert.doesNotMatch(await page.locator("#messages").textContent(), /\[Canvas FranceStudent\]/);
    assert.equal(await page.locator("#messages .canvas-card").count(), 3);

    // Nouvelle discussion : une question ordinaire ne change pas, le menu + active le canvas.
    await page.evaluate(() => { newConversation(); $("prompt").value = ""; });
    await page.fill("#prompt", "Explique la photosynthèse");
    await page.locator("#send").click();
    await started();
    assert.equal(await lastSent(), "Explique la photosynthèse");
    await write("Un exemple :\n\n" + fence + 'html\n<a href="x">lien</a>\n' + fence);
    await finish(2, "c2");
    assert.equal(await page.locator("#messages .canvas-card").count(), 0);
    assert.equal(await page.locator("#messages .code-block").count(), 1);
    assert.equal(await open(), false);
    await page.locator("#attach").click();
    await page.locator("#toggle-canvas").click();
    assert.equal(await page.getAttribute("#toggle-canvas", "aria-checked"), "true");
    assert.match(await page.getAttribute("#attach", "aria-label"), /Canvas/);
    await page.locator("#attach").click();
    await page.locator("#toggle-image").click();
    assert.equal(await page.getAttribute("#toggle-canvas", "aria-checked"), "false", "Image et canvas s'excluent");
    assert.deepEqual(errors, []);
    console.log("OK canvas : code en direct, jeu isolé et jouable, score conservé, versions, erreurs, plein écran, retour et synchronisation.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
