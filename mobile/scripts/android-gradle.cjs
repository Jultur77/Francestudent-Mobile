"use strict";
// Préparation du build.gradle généré par Capacitor : version Android et signature release.
// La signature est lue dans des variables d'environnement : aucune clé ni aucun mot de passe dans le dépôt.
const fs = require("node:fs"), path = require("node:path");

const SIGNING_MARKER = "// FranceStudent: signature release";
const SIGNING_BLOCK = [
  "",
  SIGNING_MARKER + " (variables d'environnement, jamais de clé dans le dépôt)",
  "def fsKeystorePath = System.getenv('FS_ANDROID_KEYSTORE_FILE')",
  "if (fsKeystorePath) {",
  "    android {",
  "        signingConfigs {",
  "            fsRelease {",
  "                storeFile file(fsKeystorePath)",
  "                storePassword System.getenv('FS_ANDROID_KEYSTORE_PASSWORD')",
  "                keyAlias System.getenv('FS_ANDROID_KEY_ALIAS')",
  "                keyPassword System.getenv('FS_ANDROID_KEY_PASSWORD')",
  "            }",
  "        }",
  "        buildTypes {",
  "            release {",
  "                signingConfig signingConfigs.fsRelease",
  "            }",
  "        }",
  "    }",
  "}",
  ""
].join("\n");

function readAndroidVersion(root) {
  const version = JSON.parse(fs.readFileSync(path.join(root, "android-version.json"), "utf8"));
  if (typeof version.versionName !== "string" || !/^\d+\.\d+\.\d+$/.test(version.versionName)) throw new Error("android-version.json : versionName doit être de la forme 1.2.3");
  if (!Number.isInteger(version.versionCode) || version.versionCode < 1 || version.versionCode > 2100000000) throw new Error("android-version.json : versionCode doit être un entier positif");
  return version;
}

function patchAppGradle(text, version) {
  if (!/versionCode\s+\d+/.test(text) || !/versionName\s+"[^"]*"/.test(text)) throw new Error("build.gradle : versionCode ou versionName introuvable");
  text = text
    .replace(/versionCode\s+\d+/, "versionCode " + version.versionCode)
    .replace(/versionName\s+"[^"]*"/, 'versionName "' + version.versionName + '"');
  if (!text.includes("play-services-code-scanner")) text += "\ndependencies { implementation 'com.google.android.gms:play-services-code-scanner:16.1.0' }\n";
  if (!text.includes("org.json:json:")) text += "\ndependencies { testImplementation 'org.json:json:20250517' }\n";
  if (!text.includes(SIGNING_MARKER)) text += SIGNING_BLOCK;
  return text;
}

module.exports = { SIGNING_MARKER, readAndroidVersion, patchAppGradle };
