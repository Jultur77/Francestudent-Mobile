"use strict";

// Real WebView assets in Chromium. No requests to FranceStudent or GitHub.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const {androidIndex} = require("./android-web.cjs");
const root = path.resolve(__dirname, "../www");

async function scenario(browser, width, height, colorScheme) {
  const page = await browser.newPage({
    viewport:{width, height}, isMobile:true, hasTouch:true, reducedMotion:"reduce", colorScheme,
    serviceWorkers:"block"
  });
  page.setDefaultTimeout(25000);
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
    window.invocations = [];
    window.Capacitor = {getPlatform:()=>"android", isNativePlatform:()=>true, Plugins:{
      SessionVault:{read:async()=>({})},
      // The injected Android bridge returns a handle synchronously, unlike the npm proxy.
      ReplyNotifications:{addListener(event) {
        window.replyEvent = event;
        return {remove:async()=>{}};
      }},
      GitHubMcp:{
        refresh:async()=>({}),
        connect:async()=>({login:"demo",version:"2025-11-25",tools:[
          {name:"get_me",inputSchema:{type:"object"},readOnly:true},
          {name:"create_issue",inputSchema:{type:"object"},readOnly:false}]}),
        invoke:async args=>{
          window.invocations.push(args);
          if (args.name === "create_issue" && !window.allowWrite) throw {code:"CANCELLED"};
          return {text:"résultat local"};
        }
      }
    }};
  });
  const click = selector => page.locator(selector).first().click();
  const inside = async selector => {
    const box = await page.locator(selector).first().boundingBox();
    assert.ok(box && box.width && box.x >= -1 && box.x + box.width <= width + 1,
      selector + " dépasse à " + width + " px " + JSON.stringify(box));
  };
  await page.goto("https://localhost/");
  await page.waitForSelector("#login-screen:not(.hidden)");
  assert.equal(await page.evaluate(()=>window.replyEvent),"openReply");
  assert.equal(await page.textContent("#login-error"),"");
  assert.equal(await page.locator(".cookie-login").count(),0);
  await inside("#password-input");
  if (width > height) {
    const button = await page.locator("#login-button").boundingBox();
    assert.ok(button.y + button.height <= height, "Connexion hors du premier écran en paysage");
  }
  await click("#password-reveal");
  assert.equal(await page.getAttribute("#password-input","type"), "text");
  await click("#password-reveal");
  assert.equal(await page.getAttribute("#password-input","type"), "password");
  await page.evaluate(() => {
    const server = {id:"test",server_label:"Calendrier",server_url:"https://example.org/mcp",enabled:true,
      available_tools:[{name:"cached"}]};
    window.discoveryCount = 0;
    settingsApi = async (path,options) => {
      if (path === "/mcp/servers") return [{...server}];
      if (path === "/mcp/servers/test/discover" && options.method === "POST") {
        window.discoveryCount++;
        if (window.discoveryCount === 1) return {tools:[]};
        if (window.discoveryCount === 2) throw new Error("Hors ligne");
        return {tools:[{name:"agenda"}]};
      }
      if (path === "/mcp/servers/test" && options.method === "POST") {
        window.lastChange = JSON.parse(options.body);
        Object.assign(server, window.lastChange);
        return server;
      }
      return {data:[]};
    };
    store.profile={name:"Camille",email:"demo@example.org"};
    agents=[{id:-1002,name:"FranceStudent",available:true}];
    store.agentId=-1002;
    store.session="fixture";
    auth.accessToken="fixture";
    auth.expiresAt=Date.now()+3600000;
    $("login-screen").classList.add("hidden");
    $("app").classList.remove("hidden");
    renderProfile();renderMessages();renderModels();renderHistory();updateSendButton();
  });
  await inside("#send");
  assert.ok(await page.evaluate(()=>{
    const title = document.querySelector("#empty-state h2").getBoundingClientRect();
    const messages = document.querySelector("#messages").getBoundingClientRect();
    return title.top >= messages.top - 1 && title.bottom <= messages.bottom + 1;
  }),"Titre d’accueil masqué ou tronqué en "+width+" × "+height);
  const ideas = () => page.locator("[data-starter] span").allTextContents();
  const firstIdeas = await ideas();
  assert.deepEqual(firstIdeas, ["Trouver une idée de repas","Rédiger un message","Comprendre une notion"]);
  await page.waitForFunction(()=>document.querySelector("#empty-state .desk-art").naturalWidth > 0);
  const clipped = await page.evaluate(()=>{
    const region = $("messages").getBoundingClientRect();
    return [...document.querySelectorAll("[data-starter],#more-starters")].filter(button => {
      const box = button.getBoundingClientRect();
      return box.height < 44 || box.top < region.top - 1 || box.bottom > region.bottom + 1;
    }).map(button=>button.textContent.trim());
  });
  assert.deepEqual(clipped, [], "Commandes masquées en "+width+" × "+height+" : "+clipped.join(", "));
  await page.fill("#prompt","des tomates et du riz");
  await click("[data-starter]");
  const draft = await page.inputValue("#prompt");
  assert.equal(draft,"Propose-moi un repas simple avec des tomates et du riz");
  await page.evaluate(()=>renderMessages());
  assert.deepEqual(await ideas(), firstIdeas);
  await click("#more-starters");
  const nextIdeas = await ideas();
  assert.ok(nextIdeas.every(label=>!firstIdeas.includes(label)));
  assert.equal(await page.inputValue("#prompt"),draft);
  const second = page.locator("[data-starter]").nth(1);
  await second.click();
  assert.equal(await page.inputValue("#prompt"),await second.getAttribute("data-starter")+"des tomates et du riz");
  assert.equal(await page.evaluate(()=>store.conversations.length),0);
  await click("#quick-new");
  assert.ok((await ideas()).every(label=>!nextIdeas.includes(label)));
  await page.fill("#prompt","Ligne 1");
  await page.press("#prompt","End");
  await page.press("#prompt","Enter");
  assert.equal(await page.inputValue("#prompt"),"Ligne 1\n");
  if (width <= 768) await click("#menu-toggle");
  await page.waitForSelector("#history .history-empty");
  const labels = await page.locator(".drawer-shortcuts button").allTextContents();
  assert.deepEqual(labels.map(s => s.trim()), ["Projets","Bibliothèque"]);
  assert.equal(await page.evaluate(() => typeof openFranceIDE === "undefined" && !document.getElementById("france-ide-open")), true);
  const projects = await page.locator("#projects-open").boundingBox();
  const library = await page.locator("#library-open").boundingBox();
  const row = await page.locator(".drawer-shortcuts").boundingBox();
  assert.ok(Math.abs(projects.width - library.width) < 1 && projects.y === library.y &&
    Math.abs(library.x + library.width - row.x - row.width) < 1, "Les deux raccourcis doivent remplir la même rangée");
  for (const selector of ["#new-chat","#projects-open","#library-open","#history-pinned","#user-button"]) {
    await inside(selector);
    const box = await page.locator(selector).boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44 && box.y >= 0 && box.y + box.height <= height + 1, selector);
  }
  await page.evaluate(() => {
    const base = {agentId:-1002, messages:[], updatedAt:Date.now()};
    store.conversations = [
      {...base,id:"revision",title:"Plan de révision",pinned:true},
      {...base,id:"maths",title:"Algèbre",messages:[{role:"user",content:"Étudier les fonctions"}]},
      {...base,id:"autre",projectId:"projet",title:"Autre révision"}
    ];
    renderHistory();
  });
  const titles = () => page.locator("#history .history-title").allTextContents();
  assert.deepEqual(await titles(), ["Plan de révision","Algèbre"]);
  await page.fill("#search-input","REVISION");
  assert.deepEqual(await titles(), ["Plan de révision"]);
  await page.fill("#search-input","etudier");
  assert.deepEqual(await titles(), ["Algèbre"]);
  await click("#history-pinned");
  assert.equal(await page.getAttribute("#history-pinned","aria-pressed"),"true");
  assert.equal(await page.textContent("#history .history-empty strong"),"Aucune discussion trouvée");
  await click("#search-clear");
  assert.deepEqual(await titles(), ["Plan de révision"]);
  await click(".history-more");
  await inside("#conv-menu");
  const menu = await page.locator("#conv-menu").boundingBox();
  assert.ok(menu.y >= 0 && menu.y + menu.height <= height, "Actions hors écran");
  assert.equal(await page.textContent("#conv-pin span"),"Désépingler");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(()=>document.activeElement.id),"conv-rename");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".history-more:focus").count(),1);
  await click("#history-pinned");
  await click('[aria-label="Actions pour Algèbre"]');
  await click("#conv-pin");
  await click("#history-pinned");
  assert.deepEqual(await titles(), ["Plan de révision","Algèbre"]);
  await page.fill("#search-input","plan");
  const beforeNew = await ideas();
  await click("#new-chat");
  assert.ok((await ideas()).every(label=>!beforeNew.includes(label)));
  assert.equal(await page.inputValue("#search-input"),"");
  assert.equal(await page.getAttribute("#history-pinned","aria-pressed"),"false");
  await page.evaluate(()=>{ store.conversations = []; renderHistory(); });
  if (width === 390) {
    await click("#menu-toggle");
    await page.setViewportSize({width:900,height});
    await page.waitForSelector("#overlay.hidden",{state:"attached"});
    await page.setViewportSize({width,height});
  }
  for (const [button,dialog] of [["projects-open","projects-window"],["library-open","file-library"]]) {
    if (width <= 768) await click("#menu-toggle");
    await click("#"+button);
    await page.waitForSelector("#"+dialog+"[open]");
    await inside("#"+dialog);
    assert.equal(await page.evaluate(()=>handleAndroidBack()),true);
    await page.waitForSelector("#"+dialog+"[open]",{state:"detached"});
    await page.evaluate(()=>closeSidebar());
  }
  if (width <= 768) await click("#menu-toggle");
  await click("#user-button");
  assert.equal(await page.getAttribute("#user-button","aria-expanded"),"true");
  for (const tab of ["account","general","skills","mcp"]) {
    await inside("#tab-"+tab);
    await click("#tab-"+tab);
    assert.equal(await page.getAttribute("#tab-"+tab,"aria-selected"),"true");
  }
  await inside("#github-connect");
  const server = page.locator('[data-mcp-id="test"]');
  const status = server.locator('[role="status"]');
  assert.match(await status.textContent(), /non testée/);
  const discover = server.getByRole("button",{name:"Tester la connexion"});
  await discover.click();
  assert.match(await status.textContent(), /Aucun outil confirmé/);
  await discover.click();
  assert.match(await status.textContent(), /non vérifiée/);
  assert.match(await server.textContent(), /Hors ligne/);
  await discover.click();
  assert.match(await status.textContent(), /Découverte réussie/);
  assert.match(await server.textContent(), /agenda/);
  assert.doesNotMatch(await server.textContent(), /cached/);
  await server.getByRole("button",{name:"Modifier"}).click();
  await server.locator("form.mcp-update input.settings-input").fill("Mon-agenda");
  await server.getByRole("button",{name:"Enregistrer"}).click();
  assert.deepEqual(await page.evaluate(()=>window.lastChange),{
    server_label:"Mon-agenda",server_description:"",require_approval:"always"
  });
  assert.match(await server.textContent(), /Mon-agenda/);
  await click("#mcp-add");
  await page.waitForSelector("#mcp-wizard[open]");
  assert.equal(await page.evaluate(()=>handleAndroidBack()),true);
  assert.equal(await page.locator("#mcp-wizard[open]").count(),0);
  await click("#github-connect");
  await page.waitForSelector("#github-test:visible");
  assert.equal(await page.textContent("#github-identity"),"@demo");
  assert.match(await page.textContent("#github-connect-status"), /2 outils ·/);
  for (const selector of ["#github-connect","#github-refresh","#github-test","#github-disconnect"]) await inside(selector);
  await click("#github-test");
  await page.waitForFunction(()=>document.querySelector("#github-connect-status").textContent.includes("get_me"));
  await click("#settings-close");
  await page.evaluate(()=>closeSidebar());
  await click("#attach");
  await inside("#attach-menu");
  assert.ok(await page.evaluate(() => {
    const menu = $("attach-menu").getBoundingClientRect();
    return [...$("attach-menu").querySelectorAll("button:not([hidden])")].every(button => {
      const box = button.getBoundingClientRect();
      return box.top >= menu.top - 1 && box.bottom <= menu.bottom + 1;
    });
  }), "Un outil est caché");
  await click("#toggle-web");
  assert.equal(await page.getAttribute("#toggle-web","aria-checked"),"true");
  await click("#toggle-web");
  assert.equal(await page.getAttribute("#toggle-web","aria-checked"),"false");
  // Actif dès la connexion. Le menu permet de couper puis de remettre GitHub.
  assert.equal(await page.getAttribute("#github-toggle","aria-checked"),"true");
  await click("#github-toggle");
  assert.equal(await page.getAttribute("#github-toggle","aria-checked"),"false");
  await click("#attach");
  await click("#github-toggle");
  await page.waitForSelector("#github-draft:visible");
  await page.evaluate(()=>{
    window.sentRequests = [];
    streamChat=async (_conversation,text,_images,onDelta)=>{
      window.sentRequests.push(text);
      const fence = String.fromCharCode(96).repeat(3);
      const name = text.includes("Demande : Ouvre") ? "create_issue" : "get_me";
      const answer = text.startsWith("Mode GitHub pour cette demande. Résultat") ? "C’est fait."
        : 'Voici ma proposition :\n\n'+fence+'github-mcp\n{"name":"'+name+'","arguments":{}}\n'+fence;
      onDelta(answer);
      return answer;
    };
  });
  const settled = count => page.waitForFunction(n=>!busy && currentConversation()?.messages.length === n, count);
  // Lecture : exécutée puis transmise à l'assistant sans aucun geste.
  await page.fill("#prompt","Montre mon profil GitHub");
  await click("#send");
  await settled(4);
  assert.match(await page.evaluate(()=>window.sentRequests[0]), /get_me/);
  assert.match(await page.evaluate(()=>window.sentRequests[1]), /résultat local/);
  assert.equal(await page.inputValue("#prompt"),"");
  assert.equal(await page.locator("#messages .github-review").count(),0);
  assert.equal(await page.locator("#messages .file-card").count(),0);
  assert.match(await page.textContent("#messages"), /Résultat GitHub · get_me/);
  // Modification refusée dans la fenêtre Android : rien n'est transmis, le bouton reste.
  await page.fill("#prompt","Ouvre une issue dans mon dépôt");
  await click("#send");
  await page.waitForSelector("#messages .github-review:enabled");
  await page.waitForFunction(()=>window.invocations.length === 3 && !busy && !githubState.invoking);
  assert.equal(await page.evaluate(()=>window.sentRequests.length),3);
  // Un réaffichage (synchronisation, retour dans l'application) garde un seul bouton et n'exécute rien.
  await page.evaluate(()=>renderMessages());
  assert.equal(await page.locator("#messages .github-review").count(),1);
  assert.equal(await page.textContent("#messages .github-review"),"Examiner et autoriser · create_issue");
  assert.equal(await page.evaluate(()=>window.invocations.length),3);
  await inside("#messages .github-review");
  await page.evaluate(()=>{window.allowWrite = true;});
  await click("#messages .github-review");
  await settled(8);
  assert.equal(await page.locator("#messages .github-review").count(),0);
  assert.equal(await page.locator("#github-draft").isVisible(),true);
  await click("#github-draft");
  assert.equal(await page.locator("#github-draft").isVisible(),false);
  assert.equal(await page.getAttribute("#github-toggle","aria-checked"),"false");
  assert.deepEqual(await page.evaluate(()=>window.invocations.map(call=>call.name)),["get_me","get_me","create_issue","create_issue"]);
  const beforeReload = await ideas();
  await page.reload();
  await page.waitForSelector("#login-screen:not(.hidden)");
  assert.ok((await ideas()).every(label=>!beforeReload.includes(label)));
  assert.deepEqual(errors,[]);
  console.log("OK",width,height,colorScheme);
  await page.close();
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome",args:["--disable-gpu"]});
  try {
    for (const viewport of [[390,844,"light"],[320,630,"dark"],[720,380,"light"],[900,1060,"dark"]]) {
      await scenario(browser,...viewport);
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
