"use strict";

// Real WebView assets in Chromium. No requests to FranceStudent or GitHub.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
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
        connect:async()=>({login:"demo",version:"2025-11-25",tools:[{name:"get_me",inputSchema:{type:"object"}}]}),
        invoke:async args=>{window.invocations.push(args);return {text:"résultat local"};}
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
  if (await page.locator("[data-starter]").first().isVisible()) {
    await click("[data-starter]");
    assert.ok(await page.inputValue("#prompt"));
  }
  await page.fill("#prompt","Ligne 1");
  await page.press("#prompt","End");
  await page.press("#prompt","Enter");
  assert.equal(await page.inputValue("#prompt"),"Ligne 1\n");
  for (const [button,dialog] of [["projects-open","projects-window"],["library-open","file-library"],["france-ide-open","france-ide"]]) {
    if (width <= 768) await click("#menu-toggle");
    await click("#"+button);
    await page.waitForSelector("#"+dialog+"[open]");
    await inside("#"+dialog);
    assert.equal(await page.evaluate(()=>handleAndroidBack()),true);
    await page.waitForSelector("#"+dialog+"[open]",{state:"detached"});
    await page.evaluate(()=>closeSidebar());
  }
  await page.evaluate(()=>openSettings("account"));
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
  assert.match(await page.textContent("#github-connect-status"), /1 outil ·/);
  await click("#github-test");
  await page.waitForFunction(()=>document.querySelector("#github-connect-status").textContent.includes("get_me"));
  await click("#settings-close");
  await page.evaluate(()=>closeSidebar());
  await click("#attach");
  await click("#github-toggle");
  await page.waitForSelector("#github-draft:visible");
  await page.evaluate(()=>{
    streamChat=async (_conversation,text,_images,onDelta)=>{
      window.sentRequest = text;
      const fence = String.fromCharCode(96).repeat(3);
      const answer = fence+'github-mcp\n{"name":"get_me","arguments":{}}\n'+fence;
      onDelta(answer);
      return answer;
    };
  });
  await page.fill("#prompt","Montre mon profil GitHub");
  await click("#send");
  await page.waitForSelector("#messages .github-review");
  assert.match(await page.evaluate(()=>window.sentRequest), /get_me/);
  assert.equal(await page.evaluate(()=>window.invocations.length),1);
  assert.equal(await page.locator("#github-draft").isVisible(),false);
  assert.equal(await page.locator("#messages .file-card").count(),0);
  await click(".github-review");
  await page.waitForSelector("#github-result[open]");
  assert.equal(await page.inputValue("#prompt"),"");
  await click("#github-share");
  assert.match(await page.inputValue("#prompt"), /résultat local/);
  assert.deepEqual(await page.evaluate(()=>window.invocations.map(call=>call.name)),["get_me","get_me"]);
  assert.equal(await page.evaluate(()=>currentConversation().messages.length),2);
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
