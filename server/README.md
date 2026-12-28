# Hark! — le serveur

Serveur local de Hark! (JavaScript exécuté par Deno, aucune dépendance) : connexion Twitch, accueil, panel de réglages et plugins.
Le chat, les alertes, les commandes et le dernier follow / sub sont des plugins : voir `plugins/README.md`.

## Installation

### Avec l'archive (recommandé)

Rien à installer : Deno est fourni dans le dossier `runtime/` de l'archive (son cache y est aussi rangé).

1. Extrais l'archive de ton système (voir le `README.md` à la racine de Hark!) et garde le dossier en entier.
2. Dans OBS : **Outils → Scripts → +**, puis choisis `server/hark.lua`. Le serveur démarre aussitôt.
3. Le panel s'ouvre dans ton navigateur. Clique sur **Connecter Twitch** : un code s'affiche,
   valide-le sur https://www.twitch.tv/activate avec le compte de ta chaîne.
4. Ajoute les sources **Navigateur** indiquées sur la page d'accueil (http://localhost:3000).

Aucune application Twitch ni clé secrète à créer : Hark! utilise sa propre application publique.
La connexion se renouvelle toute seule, mais expire après 30 jours sans lancer Hark! : il suffit alors de se reconnecter.

### Depuis le code source

Il faut [Deno](https://deno.com) 2.9 ou plus récent installé sur l'ordinateur.

- Avec OBS : comme ci-dessus. Sans dossier `runtime/`, le script utilise Node.js s'il est installé, mais les plugins
  ne s'y lancent pas : sans Deno, ils ne peuvent pas être coupés du réseau.
- Sans OBS : lance `start.bat` (Windows), ou `deno run --no-prompt --no-remote -A server.js` dans ce dossier,
  ou `npm start` à la racine de Hark!.
  Ouvre ensuite http://localhost:3000.

### Où sont enregistrées les données ?

Connexion Twitch (`tokens.json`, et `bot.json` pour le compte bot du chat), état des plugins (`plugins.json`), journal (`server.log`) et, pour chaque plugin,
ses réglages et données dans `plugins/<id>/` (ex. `plugins/alertes/media/` pour les images et sons des alertes) :

| Cas | Dossier |
|---|---|
| Un `config.json` est présent dans ce dossier (mode portable) | ce dossier `server/` |
| Sinon, sous Windows | `%APPDATA%\Hark` |
| Sinon, sous macOS | `~/Library/Application Support/Hark` |
| Sinon, sous Linux | `~/.config/hark` |
| Variable d'environnement `HARK_DATA` définie | le dossier qu'elle indique (prioritaire) |

Ne partage jamais `tokens.json`, `bot.json` ni `config.json`.

**Mise à jour depuis une version sans plugins** : au premier lancement, Hark! déplace tout seul les anciens `settings.json`,
`data.json`, `commands.json` et `media/` dans les dossiers des plugins. Les fichiers d'origine sont d'abord copiés dans
`sauvegarde-avant-plugins/`, et les adresses des sources OBS déjà configurées continuent de fonctionner.

### Réglages avancés (`config.json`, facultatif)

```json
{ "port": 3000, "clientId": "…", "clientSecret": "…" }
```

- `port` : port du serveur (3000 par défaut). Les adresses des sources OBS changent en conséquence.
- `clientId` et `clientSecret` : pour utiliser ta propre application Twitch à la place de celle de Hark!.
  Crée-la sur https://dev.twitch.tv/console/apps (redirection `http://localhost:3000/callback`, client *Confidentiel*).
  Avec une clé secrète, la connexion passe par la page d'autorisation Twitch classique au lieu du code.

## Lancement automatique avec OBS

Dans OBS : **Outils → Scripts → +** et choisis `hark.lua` (à laisser dans ce dossier).
Le serveur démarre alors sans fenêtre à l'ouverture d'OBS et s'arrête à sa fermeture ; `start.bat` n'est plus nécessaire.
Les messages du serveur sont écrits dans `server.log` (celui du lancement précédent est gardé dans `server-precedent.log`).
Au-delà de 5 Mo, `server.log` passe dans `server.1.log`, puis `server.2.log` : le journal ne dépasse jamais 20 Mo en tout.

**Après une erreur fatale**, le script relance Hark! tout seul (comme `Lancer Hark.bat` et `lancer-hark.sh`), 3 fois en
5 minutes au plus pour ne pas tourner en boucle. Chaque plantage est détaillé dans `plantages.log`, et l'accueil affiche
un avis avec « Signaler le problème ». Ces journaux ne vont jamais dans les sauvegardes.

Le script ouvre aussi l'**accueil de Hark!** (`http://localhost:3000`) dans ton navigateur environ 3 secondes après le lancement d'OBS.
Pour désactiver cette ouverture, sélectionne le script dans **Outils → Scripts** et décoche « Ouvrir l'accueil de Hark! dans le navigateur au lancement d'OBS ». Le bouton « Ouvrir l'accueil de Hark! » l'ouvre à la demande.

## Accueil et panel

- **Accueil** (http://localhost:3000) : un menu latéral et quatre sections. **Tableau de bord** : consommation de Hark! et
  activité du live en graphiques ronds (mis à jour toutes les 5 s), cartes des plugins (dernier follower…).
  **🎬 Sources OBS** (ce que les plugins affichent dans OBS et dans quelles scènes, bouton « Ajouter »), **🧩 Plugins** (installer, activer, désactiver, désinstaller, mémoire utilisée)
  **Connexions** (Twitch, OBS, bot du chat ; voir ci-dessous) et **Apparence** (mode clair / sombre, thèmes). Le menu mène aussi aux onglets de
  réglages des plugins.
  `http://localhost:3000/#plugins` ouvre directement la section Plugins (`#dashboard`, `#sources`, `#settings` aussi).
- **Panel** (http://localhost:3000/panel) : même menu latéral, un onglet par plugin actif (adresse directe :
  `/panel#plugin:chat:reglages`), et l'onglet **🛡️ Serveur** (compte Twitch, version, dossiers),
  que les plugins ne peuvent pas modifier. Chaque modification d'un réglage s'applique tout de suite dans OBS.

## Connexion à OBS (facultatif)

Hark! peut lire l'état d'OBS par **obs-websocket**, intégré à OBS depuis la version 28 : live en cours et sa durée,
enregistrement, débit (courbe des 5 dernières minutes), congestion, images perdues (réseau, encodeur, rendu), images par
seconde, processeur et mémoire d'OBS, scène affichée. Tout apparaît sur le tableau de bord.

Pendant le live, `core/stream-health.js` juge les 30 dernières secondes et affiche une alerte en haut de l'accueil : images
perdues (réseau dès 1 %, encodeur et rendu dès 3 %), débit sous 70 % de l'habituel avec congestion, débit nul, reconnexion.

- **Lecture seule** : Hark! n'envoie aucune commande à OBS (ni scène, ni démarrage ou arrêt du live).
- La connexion reste dans le cœur : les plugins n'y ont pas accès, et le mot de passe n'est jamais renvoyé au navigateur.
  Il est enregistré dans `obs.json`, dans le dossier de données (comme `tokens.json`).
- Réglage : page **Connexions → OBS** de l'accueil (port, 4455 par défaut, et mot de passe). Les étapes à suivre dans OBS
  et les solutions aux problèmes courants y sont affichées tant que la connexion échoue.
- Si OBS est fermé ou son serveur WebSocket désactivé, Hark! réessaie seul, de plus en plus calmement (30 s au plus).

## Pilotage d'OBS par les plugins (facultatif)

Page **Connexions → OBS** de l'accueil, case « Autoriser les plugins à piloter OBS » (décochée par défaut). Seuls les plugins
qui ont la permission `obs` (affichée « Pilote OBS » et acceptée sur la page Mes outils) peuvent alors :
changer de scène, afficher / cacher une source, couper / rétablir un son. Rien d'autre : ni lancer ou couper le live
ou l'enregistrement, ni modifier les réglages d'OBS. Chaque action est notée dans `server.log`
(« Plugin X → OBS : … »). Plugins officiels qui s'en servent : Commandes (action OBS d'une commande, `!cam`…) et
Points de chaîne (action pour une récompense, avec retour en arrière après une durée).

## Tester les overlays

Bouton **Tester** en haut des réglages d'un plugin (panel) : un bouton par événement que ce plugin écoute (follow, sub,
resub, subs offerts, bits, raid, points de chaîne, message du chat, début / fin du live), avec pseudo, nombre et message
modifiables. Le cœur fabrique un faux événement de la forme d'EventSub, marqué `_test: true`, et l'envoie à ce plugin seulement. Rien ne part vers
Twitch : les plugins officiels n'écrivent jamais dans le chat pour un test, et un faux follow, sub ou don n'est pas
enregistré (il ne devient pas « dernier follower »). Un message de test qui commence par `!` est traité comme tapé par
toi : la commande agit vraiment dans Hark! (action OBS comme `!cam`, compteur `!mort`, file d'attente…), mais sa
réponse n'est pas écrite dans le chat. Marche aussi avant d'avoir connecté ton compte Twitch.

## Sauvegarde et mises à jour

Page **Sauvegarde** de l'accueil pour les réglages, page **À propos** pour les mises à jour :

- **Télécharger une sauvegarde** : un fichier `.json` avec `appearance.json`, `chat-style.json`, `obs.json` (sans le mot de
  passe), `plugins.json`, `migrations.json`, `updates.json`, `scenes-hark.json` (scènes Hark!), `game-sources.json` (sources d'OBS qui comptent comme un jeu), `live-history.json` (historique des lives) et le dossier `plugins/` des données (réglages, commandes,
  compteurs, médias…). Jamais `tokens.json`, `bot.json`, `config.json` ni `server.log`. 150 Mo au plus.
- **Restaurer** : copie d'abord les réglages actuels dans `sauvegardes/avant-restauration-<date>.json`, puis écrit les fichiers
  du fichier (liste fermée de chemins, rien en dehors du dossier de données). Redémarrer Hark! ensuite.
  L'historique des lives est fusionné : les lives récents restent, ceux de la sauvegarde s'y ajoutent.
- **Sauvegardes automatiques** (désactivables) : une par jour au plus, si un réglage a changé, dans
  `sauvegardes/auto/hark-auto-<date>.json`. Les sept dernières sont gardées ; les autres fichiers de `sauvegardes/` ne sont
  jamais effacés. Même contenu et mêmes exclusions que le fichier téléchargé.
- **Avis de mise à jour** : `package.json` contient `harkUpdateUrl` (liste des versions publiées sur GitHub, bêtas comprises).
  Hark! regarde au démarrage puis toutes les 12 h si une version plus récente existe, et l'indique (point dans le menu).
  Requête anonyme à `api.github.com`, désactivable dans la page À propos. Sans `harkUpdateUrl`, rien n'est demandé.
- **Mettre à jour** (bouton, jamais automatique) : voir ci-dessous. Si tu es en live, Hark! demande confirmation.
- **Revenir à la version précédente** : bouton disponible après une mise à jour réussie, tant qu'aucune autre n'a été faite.

### Mise à jour en un clic

1. Hark! télécharge `SHA256SUMS` et `SHA256SUMS.sig` dans la version publiée et vérifie la **signature** (Ed25519) avec
   la clé publique de `core/update-key.js`. Une version non signée, ou signée avec une autre clé, est refusée.
2. Il télécharge l'archive de ton système et vérifie son empreinte, puis que chaque fichier correspond au manifeste
   `hark-build.json` de l'archive (même version, même système, aucun fichier en trop, aucun chemin hors du dossier).
3. Il copie les fichiers qui vont changer dans `.version-precedente/` (avec l'outil de retour arrière), arrête les
   plugins et remplace les fichiers un par un.
4. Le lanceur (script OBS, `Lancer Hark`) relance le serveur. Si la nouvelle version s'arrête dans les 20 premières
   secondes, il remet l'ancienne tout seul et l'accueil l'indique. Lancé autrement (`npm start`, `start.bat`), Hark!
   demande de le relancer à la main.

Ne sont remplacés ou effacés **que** les fichiers listés dans `hark-build.json` (ancienne ou nouvelle version) :
réglages, connexions, médias, sauvegardes, plugins et thèmes installés à la main ne sont jamais touchés, y compris en mode
portable (données dans `server/`). Un plugin ou un thème officiel **modifié à la main** (ou désinstallé) est laissé tel
quel ; si les autorisations d'un plugin officiel changent, il redemande ton accord sur la page Mes outils.

Pas de bouton (téléchargement manuel) : copie de développement (pas de `hark-build.json`), dossier de Hark! non
modifiable, pas d'archive pour ton système, ou version de Hark! sans clé de signature. La toute première mise à jour vers
une version qui contient ce système se fait aussi à la main.

## Bot du chat (facultatif)

Par défaut, Hark! écrit dans le chat (réponses des commandes, `!musique`…) avec le compte du streamer. Section
**🤖 Bot du chat** de l'accueil, deux façons de distinguer ses messages des tiens :

**Sans créer de compte : le style des messages.**
- **Préfixe** ajouté devant chaque message (par défaut `🤖 `, 40 caractères max, ne peut pas commencer par `/`).
- **Messages `/me`** : en italique, de la couleur du pseudo. L'API de Twitch ne sait pas les envoyer : Hark! ouvre pour
  eux une connexion au chat IRC de Twitch (fermée après 10 minutes sans message), avec l'autorisation `chat:edit`.
  Cette autorisation est demandée à la connexion du compte, mais jamais exigée : un compte connecté avant devra être
  reconnecté une fois pour les `/me` (la section le signale). Sans elle, ou si la connexion IRC échoue, le message part
  normalement, préfixe compris.
- Par défaut, le style ne s'applique que quand Hark! écrit avec le compte du streamer ; une option l'applique aussi au bot.
- Réglages rangés dans `chat-style.json`, avec un aperçu en direct dans la section.

**Avec un compte bot : un vrai second pseudo.** Connecte un **second compte Twitch**, et tous ces messages partent sous son
pseudo. Il faut créer ce compte sur Twitch (adresse e-mail à confirmer, et **numéro de téléphone obligatoire** : sans lui, le
bot ne peut pas écrire dans le chat) ; la section donne la marche à suivre pas à pas et
ce que cela implique (compte public, double authentification conseillée, responsabilité du streamer).

- Connexion par code, comme le compte principal, mais avec **le compte du bot** : ouvre le lien de validation dans une
  fenêtre de navigation privée, connecté avec le bot. Si c'est ton compte principal qui valide, Hark! refuse et l'explique.
- Deux autorisations demandées au bot : `user:write:chat` et `chat:edit` (écrire dans le chat, `/me` compris). Son jeton est
  rangé dans `bot.json`, dans le dossier de données : les plugins n'y ont pas accès.
- Nomme le bot modérateur (`/mod NomDuBot`) : sinon le mode followers, le slow mode ou les limites de Twitch peuvent bloquer
  ses messages.
- Si le bot ne peut pas écrire (connexion expirée, compte banni, message refusé), le message part **avec le compte du
  streamer** et un avertissement s'affiche dans la section (point orange dans le menu).
- Rien à changer dans les plugins : `hark.chat.send` choisit le bon compte. Les messages du bot ne sont jamais renvoyés
  aux plugins (pas de boucle de commandes).
- Case à cocher pour revenir au compte du streamer sans déconnecter le bot, bouton de message de test, et « Déconnecter le
  bot » (le jeton est aussi révoqué chez Twitch).

## Plugins fournis

| Plugin | Source OBS (ancienne adresse, toujours valable) | Documentation |
|---|---|---|
| 💬 Chat | `http://localhost:3000/chat` | `plugins/chat/README.md` |
| 🎉 Alertes | `http://localhost:3000/overlay/alerts` | `plugins/alertes/README.md` |
| 🤖 Commandes | aucune (répond dans le chat) | `plugins/commandes/README.md` |
| 🏷️ Badges Twitch | `http://localhost:3000/overlay/follower`, `/overlay/subscriber` (les autres badges : « Sources OBS » sur l'accueil) | `plugins/badges-twitch/README.md` |
| 🎧 Chillhop | aucune ancienne adresse (lecteur et titre en cours : « Sources OBS » sur l'accueil) | `plugins/chillhop/README.md` |
| 🎯 Objectifs, 🏆 Points de chaîne, 🚀 Raids, 🔢 Compteurs, 🎬 Fin de live, 📊 Sondages, 🙋 File d'attente | fournis sans être installés : page Mes outils → « Fournis avec Hark!, pas installés » | `plugins/<plugin>/README.md` |

Les adresses complètes (ex. `http://chat.localhost:3000/plugins/chat/chat.html`) sont affichées sur l'accueil : chaque plugin a sa
propre adresse, ce qui l'isole des autres dans le navigateur.

Autorisations demandées à Twitch à la connexion du compte : `moderator:read:followers`, `channel:read:subscriptions`, `bits:read`,
`channel:read:redemptions`, `user:read:chat`, `user:write:chat`. Si une mise à jour en ajoute, un bandeau demande de reconnecter le compte une fois.

## API du cœur

| Route | Réponse |
|---|---|
| `/api/status` | état de la connexion Twitch, autorisations manquantes et bot du chat |
| `/api/bot`, `/api/bot/<action>` | état du bot du chat ; actions `enabled`, `test`, `disconnect` (POST, depuis l'accueil uniquement) |
| `/api/server` | version, port et dossiers |
| `/api/plugins` | liste des plugins et leur état |
| `/api/plugins/<action>` | actions de l'accueil (POST, depuis l'accueil uniquement) |
| `/api/events` | flux en direct pour le panel (liste des plugins) |
| `/core/client.js`, `/core/forms.js`, `/core/forms.css` | outils communs des pages de plugins |
| `/core/alerts.js`, `/core/alerts.css`, `/core/alerts-panel.js` | overlay d'alertes et sa page de réglages, communs aux plugins Alertes et Tipeee |
| `/plugins/<id>/…` | pages, réglages (`settings`), événements (`events`), médias (`media`) et API (`api/…`) d'un plugin, sur `http://<id>.localhost` |

## Bon à savoir

- Hark! ne reçoit les événements Twitch (follows, subs, chat…) que pendant qu'il tourne : il démarre avec OBS.
- Un plugin désactivé ne consomme plus rien ; ses sources OBS restent en place mais n'affichent plus rien.
