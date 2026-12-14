"use strict";
// Vérifie la préparation release Android sans compiler : version, idempotence, absence de secret.
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {SIGNING_MARKER, readAndroidVersion, patchAppGradle} = require("./scripts/android-gradle.cjs");

const version = readAndroidVersion(__dirname);
const sample = 'android {\n    namespace "org.francestudent.chat"\n    defaultConfig {\n        applicationId "org.francestudent.chat"\n        versionCode 1\n        versionName "1.0"\n    }\n}\n';
const once = patchAppGradle(sample, version);
assert.equal(patchAppGradle(once, version), once, "La préparation doit être idempotente");
assert.ok(once.includes("versionCode " + version.versionCode));
assert.ok(once.includes('versionName "' + version.versionName + '"'));
assert.ok(once.includes('applicationId "org.francestudent.chat"'), "L'identifiant d'application ne doit pas changer");
assert.equal(once.split(SIGNING_MARKER).length, 2, "Un seul bloc de signature");
assert.equal((once.match(/play-services-code-scanner/g) || []).length, 1);
assert.doesNotMatch(once, /(storePassword|keyPassword|keyAlias)\s+['"]/, "Aucun secret en clair dans build.gradle");
assert.throws(() => patchAppGradle("android {}", version));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fs-android-"));
fs.writeFileSync(path.join(dir, "android-version.json"), JSON.stringify({versionName: "1.0", versionCode: 0}));
assert.throws(() => readAndroidVersion(dir));
fs.rmSync(dir, {recursive: true, force: true});

const capacitor = JSON.parse(fs.readFileSync(path.join(__dirname, "capacitor.config.json"), "utf8"));
assert.equal(capacitor.appId, "org.francestudent.chat");
console.log("OK : version Android " + version.versionName + " (build " + version.versionCode + "), signature par variables d'environnement, identifiant conservé.");
