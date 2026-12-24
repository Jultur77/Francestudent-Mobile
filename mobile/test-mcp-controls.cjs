"use strict";
const vm = require("node:vm"), fs = require("node:fs"), assert = require("node:assert/strict");
const nodes = {};
const $ = key => nodes[key] ||= {value:"",checked:true,reset(){},close(){},focus(){}};
let calls=0;
const ctx = vm.createContext({URL, $, Blob, Uint8Array,AbortController,setTimeout,clearTimeout,
  apiFetch:async()=>{calls++;return{ok:false,status:403,text:async()=>'{"error":"private fixture"}'};},
  document:{querySelector:()=>({value:"bearer"})},onAndroid:()=>true});
const run = code=>vm.runInContext(code,ctx);
run(fs.readFileSync("www/js/settings.js","utf8"));
run("mcpStep=3");
$("mcp-label").value="ok";$("mcp-token").value="example";
(async()=>{
  for (const address of ["http://example.org","https://name@example.org","https://api.githubcopilot.com/mcp/"]) {
    $("mcp-url").value=address;
    await run("submitMcpForm({preventDefault(){}})");
    assert($("mcp-form-error").textContent);
  }
  $("mcp-url").value="https://example.org";
  for(const headers of [{Authorization:"value"},{A:"a",a:"b"},{Host:"example.org"},{"X-Example":"a\nb"}]){
    $("mcp-headers").value=JSON.stringify(headers);
    await run("submitMcpForm({preventDefault(){}})");
  }
  assert.equal(calls,0);
  await assert.rejects(run("settingsApi('/mcp/servers')"),/insuffisante/);
  assert.equal(run("mcpTools([null,'a',{}, {name:'b'}]).length"),2);
  await assert.rejects(run("validateSkillFile({name:'demo.exe'})"),/Markdown/);
  await assert.rejects(run("validateSkillFile(Object.assign(new Blob(['test']),{name:'bad.zip'}))"),/ZIP/);
  await run("validateSkillFile(Object.assign(new Blob(['# Cours']),{name:'SKILL.md'}))");
  console.log("OK : validation des adresses, en-têtes et fichiers de skills. Erreurs MCP sans contenu brut.");
})().catch(err=>{console.error(err);process.exitCode=1;});
