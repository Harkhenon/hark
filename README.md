# Hark!

[![Téléchargements](https://img.shields.io/github/downloads/Harkhenon/hark/total?label=t%C3%A9l%C3%A9chargements&color=9147ff)](https://github.com/Harkhenon/hark/releases)
[![Fabrication et tests](https://github.com/Harkhenon/hark/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/Harkhenon/hark/actions/workflows/release.yml)
[![Soutenir sur Tipeee](https://img.shields.io/badge/Tipeee-soutenir%20Hark!-e5345c?logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==)](https://fr.tipeee.com/harkhenon/)

Outils de stream Twitch pour OBS, qui tournent sur ton ordinateur : chat personnalisable, alertes animées
(follow, sub, bits, raid, points de chaîne…), dernier follower / abonné, commandes du chat et messages automatiques.
Tout se règle depuis un panel dans ton navigateur. La **scène Hark!** réunit plusieurs overlays dans une seule
source d'OBS, placés à la souris.

Chaque outil est un **plugin** : désactive ceux dont tu ne te sers pas pour économiser des ressources, ou ajoutes-en d'autres.

Hark! ne demande aucune installation : le moteur [Deno](https://deno.com) est fourni dans l'archive.

## Installation

1. Télécharge l'archive de ton système dans les **Releases** :
   - Windows : `Hark-…-win-x64.zip`
   - macOS (Apple Silicon M1/M2/M3…) : `Hark-…-darwin-arm64.tar.gz`. Mac Intel : `Hark-…-darwin-x64.tar.gz`
   - Linux : `Hark-…-linux-x64.tar.gz`
2. Extrais-la où tu veux (ex : `Documents/Hark`). Garde le dossier en entier.
3. Dans OBS : **Outils → Scripts → +**, puis choisis `Hark/server/hark.lua`.
4. Le panel s'ouvre dans ton navigateur : clique sur **Connecter Twitch** et valide le code affiché.
5. Ajoute les sources **Navigateur** indiquées sur la page d'accueil (`http://localhost:3000`).
6. Facultatif : pour voir ton live, ton débit et les images perdues sur le tableau de bord, active le serveur WebSocket
   d'OBS (**Outils → Paramètres du serveur WebSocket**) et colle son mot de passe dans la page **Paramètres → Connexions → OBS** de
   l'accueil. Les étapes y sont détaillées.

Hark! démarre et s'arrête désormais avec OBS.

### macOS : premier lancement
macOS bloque les fichiers téléchargés. Une seule fois, dans le Terminal :

```sh
xattr -dr com.apple.quarantine ~/Documents/Hark
```

(adapte le chemin à l'endroit où tu as extrait Hark).

### Linux : OBS installé en Flatpak
Le bac à sable Flatpak peut empêcher le script de lancer le serveur. Dans ce cas, lance `lancer-hark.sh`
avant OBS (ou ajoute-le aux applications au démarrage).

### Sans OBS
`Lancer Hark.bat` (Windows), `Lancer Hark.command` (macOS) ou `lancer-hark.sh` (Linux) démarrent le serveur seul.

## Où sont mes données ?

Réglages des plugins, connexion Twitch, médias des alertes et commandes sont rangés hors du dossier de Hark!,
pour survivre aux mises à jour :

| Système | Dossier |
|---|---|
| Windows | `%APPDATA%\Hark` |
| macOS | `~/Library/Application Support/Hark` |
| Linux | `~/.config/hark` |

Mettre à jour Hark! = remplacer le dossier par celui de la nouvelle archive.

## Sécurité

- Le serveur n'écoute que sur ton ordinateur (`localhost`) : il est invisible depuis le réseau.
- Les requêtes venant d'un autre nom que `localhost` sont refusées.
- La connexion Twitch se fait par code, sans clé secrète embarquée.
- Chaque plugin tourne isolé : il ne peut ni modifier Hark!, ni lire ta connexion Twitch, ni toucher aux autres plugins,
  et n'a droit qu'à ce que tu as accepté à son installation (détails dans `plugins/README.md`). Il n'a pas accès à Internet,
  sauf aux sites qu'il déclare et que tu acceptes.
- Un thème ne change que l'aspect : son HTML est nettoyé, son script de style tourne isolé, sans réseau ni accès à tes
  données (détails dans `DOC-THEMES.md`).

## Organisation des fichiers

```
Hark/
├── server/                  le serveur (le cœur)
│   ├── server.js
│   ├── hark.lua             script à ajouter dans OBS
│   ├── core/                gestion des plugins et des thèmes, isolation, migration des anciennes données
│   ├── assets/
│   │   ├── shell/           menu latéral et coquille commune à l'accueil et au panel
│   │   ├── panel/           panel de réglages
│   │   ├── home/            accueil : tableau de bord, section Apparence
│   │   ├── theme/           script de style des thèmes (iframe isolée)
│   │   └── core/            outils communs des pages de plugins (client.js, forms.js, forms.css)
│   ├── plugins-officiels/   copies des plugins fournis, pour les réinstaller (archives uniquement)
│   └── themes-officiels/    copies des thèmes fournis, pour les réinstaller (archives uniquement)
├── plugins/                 les plugins installés, un dossier chacun
│   ├── chat/
│   ├── alertes/
│   ├── commandes/
│   ├── badges-twitch/
│   ├── chillhop/
│   └── …                    objectifs, points-de-chaine, raids, compteurs, fin-de-live, sondages, file-attente, tipeee,
│                            infos-stream, jeux, securite, annonce-discord, macros
│                            (dans les archives : seulement dans server/plugins-officiels, à installer depuis l'accueil)
├── themes/                  les thèmes installés, un dossier chacun (neon/, regie/, affiches/, metro/, cabinet/, marquise/)
├── output/                  fichiers texte des plugins pour les sources « Texte » d'OBS (follower.txt…)
├── runtime/                 Deno fourni, et son cache (archives uniquement)
└── tools/                   fabrication des archives, plugins et thèmes d'essai (développement)
```

## Documentation

- `server/README.md` : installation, données, accueil, panel, API du cœur.
- `plugins/README.md` : gérer les plugins et **créer le tien**.
- `DOC-PLUGINS.md` : référence complète de l'API des plugins (pour développeur ou IA).
- `themes/README.md` : gérer les thèmes ; `DOC-THEMES.md` : **créer un thème** (CSS, gabarits HTML, script de style).
- `plugins/<plugin>/README.md` : chat (thèmes, paramètres d'URL), alertes, commandes et messages auto, dernier follow / sub.

## Licence

**Hark! est gratuit et le restera.** Créé par Harkhenon, sous licence
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr), avec une autorisation
supplémentaire pour les streamers.

| | |
|---|---|
| ✅ Utiliser Hark!, **même pour des lives monétisés** (subs, bits, dons, pubs, sponsors) | Autorisé |
| ✅ Le modifier, partager ta version | Autorisé, en gardant le nom Hark!, l'auteur, cette licence et le fichier `NOTICE`, et en signalant tes modifications |
| ❌ Le vendre, tel quel ou modifié, ou en faire un outil ou un service payant | Interdit |

Textes complets : `LICENSE` (licence officielle) et `NOTICE` (autorisation pour les lives monétisés).

## Contribuer

Les idées, signalements de bugs et propositions de code sont les bienvenus.
Avant de te lancer, lis [`CONTRIBUTING.md`](CONTRIBUTING.md) : environnement de développement, règles du code,
tests à faire et signalement des failles de sécurité.
En proposant une contribution, tu acceptes qu'elle soit intégrée à Hark! et que Harkhenon puisse
la distribuer sous la licence actuelle ou sous toute autre licence de son choix.

## Développement

```sh
npm start                     # lance le serveur avec le Deno installé
HARK_DENO=/chemin/vers/deno node tools/build.js --local   # archive de test (sans téléchargement)
node tools/build.js           # toutes les archives (télécharge et vérifie les Deno officiels)
```

Publier une version : mettre à jour `version` dans `package.json` et `CHANGELOG.md`, puis pousser un tag `vX.Y.Z`.
GitHub Actions fabrique les archives, les teste sur Windows et Linux (démarrage, isolation des plugins face au
plugin malveillant de test, mise à jour en un clic avec redémarrage et retour arrière), les **signe** et crée la Release.
Le test sur macOS se lance à la main, sans rien publier : *Actions > Build & release > Run workflow*, ou
`gh workflow run release.yml --ref <branche ou tag>`.

Signature des versions (une seule fois) : `node tools/keygen.js <fichier hors du projet>` crée la paire de clés et ajoute
la clé publique à `server/core/update-key.js` ; la clé privée va dans le secret GitHub `HARK_SIGNING_KEY`
(`gh secret set HARK_SIGNING_KEY < <fichier>`) et dans un endroit sûr hors ligne. Perdue, plus aucune mise à jour en un
clic ne pourra être vérifiée : il faudrait repasser par une mise à jour manuelle avec une nouvelle clé.
Changer de clé : ajouter la nouvelle dans `update-key.js` et la publier dans une version signée avec l'ancienne.

Tests de la mise à jour : `node tools/test-updater.js` (signature, refus, plugins gardés, retour arrière) et
`node tools/test-update-e2e.js dist/Hark-….zip` (vraie archive et vrai lanceur ; `--lanceur-simule` si les `.bat` ne
peuvent pas être lancés sur ta machine).
