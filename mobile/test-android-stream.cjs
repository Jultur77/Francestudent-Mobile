const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

// Régression : sur Android, le flux SSE partait en fetch WebView depuis
// l'origine https://localhost, refusée en CORS par l'API (403 sur le
// préflight) : chaque message affichait « Impossible de joindre le serveur ».
// Le flux doit passer par le plugin natif ChatStream, comme sur iPhone.
// (Voir aussi « Réponse de l'IA (flux) » dans README-ANDROID.md.)
const core = fs.readFileSync(__dirname + '/www/js/core.js', 'utf8');
let nativeStarts = 0, webFetches = 0;
const context = vm.createContext({
  Uint8Array, TextDecoder, atob,
  window: {
    Capacitor: {
      getPlatform: () => 'android',
      Plugins: { ChatStream: {
        async start() { nativeStarts++; return { status: 200, id: 'android-1' }; },
        async read() { return { done: true }; },
        async cancel() {}
      } }
    },
    CapacitorWebFetch: async () => { webFetches++; throw new TypeError('Failed to fetch'); }
  },
  fetch: async () => { webFetches++; throw new TypeError('Failed to fetch'); }
});
vm.runInContext(core.slice(core.indexOf('async function streamingFetch'), core.indexOf('async function apiFetch')), context);

(async () => {
  const response = await context.streamingFetch('https://api.francestudent.ai/chats/stream', { method: 'POST', headers: {}, body: '{}' });
  assert.equal(response.status, 200);
  assert.equal(nativeStarts, 1, 'Le flux Android doit passer par le plugin natif ChatStream');
  assert.equal(webFetches, 0, 'Le flux Android ne doit jamais partir en fetch WebView (CORS)');

  // Le plugin natif Android existe, est enregistré et copié à la préparation.
  const plugin = fs.readFileSync(__dirname + '/android-native/ChatStreamPlugin.java', 'utf8');
  assert.match(plugin, /@CapacitorPlugin\(name = "ChatStream"\)/);
  assert.match(plugin, /api\.francestudent\.ai/, 'Le plugin ne doit joindre que l’API FranceStudent');
  assert.match(plugin, /\/chats\/stream/, 'Le plugin doit limiter les adresses au flux de génération');
  assert.match(fs.readFileSync(__dirname + '/android-native/MainActivity.java', 'utf8'), /registerPlugin\(ChatStreamPlugin\.class\)/);
  assert.match(fs.readFileSync(__dirname + '/scripts/prepare-android.cjs', 'utf8'), /ChatStreamPlugin\.java/);

  // Régression : l'envoi d'une photo en FormData via CapacitorHttp se
  // faisait refuser en HTTP 405 par le serveur sur Android. L'envoi doit
  // passer par le multipart natif du plugin.
  assert.match(plugin, /public void upload\(PluginCall call\)/, 'Le plugin doit exposer l’envoi natif de pièces jointes');
  assert.match(plugin, /\/files\/upload/, 'L’envoi natif doit être limité aux adresses d’upload');
  assert.match(plugin, /multipart\/form-data; boundary=/, 'Le plugin doit écrire le multipart lui-même');
  const stream = fs.readFileSync(__dirname + '/www/js/stream.js', 'utf8');
  assert.match(stream, /nativeUpload\(path/, 'postAttachment doit essayer l’envoi natif Android');
  console.log('OK : flux Android natif (plus de fetch WebView bloqué en CORS), plugin enregistré et copié, envoi de photo natif.');
})().catch(e => { console.error(e); process.exitCode = 1; });
