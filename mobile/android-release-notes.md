Correction de l'envoi de photos sur Android : joindre une image affichait
« Envoi de … refusé par le serveur (code 405) ».

- Cause : l'envoi de pièce jointe passait par le fetch remplacé par
  CapacitorHttp, qui convertit le FormData puis reconstruit le multipart
  côté natif ; le serveur refusait cette requête en HTTP 405 alors que le
  même envoi marche depuis le navigateur.
- Correction : le plugin natif Android envoie maintenant la pièce jointe
  lui-même, en multipart écrit directement avec longueur fixe, comme un
  navigateur. En prime, les photos de plus de ~2,5 Mo sont recompressées en
  JPEG (2048 px max) avant envoi : plus rapide et plus fiable.
- Inclut la correction 1.1.1 du flux de réponse natif (« Impossible de
  joindre le serveur »).
- Version 1.1.2 (build 4).

**Installation :** ouvrir `FranceStudent-Android.apk` par-dessus la version
signée précédente, la mise à jour se fait normalement. Si un ancien APK de
vérification (debug) est encore installé, le désinstaller une fois d'abord :
il est signé avec une autre clé.
