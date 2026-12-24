"use strict";
// Animation de réflexion : textes et temps affichés. Aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ctx = vm.createContext({document:{getElementById:() => null}});
vm.runInContext(fs.readFileSync(path.join(__dirname, "www/js/thinking.js"), "utf8"), ctx);
const run = code => vm.runInContext(code, ctx);
assert.equal(run("thinkingTime(0)"), "0 s");
assert.equal(run("thinkingTime(59)"), "59 s");
assert.equal(run("thinkingTime(65)"), "1 min 05 s");
assert.equal(run("thinkingWords(3, false).label"), "Réflexion en cours");
assert.equal(run("thinkingWords(20, false).label"), "Réflexion approfondie");
assert.equal(run("thinkingWords(90, false).label"), "Toujours en attente");
assert.equal(run("thinkingWords(200, true).label"), "Arrêt en cours");
console.log("OK : textes et temps de l'animation de réflexion.");
