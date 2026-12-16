# Android

L’interface dans `www` est partagée avec iPhone : conversation, activité,
sélection des outils, QR/PIN et reconnexion au projet mémorisé.

## Installer l’application

Le dernier APK signé se trouve dans les
[Releases GitHub](https://github.com/Jultur77/Francestudent-Mobile/releases) :
fichier `FranceStudent-Android.apk`, avec son empreinte SHA-256. Sur le
téléphone, autoriser l’installation depuis la source utilisée (navigateur ou
gestionnaire de fichiers), puis ouvrir l’APK.

Les anciens APK de vérification (debug) étaient signés avec une clé de debug
différente à chaque compilation : il faut les désinstaller une fois avant
d’installer la version signée. Les versions signées suivantes se mettent ensuite
à jour normalement, tant que la même clé de production est utilisée.

## Compiler

`npm ci` puis `npm run sync` crée le projet Capacitor Android ignoré par Git,
copie les plugins de `android-native`, applique la version de
`android-version.json` et la configuration de signature, puis synchronise les
ressources. Les fichiers MainActivity et plugins générés viennent de ces
sources : les modifier ici, puis relancer la préparation.

- `npm run apk` : APK debug (Java 21 et SDK Android requis).
- APK Release signé en local : définir `FS_ANDROID_KEYSTORE_FILE`,
  `FS_ANDROID_KEYSTORE_PASSWORD`, `FS_ANDROID_KEY_ALIAS` et
  `FS_ANDROID_KEY_PASSWORD`, puis `npm run sync` et
  `cd android && ./gradlew assembleRelease`. Sans ces variables, Gradle produit
  un APK non signé, qui n’est pas installable.

## Tests

`npm test` lance tous les fichiers `test-*.cjs`. Ils vérifient la logique
JavaScript et la préparation de la release, pas un téléphone réel.

## Signature et secrets GitHub

Créer une seule fois une clé de production et la conserver précieusement hors
du dépôt (la perdre empêche toute mise à jour) :

```
keytool -genkeypair -v -keystore francestudent-release.jks -alias francestudent \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 francestudent-release.jks   # macOS : base64 -i francestudent-release.jks
```

Dans GitHub : Settings → Secrets and variables → Actions → New repository secret :

- `ANDROID_KEYSTORE_BASE64` : sortie de la commande base64 ;
- `ANDROID_KEYSTORE_PASSWORD` : mot de passe du keystore ;
- `ANDROID_KEY_ALIAS` : alias (ici `francestudent`) ;
- `ANDROID_KEY_PASSWORD` : mot de passe de la clé.

La clé est décodée dans un dossier temporaire du runner pendant la compilation
puis supprimée. Sans ces secrets, le workflow échoue explicitement et ne publie
jamais d’APK non signé.

## Publier une release

1. Incrémenter `versionName` et `versionCode` dans `android-version.json`
   (le `versionCode` doit toujours augmenter) et mettre à jour
   `android-release-notes.md`.
2. Soit Actions → Compiler Android → Run workflow en cochant « Publier » ;
   soit pousser un tag `android-vX.Y.Z` identique à `versionName`.
3. Le workflow lance les tests, compile l’APK Release, vérifie la signature
   (`apksigner`), l’identifiant, la version et l’absence de mode débogable,
   calcule le SHA-256 et crée la release `android-vX.Y.Z`. Une release
   existante n’est jamais réécrite.

## Réponse de l'IA (flux)

La génération passe par le plugin natif `ChatStream`
(`android-native/ChatStreamPlugin.java`), comme sur iPhone. Ne jamais la
remettre en `fetch` WebView : l'origine de l'application est
`https://localhost`, refusée en CORS par l'API (403 sur le préflight), ce qui
affichait « Impossible de joindre le serveur » à chaque message.

## Authentification

La connexion existante (e-mail et mot de passe via `ia.francestudent.org`, puis
jeton d’accès pour l’API) n’a pas été modifiée par le pipeline de release.

## IDE Link

Le coffre utilise AndroidKeyStore et AES-GCM. Seul le texte chiffré va dans les
préférences privées, avec une clé non exportée. Une restauration sans la clé du
téléphone exige un nouveau scan. Ni clés ni association dans localStorage.

Le scanner utilise [Google Code Scanner](https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner),
limité aux QR codes. Google Play Services doit être disponible ; le module peut
être téléchargé au premier usage. Sinon, utiliser le lien et le PIN. L’association
reste temporaire si WebCrypto ou le coffre n’est pas disponible. La reconnexion
ne maintient pas un service Android permanent en arrière-plan.

La compilation CI ne remplace pas un essai sur téléphone : vérifier connexion,
conversation, scanner, annulation, coffre après relance, révocation, veille et
changement de projet.
