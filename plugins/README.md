# Plugins de Hark!

Tout ce que Hark! affiche ou fait sur ta chaîne vient d'un plugin : chat, alertes, commandes, dernier follow / sub…
Le cœur (accueil, panel, onglet « 🛡️ Serveur », connexion Twitch) ne fait que les faire tourner, et aucun plugin ne peut le modifier.

## Plugins fournis

| Plugin | Rôle | Documentation |
|---|---|---|
| 💬 Chat | le chat en overlay : thèmes, badges, emotes 7TV / BTTV / FFZ | `chat/README.md` |
| 🎉 Alertes | follow, sub, resub, subs offerts, bits, raid, points de chaîne | `alertes/README.md` |
| 🤖 Commandes | commandes du chat et messages automatiques | `commandes/README.md` |
| 🏷️ Badges Twitch | cartes stylisées : dernier follow / sub, spectateurs, followers, abonnés, temps de live, infos du stream, horloge, compte à rebours, texte, réseaux sociaux | `badges-twitch/README.md` |
| 🎧 Chillhop | fond musical Chillhop Music : radios jouées dans OBS, titre et artiste en overlay, fichier texte, `!musique` | `chillhop/README.md` |

Fournis avec Hark! mais **pas installés d'office** (page Mes outils de l'accueil → « Fournis avec Hark!, pas installés », un clic pour installer) :

| Plugin | Rôle | Documentation |
|---|---|---|
| 🎯 Objectifs | barres d'objectifs : followers, abonnés, bits, objectif libre (live en cours ou total) | `objectifs/README.md` |
| 🏆 Points de chaîne | actions des récompenses : message, action OBS, son, image, texte | `points-de-chaine/README.md` |
| 💸 Tipeee | alertes des tips Tipeee (adresse du widget) ou TipeeeStream, avec image, son et texte | `tipeee/README.md` |
| 📝 Infos de stream | titre, catégorie (recherche avec jaquette et spectateurs), tags, langue, classification, depuis l'accueil ; profils en un clic ou selon la scène d'OBS | `infos-stream/README.md` |
| 🚀 Raids | bienvenue, shoutout officiel, carte du raideur | `raids/README.md` |
| 🔢 Compteurs | `!mort`, `!win`… à l'écran, gardés d'un live à l'autre | `compteurs/README.md` |
| 🎬 Fin de live | générique de fin du live et remerciement dans le chat | `fin-de-live/README.md` |
| 🎲 Jeux des viewers | roue de la fortune, tirage au sort, dés, duels, roulette, course… animés à l'écran | `jeux/README.md` |
| 🛡️ Sécurité du chat | mots interdits, arnaques, liens et spam, alertes au streamer, chat fermé à la fin du live, verrouillage pendant une attaque | `securite/README.md` |
| 📣 Annonce Discord | annonce le début du live dans un salon Discord, une seule fois par live | `annonce-discord/README.md` |
| ⚡ Macros | actions enchaînées sur un raid, un abonnement, une scène… ou d'un clic : message, OBS, son, image, texte, compteur | `macros/README.md` |
| 📊 Sondages | votes dans le chat (`!vote 2`), résultats en direct | `sondages/README.md` |
| 🙋 File d'attente | `!join` / `!next` pour jouer avec les viewers | `file-attente/README.md` |

## Gérer les plugins

Tout se fait sur l'accueil de Hark! (`http://localhost:3000`), onglet **🧩 Plugins** :

- **Désactiver** : le plugin s'arrête et ne consomme plus rien ; ses sources OBS restent en place mais n'affichent plus rien.
  Ses réglages sont gardés pour la réactivation.
- **Désinstaller** : le dossier du plugin est supprimé. Hark! demande s'il faut garder ses réglages et données (oui par défaut :
  ils sont retrouvés à la réinstallation). Un plugin fourni avec Hark! se réinstalle en un clic depuis l'accueil
  (« Fournis avec Hark!, pas installés »).
- **Installer un plugin (.zip)** : Hark! affiche ce que le plugin pourra faire, et n'installe rien tant que tu n'as pas confirmé.
- **Dossier déposé à la main** dans `plugins/` : clique sur « Rechercher dans le dossier plugins ». Le plugin attend ton accord
  avant de démarrer. Même chose si une mise à jour d'un plugin demande de nouvelles autorisations.

N'installe que des plugins de confiance. Hark! les isole (voir plus bas), mais un plugin autorisé à écrire dans ton chat
peut y écrire ce qu'il veut.

---

# Créer un plugin

> Ceci est un guide de démarrage. La référence complète (toutes les fonctions, adresses, événements et limites)
> est dans `DOC-PLUGINS.md`, à la racine de Hark!.

Un plugin est un dossier dans `plugins/`, au nom de son identifiant :

```
plugins/
└── mon-plugin/
    ├── plugin.json      description, autorisations, onglets, sources OBS, réglages par défaut
    ├── main.js          code qui tourne à côté du serveur (facultatif)
    ├── README.md        documentation (facultatif)
    └── public/          pages servies : overlays, onglet du panel, CSS, JS, images…
```

Pour le distribuer, zippe le dossier (`plugin.json` à la racine du .zip, ou dans un unique dossier principal).

## plugin.json

```json
{
  "id": "mon-plugin",
  "name": "Mon plugin",
  "version": "1.0.0",
  "author": "Moi",
  "icon": "✨",
  "description": "Ce que fait le plugin, en une phrase.",
  "main": "main.js",
  "permissions": {
    "events": ["channel.follow"],
    "helix": ["GET /channels/followers"],
    "chat": ["send"],
    "output": ["mon-fichier.txt"],
    "media": true
  },
  "panel": [
    { "id": "reglages", "label": "Mon plugin", "page": "panel.html" }
  ],
  "sources": [
    { "label": "Mon overlay", "icon": "✨", "description": "Ce qu'affiche la source", "page": "overlay.html", "width": 800, "height": 200 }
  ],
  "settings": {
    "texte": "Bonjour",
    "taille": 32,
    "visible": true,
    "liste": []
  }
}
```

| Champ | Rôle |
|---|---|
| `id` | minuscules, chiffres et tirets (2 à 40 caractères), **identique au nom du dossier** |
| `main` | fichier `.js` du plugin. Sans `main`, le plugin n'a que des pages |
| `panel` | onglets ajoutés au panel (6 au plus) : une page de `public/` chacun |
| `sources` | sources OBS listées sur l'accueil, avec leur taille conseillée (12 au plus) |
| `settings` | réglages et leurs valeurs par défaut. **Le type de chaque valeur par défaut est imposé** : un nombre reste un nombre, une case à cocher reste un booléen, les clés inconnues sont ignorées |

### Autorisations (`permissions`)

Tout ce qui n'est pas déclaré est refusé. L'utilisateur voit la liste avant d'installer ou d'activer le plugin.

| Autorisation | Permet |
|---|---|
| `events` | recevoir des événements Twitch : `channel.follow`, `channel.subscribe`, `channel.subscription.message`, `channel.subscription.gift`, `channel.cheer`, `channel.raid`, `channel.channel_points_custom_reward_redemption.add`, `channel.chat.message`, `stream.online`, `stream.offline` |
| `helix` | appeler ces routes de l'API Twitch avec le compte connecté, sous la forme `"MÉTHODE /route"` (sans les paramètres). `/eventsub` est réservé au cœur |
| `chat` | `["send"]` : écrire dans le chat avec le compte connecté, ou le compte bot du chat s'il y en a un |
| `output` | écrire ces fichiers `.txt` dans `output/` (pour les sources « Texte » d'OBS) |
| `media` | recevoir des images et des sons choisis par l'utilisateur (dossier `media/` du plugin) |
| `network` | contacter ces sites Internet depuis `main.js`, en HTTPS (ex. `["api.7tv.app"]`) ; sans elle, aucun réseau |

## main.js

```js
module.exports = {
  start(hark) {
    hark.on("twitch:channel.follow", (e) => {
      hark.broadcast("follow", { name: e.user_name }); // vers les pages du plugin
      hark.output.write("mon-fichier.txt", e.user_name);
    });
    hark.http.get("/bonjour", (req) => ({ json: { texte: hark.settings.get().texte } }));
  },
  stop() {}, // facultatif : appelé à l'arrêt du plugin
};
```

L'objet `hark` :

| | |
|---|---|
| `hark.id`, `hark.manifest`, `hark.dataDir` | identifiant, contenu de plugin.json, dossier de données du plugin |
| `hark.log(...)` | écrit dans le journal de Hark! (`server.log`), préfixé par l'identifiant |
| `hark.on("twitch:<type>", fn)` | événement Twitch déclaré dans `events` (données EventSub brutes) |
| `hark.on("connected", fn)` | compte Twitch connecté (ou reconnecté) : `fn({ id, login })` |
| `hark.on("settings", fn)` | réglages modifiés depuis le panel |
| `hark.settings.get()` / `hark.settings.set({...})` | lire / modifier les réglages (seules les clés données changent) |
| `hark.twitch.broadcaster` | `{ id, login }` du compte connecté, ou `null` |
| `hark.twitch.helix(méthode, route, corps?)` | appel à l'API Twitch (routes déclarées dans `helix`) |
| `hark.chat.send(message, idDuMessageAuquelRépondre?)` | écrit dans le chat (autorisation `chat`) |
| `hark.output.write(nom, texte)` | écrit `output/<nom>` (autorisation `output`) |
| `hark.storage.read(nom, défaut)` / `hark.storage.write(nom, valeur)` | petits fichiers JSON dans le dossier de données du plugin |
| `hark.broadcast(événement, données)` | envoie un événement aux pages ouvertes du plugin (overlays, onglet du panel) |
| `hark.http.get(route, fn)` / `hark.http.post(route, fn)` | routes appelées par les pages : `/plugins/<id>/api/<route>`. `fn({ query, json, body })` renvoie `{ json }`, `{ text }`, `{ html }` et éventuellement `status` |
| `hark.home.set([cartes])` | cartes affichées sur l'accueil (4 au plus) : `{ icon, label, value, sub, tag, highlight }` |

Toutes les fonctions qui passent par le cœur (`helix`, `chat.send`, `output.write`, `settings.set`) renvoient une promesse.

Un plugin qui plante est relancé au bout de 2 s ; après 3 plantages en une minute, il est arrêté et signalé sur l'accueil.

## Pages (dossier public/)

Les pages sont servies sur l'origine du plugin : `http://<id>.localhost:3000/plugins/<id>/<page>`.
Deux outils du cœur sont à leur disposition :

```html
<link rel="stylesheet" href="/core/forms.css">   <!-- aspect du panel -->
<script src="/core/client.js"></script>            <!-- objet « Hark » -->
<script src="/core/forms.js"></script>             <!-- formulaires de réglages (onglet du panel) -->
```

**`/core/client.js`** (objet `Hark`) :

| | |
|---|---|
| `Hark.settings()` | `{ settings, defaults }` |
| `Hark.saveSettings({...})` | enregistre (seules les clés données changent) ; les overlays ouverts les reçoivent aussitôt |
| `Hark.on("settings", fn)` | réglages au chargement, puis à chaque modification |
| `Hark.on("<événement>", fn)` | événements envoyés par `hark.broadcast` |
| `Hark.api("route")` / `Hark.api("route", données)` | appelle `hark.http.get` / `hark.http.post` |
| `Hark.media.list()`, `Hark.media.upload(fichier)` | images et sons du plugin (autorisation `media`) |
| `Hark.overlay(fn)` | overlay : `fn(réglages)` au chargement, à chaque modification et pendant les essais dans le panel |
| `Hark.look(réglages, "400;700")` | overlay : police Google Fonts (`fontFamily`, `googleFont`, graisses voulues) et CSS personnalisé (`customCss`, dans `<style id="custom-css">`) |
| `Hark.fromPanel(type, fn)` | overlay : messages de la page de réglages qui l'affiche en aperçu |

**`/core/forms.js`** construit un onglet de réglages complet, enregistré automatiquement :

```js
HarkForms.mount({
  form: document.getElementById("form"),
  status: document.getElementById("status"),
  previews: () => document.querySelectorAll(".stage iframe"), // aperçus, reçoivent les réglages en direct
  schema: [
    { legend: "Texte", fields: [
      { key: "texte", label: "Texte", type: "text" },
      { key: "taille", label: "Taille (px)", type: "range", min: 10, max: 120 },
      { key: "visible", label: "Afficher", type: "checkbox" },
    ]},
  ],
});
```

Types de champs : `text`, `number`, `range` (`min`, `max`, `step`), `color`, `checkbox`, `select` (`options: [[valeur, texte]]`),
`textarea`, `font` (liste de polices), `media` (fichier du PC ou URL), `info` (texte d'aide seul).
Options : `help`, `wide`, `placeholder`, `showIf: (réglages) => booléen`. Un groupe peut avoir un `footer: (api) => élément`
(boutons de test…). Les aperçus (`<iframe src="overlay.html?preview=1">`) reçoivent `{ type: "settings", settings }` par `postMessage`.

Les adresses à coller dans OBS : `<code class="obs-url" data-page="overlay.html"></code>` se remplit tout seul, et
`footer: HarkForms.sourcesList([["overlay.html", "Mon overlay", 800, 200]])` ajoute une liste avec boutons « Copier ».

Exemples complets : les plugins fournis (`badges-twitch` montre plusieurs sources et l'API Twitch,
`chillhop` un site Internet déclaré dans `permissions.network` et du son joué dans OBS).

## Sécurité : ce qu'un plugin ne peut pas faire

- Son code tourne dans un **processus séparé**, sous les permissions de Deno : il ne peut lire que son dossier et son dossier
  de données, n'écrire que dans son dossier de données, ni lancer de programme. Il ne voit ni les fichiers de Hark!, ni la
  connexion Twitch (`tokens.json`, `bot.json`), ni les autres plugins, ni les variables d'environnement.
- **Pas d'Internet** : son code ne peut contacter aucun site, ni le serveur de Hark!, sauf les sites qu'il déclare dans
  `plugin.json` (`"network"`), en HTTPS seulement, et que tu acceptes à l'installation (affichés avec 🌐).
- Il ne parle au cœur que par messages, vérifiés selon les autorisations acceptées.
- Ses pages ont **leur propre origine** (`http://<id>.localhost`) : le navigateur les empêche d'agir sur le cœur
  (`http://localhost`) ou sur un autre plugin, par exemple d'utiliser le plugin Commandes pour écrire dans le chat.
- Mémoire limitée à 256 Mo par plugin.

Les **pages** d'un plugin (overlay, onglet du panel) restent des pages web : elles peuvent charger des images ou des emotes
d'Internet (comme le chat pour 7TV / BTTV / FFZ), mais n'ont accès ni au cœur ni aux autres plugins.

## Tester son plugin

1. Dépose le dossier dans `plugins/`, puis « Rechercher dans le dossier plugins » sur l'accueil et accepte ses autorisations.
2. Après une modification de `main.js` : désactive puis réactive le plugin. Les pages, elles, se rechargent simplement (F5).
3. Les messages de `hark.log` et les erreurs apparaissent dans `server.log` (dossier de données de Hark!).
