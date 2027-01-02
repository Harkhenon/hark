# Hark! — Référence de l'API des plugins

Ce document décrit **tout** ce dont un développeur (ou une IA) a besoin pour écrire un plugin Hark! :
structure, manifeste, cycle de vie, API côté serveur (`hark`), API côté pages (`Hark`, `HarkForms`),
adresses HTTP, événements Twitch, limites et règles de sécurité.

> Le guide utilisateur (installer, désactiver, désinstaller) est dans `plugins/README.md`.
> Exemples complets : les plugins fournis dans `plugins/`. `badges-twitch` montre plusieurs sources et l'API Twitch,
> `commandes` le plus complet côté serveur, `alertes` montre les médias et les boutons de test, `chillhop` un site
> Internet (`permissions.network`) et du son joué dans OBS.

---

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Structure d'un plugin](#2-structure-dun-plugin)
3. [plugin.json (manifeste)](#3-pluginjson-manifeste)
4. [Autorisations](#4-autorisations)
5. [Réglages (settings)](#5-réglages-settings)
6. [Code serveur : main.js et l'objet `hark`](#6-code-serveur--mainjs-et-lobjet-hark)
7. [Événements Twitch](#7-événements-twitch)
8. [Pages : overlays et onglets du panel](#8-pages--overlays-et-onglets-du-panel)
9. [Client des pages : `/core/client.js` (objet `Hark`)](#9-client-des-pages--coreclientjs-objet-hark)
10. [Formulaires : `/core/forms.js` (objet `HarkForms`)](#10-formulaires--coreformsjs-objet-harkforms)
11. [Adresses HTTP (endpoints)](#11-adresses-http-endpoints)
12. [Réseau, origines et sécurité](#12-réseau-origines-et-sécurité)
13. [Cycle de vie, plantages, mises à jour](#13-cycle-de-vie-plantages-mises-à-jour)
14. [Limites (tableau récapitulatif)](#14-limites-tableau-récapitulatif)
15. [Distribution (.zip)](#15-distribution-zip)
16. [Débogage](#16-débogage)
17. [Exemple complet minimal](#17-exemple-complet-minimal)
18. [Aide-mémoire pour une IA](#18-aide-mémoire-pour-une-ia)

---

## 1. Vue d'ensemble

```
                      ┌──────────────────────── Serveur Hark! (cœur) ────────────────────────┐
 Twitch (EventSub) ──►│ connexion Twitch, jetons, EventSub, chat, accueil, panel, « Serveur » │
                      │            │ messages JSON (IPC), vérifiés selon les autorisations    │
                      └────────────┼──────────────────────────────────────────────────────────┘
                                   ▼
             ┌──────── processus Deno isolé (un par plugin) ────────┐
             │  core/plugin-host.js  →  require(plugins/<id>/main.js) │
             │  reçoit l'objet `hark`                                  │
             └─────────────────────────────────────────────────────────┘
                                   ▲  SSE + HTTP
   Navigateur / OBS ──► http://<id>.localhost:3000/plugins/<id>/…  (pages du dossier public/)
```

- Le **cœur** garde seul la connexion Twitch et les jetons. Un plugin ne les voit jamais.
- Le **code** d'un plugin (`main.js`, facultatif) tourne dans un **processus Deno séparé**, lancé avec les
  permissions de Deno : lecture de son dossier, écriture dans ses données, **aucun réseau** sauf les sites déclarés
  dans `permissions.network` (§ 4).
- Les **pages** d'un plugin (overlays OBS, onglets du panel) sont des fichiers statiques de `public/`,
  servis sur l'**origine propre au plugin** : `http://<id>.localhost:<port>`.
- Pages ⇄ code : par HTTP (`hark.http.get/post` ⇄ `Hark.api`) et par flux d'événements SSE
  (`hark.broadcast` → `Hark.on`).
- Aucun plugin ne peut modifier le cœur (accueil, panel, Paramètres), ni un autre plugin.

Environnement : **Deno 2.9** (fourni avec Hark!), avec sa compatibilité Node : `main.js` s'écrit en **CommonJS** comme pour
Node (`require`, `module.exports`) et les modules intégrés de Node (`fs`, `path`, `crypto`…) sont disponibles. Aucune
dépendance npm dans le cœur. Le port par défaut est
**3000** (réglable par `config.json` → `port`, ou la variable `PORT`). N'écris jamais le port en dur :
utilise des adresses **relatives** dans tes pages.

---

## 2. Structure d'un plugin

```
plugins/
└── mon-plugin/              ← le nom du dossier DOIT être égal à l'id
    ├── plugin.json          ← manifeste (obligatoire)
    ├── main.js              ← code serveur (facultatif)
    ├── README.md            ← documentation (facultatif)
    ├── lib/…                ← autres modules JS requis par main.js (facultatif)
    ├── node_modules/…       ← dépendances npm éventuelles, embarquées (facultatif)
    └── public/              ← tout ce qui est servi au navigateur
        ├── overlay.html
        ├── panel.html
        └── …css, js, images, polices, sons
```

Deux dossiers distincts sont associés à chaque plugin :

| Dossier | Contenu | Accès du plugin |
|---|---|---|
| `plugins/<id>/` (à la racine de Hark!) | le **code** : manifeste, main.js, public/ | lecture seule |
| `<données de Hark!>/plugins/<id>/` | les **données** : `settings.json`, fichiers `storage`, `media/` | lecture **et écriture** |

Le dossier de données est `hark.dataDir`. Il est conservé lors d'une mise à jour du plugin et, si
l'utilisateur le souhaite, lors d'une désinstallation. Selon l'installation, les données de Hark! sont dans
`server/` (mode portable), dans `%APPDATA%\Hark` (Windows), ou dans le dossier indiqué par `HARK_DATA`.

---

## 3. plugin.json (manifeste)

```json
{
  "id": "mon-plugin",
  "name": "Mon plugin",
  "version": "1.0.0",
  "author": "Moi",
  "license": "MIT",
  "licenseUrl": "https://opensource.org/license/mit",
  "icon": "✨",
  "description": "Ce que fait le plugin, en une phrase.",
  "main": "main.js",
  "permissions": {
    "events": ["channel.follow", "channel.chat.message"],
    "helix": ["GET /channels/followers", "GET /users"],
    "chat": ["send"],
    "output": ["mon-fichier.txt"],
    "media": true
  },
  "panel": [
    { "id": "reglages", "label": "Mon plugin", "page": "panel.html" }
  ],
  "sources": [
    { "label": "Mon overlay", "icon": "✨", "description": "Ce qu'affiche la source",
      "page": "overlay.html", "width": 800, "height": 200 }
  ],
  "settings": {
    "texte": "Bonjour",
    "taille": 32,
    "visible": true,
    "couleur": "#ffffff",
    "liste": [],
    "avance": { "delai": 5, "son": "" }
  }
}
```

| Champ | Type | Obligatoire | Règles |
|---|---|---|---|
| `id` | chaîne | oui | `^[a-z0-9][a-z0-9-]{1,39}$` (2 à 40 caractères : minuscules, chiffres, tirets). **Identique au nom du dossier.** Sert aussi de sous-domaine (`<id>.localhost`). |
| `name` | chaîne | oui | 40 caractères max. |
| `version` | chaîne | non | 20 caractères max (défaut `0.0.0`). |
| `author` | chaîne | non | 60 caractères max. |
| `license` | chaîne | non | nom de la licence, 60 caractères max (`MIT`, `CC BY-NC-SA 4.0`…). Affichée sur la carte du plugin dans l'accueil. |
| `licenseUrl` | chaîne | non | lien vers la licence, `http(s)://` uniquement (sinon ignoré). Rend le nom de la licence cliquable. |
| `description` | chaîne | non | 300 caractères max. |
| `icon` | chaîne | non | un emoji (8 caractères max, défaut 🧩). |
| `category` | chaîne | non | rayon de la page « Mes outils » : `ecran` (à l'écran), `chat` (chat et bot), `interaction`, `live` (préparer et annoncer le live), `musique`, `dons` ou `autre` (défaut). |
| `main` | chaîne | non | chemin d'un fichier `.js` **à l'intérieur** du plugin. Sans `main`, le plugin n'a que des pages (pas de processus). |
| `permissions` | objet | non | voir § 4. Tout ce qui n'est pas déclaré est refusé. |
| `panel` | tableau | non | **6 onglets max** : `{ id (30 car.), label (30 car.), page }`. `page` est relatif à `public/`. |
| `sources` | tableau | non | **12 max** : `{ label (40), description (160), icon, page, width, height }`. La page « Overlays » de l'accueil et le bouton « Ajouter dans OBS » des pages de réglages les créent dans OBS à cette taille (ou donnent le lien). Défauts : 800 × 600. |
| `homePanel` | objet | non | boîte dépliable sur l'**accueil** de Hark!, qui affiche une page du plugin (de quoi agir sans ouvrir l'outil, pas tous ses réglages) : `{ title (40), icon, page, height }`. `page` est relatif à `public/` ; elle est ouverte avec `?home=1`. `height` (80 à 1200, défaut 300) est la hauteur de départ : la page peut l'ajuster en envoyant `parent.postMessage({ type: "hark:height", height }, "http://localhost:" + location.port)` (hauteur de son contenu, 40 à 3000 px). Mets un fond transparent quand `?home=1`. |
| `settings` | objet | non | réglages et **valeurs par défaut** (voir § 5). |
| `dependencies` | tableau (10 max) | non | autres plugins dont celui-ci se sert : `[{ plugin, name, features, required }]`. Voir « Dépendances entre plugins » ci-dessous. |
| `sharedSettings` | tableau de clés de `settings` | non | réglages **communs à toutes les versions** d'affichage (voir « Versions d'affichage ») : ce que lit le code du plugin (commandes, objectifs, minuteurs…). Les autres réglages peuvent changer d'une version à l'autre. |

Un manifeste invalide met le plugin à l'état **« Invalide »**, avec le message d'erreur sur l'accueil.

---

### Dépendances entre plugins

Un plugin peut se servir d'un autre (afficher le compteur de « Compteurs » dans une alerte, lire la file de
« File d'attente »…). Il le déclare, et Hark! s'occupe de prévenir l'utilisateur quand cet autre plugin manque :

```json
"dependencies": [
  { "plugin": "compteurs", "name": "Compteurs", "features": "Compteur de morts dans les alertes" },
  { "plugin": "file-attente", "name": "File d'attente", "required": true }
]
```

| Champ | Description |
|---|---|
| `plugin` | identifiant de l'autre plugin (obligatoire ; pas lui-même) |
| `name` | nom affiché tant qu'il n'est pas installé (40 car. ; ensuite, son vrai nom) |
| `features` | ce qui est coupé sans lui, en quelques mots (160 car.) |
| `required` | `true` : le plugin ne fonctionne pas du tout sans lui (défaut `false` : il marche, en partie) |

Une dépendance est **disponible** quand l'autre plugin est installé et actif. Sinon (pas installé, en pause, arrêté
après une erreur), Hark! :

- marque l'outil dans « Mes outils » (« Fonctionnalités limitées », ou « Autre outil nécessaire » pour une dépendance
  `required`, qui le range aussi dans « À vérifier ») et liste ses dépendances dans ses détails ;
- affiche en haut de son onglet du panel « Fonctionnalités limitées. Plugin nécessaire : … », avec un lien vers
  « Mes outils » ;
- prévient avant l'installation, et avant de mettre en pause ou de désinstaller un plugin dont un autre se sert ;
- grise les réglages marqués `needs` dans le formulaire (§ 10) ;
- prévient le code (`hark.dependencies`, événement `"dependencies"`, § 6) et les pages (`Hark.dependencies()`,
  `Hark.on("dependencies")`, § 9), pour qu'ils coupent eux-mêmes la partie concernée.

**Lire les données d'une dépendance.** Le plugin qui fournit les données partage une route GET, l'autre la lit :

```js
// Plugin « compteurs » : route partagée (r.from = identifiant du plugin qui la lit, null pour ses propres pages)
hark.http.get("/counters", () => ({ json: counters }), { shared: true });

// Plugin « commandes », qui déclare { "plugin": "compteurs" } dans « dependencies »
if (hark.dependencies.has("compteurs")) {
  const counters = await hark.dependencies.read("compteurs", "/counters");
}
```

Seules les routes GET marquées `{ shared: true }` sont lisibles, et seulement par un plugin qui a déclaré la
dépendance.

**Agir sur une dépendance.** De la même façon, un plugin peut proposer des actions aux plugins qui dépendent de lui :
une route POST marquée `{ shared: true }`, appelée avec `hark.dependencies.call(id, route, corps)`. Le plugin qui reçoit
l'action reste maître de ce qu'il accepte (il vérifie le corps comme pour ses propres pages ; `req.from` donne
l'identifiant de l'appelant). Les routes POST non marquées ne sont jamais appelables par un autre plugin.

```js
// Plugin « compteurs »
hark.http.post("/bump", (req) => { /* req.json = { id, delta } */ }, { shared: true });

// Plugin « points-de-chaine », qui déclare { "plugin": "compteurs" } dans « dependencies »
await hark.dependencies.call("compteurs", "/bump", { id: "morts", delta: 1 });
```

Ce n'est pas une autorisation : déclarer une dépendance ne demande pas de nouvel accord à l'utilisateur.

## 4. Autorisations

L'utilisateur voit la liste en clair avant d'installer ou d'activer le plugin. Si une mise à jour
**change** les autorisations (ou ajoute/retire `main`), le plugin repasse « En attente de ton accord ».
Au tout premier lancement, seuls les plugins officiels fournis avec l'archive (identiques à leur copie de
`server/plugins-officiels`) sont activés d'office : un plugin déposé à la main dans `plugins/` attend toujours l'accord.

| Clé | Valeur | Permet | Affiché comme sensible |
|---|---|---|---|
| `events` | tableau de types | recevoir ces événements Twitch (§ 7) | non |
| `helix` | tableau de `"MÉTHODE /route"` | appeler ces routes de l'API Twitch Helix avec le compte connecté | oui si la méthode n'est pas `GET` |
| `chat` | `["send"]` | écrire dans le chat avec le compte connecté (ou le compte bot du chat, § 6) | **oui** |
| `output` | tableau de noms `.txt` | écrire ces fichiers dans `output/` (sources « Texte (GDI+) » d'OBS) | non |
| `media` | `true` | recevoir des images / sons choisis par l'utilisateur (dossier `media/` du plugin) | non |
| `network` | tableau de noms de domaine (10 max) | contacter ces sites depuis `main.js`, en **HTTPS (port 443) uniquement** | **oui** |
| `obs` | tableau parmi `"watch"`, `"game"`, `"scene"`, `"source"`, `"audio"` | `"watch"` : savoir quelle scène est affichée (`hark.obs.status`, `hark.obs.scenes`, événement `obs:scene`), sans rien piloter. `"game"` : savoir quel jeu OBS montre (`hark.obs.game`, événement `obs:game`). Les trois autres : piloter OBS avec `hark.obs` (§ 6) : changer de scène, afficher / cacher une source, couper un son. Seulement si le streamer a coché « Autoriser les plugins à piloter OBS » (accueil → Connexions → OBS) | oui, sauf `"watch"` et `"game"` |

Format exact :

- `helix` : `^(GET|POST|PATCH|PUT|DELETE) (/[a-z0-9_/]+)$`, **sans** paramètres de requête.
  Exemple : `"GET /channels/followers"` autorise `hark.twitch.helix("GET", "/channels/followers?broadcaster_id=…&first=1")`.
  Les routes `/eventsub…` sont **réservées au cœur**.
- `output` : `^[\w.-]{1,60}\.txt$`.
- `network` : noms de domaine exacts, sans `https://` ni chemin (`"api.7tv.app"`). Refusés : `localhost`, `*.localhost`,
  les adresses IP. `www.exemple.com` et `exemple.com` sont deux sites différents. N'en déclare aucun si tu n'en as pas besoin :
  l'API Twitch passe par `hark.twitch.helix`, et les images ou emotes peuvent être chargées par les **pages** du plugin.
- `obs` : la lecture (`hark.obs.status`, listes de scènes, sources, sons) marche dès que `scene`, `source` ou `audio` est déclarée ;
  `"watch"` seul donne `hark.obs.status`, `hark.obs.scenes` et l'événement `obs:scene`, rien d'autre ;
  `"game"` est à part : aucune autre permission `obs` ne donne le jeu ;
  les actions demandent la permission correspondante **et** l'accord du streamer dans « Paramètres → Connexions → OBS ». Lancer ou couper
  le live, l'enregistrement ou modifier les réglages d'OBS est **impossible** (liste fermée de requêtes).
- Un plugin sans `main` n'a besoin d'aucune autorisation (simple page).

**Portée du jeton Twitch.** Les appels Helix utilisent le jeton du cœur, qui a ces scopes :
`moderator:read:followers`, `channel:read:subscriptions`, `bits:read`, `channel:read:redemptions`,
`user:read:chat`, `user:write:chat`, et en option (si le streamer a reconnecté son compte depuis) `chat:edit`,
`moderator:manage:shoutouts` (`POST /chat/shoutouts`), `channel:manage:broadcast` (`PATCH /channels` : titre, catégorie, tags…)
`channel:read:goals` (`GET /goals` et événements `channel.goal.*` : objectifs créés sur Twitch) et
`channel:manage:redemptions` (créer, modifier, supprimer les récompenses de points de chaîne, valider ou rembourser une
demande ; Twitch ne l'accepte que pour les récompenses créées par Hark!), `channel:manage:raids` (`POST` / `DELETE /raids` :
lancer ou annuler un raid), `moderator:manage:chat_settings` (`PATCH /chat/settings` : modes du chat),
`channel:manage:polls` (`GET` / `POST` / `PATCH /polls`) et `channel:manage:predictions` (`GET` / `POST` / `PATCH /predictions`),
que Twitch réserve aux chaînes affiliées ou partenaires, `moderator:manage:chat_messages` (`DELETE /moderation/chat` : effacer un
message, ou **tout le chat** sans `message_id`), `moderator:manage:banned_users` (`POST` / `DELETE /moderation/bans` : exclure, bannir,
pardonner) et `moderator:manage:warnings` (`POST /moderation/warnings` : avertissement officiel).
`hark.twitch.broadcaster.scopes` donne les autorisations accordées : propose de reconnecter Twitch s'il en manque une. Une route Helix qui exige un autre scope échouera avec une erreur `401/403`
(dans ce cas, il faut faire évoluer le cœur, pas le plugin). Les routes publiques (utilisateurs, chaînes, streams,
badges, cheermotes, emotes…) fonctionnent.

---

## 5. Réglages (settings)

Les réglages sont stockés dans `<données>/plugins/<id>/settings.json`. **Le manifeste fait office de schéma** :
à chaque lecture et chaque écriture, les valeurs sont nettoyées contre `settings` du manifeste :

| Type de la valeur par défaut | Traitement de la valeur reçue |
|---|---|
| nombre | converti en nombre ; si non numérique → valeur par défaut |
| booléen | `true` seulement si `true` ou `"true"`, sinon `false` |
| chaîne | convertie en chaîne, tronquée à 20 000 caractères |
| tableau | gardé tel quel si c'est un tableau et que son JSON fait ≤ 200 000 caractères, sinon défaut |
| objet | nettoyé récursivement avec les mêmes règles |
| `null`/absent | → valeur par défaut |

- Les **clés absentes du manifeste sont supprimées**. Pour ajouter un réglage, ajoute-le au manifeste.
- Les écritures sont **partielles** : seules les clés fournies changent.
- Chaque modification (depuis le panel ou depuis `hark.settings.set`) est :
  1. écrite dans `settings.json` ;
  2. envoyée au code du plugin (événement `settings`) ;
  3. diffusée aux pages ouvertes (événement SSE `settings`), donc appliquée **en direct dans OBS**.

Pour des données volumineuses ou qui ne sont pas des réglages (historique, cache, compteur…),
utilise `hark.storage` (§ 6).

---

## 6. Code serveur : main.js et l'objet `hark`

### Forme du module

```js
module.exports = {
  async start(hark) { /* appelé une fois au démarrage du processus */ },
  async stop() { /* facultatif : appelé à l'arrêt (désactivation, mise à jour, fermeture de Hark!) */ },
};
// Forme courte acceptée : module.exports = function start(hark) { … };
```

- `start` peut être `async` : le plugin est « Actif » quand la promesse est résolue.
- Si `start` lance une erreur, le processus s'arrête (code 3) et compte comme un plantage (§ 13).
- `stop` dispose de **3 secondes** avant que le processus soit tué.
- Le dossier courant (`process.cwd()`) est le dossier de données du plugin.

### L'objet `hark` (gelé)

| Membre | Type / signature | Retour | Description |
|---|---|---|---|
| `hark.id` | chaîne | | identifiant du plugin |
| `hark.manifest` | objet | | manifeste **nettoyé** (après validation) |
| `hark.dataDir` | chaîne | | chemin absolu du dossier de données (lecture/écriture) |
| `hark.log(...args)` | | `undefined` | écrit dans `server.log`, préfixé `[<id>]`. Objets → JSON. 2 000 caractères max par ligne, 120 lignes par minute (§ 14). |
| `hark.on(nom, fn)` | | `undefined` | abonne `fn` à un événement (voir ci-dessous). `fn` peut être `async` ; ses erreurs sont journalisées, pas fatales. |
| `hark.settings.get()` | | objet | réglages actuels (synchrone, toujours à jour) |
| `hark.settings.set(partiel)` | objet | `Promise<objet>` | modifie seulement les clés données ; renvoie les réglages complets après nettoyage. Prévient aussi les pages. |
| `hark.twitch.broadcaster` | `{ id, login, scopes }` ou `null` | | compte Twitch connecté (getter, toujours à jour) ; `scopes` = autorisations accordées par le streamer |
| `hark.twitch.helix(méthode, route, corps?)` | | `Promise<objet\|null>` | appel Helix (`https://api.twitch.tv/helix` + route). Route avec ses paramètres (`"/users?login=x"`). Renvoie le JSON de Twitch. Erreur si route non déclarée, compte non connecté, ou réponse non-2xx (`"Helix GET /… -> 404 : …"`, avec `err.status` = le code HTTP de Twitch). Le jeton est rafraîchi automatiquement. |
| `hark.excluded.has(...noms)` | chaînes | booléen | bots et pseudos exclus par le streamer (Paramètres › Connexions), communs à tous les plugins : `true` si l'un des noms donnés y est, sans tenir compte des majuscules ni du `@`. Donner l'identifiant **et** le pseudo : `hark.excluded.has(e.chatter_user_login, e.chatter_user_name)`. À ne pas compter ni citer ; ce n'est **pas** une liste de comptes de confiance. Depuis Hark! 0.8.5. |
| `hark.excluded.list()` | | tableau | les pseudos exclus, tels qu'écrits par le streamer |
| `hark.chat.send(message, répondreA?)` | chaîne, id de message | `Promise<{ sent, id, reason, sender }>` | écrit dans le chat (500 caractères max). `répondreA` = `message_id` d'un `channel.chat.message` pour répondre en fil. `sent: false` + `reason` si Twitch refuse (AutoMod, doublon…). Part avec le **compte bot du chat** s'il est connecté et activé (accueil, « Connexions → Bot du chat »), sinon avec le compte du streamer ; `sender` = pseudo qui a envoyé le message. Le **style des messages** choisi par le streamer (préfixe, `/me`) est appliqué tout seul : n'ajoute pas ton propre « 🤖 ». Un message envoyé en `/me` renvoie `id: null` (pas d'identifiant côté IRC). Le plugin n'a rien à faire pour en profiter. |
| `hark.output.write(nom, texte)` | | `Promise<true>` | écrit `output/<nom>` (10 000 caractères max). Nom déclaré dans `permissions.output`. |
| `hark.storage.read(nom, défaut = null)` | | valeur | lit un fichier JSON du dossier de données ; `défaut` si absent ou illisible. |
| `hark.storage.write(nom, valeur)` | | `undefined` | écrit un fichier JSON (écriture atomique). `nom` = simple nom de fichier, sans chemin. Un nom en `.secret.json` (clé API, mot de passe…) n'est **jamais** copié dans les sauvegardes de Hark! ni restauré depuis elles. |
| `hark.broadcast(événement, données)` | chaîne (60 car. max), JSON | `undefined` | envoie un événement SSE à toutes les pages ouvertes du plugin (overlays, onglet du panel). |
| `hark.http.get(route, fn, { shared }?)` | | `undefined` | déclare `GET /plugins/<id>/api<route>`. `{ shared: true }` : la route est aussi lisible par les plugins qui dépendent de celui-ci (`hark.dependencies.read`, voir « Dépendances entre plugins » au § 3). |
| `hark.http.post(route, fn, { shared }?)` | | `undefined` | déclare `POST /plugins/<id>/api<route>` (corps JSON). `{ shared: true }` : appelable aussi par les plugins qui dépendent de celui-ci (`hark.dependencies.call`). |
| `hark.chat.commands(liste)` | `[{ name, description, permission }]` | `undefined` | annonce les commandes du chat auxquelles le plugin répond (50 max ; `permission` : `everyone`, `subscriber`, `vip`, `moderator`, `broadcaster`). Le plugin Commandes les affiche, signale les doublons et met celles ouvertes à tous dans `{commands}`. À rappeler quand elles changent (réglages). Rien n'est exécuté par Hark! : le plugin reste seul à y répondre. |
| `hark.chat.allCommands()` | | `Promise<tableau>` | commandes annoncées par les autres plugins actifs : `[{ plugin, pluginName, icon, name, description, permission }]`. |
| `hark.home.set(cartes)` | tableau | `undefined` | cartes de l'accueil (4 max), remplacent les précédentes ; boutons possibles (voir « Cartes de l'accueil »). |
| `hark.template` | objet | | moteur des messages, le même que Commandes (voir « Messages avec variables et conditions » ci-dessous). |
| `hark.dependencies.get()` | | tableau | plugins dont celui-ci se sert (§ 3) et leur état : `[{ id, name, features, required, state, ok }]`, `state` = `"ok"` (actif), `"paused"` (installé, pas actif) ou `"missing"` (pas installé). Toujours à jour. |
| `hark.dependencies.has(id)` | chaîne | booléen | `true` si ce plugin est installé et actif. À tester avant de s'en servir. |
| `hark.dependencies.call(id, route, corps?)` | chaîne, chaîne, JSON | `Promise<JSON ou texte>` | appelle une route POST **partagée** du plugin `id` (dans `dependencies`). Erreur si le plugin est absent, en pause, si la route n'est pas partagée ou si elle répond une erreur. |
| `hark.dependencies.read(id, route, query?)` | chaîne, chaîne, objet | `Promise<JSON ou texte>` | lit une route **partagée** (`{ shared: true }`) du plugin `id`, qui doit être dans `dependencies`. Lecture seule (GET). Erreur si le plugin est absent, en pause, ou si la route n'est pas partagée. |
| `hark.obs.status()` | | `Promise<{ connected, control, scene, streaming, recording }>` | état d'OBS. `control` = le streamer autorise le pilotage. Permission `obs` (n'importe laquelle). |
| `hark.obs.game()` | | `Promise<{ exe, title, since, known } / null>` | jeu que montre OBS : programme, titre de sa fenêtre, heure de détection (ms). `known: false` : OBS ne dit pas quel programme c'est (capture d'écran). `null` : aucun, ou Hark! n'a pas été lancé par OBS. Permission `obs: ["game"]`. |
| `hark.obs.pageOnAir(page)` | chaîne (`"credits.html"`) | `Promise<true/false/null>` | une page du plugin est-elle à l'antenne dans OBS, seule ou dans une Scène Hark! ? `null` : OBS pas connecté, ou page dans aucune source. Permission `obs` (n'importe laquelle). |
| `hark.obs.scenes()` | | `Promise<{ current, scenes }>` | noms des scènes. Permission `obs: ["scene"]` ou `["watch"]`. |
| `hark.obs.setScene(nom)` | chaîne | `Promise<{ scene }>` | passe sur la scène. Permission `scene` + pilotage autorisé. |
| `hark.obs.sources(scène?)` | chaîne | `Promise<{ scene, sources: [{ name, visible }] }>` | sources d'une scène (scène en cours par défaut). Permission `source`. |
| `hark.obs.setSourceVisible(source, visible, scène?)` | chaîne, `true`/`false`/`"toggle"`, chaîne | `Promise<{ scene, source, visible }>` | affiche / cache une source. Permission `source` + pilotage autorisé. |
| `hark.obs.audioInputs()` | | `Promise<{ inputs: [{ name, muted }] }>` | sources audio et leur état. Permission `audio`. |
| `hark.obs.setMute(source, coupé)` | chaîne, `true`/`false`/`"toggle"` | `Promise<{ input, muted }>` | coupe / rétablit le son. Permission `audio` + pilotage autorisé. |

Toutes les fonctions qui passent par le cœur (`settings.set`, `twitch.helix`, `chat.send`, `output.write`, `obs.*`)
renvoient une **promesse** et échouent après **15 s** sans réponse.

### Événements de `hark.on`

| Nom | Argument | Quand |
|---|---|---|
| `"twitch:<type>"` | objet `event` brut d'EventSub | à chaque événement Twitch déclaré dans `permissions.events` (§ 7) |
| `"connected"` | `{ id, login }` | compte Twitch connecté ou reconnecté **après** le démarrage du plugin |
| `"settings"` | réglages complets | réglages modifiés (panel ou `settings.set`) |
| `"dependencies"` | même tableau que `hark.dependencies.get()` | un plugin dont celui-ci se sert est activé, mis en pause, installé ou désinstallé. Pas rejoué au démarrage : lire `hark.dependencies.get()` dans `start` |
| `"excluded"` | tableau des pseudos | la liste des bots et pseudos exclus a changé. Pas rejoué au démarrage : `hark.excluded` est déjà rempli dans `start` |
| `"home:action"` | `action` (chaîne) | clic sur un bouton d'une carte de l'accueil (`buttons` de `hark.home.set`) |
| `"obs:scene"` | nom de la scène (ou `null`) | la scène affichée dans OBS a changé, ou OBS vient de se connecter. Plugins avec une permission `obs`. Pas rejoué au démarrage : lire `hark.obs.status().scene` dans `start` |
| `"obs:game"` | comme `hark.obs.game()` | un jeu est détecté (environ 1 s après son lancement) ou terminé (`null`). Permission `obs: ["game"]`. Pas rejoué au démarrage : appeler `hark.obs.game()` dans `start` |

> `connected` n'est **pas** rejoué au démarrage : si le compte est déjà connecté, `hark.twitch.broadcaster`
> est déjà rempli dans `start`. Pattern conseillé :
> ```js
> const init = (b) => { /* … */ };
> if (hark.twitch.broadcaster) init(hark.twitch.broadcaster);
> hark.on("connected", init);
> ```

### Routes HTTP (`hark.http.get/post`)

```js
hark.http.get("/etat", ({ query }) => ({ json: { ok: true, page: query.page } }));
hark.http.post("/sauver", async ({ json }) => {
  if (!json || typeof json.nom !== "string") return { status: 400, text: "nom manquant" };
  hark.storage.write("nom.json", json.nom);
  return { json: { ok: true } };
});
```

Argument reçu par le gestionnaire :

| Clé | Contenu |
|---|---|
| `method` | `"GET"` ou `"POST"` |
| `path` | la route (`"/etat"`) |
| `query` | objet des paramètres d'URL (`?page=2` → `{ page: "2" }`, toujours des chaînes) |
| `body` | corps brut (chaîne, POST seulement, 1 Mo max) |
| `json` | corps analysé, ou `undefined` si ce n'est pas du JSON valide |

Valeur de retour (objet, ou promesse d'objet) :

| Clé | Effet |
|---|---|
| `json` | réponse `application/json` |
| `html` | réponse `text/html` |
| `text` | réponse `text/plain` |
| `status` | code HTTP (défaut 200) |
| `body` + `contentType` | réponse brute (si aucune des trois premières clés) |

Route inconnue → 404. Exception → 500 (message journalisé). Pas de réponse en 15 s → 504.
Les routes correspondent **exactement** (pas de paramètres dans le chemin : utilise `query`).

### Cartes de l'accueil (`hark.home.set`)

```js
hark.home.set([
  { icon: "🙋", label: "File d'attente", value: "3 en attente", sub: "prochain : Pseudo", tag: "nouveau", highlight: true },
]);
```

| Champ | Max | Rôle |
|---|---|---|
| `icon` | 8 | emoji à gauche (icône du plugin par défaut) |
| `label` | 40 | nom de l'info |
| `value` | 60 | valeur, à droite (vide → « — ») |
| `sub` | 80 | ligne secondaire |
| `tag` | 20 | petite étiquette orange après la valeur |
| `highlight` | booléen | carte mise en avant (affichée en premier) |
| `bars` | 6 | barres sous la carte, par exemple les réponses d'un sondage : `[{ label (40), value }]`, `value` de 0 à 100 |
| `buttons` | 4 | petits boutons à droite : `[{ label (12), title (80), action (60) }]` |

N'affiche que ce qui se regarde **pendant un live** (un résultat, une file, un compteur), et `hark.home.set([])` quand il n'y a
rien à dire. Un clic sur la carte ouvre la page de l'outil (avec des boutons : un clic sur son nom).

Boutons : un clic appelle `hark.on("home:action", (action) => …)` avec l'`action` du bouton. Le cœur refuse une action
qui n'est pas sur une carte actuelle du plugin ; garde des actions simples (`"mort:+"`) et vérifie-les quand même.
Mets la carte à jour après le clic (`home.set`) : l'accueil la relit aussitôt.

```js
hark.home.set([{ icon: "💀", label: "Morts", value: "12", buttons: [{ label: "+", title: "Ajouter 1", action: "mort:+" }] }]);
hark.on("home:action", (action) => { if (action === "mort:+") ajouter(); });
```

Texte seulement (le HTML est échappé). Les cartes disparaissent quand le plugin est désactivé ou s'arrête :
appelle `home.set` dans `start`, puis à chaque changement.

### Messages avec variables et conditions (`hark.template`)

Le moteur des réponses de Commandes, pour tout message que le streamer écrit lui-même (réponse dans le chat, texte d'alerte…) :
variables `{nom}` ou `{nom:argument}`, et conditions `{si …}…{sinon si …}…{sinon}…{fin}` avec `=`, `!=`, `>`, `<`, `>=`, `<=`,
`contient`, `et`, `ou`, `pas` (nombres comparés comme des nombres, texte sans tenir compte des majuscules).
Une variable inconnue reste écrite telle quelle.

| Fonction | Retour | Rôle |
|---|---|---|
| `fill(texte, valeurs)` | chaîne | le plus simple : `valeurs` = objet (`{ value: 12 }`) ou fonction `(nom, argument) → texte` (ou `undefined` si inconnue). `{random:1-6}` et `{random:pile\|face}` marchent partout. Espaces doublés resserrés. |
| `check(texte, connues?)` | `{ errors, unknown }` | pour un champ du panel : erreurs (`{si}` sans `{fin}`…) et variables absentes de `connues`. |
| `parse(texte)` / `render(nœuds, valeur)` / `vars(nœuds)` | | les étapes séparées : analyser une fois, lire seulement les variables citées (`vars`), puis produire le texte. |

```js
const msg = hark.template.fill("💀 Mort n°{value}{si value >= 100} : centième !{fin}", { value: 100 });
```

Côté page, le même moteur : `<script src="/core/template.js"></script>` donne `HarkTemplate` (mêmes fonctions), par exemple
pour afficher les erreurs pendant la saisie avec `HarkTemplate.check`.

### Ce qui est disponible dans le processus

- Modules intégrés de Node (`fs`, `path`, `crypto`, `events`, `url`, `zlib`…), fournis par Deno.
- `fetch` global, mais seulement vers les sites de `permissions.network` (sinon erreur `NotCapable`).
- `require` de fichiers **du dossier du plugin** (dont un `node_modules/` embarqué). Rien n'est téléchargé : ni module
  distant (`https://…`), ni paquet `npm:`.
- `fs` en **lecture** : dossier du plugin + dossier de données ; en **écriture** : dossier de données seulement.
- `console.log` / `console.error` fonctionnent aussi : leur sortie va dans `server.log`, préfixée `[<id>]`.
- Variables d'environnement : seulement `HARK_PLUGIN` (= id) et `SystemRoot`.

**Interdit** (refusé par Deno, erreur `NotCapable`) : lire/écrire ailleurs, lancer un programme (`child_process`),
charger des modules natifs (FFI, `.node`), lire les autres variables d'environnement, contacter un site non déclaré ou le
serveur de Hark! (même par `127.0.0.1`), accéder à `tokens.json`, `bot.json`, `config.json` ou aux autres plugins. Une action non
autorisée est refusée tout de suite, sans question posée.

---

## 7. Événements Twitch

Le cœur s'abonne via EventSub (WebSocket) **uniquement** aux types demandés par au moins un plugin actif.
Le plugin reçoit l'objet `event` **brut** de Twitch (voir la doc officielle « EventSub Subscription Types »).

| Type (`permissions.events`) | `hark.on(…)` | Version | Champs utiles (extrait) |
|---|---|---|---|
| `channel.follow` | `twitch:channel.follow` | 2 | `user_id`, `user_login`, `user_name`, `followed_at` |
| `channel.subscribe` | `twitch:channel.subscribe` | 1 | `user_name`, `tier` (`"1000"`, `"2000"`, `"3000"`), `is_gift` |
| `channel.subscription.message` | `twitch:channel.subscription.message` | 1 | `user_name`, `tier`, `cumulative_months`, `streak_months`, `message.text` |
| `channel.subscription.gift` | `twitch:channel.subscription.gift` | 1 | `user_name` (null si anonyme), `is_anonymous`, `total`, `tier`, `cumulative_total` |
| `channel.cheer` | `twitch:channel.cheer` | 1 | `user_name`, `is_anonymous`, `bits`, `message` |
| `channel.raid` | `twitch:channel.raid` | 1 | `from_broadcaster_user_name`, `viewers` |
| `channel.raid.out` | `twitch:channel.raid.out` | 1 | raid **lancé** par la chaîne : `to_broadcaster_user_name`, `to_broadcaster_user_login`, `viewers` |
| `channel.channel_points_custom_reward_redemption.add` | `twitch:channel.channel_points_custom_reward_redemption.add` | 1 | `user_name`, `user_input`, `reward.title`, `reward.cost` |
| `channel.chat.message` | `twitch:channel.chat.message` | 1 | `message_id`, `chatter_user_id`, `chatter_user_login`, `chatter_user_name`, `message.text`, `message.fragments`, `badges`, `color`, `reply` |
| `stream.online` | `twitch:stream.online` | 1 | `type`, `started_at` |
| `stream.offline` | `twitch:stream.offline` | 1 | (identité de la chaîne) |
| `channel.update` | `twitch:channel.update` | 2 | `title`, `language`, `category_id`, `category_name`, `content_classification_labels` (changement fait sur Twitch, dans OBS ou par un plugin) |
| `channel.goal.begin` / `.progress` / `.end` | `twitch:channel.goal.begin`… | 1 | `id`, `type` (`follow`, `subscription`, `new_bit`…), `description`, `current_amount`, `target_amount`, `is_achieved` (fin) — objectifs créés sur Twitch ; autorisation facultative `channel:read:goals` : sans elle, Hark! ne s'y abonne pas |
| `channel.poll.begin` / `.progress` / `.end` | `twitch:channel.poll.begin`… | 1 | `id`, `title`, `choices` (`id`, `title`, `votes`, `channel_points_votes`), `started_at`, `ends_at`, `status` (fin : `completed`, `terminated`, `archived`) ; autorisation facultative `channel:manage:polls` |
| `channel.prediction.begin` / `.progress` / `.lock` / `.end` | `twitch:channel.prediction.begin`… | 1 | `id`, `title`, `outcomes` (`id`, `title`, `users`, `channel_points`), `locks_at`, `winning_outcome_id` et `status` (fin : `resolved`, `canceled`) ; autorisation facultative `channel:manage:predictions` |

Particularités :

- Pour le **raid**, seuls les raids **reçus** par la chaîne sont transmis.
- Pour **`channel.chat.message`**, les messages envoyés par Hark! lui-même (`hark.chat.send`, avec le compte du streamer ou le bot, quel que soit
  le plugin) **ne sont pas** renvoyés aux plugins : pas de boucle infinie possible. Les messages tapés à la
  main par le streamer, eux, arrivent normalement.
- Pas d'événement tant que le compte Twitch n'est pas connecté.
- **Événements de test** : le bouton « Tester » des réglages (panel) envoie au plugin de faux événements de la même forme, avec
  **`_test: true`**. Pour eux, un plugin doit montrer ce qu'il montrerait (overlay, compteur, action OBS locale…) mais
  **ne jamais agir hors de Hark!** : pas de `hark.chat.send`, pas d'appel Helix qui modifie quelque chose. Un faux
  événement Twitch (follow, sub, bits…) ne doit rien enregistrer pour de bon (il ne devient pas « dernier follower »).
  Un **message du chat** de test, lui, est le streamer qui essaie une commande : traite-le comme venant du streamer
  (droits de modérateur), et laisse la commande agir dans Hark! (compteur, file d'attente…), sans écrire dans le chat.
  Les identifiants y commencent par `test-`.
  Exemple : `if (e._test) return hark.log("Test : message non envoyé :", texte);`

---

## 8. Pages : overlays et onglets du panel

Tout fichier de `public/` est servi à :

```
http://<id>.localhost:<port>/plugins/<id>/<chemin dans public/>
```

`/plugins/<id>/` sans fichier → `index.html`. Types servis : `.html .css .js .json .png .jpg .jpeg .gif .webp
.svg .ico .woff2 .woff .ttf .mp3 .ogg .wav .m4a .webm .mp4` (le reste → 404). Pas de cache (`no-store`) :
un simple F5 recharge tes modifications.

### Overlays (sources OBS)

- Déclarés dans `sources` : l'utilisateur les ajoute dans OBS depuis l'accueil (page « Overlays », ou « Ajouter dans OBS » dans le menu « … » de l'outil, sur « Mes outils ») ou
  avec le bouton « Ajouter dans OBS » de la page de réglages. Hark! crée la source « Navigateur » à la taille
  indiquée, ou réutilise celle qui affiche déjà la même page. Sans connexion OBS, il donne le lien à copier.
- Fond transparent : ne mets pas de couleur de fond sur `html`/`body`.
- Utilise `Hark.on("settings", …)` pour appliquer les réglages **en direct**, et `Hark.on("<événement>", …)`
  pour les données envoyées par `hark.broadcast`.
- Ajoute une sécurité (rafraîchissement périodique par `Hark.api`) si l'affichage doit rester exact même
  après une coupure du flux SSE.
- Plugin désactivé → la page renvoie une page **vide** (200), pour ne pas afficher d'erreur dans OBS.
- Paramètres d'URL libres : à toi de les lire (`new URLSearchParams(location.search)`), par exemple
  `?theme=…`, `?label=…`. Documente-les dans ton README. `?v=` est réservé aux versions d'affichage.

### Versions d'affichage

L'utilisateur peut créer des **versions** d'un plugin (« Jeu », « Discussion »…) depuis sa page de réglages
(menu « Version » au-dessus du formulaire, ajouté par `HarkForms.mount`). Une version garde seulement les réglages
qui diffèrent de la Principale et hérite du reste. Une source OBS l'affiche avec `?v=<id>`
(ex. `…/chat.html?v=jeu`) ; l'identifiant vient du nom à la création et ne change plus au renommage.

- **Rien à faire dans un overlay** qui lit ses réglages par `Hark.settings()` et `Hark.on("settings", …)` :
  avec `?v=`, il reçoit les réglages de la version (Principale + différences), en direct.
- Le code du plugin (`hark.settings`) ne voit que la Principale (une page peut lui envoyer le réglage de sa version) : déclare dans `sharedSettings` les réglages qu'il
  utilise, pour qu'ils restent communs (grisés dans une version).
- **Selon la scène** : si l'utilisateur active « Changer de version selon la scène d'OBS » (page Overlays ou menu
  « ⋯ » des réglages), une page **sans** `?v=` ouverte seule (source OBS) reçoit la version liée à la scène en cours,
  et la Principale dans les autres scènes. Toujours par `Hark.settings()` / `Hark.on("settings", …)` : rien à faire.
  Les pages de réglages et leurs aperçus (dans un cadre) gardent la Principale. Une page `?v=` ne change jamais.
- Événement `versions` (avant `settings`) : `{ versions: { <id>: différences }, auto: <id> | null }`.
  `GET /plugins/<id>/settings?v=auto` : réglages de la version de la scène en cours.
- Stockage : `versions.json` dans le dossier de données du plugin (pris par les sauvegardes).
- Les options d'URL du plugin restent valables et passent devant les réglages de la version.

### Onglets du panel

- Déclarés dans `panel` : chaque onglet affiche ta page dans une `<iframe>` du panel (`/panel`),
  sur l'origine du plugin.
- Utilise `/core/forms.css` pour avoir l'aspect du panel, et `HarkForms.mount` (§ 10) pour construire le
  formulaire de réglages avec enregistrement automatique.

### Convention d'aperçu (`?preview=1`)

Un onglet peut contenir des aperçus de ses overlays : `<iframe src="overlay.html?preview=1">`.
`HarkForms` leur envoie chaque modification **avant** l'enregistrement, par `postMessage` :

```js
// Dans overlay.js
const params = new URLSearchParams(location.search);
if (params.get("preview") === "1") {
  window.addEventListener("message", (e) => {
    if (e.source === window.parent && e.data && e.data.type === "settings") apply(e.data.settings);
  });
  Hark.settings().then((r) => apply(r.settings));
} else {
  Hark.on("settings", apply); // reçoit aussi les réglages au chargement
}
```

### Exemple dans l'éditeur de la Scène Hark! (`Hark.example`)

Dans l'éditeur, un overlay vide tant qu'il ne se passe rien (alerte, carte, sondage…) est difficile à placer. Il y est
ouvert avec `?exemple=1`, et `Hark.example` vaut `true` : montre alors un faux contenu, avec les vrais réglages
(`Hark.on("settings", …)`), sans son, sans fond ajouté, et sans traiter les vrais événements. Un overlay qui a déjà un
vrai contenu (titre en cours, compteur…) le garde. Jamais le cas dans OBS.

```js
if (Hark.example) show({ name: "Alice", text: "Merci !" });
else Hark.on("card", show);
```

### Page muette (`Hark.muted`)

Dans la version verticale d'une Scène Hark!, ton overlay s'affiche une deuxième fois, en plus de l'horizontale. La page est
alors ouverte avec `?muet=1`, et `Hark.muted` vaut `true`. Les sons et les vidéos (`Hark.sound`, `<audio>`, `<video>`) sont
coupés tout seuls. À toi de couper le reste : `AudioContext`, voix de synthèse, et ce qui ne doit arriver qu'une fois (prévenir
ton plugin que l'animation est finie, changer de scène…).

```js
if (!Hark.muted) Hark.api("fini", {});
```

### Styles fournis par `/core/forms.css`

Variables CSS : `--bg --panel --panel-2 --side --field --line --line-strong --text --muted --accent --accent-2 --on-accent --active --on-active --ok --err`.
Ces styles sont dans une couche CSS (`@layer hark`) : le CSS de ta page passe toujours devant, sans `!important`.
Classes principales : `.hark-page` (formulaire à gauche, aperçus à droite ; rangée en zones par `HarkForms`, § 10), `.hark-status` (+ `.ok`, `.err`),
`fieldset`/`legend`, `details.hark-group` (menu déroulant, § 10), `.row` (+ `.wide`), `.help`, `.btn` (+ `.icon`), `.buttons`, `.reset`, `.previews`,
`.preview` (avec un `h2`), `.preview-help`, `.stage` (zone d'aperçu, contient l'iframe), `.range`, `.color`,
`.media-field`. Exemple de squelette : `plugins/badges-twitch/public/panel.html`.

---

## 9. Client des pages : `/core/client.js` (objet `Hark`)

```html
<script src="/core/client.js"></script>
```

Détecte tout seul l'id du plugin d'après l'adresse (`/plugins/<id>/…`).

| Membre | Retour | Description |
|---|---|---|
| `Hark.id` | chaîne | id du plugin |
| `Hark.base` | chaîne | `"/plugins/<id>"` |
| `Hark.settings()` | `Promise<{ settings, defaults }>` | réglages actuels et valeurs par défaut du manifeste |
| `Hark.saveSettings(partiel)` | `Promise<réglages>` | enregistre (seules les clés données changent) ; overlays et code prévenus aussitôt |
| `Hark.on("settings", fn)` | | `fn(réglages)` au chargement, puis à chaque modification (page ouverte avec `?v=` : réglages de cette version) |
| `Hark.version` | chaîne ou `null` | version d'affichage de la page (`?v=`) |
| `Hark.dependencies()` | `Promise<tableau>` | plugins dont celui-ci se sert et leur état (comme `hark.dependencies.get()`) ; `Hark.on("dependencies", fn)` à chaque changement |
| `Hark.versions()` | `Promise<{ versions, follow, auto, shared, sources }>` | versions du plugin (`{ id, name, overrides, scenes }`), « selon la scène » activé, version de la scène en cours, réglages communs, sources |
| `Hark.versionAction(action)` | `Promise<{ version, versions }>` | `{ action: "create", name, from? }`, `{ action: "rename", id, name }`, `{ action: "delete", id }`, `{ action: "save", id, overrides }` |
| `Hark.on("<événement>", fn)` | | `fn(données)` pour chaque `hark.broadcast("<événement>", données)` |
| `Hark.api("route")` | `Promise<json\|texte>` | `GET /plugins/<id>/api/route` |
| `Hark.api("route", données)` | `Promise<json\|texte>` | `POST` JSON vers `/plugins/<id>/api/route` |
| `Hark.media.list()` | `Promise<string[]>` | adresses des médias du plugin (`/plugins/<id>/media/<fichier>`) |
| `Hark.media.upload(fichier)` | `Promise<{ url, name }>` | envoie un `File` (input type=file) dans `media/` |
| `Hark.fill(réglages, clé, nom)` | | couleur de texte unie ou en dégradé (champ `color` avec `gradient: true`), voir ci-dessous |
| `Hark.paint(réglages, clé, nom, opacité)` | | couleur de fond unie ou en dégradé : `--nom` (1re couleur) et `--nom-bg`, voir ci-dessous |
| `Hark.gradient({ from, to, angle, anim, speed })` | | image CSS d'un dégradé, animé ou non, pour un dégradé fait à la main (voir ci-dessous) |
| `Hark.overlay(fn)` | `Promise` | `fn(réglages)` au chargement, à chaque modification et pendant les essais dans le panel |
| `Hark.look(réglages, "400;700")` | | police Google Fonts (`fontFamily`, `googleFont`, graisses voulues) et CSS personnalisé (`customCss`, dans `<style id="custom-css">`) |
| `Hark.fromPanel(type, fn)` | | messages `{ type, … }` de la page de réglages qui affiche l'overlay en aperçu (même plugin seulement) |
| `Hark.rgba("#rrggbb", opacité)` | `string` | couleur avec une opacité en % |

Les promesses échouent avec le texte de l'erreur du serveur si le code HTTP n'est pas 2xx.
Le flux SSE se reconnecte tout seul (3 s). Toutes les pages ouvertes d'un même plugin **partagent une seule connexion**
(relais `/core/events-worker.js`) : le navigateur et OBS n'ouvrent que 6 connexions à la fois vers une même adresse,
et un plugin peut ainsi avoir autant de sources OBS que nécessaire. N'ouvre donc pas d'`EventSource` toi-même : passe
par `Hark.on`. Si le relais ne répond pas (navigateur sans `SharedWorker`…), chaque page se connecte directement.

---

## 10. Formulaires : `/core/forms.js` (objet `HarkForms`)

```html
<link rel="stylesheet" href="/core/forms.css">
<div class="hark-page">
  <div><span class="hark-status" id="status"></span><form id="form"></form></div>
  <div class="previews">
    <section class="preview"><h2>Aperçu</h2>
      <div class="stage"><iframe src="overlay.html?preview=1" style="height:200px"></iframe></div>
    </section>
  </div>
</div>
<script src="/core/client.js"></script>
<script src="/core/forms.js"></script>
<script src="panel.js"></script>
```

```js
const api = await HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  previews: () => document.querySelectorAll(".stage iframe"),
  schema: [
    { legend: "Texte", fields: [
      { key: "texte", label: "Texte", type: "text", placeholder: "Bonjour" },
      { key: "taille", label: "Taille (px)", type: "range", min: 10, max: 120 },
      { key: "visible", label: "Afficher", type: "checkbox" },
      { key: "couleur", label: "Couleur", type: "color", showIf: (s) => s.visible },
    ]},
    { legend: "Test", fields: [], footer: (api) => HarkForms.el("div", { class: "buttons" }, [
      Object.assign(HarkForms.el("button", { type: "button", class: "btn", text: "Tester" }),
        { onclick: () => Hark.api("test", {}).then(() => api.setStatus("Test envoyé", "ok")) }),
    ])},
  ],
});
```

Options de `mount` :

| Option | Rôle |
|---|---|
| `form` | élément `<form>` à remplir (obligatoire) |
| `schema` | tableau de groupes `{ legend, fields, footer?, collapsible?, open? }` (obligatoire) |
| `collapsible` | `true` : chaque groupe devient un menu déroulant (voir ci-dessous) |
| `status` | élément où afficher « ✓ Enregistré et appliqué dans OBS » / erreurs |
| `previews` | iframes d'aperçu (tableau ou fonction qui les renvoie), reçoivent `postMessage` |
| `settings`, `defaults` | valeurs de départ (sinon chargées par `Hark.settings()`) |
| `save` | fonction d'enregistrement (défaut `Hark.saveSettings`) ; utile pour n'enregistrer qu'une partie |
| `media` | objet `{ list, upload }` (défaut `Hark.media`) |
| `onChange(réglages, clé)` | appelé à chaque modification ; renvoyer `true` reconstruit le formulaire (si tu as modifié d'autres clés, par ex. un thème qui applique un préréglage) |
| `reset` | `false` pour masquer le bouton « Réinitialiser cette page » |
| `versions` | `false` pour masquer le menu « Version » (il n'apparaît que pour un plugin qui a des `sources`, et pas avec `settings` ou `save` personnalisés) |

Champs (`fields[]`) :

| `type` | Valeur | Options spécifiques |
|---|---|---|
| `text` | chaîne | `placeholder` |
| `textarea` | chaîne | `placeholder` |
| `number` | nombre | `min`, `max`, `step` |
| `range` | nombre | `min`, `max`, `step` (curseur + champ numérique) |
| `color` | `#rrggbb` | (sélecteur + champ texte) ; `gradient: true` : choix Uni / Dégradé ; `gradient: { mode, second, angle }` : idem, sous ces clés (à déclarer dans le manifeste) |
| `checkbox` | booléen | |
| `select` | chaîne | `options: [[valeur, texte], …]` |
| `font` | chaîne | liste de polices suggérées |
| `media` | chaîne (URL) | `accept` (ex. `"image/*,video/*"`) ; bouton 📁 d'envoi (autorisation `media`) et ✕ |
| `info` | — | `help` : texte d'aide seul |

Options communes : `key` (clé du réglage), `label`, `help`, `wide` (pleine largeur), `showIf: (réglages) => booléen`.
`needs: "id"` (ou un tableau d'identifiants) : réglage qui a besoin d'un autre plugin déclaré dans `dependencies`.
Sans lui, le réglage est grisé et inactif, avec « Plugin nécessaire : … ». Aussi sur un encadré (`{ box, needs, fields }`)
ou un groupe entier (`{ legend, needs, fields }`).
`helpInput: { key, min, max, step }` : un petit champ nombre pour un autre réglage, placé dans le texte d'aide à la place de `{}` (ex : `help: "… s'affiche à {} %"`).
`vars: ["user", "place"…]` (sur `text` et `textarea`) : message avec variables ; si la page charge `/core/template.js`, les erreurs
(`{si}` sans `{fin}`…) et les variables inconnues s'affichent sous le champ pendant la saisie.

Encadrés : dans `fields`, `{ box: "Titre", fields: [...] }` regroupe une catégorie de réglages dans un encadré au
fond un peu plus clair, avec un petit titre. L'encadré disparaît quand il n'a rien à montrer (conditions `showIf`,
mode Simple, recherche).

```js
{ legend: "Pseudos", fields: [
  { box: "Texte du pseudo", fields: [{ key: "nameSize", label: "Taille", type: "range", min: 10, max: 96 }] },
  { box: "Fond", fields: [{ key: "nameBg", label: "Fond derrière le pseudo", type: "checkbox" }] },
] }
```

Type `lines` : un encadré de phrases réglables, une par ligne, pour regrouper des réglages simples sans les étaler.
`lines: [{ text, inputs, toggle }]` : `text` contient `{clé}` à la place de chaque petit champ nombre, `inputs` donne
leurs bornes (`{ clé: { min, max, step } }`), `toggle` ajoute un levier en début de ligne : `"clé"` (réglage oui/non)
ou `{ key, off, on }` pour un réglage nombre dont la valeur `off` veut dire « désactivé ». Levier coupé : les champs
de la ligne sont grisés et la dernière valeur revient au rallumage.

```js
{ key: "affichage", type: "lines", lines: [
  { toggle: { key: "fade", off: 0, on: 30 }, text: "Les messages disparaissent au bout de {fade} secondes", inputs: { fade: { min: 1, max: 300 } } },
  { text: "Afficher {max} messages", inputs: { max: { min: 1, max: 50 } } },
] }
```

**Mode Simple / Avancé** : au-dessus du formulaire, l'utilisateur choisit « Simple » (l'essentiel) ou « Avancé » (tout) ;
le choix vaut pour tous les outils. `advanced: true` sur un champ (ou sur un groupe) le réserve au mode Avancé, `advanced: false`
le garde toujours visible. Sans précision, sont avancés : les champs `font`, `googleFont`, le CSS personnalisé (clé finissant
par `Css`) et les réglages fins courants (`bgColor`, `bgOpacity`, `cardOpacity`, `radius`, `textOffset`, `messageSize`,
`imageSize`, `cardWidth`, `glow`, `minBits`… : liste `FINE` de `core/forms.js`). En mode Simple, chaque groupe annonce
« + N réglages en mode Avancé ». Un groupe dont tous les champs sont avancés n'apparaît qu'en mode Avancé.
Au-delà de 8 réglages, une recherche filtre les champs par nom et par aide, dans les deux modes.

**Texte en dégradé.** Un champ `color` avec `gradient: true` s'affiche comme un aperçu cliquable (la couleur, ou le
dégradé). Il ouvre une fenêtre : « Uni » ou « Dégradé », les couleurs, et en dégradé la direction et une animation. Il enregistre `<clé>Mode` (`"solid"` ou `"gradient"`), `<clé>2` et `<clé>Angle` : inutile de les
déclarer dans le manifeste, Hark! les accepte pour toute couleur. Dans l'overlay, `Hark.fill(réglages, "textColor", "text")`
pose `--text` (1re couleur), et pendant un dégradé `--text-ink`, `--text-fill`, `--text-shadow`, `--text-drop` et la
classe `fill-text` sur `<html>`. Le CSS du texte :

```css
.titre {
  color: var(--text-ink, var(--text));
  background-image: var(--text-fill, none);
  -webkit-background-clip: text; background-clip: text;
  text-shadow: var(--text-shadow);          /* non défini : ombre héritée */
  filter: var(--text-drop, none);          /* une ombre de texte se verrait par-dessus le dégradé */
}
.fill-text .titre { width: fit-content; } /* bloc : le dégradé suit la longueur du texte */
```

**Fond en dégradé.** Pour un fond, une barre ou une pastille, `Hark.paint(réglages, "cardColor", "card", opacité)` pose
`--card` (1re couleur avec l'opacité, pour les contours et les halos) et `--card-bg` (le dégradé, ou la couleur), plus la
classe `grad-card` sur `<html>` pendant un dégradé. CSS : `background: var(--card-bg, var(--card));`.

Pour le texte, posez-le sur l'élément qui contient le texte, pas sur la page : le fond d'une carte cacherait le dégradé. Pendant un
dégradé, les emoji de la page sont placés dans un `<span class="hark-emoji">` pour garder leurs couleurs.

**Dégradé animé.** La même fenêtre propose une animation : « Défilement » (les couleurs glissent), « Reflet » (un reflet
brillant passe de temps en temps) ou « Rotation » (la direction tourne), avec la durée d'un tour (1 à 20 s). Elle est
enregistrée dans `<clé>Anim` (`"none"`, `"flow"`, `"shine"` ou `"spin"`) et `<clé>Speed` ; avec `gradient: { mode: "bgMode", … }`,
dans `bgAnim` et `bgSpeed` (le nom du mode sans « Mode »). `Hark.fill` et `Hark.paint` l'appliquent d'eux-mêmes, sans CSS à
ajouter. Pour un dégradé fait à la main : `Hark.gradient({ from, to, angle, anim: s.bgAnim, speed: s.bgSpeed })` renvoie
l'image CSS (à mettre dans `background` ou `background-image`).

Enregistrement automatique 350 ms après la dernière modification. `mount` renvoie
`{ settings, setStatus(texte, "ok"|"err"), save(), rebuild(), pushPreviews(), el }`.
`HarkForms.el(tag, attributs, enfants)` crée un élément (`text` = textContent).
`HarkForms.sourcesList([[page, nom, largeur, hauteur]])`, donné comme `footer` d'un groupe, affiche les adresses des overlays
avec un bouton « Copier ». `<code class="obs-url" data-page="overlay.html"></code>` se remplit tout seul.

### Une partie à la fois

Quand le formulaire est dans une `.hark-page`, `mount` range la page en zones : barre du haut (versions, recherche, état),
liste des parties, réglages, aperçus. Chaque groupe du formulaire est une partie ; une seule est affichée, et Hark!
retient laquelle. Il n'y a rien à faire, et `collapsible` est alors sans effet visible. Sous 1100 px de large
(moitié d'écran), l'aperçu passe au-dessus des réglages.

- Élément de ta page à présenter comme une partie : `data-section="Titre"` sur l'élément, dans la colonne du formulaire.
  Exemple : `plugins/compteurs/public/panel.html`.
- Élément de cette colonne sans `data-section` : toujours visible.
- Page construite sans `mount` : appelle `HarkForms.sections(form)` une fois la page remplie, et à nouveau si tu ajoutes
  une partie. Renvoie `null` hors d'une `.hark-page`. Exemple : `plugins/commandes/public/panel.js`.
- `HarkForms.sections(form).show("Titre")` affiche une partie.

Classes : `.hark-head` (barre du haut), `.hark-sections` (liste ; partie choisie : `button[aria-current=true]`),
`.hark-main` (réglages), `.previews` (aperçus).

### Menus déroulants

Sans `.hark-page` seulement (sinon : une partie à la fois, ci-dessus). Pour ne pas surcharger une page de réglages, les groupes peuvent se replier :

- `collapsible: true` dans `mount` : tous les groupes deviennent des menus déroulants, **fermés** par défaut.
- Dans un groupe : `open: true` pour qu'il soit ouvert au départ, `collapsible: true` / `false` pour
  décider groupe par groupe (prioritaire sur l'option de `mount`).
- Le navigateur retient quels menus l'utilisateur a ouverts ou fermés, page par page.
- Dès que la page a au moins deux menus, des boutons « Tout ouvrir » / « Tout fermer » apparaissent en haut.

```js
HarkForms.mount({
  form, status,
  collapsible: true,
  schema: [
    { legend: "Général", open: true, fields: [/* … */] },
    { legend: "Style", fields: [/* … */] },             // replié
    { legend: "Avancé", collapsible: false, fields: [] }, // toujours affiché
  ],
});
```

Page construite à la main : `HarkForms.group(titre, enfants, { open })` renvoie le même menu déroulant
(un `<details class="hark-group">`), et `HarkForms.groupTools(conteneur)` les boutons « Tout ouvrir / Tout fermer ».
Exemple : `plugins/commandes/public/panel.js`.

#### Style des menus déroulants

Le style est fourni par `/core/forms.css` : un menu a le même aspect qu'un `fieldset` du panel. Structure produite :

```html
<div class="hark-group-tools">            <!-- « Tout ouvrir / Tout fermer », dès deux menus -->
  <button type="button">Tout ouvrir</button>
  <button type="button">Tout fermer</button>
</div>
<details class="hark-group" data-group="Style" open>
  <summary>Style</summary>                <!-- titre cliquable, précédé d'une flèche -->
  <div class="hark-group-body">…champs…</div>
</details>
```

| Sélecteur | Rôle |
|---|---|
| `details.hark-group` | cadre du menu (bordure `--line`, fond `--panel`, coins arrondis) |
| `details.hark-group > summary` | titre (gras, couleur `--accent-2`), fond `--panel-2` au survol |
| `details.hark-group > summary::before` | flèche, tournée de 90° quand le menu est ouvert |
| `details.hark-group[open]` | menu ouvert (trait sous le titre) |
| `.hark-group-body` | contenu du menu (marges intérieures) |
| `.hark-group-tools` | barre « Tout ouvrir / Tout fermer », alignée à droite |
| `[data-group="Titre"]` | cible un menu précis (la valeur est son titre) |

Pour personnaliser, ajoute tes règles dans la feuille CSS de ta page, chargée **après** `/core/forms.css` :

```css
/* Menus plus compacts, titre en blanc */
details.hark-group > summary { padding: 8px 12px; color: var(--text); }
.hark-group-body { padding: 6px 12px 12px; }

/* Un menu mis en avant */
details.hark-group[data-group="Avancé"] { border-color: var(--accent); }

/* Pas de barre « Tout ouvrir / Tout fermer » */
.hark-group-tools { display: none; }
```

Garde les variables CSS du panel (`--panel`, `--line`, `--accent`…) pour rester assorti au reste de Hark!.

---

## 11. Adresses HTTP (endpoints)

Toutes sur `http://<id>.localhost:<port>`, préfixe `/plugins/<id>` :

| Méthode | Chemin | Rôle | Remarques |
|---|---|---|---|
| GET | `/plugins/<id>/<fichier>` | fichiers de `public/` | `index.html` par défaut. Pages HTML servies avec une CSP (voir plus bas) |
| GET | `/plugins/<id>/settings` | `{ settings, defaults }` | |
| POST | `/plugins/<id>/settings` | enregistre (partiel) → réglages complets | `Content-Type: application/json` obligatoire (sinon 415) |
| GET | `/plugins/<id>/dependencies` | plugins dont il se sert et leur état | `[{ id, name, icon, features, required, state, ok }]` (§ 3) |
| GET | `/plugins/<id>/events` | flux SSE | 1er message : `event: settings`. Puis tes `hark.broadcast`. Ping toutes les 25 s. CORS `*` (lisible depuis un fichier local). |
| GET/POST | `/plugins/<id>/api/<route>` | tes routes `hark.http` (aussi lisibles par tes dépendants pour une route GET `{ shared: true }`) | POST : JSON obligatoire (415), 1 Mo max. 503 si le plugin démarre, 504 s'il ne répond pas en 15 s. |
| GET | `/plugins/<id>/media` | liste des médias (tableau d'URL) | autorisation `media` (sinon 403) |
| POST | `/plugins/<id>/media` | envoi d'un fichier | corps brut `application/octet-stream`, nom dans l'en-tête `X-Filename` (encodé URI). 100 Mo max. → `{ url, name }`. Suffixe `-1`, `-2`… si le nom existe. |
| GET | `/plugins/<id>/media/<fichier>` | fichier média | servi « en bac à sable » : un SVG ne peut exécuter aucun script |

Types de médias acceptés : `.png .jpg .jpeg .gif .webp .svg .webm .mp4 .mp3 .ogg .wav .m4a`.

Outils communs (sur toutes les origines) : `GET /core/client.js`, `/core/forms.js`, `/core/forms.css` (qui charge `/core/oat.css` et `/core/icons.css`),
`/core/template.js` (objet `HarkTemplate`, § 6 « Messages avec variables et conditions »).

**Icônes** : avec `forms.css`, un bouton reçoit une icône au trait, de la couleur du texte, avec `data-icon` :
`<button class="btn" data-icon="save">Enregistrer</button>`. Un bouton sans texte garde un `title`. Les noms disponibles sont
ceux de `server/assets/core/icons.css` (icônes Lucide, voir NOTICE).

Plugin désactivé : `settings`, `dependencies`, `events` et `api/*` → **503** ; les pages → page vide (200).

**Règles des pages HTML (CSP)** : scripts de ton plugin et de `/core/` seulement (scripts en ligne permis, aucun script
venu d'un site) ; images, sons, vidéos, styles et polices de l'origine, en `data:` ou en `https:` ; `fetch` et WebSocket
vers ton origine ou en `https:` / `wss:` ; cadres (`<iframe>`) de ton origine seulement ; pas d'`<object>`, de `<base>`
ni de formulaire envoyé à un site. Seul Hark! (`localhost`) peut afficher tes pages dans un cadre.

**Lecture depuis une autre origine (CORS)** : les réponses ne sont lisibles que par les pages de Hark! elles-mêmes
(`http://localhost:<port>` et `http://<plugin>.localhost:<port>`), jamais par un site web ouvert dans le navigateur.
Seul le flux `/plugins/<id>/events` reste lisible par tous (page ouverte en « Fichier local » dans OBS) : n'y diffuse
rien de privé. Les **réglages** passent aussi par ce flux : une clé API ou un mot de passe n'a rien à y faire. Range-le
avec `hark.storage.write("….secret.json", …)` (hors sauvegardes), reçois-le par une route `hark.http.post` (réservée aux
pages du plugin) et ne le renvoie jamais aux pages (exemple : plugin `tipeee`). Un statut HTTP invalide renvoyé par une route (hors 200-599) devient 200.

**Non accessibles aux plugins** : toutes les adresses du cœur (`/`, `/panel`, `/api/plugins…`, `/api/status`,
`/auth`…). Depuis l'origine d'un plugin, elles redirigent vers `http://localhost:<port>`, et leurs actions
(POST) exigent l'origine du cœur.

---

## 12. Réseau, origines et sécurité

### Origines

| Qui | Origine |
|---|---|
| Cœur (accueil, panel) | `http://localhost:<port>` |
| Plugin `<id>` | `http://<id>.localhost:<port>` |

- `*.localhost` est résolu vers la machine locale par Chrome et par le navigateur d'OBS (CEF).
  **Windows et les outils en ligne de commande ne le résolvent pas toujours** : pour tester, appelle `127.0.0.1` avec
  l'en-tête `Host: <id>.localhost:<port>`.
- Une requête vers `/plugins/<autre-id>/…` sur ton origine est **redirigée** vers l'origine de l'autre plugin.
  Ta page ne peut donc pas lire ses réponses (politique de même origine).
- Toute requête non-GET qui porte une en-tête `Origin` différente de l'origine du plugin est refusée (**403**).
  Les requêtes sans `Origin` (OBS, outils locaux) passent.
- Seuls les noms d'hôte `localhost`, `127.0.0.1`, `[::1]` et `<id>.localhost` sont acceptés
  (protection contre le « DNS rebinding »). Le serveur n'écoute que sur la machine locale.

### Réseau sortant

- **Code serveur** (`main.js`) : **aucun réseau** par défaut, ni Internet ni le serveur local. Seuls les sites déclarés
  dans `permissions.network` répondent, en HTTPS. Pour l'API Twitch, passe **obligatoirement** par `hark.twitch.helix` :
  tu n'as pas le jeton.
- **Pages** : comme toute page web, elles peuvent charger des ressources externes (Google Fonts, CDN,
  images d'emotes… ; le plugin Chat y charge les emotes 7TV / BTTV / FFZ). Évite les dépendances externes pour ce qui doit marcher hors ligne.

### Isolation (rappel)

| Ressource | Accès du plugin |
|---|---|
| son dossier (`plugins/<id>`) | lecture |
| son dossier de données | lecture + écriture |
| autres fichiers (Hark!, autres plugins, jetons, système) | **aucun** |
| programmes externes, modules natifs, variables d'environnement | **aucun** |
| réseau (Internet, serveur local) | **aucun**, sauf les sites de `permissions.network` en HTTPS |
| mémoire | 256 Mo de tas V8 (`--max-old-space-size=256`) |
| Twitch | seulement via les autorisations déclarées et acceptées |

Bonnes pratiques :

- N'insère jamais de texte venant du chat ou de Twitch avec `innerHTML` sans l'échapper (`textContent`).
- Valide le JSON reçu dans tes routes POST.
- Limite la fréquence de `chat.send` (Twitch peut refuser ou limiter le compte).
- Garde les fichiers `storage` petits ; écris par lots plutôt qu'à chaque événement si le volume est grand.

---

## 13. Cycle de vie, plantages, mises à jour

États visibles sur l'accueil :

| État | Signification |
|---|---|
| `starting` « Démarrage… » | processus lancé, `start` en cours |
| `active` « Actif » | `start` terminé (ou plugin sans `main`) |
| `disabled` « Désactivé » | arrêté par l'utilisateur ; réglages et données gardés |
| `pending` « En attente de ton accord » | nouveau plugin, ou autorisations modifiées |
| `error` « Arrêté (erreur) » | trop de plantages |
| `invalid` « Invalide » | `plugin.json` absent ou incorrect |

- **Plantage** (exception non attrapée, sortie du processus) : relance après **2 s**. Après **3 plantages en
  1 minute**, le plugin passe en `error` jusqu'à ce que l'utilisateur le réactive.
- Les **promesses rejetées non gérées** sont journalisées mais ne tuent pas le processus.
- **Mise à jour** (.zip d'un plugin déjà installé) : l'ancien code est remplacé, le dossier de données est gardé.
  Prévois la migration de tes propres fichiers `storage` (par ex. un champ `version`).
- **Nouveaux réglages** dans une mise à jour : ils prennent automatiquement leur valeur par défaut.
- **Fermeture de Hark!** (OBS fermé) : `stop()` est appelé sur chaque plugin.
- Un plugin officiel désinstallé se réinstalle depuis l'accueil (« Fournis avec Hark!, pas installés »).

---

## 14. Limites (tableau récapitulatif)

| Élément | Limite |
|---|---|
| id | 2 à 40 car., `[a-z0-9-]`, commence par une lettre ou un chiffre |
| onglets du panel / sources | 6 / 12 |
| cartes de l'accueil | 4 (icon 8, label 40, value 60, sub 80, tag 20 car.) |
| réglage chaîne / tableau | 20 000 car. / 200 000 car. de JSON |
| message de chat | 500 car. |
| fichier output | 10 000 car., nom `^[\w.-]{1,60}\.txt$` |
| nom d'événement `broadcast` | 60 car. |
| ligne de journal | 2 000 car. |
| lignes de journal (`hark.log` et `console.*` ensemble) | 120 par minute ; au-delà, ignorées et comptées dans une seule ligne |
| corps POST d'une route `api` | 1 Mo |
| fichier média envoyé | 100 Mo |
| .zip d'un plugin | 100 Mo |
| délai RPC (helix, chat, output, settings) / réponse HTTP | 15 s / 15 s |
| mémoire du processus | 256 Mo (tas V8) |
| sites de `permissions.network` | 10, HTTPS (port 443) uniquement |
| arrêt (`stop`) | 3 s |
| relance après plantage | 2 s ; arrêt définitif après 3 plantages / minute |

---

## 15. Distribution (.zip)

- Zippe le dossier du plugin : `plugin.json` à la **racine** du .zip, ou dans **un unique** dossier principal.
- N'inclus **pas** de données personnelles (`settings.json`, fichiers `storage`, médias de l'utilisateur) :
  elles vivent dans le dossier de données, pas dans le dossier du plugin.
- Installation : accueil → onglet « 🧩 Plugins » → « Installer un plugin (.zip) ». L'utilisateur voit
  les autorisations et confirme. Une installation non confirmée est annulée après 15 minutes.
- Installation manuelle : copier le dossier dans `plugins/`, puis « Rechercher dans le dossier plugins ».
- Numérote tes versions (`version`) : l'accueil l'affiche et l'utilise pour « Mettre à jour ».

---

## 16. Débogage

1. Dépose le dossier dans `plugins/`, clique « Rechercher dans le dossier plugins », accepte les autorisations.
2. **Pages** : F5 suffit (pas de cache). Ouvre-les dans Chrome : `http://<id>.localhost:3000/plugins/<id>/…`,
   avec les outils de développement (F12).
3. **main.js / plugin.json** : désactive puis réactive le plugin sur l'accueil (ou « Rechercher dans le dossier
   plugins » si `plugin.json` a changé).
4. **Journal** : `server.log` dans le dossier de données de Hark! (`hark.log`, `console.*`, erreurs, plantages).
5. **Appels en ligne de commande** (le nom `*.localhost` n'est pas résolu hors navigateur) :
   ```
   curl -H "Host: mon-plugin.localhost:3000" http://127.0.0.1:3000/plugins/mon-plugin/api/etat
   ```
6. **Faux événements** : expose une route de test (`hark.http.post("/test", …)`) qui appelle ton propre
   gestionnaire avec un objet imitant l'événement EventSub.

---

## 17. Exemple complet minimal

Un compteur de follows de la session, affiché en overlay, avec un réglage de texte et un bouton de remise à zéro.

**`plugins/compteur-follows/plugin.json`**

```json
{
  "id": "compteur-follows",
  "name": "Compteur de follows",
  "version": "1.0.0",
  "author": "Moi",
  "icon": "📈",
  "description": "Compte les follows depuis le début du live.",
  "main": "main.js",
  "permissions": { "events": ["channel.follow", "stream.online"] },
  "panel": [{ "id": "reglages", "label": "Compteur", "page": "panel.html" }],
  "sources": [{ "label": "Compteur de follows", "icon": "📈", "page": "overlay.html", "width": 400, "height": 100 }],
  "settings": { "texte": "Follows du live", "couleur": "#bf94ff", "taille": 36 }
}
```

**`plugins/compteur-follows/main.js`**

```js
module.exports = {
  start(hark) {
    let count = hark.storage.read("compteur.json", 0);

    const publish = () => {
      hark.storage.write("compteur.json", count);
      hark.broadcast("count", { count });
      hark.home.set([{ icon: "📈", label: "Follows du live", value: String(count), highlight: count > 0 }]);
    };

    hark.on("twitch:channel.follow", (e) => {
      count++;
      hark.log("Nouveau follow :", e.user_name);
      publish();
    });
    hark.on("twitch:stream.online", () => { count = 0; publish(); });

    hark.http.get("/count", () => ({ json: { count } }));
    hark.http.post("/reset", () => { count = 0; publish(); return { json: { count } }; });

    publish();
  },
};
```

**`plugins/compteur-follows/public/overlay.html`**

```html
<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><title>Compteur</title>
<style>
  body { margin: 0; font: 700 var(--size, 36px) "Segoe UI", sans-serif; color: var(--color, #bf94ff); }
</style></head>
<body><span id="label"></span> : <span id="count">0</span>
<script src="/core/client.js"></script>
<script>
  const apply = (s) => {
    document.getElementById("label").textContent = s.texte;
    document.body.style.setProperty("--color", s.couleur);
    document.body.style.setProperty("--size", s.taille + "px");
  };
  const show = (d) => { document.getElementById("count").textContent = d.count; };
  if (new URLSearchParams(location.search).get("preview") === "1") {
    addEventListener("message", (e) => { if (e.source === parent && e.data?.type === "settings") apply(e.data.settings); });
    Hark.settings().then((r) => apply(r.settings));
  } else {
    Hark.on("settings", apply);
  }
  Hark.on("count", show);
  Hark.api("count").then(show);
</script>
</body></html>
```

**`plugins/compteur-follows/public/panel.html`**

```html
<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><title>Compteur — réglages</title>
<link rel="stylesheet" href="/core/forms.css"></head>
<body>
<div class="hark-page">
  <div><span class="hark-status" id="status"></span><form id="form"></form></div>
  <div class="previews"><section class="preview"><h2>Aperçu</h2>
    <div class="stage"><iframe src="overlay.html?preview=1" style="height:100px"></iframe></div></section></div>
</div>
<script src="/core/client.js"></script>
<script src="/core/forms.js"></script>
<script>
  HarkForms.mount({
    form: document.getElementById("form"),
    status: document.getElementById("status"),
    previews: () => document.querySelectorAll(".stage iframe"),
    schema: [{
      legend: "Affichage",
      fields: [
        { key: "texte", label: "Texte", type: "text" },
        { key: "couleur", label: "Couleur", type: "color" },
        { key: "taille", label: "Taille (px)", type: "range", min: 12, max: 120 },
      ],
      footer: (api) => {
        const b = HarkForms.el("button", { type: "button", class: "btn", text: "Remettre à zéro" });
        b.onclick = () => Hark.api("reset", {}).then(() => api.setStatus("Compteur remis à zéro", "ok"));
        return HarkForms.el("div", { class: "buttons" }, [b]);
      },
    }],
  });
</script>
</body></html>
```

---

## 18. Aide-mémoire pour une IA

Règles à respecter pour générer un plugin Hark! valide du premier coup :

1. Dossier `plugins/<id>/` avec `plugin.json` ; `id` = nom du dossier, `[a-z0-9-]`, 2 à 40 caractères.
2. Déclarer **toutes** les autorisations utilisées (`events`, `helix` au format `"GET /route"` sans `?`,
   `chat: ["send"]`, `output: ["x.txt"]`, `media: true`, `network: ["api.exemple.com"]`). Ne jamais utiliser `/eventsub`.
3. Déclarer **tous** les réglages avec leur valeur par défaut **du bon type** dans `settings` ;
   les clés non déclarées sont supprimées.
4. `main.js` exporte `{ start(hark), stop() }`. Pas de jeton, pas de `child_process`, écriture seulement
   dans `hark.dataDir` (ou via `hark.storage`). Pour Twitch : `hark.twitch.helix`, jamais `fetch` direct.
   Aucun réseau sans `permissions.network` (HTTPS seulement) ; aucun module distant ni paquet `npm:`.
5. Événements : `hark.on("twitch:<type>", (event) => …)` avec l'objet EventSub brut ; `connected` n'est pas
   rejoué au démarrage (lire `hark.twitch.broadcaster`).
6. Pages dans `public/`, adresses **relatives**, scripts `/core/client.js` (+ `/core/forms.js` et
   `/core/forms.css` pour un onglet de réglages). Overlays à fond transparent.
7. Réglages en direct : `Hark.on("settings", apply)` dans les overlays ; aperçus `?preview=1` via `postMessage`.
8. Données serveur → pages : `hark.broadcast("evt", data)` ⇄ `Hark.on("evt", fn)`.
   Pages → serveur : `Hark.api("route", data)` ⇄ `hark.http.post("/route", ({ json }) => ({ json: … }))`.
9. Échapper tout texte venant de Twitch dans les pages (`textContent`).
10. Tout est en français dans l'interface de Hark! : libellés, messages d'état, README.
