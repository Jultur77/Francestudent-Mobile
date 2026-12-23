### Correction de la 1.6.8 : affichage pendant l'utilisation de GitHub

- Les échanges techniques avec GitHub n'apparaissent plus comme des messages que tu aurais envoyés, même après une synchronisation ou en rouvrant la discussion.
- Pendant le travail, une seule ligne animée indique l'étape en cours, par exemple « Lecture de README.md… ».
- Ensuite, un résumé comme « GitHub · 3 actions » s'ouvre pour voir le détail. Les modifications restent toujours visibles.
- Le code technique préparé par l'assistant ne défile plus à l'écran.

### Correction de la 1.6.7 : jeton GitHub refusé

- Le texte collé est mieux nettoyé : caractères invisibles, guillemets, mot « Bearer » ou jeton collé deux fois.
- Si le jeton est refusé, une fenêtre précise la cause : texte incorrect, jeton non reconnu par GitHub ou refus de son serveur MCP. Elle n'affiche jamais le jeton.

### Nouveauté de la 1.6.6 : modifier sur GitHub sans confirmation

- Nouvelle option « Modifier sans me demander » dans Paramètres → MCP → GitHub. Elle est désactivée au départ et s'active dans une fenêtre Android.
- Sans confirmation : créer une branche, modifier des fichiers sur une branche de travail, ouvrir une issue ou une pull request.
- Toujours avec confirmation : supprimer, fusionner, écrire dans la branche principale, toucher au dossier .github et toutes les autres actions.
- Chaque modification faite sans confirmation est indiquée dans la discussion.
- Remplacer le jeton désactive l'option.

### Correction de la 1.6.5 : profil et connexion à GitHub

- Ton compte est reconnu dès l'ouverture : l'application lit ton nom et ton e-mail dans ta connexion FranceStudent, sans dépendre d'une adresse qui ne répond plus.
- Le message « Ton profil FranceStudent n'est pas encore chargé » ne bloque plus la connexion à GitHub.

### Nouveautés de la 1.6.4 : GitHub simplifié

- Colle ton jeton une seule fois : GitHub est ensuite actif dans toutes tes discussions, sans rien activer.
- Le bouton « Créer un jeton » ouvre directement la bonne page de GitHub.
- L'assistant lit tes dépôts tout seul et enchaîne les étapes. Il n'y a plus de résultat à insérer à la main.
- Une confirmation n'est demandée que pour les actions qui peuvent modifier quelque chose.
- Les résultats lus sur GitHub sont envoyés à FranceStudent pour que l'assistant puisse répondre. Pour l'éviter, touche + puis GitHub.

### Nouveautés de la 1.6.3

- Le niveau de réflexion se choisit en haut du chat, dans le menu du modèle. Il est enregistré tout de suite et s'affiche à côté du nom du modèle. Réservé aux modèles GPT.
- Pendant que l'assistant réfléchit, un seul point animé remplace les trois petits points.
- En mode GitHub, la dernière image générée n'est plus jointe par erreur.

### Corrections de la 1.6.2 : GitHub

- Le contenu des fichiers lus sur GitHub est récupéré. Avant, seul un message de confirmation apparaissait.
- Une coupure réseau ne fait plus passer GitHub pour déconnecté. L'application réessaie seule.
- Une session GitHub expirée est rouverte automatiquement.
- Fenêtres Android, logo et carte GitHub : marges, couleurs et textes corrigés.

### Corrections de la 1.6.1

- Le bandeau rouge « Le profil n'a pas encore répondu » n'apparaît plus à l'ouverture. L'application réessaie d'abord en silence.

### À savoir

- France IDE (association par QR code) n'est plus présent dans la version Android.

**Installation :** ouvrir `FranceStudent-Android.apk` par-dessus la version signée précédente, sans la désinstaller.
