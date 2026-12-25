"use strict";
// Longs textes collés : noms, consigne et repérage du texte ajouté. Aucun appel réseau.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
let id = 0;
const ctx = vm.createContext({document:{getElementById:() => null}, Blob, makeId:() => String(++id)});
vm.runInContext(fs.readFileSync(path.join(__dirname, "www/js/pastes.js"), "utf8"), ctx);
const call = (name, ...args) => vm.runInContext(name, ctx)(...args);
const plain = value => JSON.parse(JSON.stringify(value));

assert.deepEqual(plain(call("insertedText", "Résume : merci", "Résume : LONG merci")), {text:"LONG ", rest:"Résume : merci"});
assert.deepEqual(plain(call("insertedText", "", "abc")), {text:"abc", rest:""});
assert.deepEqual(plain(call("insertedText", "aa", "aaaa")), {text:"aa", rest:"aa"});
assert.deepEqual(plain(call("insertedText", "un deux trois", "un LONG trois")), {text:"LONG", rest:"un  trois"}, "Une sélection remplacée disparaît");

const first = call("longTextFile", "Éa", []);
assert.equal(first.name, "texte-long.txt");
assert.equal(first.kind, "file", "Un vrai fichier, pas un texte recopié dans le message");
assert.equal(first.size, 3);
assert.equal(call("isLongText", first), true);
assert.equal(call("isLongText", {id:"abc"}), false);
assert.equal(call("longTextFile", "b", [first]).name, "texte-long-2.txt");
assert.doesNotMatch(call("longTextFile", "data:text/plain,abc", []).data, /^data:/);
assert.match(call("longTextNote", ["a.txt"], true), /que j’ai collé est dans le fichier joint « a\.txt »/);
assert.match(call("longTextNote", ["a.txt", "b.txt"], false), /Mon message .*« a\.txt », « b\.txt »/);
console.log("OK : longs textes collés, noms de fichiers et consigne.");
