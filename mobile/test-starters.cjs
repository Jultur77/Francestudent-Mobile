"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(__dirname + "/www/js/starters.js", "utf8");

function home(localStorage) {
  const buttons = Array.from({length:3}, () => ({
    dataset:{}, label:{}, querySelector() { return this.label; }, addEventListener() {}
  }));
  const nodes = {
    "starter-list":{querySelectorAll:()=>buttons},
    "more-starters":{addEventListener() {}},
    prompt:{addEventListener() {}}
  };
  const scope = vm.createContext({localStorage, $:id=>nodes[id]});
  vm.runInContext(source, scope);
  scope.setupStarters();
  return {
    labels:()=>buttons.map(button=>button.label.textContent),
    prompts:()=>buttons.map(button=>button.dataset.starter),
    next:scope.rotateStarters
  };
}

let saved;
const storage = {
  getItem:()=>saved,
  setItem(key, value) { assert.equal(key, "fs-starters-next"); saved = value; }
};
const page = home(storage);
const first = page.labels();
const combinations = new Set();
const prompts = new Map();
let previous = [];
for (let i=0; i<210; i++) {
  const labels = page.labels();
  assert.equal(new Set(labels).size, 3);
  assert.ok(labels.every(label=>label && !previous.includes(label)));
  combinations.add(JSON.stringify(labels));
  page.prompts().forEach((prompt, index)=>{
    assert.ok(prompt.trim());
    if (prompts.has(labels[index])) assert.equal(prompts.get(labels[index]), prompt);
    prompts.set(labels[index], prompt);
  });
  previous = labels;
  page.next();
}
assert.equal(combinations.size, 210);
assert.equal(prompts.size, 18);
assert.deepEqual(page.labels(), first);
assert.equal(saved, "1");
assert.ok(home(storage).labels().every(label=>!first.includes(label)));
for (const bad of ["-1", "3.5", "illisible", "Infinity"]) {
  saved = bad;
  assert.deepEqual(home(storage).labels(), first);
}
const fail = () => { throw Error("Stockage indisponible"); };
const offline = home({getItem:fail, setItem:fail});
offline.next();
assert.ok(offline.labels().every(label=>!first.includes(label)));
console.log("OK · 18 suggestions, 210 combinaisons, reprise et rotation sans stockage.");
