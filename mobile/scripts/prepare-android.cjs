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
// Older generated projects still contain the retired plugins after a Capacitor sync.
for (const name of ['IDELinkVaultPlugin.java', 'QRScannerPlugin.java', 'GitHubMcpPlugin.java', 'GitHubMcpClient.java']) {
  fs.rmSync(path.join(java, name), {force:true});
}
for (const name of ['MainActivity.java','FileSaverPlugin.java','ChatStreamPlugin.java','SecureValue.java','SessionVaultPlugin.java','ReplyNotificationsPlugin.java']) fs.copyFileSync(path.join(root,'android-native',name), path.join(java,name));
const tests = path.join(root, 'android/app/src/test/java/org/francestudent/chat');
for (const name of ['GitHubAutoWriteTest.java', 'GitHubMcpClientTest.java', 'GitHubTokenTest.java']) {
  fs.rmSync(path.join(tests, name), {force:true});
}
// Git does not keep an empty directory: there may be no JVM test at all.
const testSources = path.join(root, 'android-native/test');
if (fs.existsSync(testSources)) {
  fs.mkdirSync(tests, {recursive:true});
  for (const name of fs.readdirSync(testSources).filter(name => name.endsWith('Test.java'))) {
    fs.copyFileSync(path.join(testSources, name), path.join(tests, name));
  }
}
const instrumented = path.join(root, 'android/app/src/androidTest/java');
const smoke = path.join(instrumented, 'org/francestudent/chat');
fs.mkdirSync(smoke, {recursive:true});
fs.copyFileSync(path.join(root, 'android-native/androidTest/AndroidSmokeTest.java'), path.join(smoke, 'AndroidSmokeTest.java'));
// Capacitor ships a template assertion for its placeholder package, even after cap add.
const example = path.join(instrumented, 'com/getcapacitor/myapp/ExampleInstrumentedTest.java');
if (fs.existsSync(example)) {
  fs.writeFileSync(example, fs.readFileSync(example, 'utf8').replace('"com.getcapacitor.app"', '"org.francestudent.chat"'));
}
const manifest = path.join(root, 'android/app/src/main/AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8').replace('android:allowBackup="true"', 'android:allowBackup="false"');
if (!xml.includes('android:windowSoftInputMode=')) {
  xml = xml.replace('<activity', '<activity\n            android:windowSoftInputMode="adjustResize"');
}
if (!xml.includes('android.permission.POST_NOTIFICATIONS')) {
  xml = xml.replace('</manifest>', '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n</manifest>');
}
fs.writeFileSync(manifest, xml);

// Use the existing FranceStudent mark for launcher, adaptive icon and cold start.
const res = path.join(root, 'android/app/src/main/res');
// Keep the launcher and activity labels Android-specific, including after a fresh cap add.
const labels = path.join(res, 'values/strings.xml');
const strings = fs.readFileSync(labels, 'utf8').replace(
  /(<string name="(?:app_name|title_activity_main)">)[^<]*(<\/string>)/g, '$1FranceStudent$2'
);
fs.writeFileSync(labels, strings);
const logo = path.join(root, 'www/image.png');
for (const dir of fs.readdirSync(res)) {
  if (!/^mipmap-(m|h|x+h)dpi$/.test(dir)) continue;
  for (const name of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
    fs.copyFileSync(logo, path.join(res, dir, name + '.png'));
  }
}
const styles = path.join(res, 'values/styles.xml');
let theme = fs.readFileSync(styles, 'utf8');
if (!theme.includes('windowSplashScreenAnimatedIcon')) {
  theme = theme.replace('<item name="android:background">@drawable/splash</item>',
    '<item name="windowSplashScreenBackground">#F6F8FC</item>\n        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>');
}
fs.writeFileSync(styles, theme);
const version = readAndroidVersion(root);
const gradle = path.join(root, 'android/app/build.gradle');
fs.writeFileSync(gradle, patchAppGradle(fs.readFileSync(gradle,'utf8'), version));
cap('sync','android');
console.log(`Android préparé (version ${version.versionName}, build ${version.versionCode}).`);
