Correction du bug qui empêchait de parler à l'IA sur Android : chaque message
affichait « Impossible de joindre le serveur ».

- Cause : la réponse de l'IA (flux SSE) partait depuis la WebView, dont
  l'origine `https://localhost` est refusée par l'API FranceStudent (CORS,
  HTTP 403 sur le préflight). Les autres requêtes passaient déjà en natif et
  fonctionnaient, d'où une application qui s'ouvrait et se connectait, mais
  ne répondait jamais.
- Correction : nouveau plugin natif Android `ChatStream`, équivalent de celui
  de l'iPhone. La requête de génération part en natif (sans CORS) et la
  réponse arrive morceau par morceau comme avant. Annulation et reprise de
  flux inchangées.
- Version 1.1.1 (build 3).

**Installation :** ouvrir `FranceStudent-Android.apk` par-dessus la version
signée 1.1.0, la mise à jour se fait normalement. Si un ancien APK de
vérification (debug) est encore installé, le désinstaller une fois d'abord :
il est signé avec une autre clé.
