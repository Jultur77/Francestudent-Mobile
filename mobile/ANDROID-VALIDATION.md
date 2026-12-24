# FranceStudent Android · Rapport de validation

La [branche Android](https://github.com/Jultur77/Francestudent-Mobile/tree/android/complete-overhaul) et la [PR nº 2](https://github.com/Jultur77/Francestudent-Mobile/pull/2) partent du commit `69a5cb6` de `main`. Les changements concernent le client Capacitor, ses ressources web partagées, les modules Java, les scripts de préparation et la vérification Android. Le dépôt ne contient pas les services d’authentification, d’inférence ou de gestion MCP de FranceStudent.

**Décision de livraison** — APK de test uniquement. La connexion à des comptes réels, la dictée et l’usage prolongé sur téléphone restent à valider avant publication. Aucune fusion, création de tag, publication ou opération de signature de production n’a été effectuée. Les sources natives et les paramètres de signature Apple sont inchangés.

## Problèmes traités par priorité

La priorité P0 couvre le démarrage et les données de compte, P1 les fonctions et la fiabilité, P2 la présentation et la maintenance.

| Priorité | Problème observé | Correction et contrôle |
|---|---|---|
| P0 | Le pont Android renvoie un objet lors de l’abonnement aux notifications. L’appel direct à `.catch()` interrompait l’initialisation du formulaire. | Prise en charge du retour synchrone ou asynchrone. Le cas a été reproduit dans Chromium en utilisant le même type de retour que le pont natif. |
| P0 | Le stockage web conservait une session persistante. Un changement de compte pouvait laisser des données du compte précédent à l’écran. | Migration de la session vers un coffre Android, séparation de l’historique par compte et contrôles après les opérations asynchrones. Le formulaire de collage de cookies est retiré de l’écran Android. |
| P0 | La carte GitHub existante reposait sur une connexion gérée à distance. Le client ne disposait pas d’une saisie native de jeton. | Fenêtre Android protégée, validation par GitHub et découverte d’outils avant enregistrement. Le jeton ne passe pas par le formulaire web. Chaque appel nécessite une confirmation. |
| P1 | Le bouton d’arrêt pouvait être bloqué par l’état de réponse en attente. | L’arrêt est prioritaire et peut annuler la connexion avant la réception du premier fragment. Les doubles arrêts sont couverts par un test. |
| P1 | Le premier message pouvait ajouter des consignes au compte. La dernière image générée pouvait être renvoyée sur un sujet différent. | Consigne de fichier limitée au message concerné. Réutilisation de la dernière image selon la demande, en l’absence de pièce jointe. Cette détection reste heuristique. |
| P1 | La présence d’outils en cache ne prouvait pas qu’un serveur MCP répondait. | Test de découverte explicite par serveur, contrôle des URL et des en-têtes, délai maximal, états distincts et erreurs lisibles. |
| P1 | Une fin d’écoute avant les derniers mots risquait de tronquer la dictée. | Brève attente du résultat final, annulation lors du changement de discussion et conservation des retouches au clavier. Refus du micro et événements tardifs testés avec un module simulé. |
| P1 | Des réponses tardives pouvaient remplacer les données à l’écran. Plusieurs requêtes renouvelant la session pouvaient partir simultanément. | Un renouvellement partagé par session. Les retours d’un autre compte sont écartés. Tests de changement de session pendant une requête et un transfert. |
| P1 | L’arrêt du processus de rendu de la WebView pouvait fermer l’application. | À partir d’Android 8, un dialogue natif propose de rouvrir l’activité ou de fermer. Il ne répète pas les actions. Un brouillon non enregistré peut être perdu. |
| P1 | L’échec des tests JavaScript ne bloquait pas systématiquement le traitement Android. Un émulateur CI était recherché au mauvais emplacement. | Tests bloquants sur PR, répertoire d’émulation explicite, contrôle de l’APK, nouvelles tentatives limitées aux erreurs HTTP transitoires de téléchargement Gradle. |
| P2 | Onglets tronqués, contraste du code, styles concurrents et retour en bas de conversation. | Typographie, espacements, onglets adaptatifs, code contrasté, action de retour en bas et navigation Retour Android. En paysage, le titre de l’accueil et le bouton de connexion restent visibles au premier affichage. |

## Expérience et performances

Une illustration de bureau accompagne l’accueil et la connexion. L’accueil propose trois idées pour le quotidien, l’écriture et l’apprentissage. Les listes de 6, 5 et 7 idées forment 210 combinaisons. Les trois boutons changent au démarrage, à chaque nouvelle discussion et sur demande avec « Autres idées ». Le stockage local ne conserve pour cette rotation qu’une position numérique. Si le stockage est indisponible, la rotation continue en mémoire. Choisir une suggestion prépare un texte modifiable sans l’envoyer. Le formulaire de connexion permet de masquer le mot de passe. Les paramètres regroupent compte, réglages généraux, skills et MCP. Les thèmes clair, sombre et système restent disponibles. La disposition prend en compte le clavier, les écrans étroits et les tablettes. Entrée ajoute une ligne sur Android. Le bouton d’envoi et Ctrl + Entrée envoient le message.

Les deux raccourcis du menu latéral, Projets et Bibliothèque, occupent chacun la moitié de la rangée. La recherche parcourt les titres et les messages du projet actif, avec ou sans accents. Elle se combine avec le filtre des discussions épinglées. Le bouton « + » sépare les pièces jointes des outils. Sur téléphone en paysage, les raccourcis et les discussions se placent côte à côte.

- Les feuilles CSS à la racine des ressources web d’Android passent de 18 à 12 et de 330 228 à 132 666 octets avant compression, soit une baisse de 60 % sur les styles seuls.
- Le texte en cours est regroupé toutes les 40 ms, puis toutes les 100 ms au-delà de 8 000 caractères. Pour les longues réponses, la mise en forme complète reprend à la fin. Un test de 1 000 fragments synchrones vérifie le dernier affichage. Le défilement suit la réponse si le lecteur est resté près du bas.
- Les écritures IndexedDB sont regroupées par compte. Les aperçus texte lisent au plus 512 000 octets. L’aperçu PDF dessine une page à la fois. Enregistrement et partage natifs passent par une tâche de fond.
- Aucune mesure de fluidité, de consommation de mémoire ou d’autonomie sur téléphone physique n’a été réalisée.

## MCP et GitHub

Les serveurs MCP génériques restent liés à FranceStudent. Le client utilise les routes `/mcp/servers`, `/mcp/servers/{id}`, `/mcp/servers/{id}/discover` et celles d’OAuth. Le bouton de test exige un résultat de découverte frais. Cette opération ne garantit pas la réussite de chaque outil. L’édition du nom, de la description et du mode d’approbation réutilise le POST existant. L’acceptation effective de ces champs, les autorisations OAuth et le stockage des secrets par le serveur restent à vérifier avec le backend.

Le parcours **Paramètres → MCP → Connecter GitHub** utilise deux destinations fixes, `https://api.github.com/user` et `https://api.githubcopilot.com/mcp/`. Le client natif s’authentifie par jeton personnel, refuse les redirections, négocie une version MCP, envoie `notifications/initialized`, parcourt `tools/list` et limite `tools/call` aux outils annoncés. Il accepte les réponses JSON et SSE. Les versions prises en charge sont 2025-11-25, 2025-06-18 et 2025-03-26. Une version différente provoque une erreur explicite.

Le jeton est saisi dans une fenêtre Android, puis enregistré sous forme chiffrée avec une clé Android Keystore après validation du profil et de la liste des outils. Le profil, l’avatar, les outils et les droits communiqués sont affichés lorsqu’ils sont disponibles. La carte permet d’actualiser, de remplacer ou d’effacer le jeton. Le test `get_me` dépend de sa présence dans la liste. Privilégier un jeton à durée limitée, restreint aux seuls dépôts nécessaires, avec les droits minimaux.

Dans le chat, **+ → GitHub** joint les noms des outils et les noms de leurs paramètres à une seule demande. Le modèle doit répondre avec une proposition JSON dans un bloc `github-mcp`. Le client contrôle son format, l’outil et la présence des paramètres obligatoires. L’utilisateur examine les arguments et autorise un appel. Les résultats restent locaux jusqu’à leur insertion volontaire dans le brouillon, puis l’envoi. Une écriture interrompue n’est pas rejouée automatiquement. Aucun droit de lecture ou d’écriture ne peut être déduit de la seule présence d’un outil.

Cette intégration repose sur une proposition structurée produite par le modèle. Pour un appel d’outil piloté directement par le service FranceStudent, il manque dans ce dépôt le contrat d’enregistrement des outils par conversation, les événements de demande et de retour d’appel, leur corrélation, la suspension pour approbation et la reprise de génération. Aucune opération GitHub réelle au moyen d’un jeton personnel dans l’application n’a été validée.

Références techniques utilisées pour l’implémentation — [serveur distant GitHub](https://github.com/github/github-mcp-server#remote-github-mcp-server), [profil authentifié](https://docs.github.com/en/rest/users/users#get-the-authenticated-user), [cycle de vie MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), [transport MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) et [Android Keystore](https://developer.android.com/privacy-and-security/keystore).

## Résultats reproductibles

| Environnement | Résultats et limites |
|---|---|
| Node.js, services simulés | 26 suites sur 26. Cycle des 210 combinaisons, gestion de session, flux SSE, reprise et annulation, images, fichiers, MCP, erreurs GitHub, réglages, projets, bibliothèque, préparation des ressources Android et scripts existants. |
| Chromium, pont et API simulés | Quatre parcours réussis en 390 × 844, 320 × 630, 720 × 380 et 900 × 1 060. Connexion, rotation des suggestions, conservation du brouillon, relance, saisie multiligne, raccourcis du menu, recherche sans accents, épinglage, navigation au clavier, outils, réglages, serveur vide, échec et réussite de découverte, modification, proposition GitHub et insertion du résultat sans envoi automatique. |
| JVM, transport simulé | Cinq tests réussis, dont quatre sur le client GitHub et un test généré par Capacitor. Couverture de la pagination, du protocole, des réponses invalides, des erreurs HTTP 302, 401, 403, 429 et 503, des délais et de l’absence de nouvelle tentative d’écriture. |
| Fichier réel, contenu de test | Un PowerPoint de deux diapositives a été généré avec le code de l’application et converti en PDF avec LibreOffice Impress. Le nombre de pages, le texte et les accents ont été vérifiés. |
| Ressources, dépendances et compilation | 206 identifiants HTML uniques et 48 références locales résolues dans l’application Android. Les signatures du registre ont été vérifiées sur 113 paquets. Cela ne constitue pas un audit exhaustif de sécurité. `npm ci`, `npm run sync`, les tests JVM et les deux APK debug ont abouti. |
| Émulateur Android 15 hébergé | Les [cinq tests précédents](https://github.com/Jultur77/Francestudent-Mobile/actions/runs/50659207327) couvrent la recherche, le filtre des épinglées et la fermeture des menus avec Retour, à partir de discussions fictives. Ils vérifient aussi le lancement de l’activité et de la WebView, la présence des modules, la visibilité du mot de passe, l’annulation du dialogue GitHub sans jeton, la lecture et la suppression d’une valeur fictive dans un coffre distinct, la recréation de l’activité via la fenêtre de reprise et le contrôle de l’identifiant du paquet. Le test de reprise ouvre volontairement le dialogue sans provoquer de panne du moteur. Les assertions du menu vérifient désormais les deux seuls raccourcis et l’absence des anciens modules de connexion à distance. Un sixième test contrôle l’image du bureau, le renouvellement des trois suggestions et la conservation du brouillon sans envoi. |
| Émulateur local en mode logiciel | Installation et lancement constatés. Des blocages de System UI et deux arrêts du moteur WebView ont interrompu les essais avant correction. Le moteur n’a pas été stabilisé dans cet environnement sans accélération matérielle. La vérification Android réussie provient du runner GitHub. |
| Services réellement utilisés | Dépôt GitHub, branche, commits, pull request et GitHub Actions via l’intégration de développement. Les essais ont utilisé des données fictives pour la session FranceStudent et les comptes MCP. |

## APK et vérifications avant diffusion

L’APK debug conserve la version 1.3.4, le numéro de build 16 et l’identifiant `org.francestudent.chat`. Le SDK minimal est 23 et la cible 35. La compilation locale suit `npm run sync` avec Java 21 et Gradle 8.11.1. La CI utilise le wrapper du projet Android. L’APK local et celui du runner ont leurs propres signatures de débogage. Leurs empreintes peuvent donc différer. Le détail des contrôles et les artefacts de chaque révision sont accessibles dans les [exécutions de la PR](https://github.com/Jultur77/Francestudent-Mobile/pull/2/checks).

| À valider | Critère d’acceptation |
|---|---|
| Compte FranceStudent | Connexion autorisée, profil, expiration et reconnexion. Changement de compte sans ancienne discussion ni ancien résultat affiché. Vérifier les cas qui demandent un second facteur ou une intervention dans le navigateur. |
| GitHub avec jeton personnel | Vérifier le compte, découvrir les outils, refuser une demande, exécuter une lecture autorisée et révoquer le jeton. Confirmer les écritures uniquement dans un dépôt de test prévu à cet effet. |
| MCP et skills FranceStudent | Création, modification, découverte, OAuth, import Markdown ou ZIP, activation et utilisation dans une vraie conversation. La validation locale du type et de la taille ne vérifie pas le contenu complet d’une archive. |
| Conversations et médias | Vérifier les réponses longues, le passage hors ligne, l’arrêt, la reprise, les citations, la génération d’images et la récupération après mise en veille. Contrôler la qualité des sorties des modèles avec un compte habilité. |
| Bibliothèque et projets | Essayer des fichiers volumineux, les filtres par projet, les aperçus, l’enregistrement puis l’ouverture et le partage avec une autre application Android. |
| Téléphone physique | Dictée en français, refus des autorisations, clavier, lecteur d’écran, grande police, changement d’orientation et consommation en arrière-plan sur plusieurs constructeurs. |
| Notifications | Autoriser, refuser et ouvrir une notification pendant une génération en arrière-plan. Le module produit une alerte locale seulement si l’application peut encore traiter la fin de réponse. Aucun envoi distant après arrêt forcé. |

Les sauvegardes Android sont désactivées et les journaux du pont Capacitor sont coupés sur Android. Les conversations et pièces jointes locales ne bénéficient pas du chiffrement individuel réservé aux identifiants. Le stockage, la rétention et l’exécution des outils sur les serveurs FranceStudent ne sont pas observables depuis ce dépôt.

Les commandes et le parcours d’utilisation détaillé figurent dans le [guide Android](README-ANDROID.md).
