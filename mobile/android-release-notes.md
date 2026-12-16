Deuxième correction de l'envoi de photos sur Android : le serveur refusait
toujours l'image en HTTP 405, même avec l'envoi natif de la 1.1.2.

- Si l'ancien envoi d'images (/files/upload) est refusé, l'application
  réessaie automatiquement par l'envoi de fichiers récent (/filesv2) :
  l'image part comme pièce jointe, transmise au modèle de la même façon.
- Suppression du repli silencieux qui masquait la vraie erreur d'envoi
  derrière le code 405.
- En-têtes d'envoi alignés sur ceux du SDK officiel FranceStudent.
- Inclut les corrections 1.1.1 (flux de réponse natif) et 1.1.2 (envoi
  natif, allègement des grosses photos).
- Version 1.1.3 (build 5).

**Installation :** ouvrir `FranceStudent-Android.apk` par-dessus la version
signée précédente, la mise à jour se fait normalement.
