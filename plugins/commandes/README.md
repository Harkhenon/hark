# Plugin « Commandes »

Commandes du chat (`!discord`, `!uptime`…) et messages automatiques, envoyés **avec ton compte Twitch**, ou avec ton
compte bot si tu en as connecté un (accueil, « Connexions → Bot du chat »).

## Commandes du chat

Panel, onglet **🤖 Commandes** : le plugin lit le chat et répond aux commandes.

| Réglage | Effet |
|---|---|
| Nom et alias | Déclencheurs, ex. `!jeu` avec l'alias `!game` (majuscules ignorées, « ! » ajouté si oublié) |
| Réponse | Texte envoyé dans le chat (500 caractères max), avec variables |
| Qui peut l'utiliser | Tout le monde, abonnés, VIP, modos, ou toi seul (chaque niveau inclut les rangs au-dessus) |
| Délais | Entre deux utilisations, et par viewer. Les modos et toi n'y êtes pas soumis |
| Répondre au message | La réponse apparaît en fil de réponse sous le message du viewer |

Variables : `{user}`, `{touser}` (pseudo cité, ex. `!so @pseudo`), `{args}`, `{1}` `{2}`…, `{count}` (compteur, remis à zéro depuis le panel),
`{random:1-100}`, `{uptime}`, `{game}`, `{title}`, `{followage}`, `{togame}` (dernier jeu de la chaîne citée), `{touserlogin}`, `{channel}`, `{commands}`.

La case « Essayer une commande » calcule la réponse sans rien envoyer dans le chat. Commandes d'exemple fournies :
`!discord` (désactivée, mets ton lien), `!uptime`, `!followage`, `!jeu`, `!commandes`, `!so` (modos).

## Action OBS d'une commande

Chaque commande peut aussi agir sur OBS : passer sur une scène, afficher / cacher une source, couper / rétablir un son
(ex. `!cam` affiche ou cache la webcam). Il faut cocher « Autoriser les plugins à piloter OBS » (accueil → Connexions → OBS).
La réponse devient alors facultative. Les noms de tes scènes, sources et sons sont proposés quand OBS est connecté.
Pense à réserver ces commandes aux modos. Pour essayer sans rien écrire dans le chat : bouton « 🧪 Tester » en haut des réglages →
« Message du chat » avec le texte `!cam` (pour un test, la réponse n'est pas envoyée).

## Messages automatiques (timers)

Panel, onglet **🤖 Messages auto** : des messages envoyés régulièrement dans le chat.

| Réglage | Effet |
|---|---|
| Toutes les (minutes) | Intervalle du message |
| Messages du chat requis | Le message attend qu'il y ait eu au moins ce nombre de messages dans le chat depuis son dernier passage (évite de parler seul dans un chat vide) |
| Écart minimum | Temps minimum entre deux messages automatiques, tous confondus : ils ne partent jamais en rafale |
| Envoyer aussi hors live | Par défaut, rien n'est envoyé quand tu n'es pas en direct |
| Envoyer maintenant | Envoie le message tout de suite (après confirmation) et relance son compte à rebours |

Les variables des commandes fonctionnent aussi (`{commands}`, `{game}`, `{uptime}`, `{count}`…). L'encadré de droite indique le délai
avant chaque prochain message. Les comptes à rebours repartent de zéro à chaque lancement de Hark!.

## Bon à savoir

- Commandes et messages auto sont enregistrés dans `commands.json` (dossier de données de Hark!, `plugins/commandes/`).
- Les réponses sont signées de ton pseudo. Un compte bot séparé demanderait une seconde connexion Twitch.
- Hark! ne se répond jamais à lui-même : ses propres messages ne déclenchent pas de commande.
- Pour cacher les commandes de l'overlay du chat : onglet Chat, « Masquer les commandes !xxx ».
- Plugin désactivé : plus aucune réponse ni message automatique.

## API du plugin

| Route | Réponse |
|---|---|
| `/plugins/commandes/api/commands` | commandes et messages auto (GET, ou POST en JSON) |
| `/plugins/commandes/api/try` | POST JSON `{ "text": "!uptime" }` : calcule la réponse sans l'envoyer |
| `/plugins/commandes/api/timers/status` | délai avant chaque message automatique |
| `/plugins/commandes/api/timers/send` | POST JSON `{ "id": "follow" }` : envoie un message automatique tout de suite |

Ces routes ne répondent qu'aux pages du plugin lui-même (onglets du panel) : la page d'un autre plugin ne peut pas s'en servir
pour écrire dans ton chat.
