# Canvas Android

Le canvas affiche les pages HTML et les dessins SVG écrits par l'assistant : code en direct, aperçu interactif, versions et modifications. Le code est dans `www/js/canvas.js` et `www/canvas.css`. `scripts/android-web.cjs` ajoute le script à la copie Android seulement.

## Fonctionnement

1. Une demande reconnue (« Crée un jeu… »), une modification d'un canvas existant ou l'option **+ → Canvas** ajoute une consigne devant le message envoyé. Le message affiché ne change pas.
2. Pendant la réponse, le bloc de code va dans le canvas et une carte le remplace dans la discussion.
3. À la fin, la page est chargée dans l'aperçu. Les versions sont les blocs du même nom de fichier dans la discussion : rien n'est stocké en double.

L'API possède un champ `enableCanvas`, laissé à `false` : son format de réponse n'est pas documenté, et le canvas fonctionne sans lui avec tous les modèles.

## Sécurité de l'aperçu

Le code vient d'un modèle : il est traité comme non fiable.

- L'iframe utilise `sandbox="allow-scripts allow-forms allow-pointer-lock"`. **Ne jamais ajouter `allow-same-origin`** : la page pourrait lire la session et les discussions. **Ne jamais ajouter `allow-modals`** : `prompt()` est aussi un canal du pont Capacitor.
- Une politique CSP bloque par défaut les connexions. Les scripts externes sont limités à trois CDN. Les images, polices et sons en HTTPS sont acceptés.
- `localStorage` est simulé, limité à 50 000 caractères par page et conservé avec la discussion locale.
- Seuls les messages de l'iframe affichée, avec son jeton du moment, sont lus.

Limite connue : une boucle infinie dans la page peut bloquer l'affichage de l'application. L'aperçu n'est jamais relancé automatiquement à l'ouverture.

## Tests

`test-canvas.cjs` vérifie l'analyse et l'isolation, `scripts/test-canvas-ui.cjs` le parcours complet dans Chromium, et `AndroidSmokeTest` l'aperçu dans la WebView Android.
