# FranceStudent pour Android

Les ressources de l’interface sont dans `www/`. Les classes Java et les tests Android sont dans `android-native/`. La commande de synchronisation régénère le projet Capacitor local dans `android/`. Lors de la copie, le script `scripts/android-web.cjs` écarte les ressources réservées à l’autre plateforme. Toute correction durable doit donc partir des sources suivies par Git.

## Installer un APK de test

Dans la [CI Android](https://github.com/Jultur77/Francestudent-Mobile/actions/workflows/build-android.yml), sélectionner l’exécution réussie du commit voulu puis télécharger l’artefact **FranceStudent-Android-debug**. Extraire `app-debug.apk` et l’installer sur un profil de test ou un émulateur.

L’APK debug conserve l’identifiant `org.francestudent.chat`. Une signature différente bloque la mise à jour d’une application déjà installée. Une désinstallation peut effacer les conversations locales et les identifiants. Préférer un émulateur vierge pour les tests. Les versions destinées au public sont distribuées séparément dans les [Releases](https://github.com/Jultur77/Francestudent-Mobile/releases).

## Reproduire les vérifications

Utiliser Node.js 22, Java 21, les outils Android SDK 35, un navigateur Chrome ou Chromium et un émulateur vierge pour les tests instrumentés. Depuis le répertoire `mobile/` sous Linux, exécuter les commandes suivantes.

```bash
npm ci
npm test
npm run test:ui
npm run sync
cd android
chmod +x gradlew
./gradlew :app:testDebugUnitTest :app:assembleDebugAndroidTest assembleDebug
./gradlew :app:connectedDebugAndroidTest
```

- `npm test` lance les suites `test-*.cjs` et renvoie un code d’échec si l’une d’elles échoue.
- `npm run test:ui` utilise Chrome à l’emplacement `/usr/bin/google-chrome`. Définir `CHROME_PATH` si le navigateur se trouve ailleurs. Les requêtes et les modules natifs sont remplacés par des réponses de test.
- Les tests instrumentés s’exécutent sur Android et attendent une installation sans session. Ne pas utiliser un téléphone contenant un compte personnel.
- Le fichier compilé est `android/app/build/outputs/apk/debug/app-debug.apk`. Vérifier sa signature avec `apksigner verify --verbose` et son manifeste avec `aapt2 dump badging`.

## Connexion et confidentialité

L’application suit la connexion FranceStudent par e-mail et mot de passe. Le jeton de session persistant est confié à Android Keystore via le module `SessionVault`. Au premier démarrage, le client retire l’ancien champ de session du stockage web. Un coffre inaccessible impose une reconnexion. La saisie manuelle d’un cookie est masquée sous Android.

L’historique local utilise une clé IndexedDB par adresse de compte. La déconnexion retire les identifiants mais conserve l’historique local pour la prochaine connexion au même compte. Cette séparation ne chiffre pas les discussions ni les pièces jointes.

## Utiliser GitHub

Depuis la 1.6.9, l’application ne contient plus de client GitHub et ne demande plus de jeton. GitHub passe par les [serveurs MCP](https://modelcontextprotocol.io) enregistrés sur le compte FranceStudent, comme `fscode-github`. Cette section remplace la partie GitHub du [rapport Android](ANDROID-VALIDATION.md), qui décrit l’ancien module.

1. Dans **Paramètres → MCP**, vérifier que le serveur GitHub est présent et activé. **Tester la connexion** confirme qu’il répond. Un serveur relié à un ordinateur exige que celui-ci soit allumé.
2. Dans une nouvelle discussion, écrire la demande normalement, par exemple « Lis le README de mon dépôt ». L’application n’ajoute rien au message.
3. Pendant le travail, une ligne indique l’étape en cours. Ensuite, un résumé s’ouvre pour voir le détail. Les modifications, les échecs et les actions interrompues restent signalés.

Les appels sont faits par le serveur FranceStudent. L’application n’affiche aucune demande d’accord : les droits donnés au serveur MCP sont la seule limite. Donner à son jeton les droits minimaux, sur les seuls dépôts nécessaires, et le désactiver quand il ne sert pas. Un serveur réglé sur « Confirmer chaque appel » n’est pas pris en charge : la demande est signalée, mais l’application ne peut pas y répondre.

Le code se trouve dans `www/js/github.js`. Il lit les événements `response.mcp_call.*` et `response.output_item.*` du flux. Le contenu lu par les outils est écarté avant la recherche de sources et d’images. À la première ouverture, `MainActivity` efface l’ancien jeton GitHub du téléphone.

## Réponses, fichiers et notifications

`ChatStream` lit le flux natif, permet l’arrêt pendant la connexion et limite les mises à jour de la vue. La reprise dépend des informations de conversation et du flux disponibles sur le serveur. Dans **Paramètres → Général**, activer les alertes pour recevoir une notification locale lorsqu’une réponse se termine en arrière-plan. Android peut suspendre ou arrêter le processus. Aucun service permanent ni envoi distant de notification n’est prévu.

La bibliothèque propose des aperçus et le partage système. Un partage sort le fichier du stockage privé de l’application vers la cible choisie. Les essais réalisés et les cas restant à vérifier sont décrits dans le [rapport Android](ANDROID-VALIDATION.md).

## Signature de production

Conserver la clé de production existante et son alias hors du dépôt. Remplacer la clé empêcherait la mise à jour des installations distribuées avec la signature d’origine.

Le travail GitHub Actions de publication lit les secrets existants `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD`. Le keystore est décodé dans un répertoire temporaire puis supprimé. Le travail de vérification des pull requests compile en mode debug sans ces secrets.

Une compilation locale de publication autorisée requiert les variables `FS_ANDROID_KEYSTORE_FILE`, `FS_ANDROID_KEYSTORE_PASSWORD`, `FS_ANDROID_KEY_ALIAS` et `FS_ANDROID_KEY_PASSWORD`. Lancer `npm run sync` puis `./gradlew assembleRelease` depuis le répertoire Android généré. Sans signature valide, ne pas distribuer le fichier.

## Publier une release

1. Incrémenter `versionName` et `versionCode` dans `android-version.json`
   (le `versionCode` doit toujours augmenter) et mettre à jour
   `android-release-notes.md`.
2. Après autorisation, choisir Actions → Compiler Android → Run workflow en cochant « Publier » ou pousser un tag `android-vX.Y.Z` identique à `versionName`.
3. Le workflow lance les tests, compile l’APK Release, vérifie la signature
   (`apksigner`), l’identifiant, la version et l’absence de mode débogable,
   calcule le SHA-256 et crée la release `android-vX.Y.Z`. Une release
   existante n’est jamais réécrite.
