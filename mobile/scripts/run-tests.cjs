"use strict";
// Lance tous les tests mobile/test-*.cjs et échoue si l'un d'eux échoue.
const fs = require("node:fs"), path = require("node:path"), {spawnSync} = require("node:child_process");
const root = path.resolve(__dirname, "..");
const tests = fs.readdirSync(root).filter(name => /^test-.*\.cjs$/.test(name)).sort();
const failed = [];
for (const name of tests) {
  console.log("\n▶ " + name);
  const result = spawnSync(process.execPath, [path.join(root, name)], {cwd: root, stdio: "inherit"});
  if (result.status !== 0) failed.push(name);
}
console.log("\n" + (tests.length - failed.length) + "/" + tests.length + " test(s) réussi(s).");
if (failed.length) { console.error("Échecs : " + failed.join(", ")); process.exit(1); }
