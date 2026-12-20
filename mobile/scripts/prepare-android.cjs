const fs = require('node:fs'), path = require('node:path'), {spawnSync} = require('node:child_process');
const {readAndroidVersion, patchAppGradle} = require('./android-gradle.cjs');
const root = path.resolve(__dirname, '..');
function cap(...args) {
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/@capacitor/cli/bin/capacitor'), ...args], {cwd:root, stdio:'inherit'});
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!fs.existsSync(path.join(root, 'android'))) cap('add', 'android');
const java = path.join(root, 'android/app/src/main/java/org/francestudent/chat');
fs.mkdirSync(java, {recursive:true});
for (const name of ['MainActivity.java','IDELinkVaultPlugin.java','QRScannerPlugin.java','FileSaverPlugin.java','ChatStreamPlugin.java','SecureValue.java','SessionVaultPlugin.java','GitHubMcpPlugin.java','GitHubMcpClient.java']) fs.copyFileSync(path.join(root,'android-native',name), path.join(java,name));
const tests = path.join(root, 'android/app/src/test/java/org/francestudent/chat');
fs.mkdirSync(tests, {recursive:true});
for (const name of fs.readdirSync(path.join(root, 'android-native/test')).filter(name => name.endsWith('Test.java'))) {
  fs.copyFileSync(path.join(root, 'android-native/test', name), path.join(tests, name));
}
const manifest = path.join(root, 'android/app/src/main/AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8').replace('android:allowBackup="true"', 'android:allowBackup="false"');
if (!xml.includes('android:windowSoftInputMode=')) {
  xml = xml.replace('<activity', '<activity\n            android:windowSoftInputMode="adjustResize"');
}
fs.writeFileSync(manifest, xml);
const version = readAndroidVersion(root);
const gradle = path.join(root, 'android/app/build.gradle');
fs.writeFileSync(gradle, patchAppGradle(fs.readFileSync(gradle,'utf8'), version));
cap('sync','android');
console.log(`Android préparé (version ${version.versionName}, build ${version.versionCode}) : scanner QR, coffre AndroidKeyStore et signature release par variables d'environnement.`);
