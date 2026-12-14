Première version Android signée de FranceStudent Chat, distribuée en APK Release.

- APK Release signé avec la clé de production FranceStudent (signature vérifiée par `apksigner` pendant la compilation).
- Numéro de version et de build gérés dans `mobile/android-version.json`.
- Interface, connexion et fonctionnalités inchangées par rapport à la branche `main` au moment de la compilation.

**Installation :** si un APK de vérification (debug) avait été installé auparavant, il faut le désinstaller une fois : il était signé avec une clé de debug différente, donc Android refusera la mise à jour directe.
