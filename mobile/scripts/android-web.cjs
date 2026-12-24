"use strict";
const fs = require("node:fs");
const path = require("node:path");

// Both clients share www/. Only change the generated Android copy.
function androidIndex(html) {
  return html.replace("<title>FranceStudent Chat</title>", "<title>FranceStudent</title>")
    .replace(/^[ \t]*<(?:link|script)\b[^>]*\bdata-platform="ios"[^>]*>(?:<\/script>)?[ \t]*\r?\n?/gm, "");
}

function prepareAndroidAssets(publicDir) {
  const index = path.join(publicDir, "index.html");
  fs.writeFileSync(index, androidIndex(fs.readFileSync(index, "utf8")));
  for (const asset of ["ide-link.css", "js/ide-link.js", "js/ide-link-remembered.js"]) {
    fs.rmSync(path.join(publicDir, asset), {force:true});
  }
}

if (require.main === module && process.env.CAPACITOR_PLATFORM_NAME === "android") {
  prepareAndroidAssets(path.resolve(__dirname, "../android/app/src/main/assets/public"));
}
module.exports = {androidIndex, prepareAndroidAssets};
