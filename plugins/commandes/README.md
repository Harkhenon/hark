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

Variables : `{user}`, `{touser}` (pseudo cité, ex. `!so @pseudo`), `{role}` (streamer, modo, vip, abonné ou viewer), `{args}`, `{1}` `{2}`…,
`{count}` (compteur, remis à zéro depuis le panel), `{random:1-100}`, `{random:pile|face}` (choix au hasard), `{uptime}`, `{live}` (« oui » en live),
`{viewers}`, `{game}`, `{title}`, `{followage}`, `{togame}` (dernier jeu de la chaîne citée), `{touserlogin}`, `{channel}`, `{heure}`, `{date}`,
`{commands}` (commandes ouvertes à tous, y compris celles des autres plugins).

Avec d'autres plugins (vides tant qu'ils ne sont pas installés et actifs ; « Fonctionnalités limitées » dans Mes outils) :
`{compteur:morts}` (valeur d'un compteur de **Compteurs**, par son nom, sa commande ou son identifiant), `{file}` et `{place}`
(taille de la **File d'attente** et place de l'auteur), `{musique}` et `{artiste}` (morceau en cours de **Chillhop**),
`{tipeee:live}`, `{tipeee:mois}`, `{tipeee:depuis}`, `{tipeee:total}` (dons de **Tipeee**, en nombre : écris « € » après),
`{tipeee:dernier}` et `{tipeee:record}` (pseudo et montant).

**Builder** : au-dessus de la réponse, les variables les plus utilisées s'ajoutent d'un clic à l'endroit du curseur. « { } Variables »
ouvre la liste complète, rangée par catégorie (une par plugin), avec une recherche. Tu peux aussi taper `{` dans le texte : les
variables qui correspondent à ce que tu écris sont proposées (flèches + Entrée pour choisir, Échap pour fermer). « + Condition… »
écrit une condition pour toi (sélectionne du texte avant pour l'entourer). Les erreurs (`{si}` sans `{fin}`…) et les variables inconnues
s'affichent sous le champ.

### Conditions

```
{si condition}texte si vrai{sinon si autre condition}…{sinon}texte sinon{fin}
```

`{sinon si}` et `{sinon}` sont facultatifs, et les conditions s'imbriquent. Une condition, c'est :

| Écriture | Vraie quand |
|---|---|
| `musique` | la variable n'est ni vide ni 0 |
| `non musique` | la variable est vide ou 0 |
| `count > 10`, `viewers <= 5` | comparaison de nombres (`=`, `!=`, `>`, `<`, `>=`, `<=`) |
| `role = modo`, `mot1 != pile` | comparaison de texte, sans tenir compte des majuscules |
| `game contient mario` | le texte contient l'autre |
| `role = vip ou role = modo et count > 3` | plusieurs conditions (`et` passe avant `ou`) |

Dans une condition, les variables s'écrivent sans accolades, et `mot1` à `mot9` désignent les mots après la commande.
Un texte avec des espaces se met entre guillemets : `game = "elden ring"`. Exemples :

- `!pile` (avec un mot) : `{si mot1 = pile}Tu as choisi pile…{sinon si mot1 = face}Tu as choisi face…{sinon}Écris !pile pile ou !pile face{fin}`
- `!place` : `{si place}@{user} tu es n°{place} sur {file}{sinon}@{user} tu n'es pas dans la file{fin}`
- `!salut` : `Salut {user}{si role = modo} ⚔️{sinon si role = vip} ⭐{fin} !`
- `!musique` : `{si musique}🎵 {musique} — {artiste}{sinon}Pas de musique pour le moment{fin}`

La case « Essayer une commande » calcule la réponse sans rien envoyer dans le chat. Commandes d'exemple fournies :
`!discord` (désactivée, mets ton lien), `!uptime`, `!followage`, `!jeu`, `!commandes`, `!so` (modos).

## Action OBS d'une commande

Chaque commande peut aussi agir sur OBS : passer sur une scène, afficher / cacher une source, couper / rétablir un son
(ex. `!cam` affiche ou cache la webcam). Il faut cocher « Autoriser les plugins à piloter OBS » (accueil → Connexions → OBS).
La réponse devient alors facultative. Les noms de tes scènes, sources et sons sont proposés quand OBS est connecté.
Pense à réserver ces commandes aux modos. Pour essayer sans rien écrire dans le chat : bouton « Tester » en haut des réglages →
« Message du chat » avec le texte `!cam` (pour un test, la réponse n'est pas envoyée).

## Messages automatiques (timers)

Panel, onglet **🤖 Messages auto** : des messages envoyés régulièrement dans le chat.

| Réglage | Effet |
|---|---|
| Fonctionnement | « Chaque message à son rythme » (réglages ci-dessous) ou « Rotation » : les messages passent à tour de rôle, dans l'ordre de la liste (flèches ↑ ↓), un toutes les N minutes, quand le chat a eu assez de messages depuis le précédent |
| Toutes les (minutes) | Intervalle du message |
| Messages du chat requis | Le message attend qu'il y ait eu au moins ce nombre de messages dans le chat depuis son dernier passage (évite de parler seul dans un chat vide) |
| Écart minimum | Temps minimum entre deux messages automatiques, tous confondus : ils ne partent jamais en rafale |
| Envoyer aussi hors live | Par défaut, rien n'est envoyé quand tu n'es pas en direct |
| Seulement sur la scène OBS | Le message ne part que si cette scène est affichée dans OBS (vide : toutes). Dans une rotation, un message d'une autre scène est sauté |
| Envoyer maintenant | Envoie le message tout de suite (après confirmation) et relance son compte à rebours |

Les variables des commandes fonctionnent aussi (`{commands}`, `{game}`, `{uptime}`, `{count}`…). L'encadré de droite indique le délai
avant chaque prochain message. Les comptes à rebours repartent de zéro à chaque lancement de Hark!.

## Anti-spam

Section « Anti-spam » de l'onglet Commandes. Les réponses et les messages auto passent par une seule file d'envoi :

| Réglage | Effet (par défaut) |
|---|---|
| Écart entre deux messages | Jamais deux messages du plugin à moins de 2 s d'intervalle |
| Messages au plus par 30 secondes | 15 ; les suivants attendent (Twitch limite à 20 par 30 s pour un compte qui n'est pas modo) |
| Messages en attente au plus | 5 ; file pleine, les nouvelles réponses sont ignorées. Une réponse qui attend plus d'une minute est abandonnée |

Ce qui est ignoré est noté dans le journal et compté dans les statistiques.

## Statistiques

Section « Statistiques » de l'onglet Commandes : utilisations de chaque commande (aussi dans le résumé de la commande, 📊),
dernier usage et pseudo, refus parce que le délai n'était pas écoulé, et messages auto envoyés. Enregistrées dans `stats.json`,
remises à zéro par un bouton (les compteurs `{count}` ne changent pas). Les essais (« Essayer », « Tester ») ne comptent pas.

## Bon à savoir

- Commandes et messages auto sont enregistrés dans `commands.json` (dossier de données de Hark!, `plugins/commandes/`).
- Les réponses sont signées de ton pseudo. Un compte bot séparé demanderait une seconde connexion Twitch.
- Hark! ne se répond jamais à lui-même : ses propres messages ne déclenchent pas de commande.
- Pour cacher les commandes de l'overlay du chat : onglet Chat, « Masquer les commandes !xxx ».
- Section « Autres plugins » : les commandes des autres plugins actifs (Compteurs, File d'attente, Sondages, Chillhop…), en lecture
  seule. Une de tes commandes qui porte le même nom est encadrée de rouge.
- Plugin désactivé : plus aucune réponse ni message automatique.

## API du plugin

| Route | Réponse |
|---|---|
| `/plugins/commandes/api/commands` | commandes et messages auto (GET, ou POST en JSON) |
| `/plugins/commandes/api/try` | POST JSON `{ "text": "!uptime" }` : calcule la réponse sans l'envoyer |
| `/plugins/commandes/api/extras` | compteurs de Compteurs et commandes des autres plugins (pour le panel) |
| `/plugins/commandes/api/timers/status` | délai avant chaque message automatique |
| `/plugins/commandes/api/timers/send` | POST JSON `{ "id": "follow" }` : envoie un message automatique tout de suite |
| `/plugins/commandes/api/stats` | statistiques d'utilisation, taille de la file d'envoi, messages ignorés |
| `/plugins/commandes/api/stats/reset` | POST : remet les statistiques à zéro |

Ces routes ne répondent qu'aux pages du plugin lui-même (onglets du panel) : la page d'un autre plugin ne peut pas s'en servir
pour écrire dans ton chat.
