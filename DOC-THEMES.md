# Hark! — Créer un thème

Un thème change l'aspect de Hark! : l'accueil, le panel et les onglets des plugins. Il ne touche **jamais** aux overlays
affichés dans OBS (chat, alertes…), qui gardent leurs propres réglages d'apparence.

Un thème, c'est un dossier avec :

- du **CSS** (le gros du travail) ;
- des **gabarits HTML** facultatifs, placés dans des emplacements prévus ;
- un **script de style** facultatif, qui ne peut que changer des variables CSS et des classes ;
- un fichier `theme.json` qui décrit le tout, avec l'auteur et la licence.

Un thème ne contient jamais de code exécuté par le serveur, et n'a accès ni à ton compte Twitch, ni aux réglages des
plugins, ni au réseau (voir [Sécurité](#8-sécurité-ce-quun-thème-ne-peut-pas-faire)).

Exemple complet : le thème officiel **Néon** (`themes/neon/`). Exemple de ce qui est refusé : `tools/test-themes/malveillant/`.

## Sommaire

1. [Installer, activer, mode clair / sombre](#1-installer-activer-mode-clair--sombre)
2. [Structure d'un thème](#2-structure-dun-thème)
3. [theme.json](#3-themejson)
4. [CSS](#4-css)
5. [Mode clair / sombre](#5-mode-clair--sombre)
6. [Gabarits HTML (emplacements)](#6-gabarits-html-emplacements)
7. [Script de style (`HarkTheme`)](#7-script-de-style-harktheme)
8. [Sécurité : ce qu'un thème ne peut pas faire](#8-sécurité-ce-quun-thème-ne-peut-pas-faire)
9. [Distribution (.zip) et licence](#9-distribution-zip-et-licence)
10. [Débogage](#10-débogage)

---

## 1. Installer, activer, mode clair / sombre

Tout se fait sur l'accueil (`http://localhost:3000`), **Paramètres → Apparence** :

- **Apparence** : 🖥️ Automatique, ☀️ Clair ou 🌙 Sombre. En automatique, Hark! suit le réglage clair / sombre de
  l'ordinateur ; si le navigateur ne le donne pas (cas de certains docks OBS), il se base sur l'heure : clair de 7 h à 19 h,
  sombre le reste du temps. Le changement s'applique tout de suite à toutes les pages ouvertes.
- **📦 Installer un thème (.zip)** : Hark! affiche ce que contient le thème (styles, gabarits, script) avant d'installer.
- **Rechercher dans le dossier themes** : pour un dossier déposé à la main dans `themes/`.
- **Activer** / **Désinstaller** sur chaque carte. « Hark! (par défaut) » revient à l'aspect d'origine.
  Un thème fourni avec Hark! se réinstalle en un clic après une désinstallation.

Activer ou désactiver un thème recharge les pages ouvertes (accueil, panel). Changer de mode, non.

## 2. Structure d'un thème

```
themes/
  mon-theme/              ← le nom du dossier = l'identifiant du thème
    theme.json            ← obligatoire
    theme.css             ← styles communs (facultatif)
    home.css              ← styles de l'accueil (facultatif)
    panel.css             ← styles du panel (facultatif)
    plugins.css           ← styles des onglets des plugins (facultatif)
    templates/
      hero.html           ← gabarits HTML (facultatifs)
    theme.js              ← script de style (facultatif)
    preview.svg           ← aperçu affiché sur la carte (facultatif)
    images/, fonts/…      ← images et polices utilisées par le CSS
    LICENSE               ← texte de la licence (recommandé)
```

Les noms de fichiers sont libres (lettres, chiffres, `_`, `-`, `.` et `/`) : c'est `theme.json` qui dit lequel sert à quoi.

**Fichiers acceptés** : `.json .css .js .html .md .txt`, images `.png .jpg .jpeg .gif .webp .svg .ico`,
polices `.woff .woff2 .ttf .otf`, et `LICENSE` / `LICENCE` (avec ou sans `.txt` / `.md`). Un zip contenant autre chose est refusé.

## 3. theme.json

```json
{
  "id": "mon-theme",
  "name": "Mon thème",
  "version": "1.0.0",
  "author": "Ton pseudo",
  "license": "CC BY 4.0",
  "licenseUrl": "https://creativecommons.org/licenses/by/4.0/deed.fr",
  "description": "Une phrase qui donne envie.",
  "icon": "🌊",
  "preview": "preview.svg",
  "modes": ["dark", "light"],
  "styles": {
    "all": ["theme.css"],
    "home": ["home.css"],
    "panel": ["panel.css"],
    "plugins": ["plugins.css"]
  },
  "templates": {
    "home.hero": "templates/hero.html"
  },
  "script": "theme.js"
}
```

| Champ | Obligatoire | Description |
|---|---|---|
| `id` | oui | minuscules, chiffres et tirets, 2 à 40 caractères. **Doit être le nom du dossier.** |
| `name` | oui | nom affiché (40 caractères max). |
| `version` | non | texte libre, `0.0.0` par défaut. Sert à proposer une mise à jour lors d'une nouvelle installation. |
| `author` | non | créateur, affiché sur la carte et en pied de page. |
| `license` | non | nom de la licence (`CC BY 4.0`, `MIT`, `Tous droits réservés`…). |
| `licenseUrl` | non | lien vers la licence, en `http(s)://` uniquement (sinon ignoré). |
| `description` | non | 300 caractères max. |
| `icon` | non | un émoji, `🎨` par défaut. |
| `preview` | non | image d'aperçu (`.png .jpg .gif .webp .svg`), format paysage conseillé (environ 16/9). |
| `modes` | non | `["dark", "light"]` par défaut. Un thème qui ne gère qu'un mode met `["dark"]` ou `["light"]` : Hark! s'y tient, quel que soit le réglage. |
| `menu` | non | `"top"` par défaut : menu horizontal en haut, qui se détache quand on descend. `"side"` : menu à gauche, comme dans Métro. |
| `styles` | non | fichiers CSS par cible : `all` (partout), `home`, `panel`, `plugins`. 20 fichiers max par cible. |
| `templates` | non | gabarits HTML par emplacement (voir §6). |
| `script` | non | un fichier `.js` : le script de style (voir §7). |

Tous les fichiers cités doivent exister dans le dossier, sinon le thème est marqué invalide (avec la raison) dans l'onglet
Réglages. Si le thème actif devient invalide ou disparaît, Hark! revient au thème par défaut.

## 4. CSS

### Où s'applique chaque fichier

| Cible | Pages |
|---|---|
| `all` | accueil, panel et onglets des plugins (chargé avant le fichier propre à la page) |
| `home` | l'accueil (`/`) |
| `panel` | le panel (`/panel`) : menu, cadre autour des plugins |
| `plugins` | les onglets de réglages des plugins (toute page de plugin qui utilise `/core/forms.css`) |

Les overlays d'OBS ne reçoivent jamais le CSS du thème.

### Ton CSS gagne toujours

Tous les styles de Hark! sont rangés dans une couche CSS (`@layer hark`). Les styles d'un thème sont hors couche : à
spécificité égale ou même inférieure, **ils l'emportent toujours**. Pas besoin de `!important` ni de sélecteurs à rallonge.

### Le plus simple : les variables

Le plus gros de l'aspect passe par des variables CSS. Redéfinis-les dans `:root` (mode sombre) et
`:root[data-mode="light"]` (mode clair).

**Accueil et panel** (coquille commune) : `--bg --sidebar-bg --card --card2 --line --line-strong --text --muted --accent
--accent2 --ok --ko --glow1 --glow2 --logo-from --on-accent --warn-bg --warn-line --warn-text --warn-strong --faint --faint2
--tag-bg --tag-text --state-ok --state-warn --state-ko --msg-ko --backdrop --highlight-line --highlight-bg --accent-shadow
--accent-shadow-hover --font --mono --sidebar-w --radius`

Depuis la 0.7.6 : `--field` (fond des champs), `--active` / `--on-active` (fond et texte de la ligne choisie dans un menu),
`--live` (rouge « en live »), `--side` (colonne des aperçus d'un outil). Sans réglage de ta part, ils se calculent à partir de `--bg`, `--card`
et `--accent`.

**Menu du haut** : `--menu-row` (hauteur de la ligne du titre), `--menu-bar` (hauteur du menu), `--menu-face` (fond de la façade),
`--sidebar-bg` (fond du menu), `--menu-list` (fond de la liste « Raccourcis »), `--menu-radius` (coins), `--menu-shrink` (de combien
le menu se resserre en se détachant). `--menu-float` est à lire seulement : il va de 0 (attaché) à 1 (détaché) avec le défilement.
La façade elle-même est `.app::before`. Mets les règles propres à ce menu dans `@media (min-width: 701px)` : en dessous, Hark! range
tout sur plusieurs lignes.

**Graphiques du tableau de bord** : `--c1` à `--c7` (couleurs des séries, `--c1` = Hark!) et `--track` (fond des anneaux).

**Panel et onglets des plugins** : `--panel --panel-2 --accent-2 --err` (sur l'accueil et le panel, ce sont des alias de
`--card --card2 --accent2 --ko`), plus les variables communes ci-dessus.

Les variables communes (`--bg`, `--line`, `--text`, `--muted`, `--accent`…) se règlent une seule fois dans le fichier `all`.

### Aller plus loin

Tout le reste se style normalement. Quelques repères (inspecte les pages avec F12 pour le détail) :

- **Coquille (accueil et panel)** : `.app` (grille), `.sidebar` (menu), `.side-brand` (logo), `.side-nav`,
  `.side-label` (titres de groupes), `.nav-item` / `.nav-item.active` (liens du menu ; `.tab` dans le panel), `.nav-ico`,
  `.side-more` (bouton « Raccourcis » ; ouvert : `[aria-expanded="true"]`), `#side-plugin-tabs` (liste des outils épinglés),
  `.side-foot` (« Paramètres » et « À propos », au bout du menu), `#hero-version` (version, barre du haut ; + `.ok`, `.new`), `.content`, `.topbar` (titre de la page, `#page-title`, `.top-state` (Twitch, OBS, live ; + `.ok`, `.off`, `.on-air`), `.tipeee-btn`, `.clock`), `.btn`,
  `.btn.primary`, `.chip`, `.toast`.
- **Accueil** : `.home-pane` (une par section), `.home-grid` (grille de 12 colonnes des conteneurs, disposés par l'utilisateur ; chaque conteneur est un `details.home-box[data-box]` avec sa largeur en `--w` et sa hauteur en `--h`, son titre est la liste `.slot-pick`), `.home-layout-bar` (bouton « Disposer l'accueil »), `.hero` (masqué par défaut depuis la 0.7.8, celui d'un thème aussi : l'utilisateur l'affiche depuis Paramètres › Apparence), `.logo`, `.hello`, `.tagline`, `.actions` ; tableau de bord :
  `#dashboard-cards` (avant la 0.4.1 : `#dashboard`), `.kpis` / `.kpi` (chiffres clés), `.charts`, `.panel-card` (cartes), `.chart-card`,
  `.donut` (graphique rond : `.track`, `.seg`, `.donut-value`), `.legend`, `.spark` (courbe), `.hype` (Hype-mètre,
  `.hype.legendary` au niveau maximum), cartes OBS : `.obs-live` (`.on-air` pendant le live, `.on-air-time`,
  `.obs-facts`, `.obs-help` si OBS n'est pas connecté), `.obs-rate` (`.rate-now`, `.congestion`) ; `.info` (une ligne d'« Infos des outils » : `.info-icon`, `.info-label`, `.info-value`, `.info-sub`, `.info-bar` ; avant la 0.7.6 : `.grid` et `.card`), `.url` (sources OBS), `.setup` (mise en route, en une ligne), `details.home-box` (cartes dépliables de l'accueil : `[data-box="live|plugins-info|tech"]`), `.figures` / `.figure` (chiffres du live), `.latest` (derniers événements), `.tech-sum` (résumé dans le titre des détails techniques), `.conn-card` (page Connexions), `.tool` (cartes encadrées de « Mes outils » : `.tool-icon`, `.tool-text`, `.tool-head`, `.tool-desc`, `.tool-obs`, `.tool-actions`, `.tool-more`, `.switch`, `.tool-pin`), `.hs-plan`, `.hs-edit` et `.hs-overlays` (éditeur de la scène Hark! : aperçu, panneau de gauche et panneau de droite, tous deux `.hs-side`), `.plugin`
  (section Plugins), `.settings-block`, `footer`.
- **Panel** : `.brand`, `.tab.plugin` (onglets des plugins), `#plugin-view` (cadre des onglets des
  plugins).
- **Onglets des plugins** : les classes de `/core/forms.css` (`.card`, `.row`, `.field`, `.hint`, `details.hark-group`…),
  décrites dans `DOC-PLUGINS.md` (« Styles fournis par /core/forms.css » et « Style des menus déroulants »).
- **Emplacements remplis par le thème** : `.theme-slot[data-slot="home.hero"]`, etc. ; le fond décoratif est dans
  `.theme-background` (fixe, derrière tout, ne capte pas la souris).

### Images et polices

Les fichiers CSS d'une page sont réunis en une seule feuille servie depuis `/theme/` : les chemins d'images et de polices
sont donc **relatifs à la racine du thème**, même si le CSS est rangé dans un sous-dossier :
`url("images/fond.webp")`, `url("fonts/ma-police.woff2")`.

Les polices Google Fonts sont autorisées sur l'accueil et le panel : mets l'`@import url("https://fonts.googleapis.com/css2?family=…")`
tout en haut du **premier** fichier de la cible `all` (un `@import` placé plus bas est ignoré par le navigateur). Pour les
onglets des plugins, préfère une police posée dans le dossier du thème.
Aucune autre adresse externe n'est chargée : une image sur Internet sera bloquée par le navigateur.
Les images en `data:` sont acceptées.

## 5. Mode clair / sombre

`<html>` porte toujours `data-mode="dark"` ou `data-mode="light"` (le mode réellement affiché), et `data-mode-setting`
(`auto`, `dark` ou `light`, ce que l'utilisateur a choisi).

```css
:root { --bg: #07060d; --accent: #ff3fb4; }
:root[data-mode="light"] { --bg: #fbf7ff; --accent: #c2187a; }
```

Les onglets des plugins suivent le même mode que le panel. Si ton thème ne gère qu'un mode, déclare-le dans `modes` :
Hark! n'affichera que celui-là.

## 6. Gabarits HTML (emplacements)

Un gabarit remplace le HTML d'un **emplacement** prévu par Hark!. Il contient des blocs `{{…}}` que Hark! remplit avec
son propre contenu (déjà sûr). Chaque bloc ne peut être placé qu'une fois.

| Emplacement | Où | Blocs disponibles | Toujours présent |
|---|---|---|---|
| `background` | fond décoratif de l'accueil et du panel | — | — |
| `home.hero` | bandeau en haut du tableau de bord (masqué tant que l'utilisateur ne l'affiche pas, depuis la 0.7.8) | `{{logo}}` `{{greeting}}` `{{tagline}}` `{{chips}}` `{{actions}}` (vide depuis la 0.6.0 : la version et le bouton Twitch sont dans la barre du haut, `.top-actions`) | `{{actions}}` |
| `home.before-tabs` | tableau de bord, juste sous le bandeau | — | — |
| `home.footer` | pied de page de l'accueil | `{{credits}}` `{{theme}}` `{{port}}` | `{{credits}}` |
| `panel.brand` | logo du menu du panel | `{{brand}}` | — |
| `panel.footer` | pied de page du panel (plus affiché depuis la 0.7.6 : les crédits sont sur l'accueil) | `{{credits}}` `{{theme}}` | `{{credits}}` |

« Toujours présent » : si le gabarit oublie ce bloc, Hark! l'ajoute à la fin. La version installée, le bouton
« Mettre à jour », « Connecter Twitch » et les crédits de Hark! ne peuvent donc pas disparaître. `{{theme}}` affiche « thème X par Y (licence) ».

Exemple (`templates/hero.html`) :

```html
<header class="mon-hero">
  <img class="mon-logo" src="images/logo.svg" alt="">
  <div>
    {{logo}}
    {{tagline}}
  </div>
  {{actions}}
</header>
```

### Ce qui est gardé

Le HTML est **entièrement réécrit** à partir d'une liste fermée ; tout le reste disparaît sans erreur.

- **Balises** : `a abbr article aside b blockquote br code div em figcaption figure footer h1…h6 header hr i img li mark
  nav ol p pre s section small span strong sub sup u ul`, et du SVG décoratif : `svg g path circle ellipse line polyline
  polygon rect defs linearGradient radialGradient stop text tspan`.
- **Attributs** : `class title role style lang dir hidden id` partout ; `href` sur `a` ; `src alt width height loading
  decoding` sur `img` ; les attributs de dessin courants sur le SVG (`d fill stroke viewBox transform…`).
- **`id`** : préfixés par `theme-` (`id="halo"` devient `id="theme-halo"`) pour ne jamais imiter un élément de Hark!.
  Les références SVG `url(#halo)` et `href="#halo"` sont réécrites de la même façon. Dans ton CSS, cible donc `#theme-halo`
  (ou mieux, une classe).
- **Liens** : `https://…` (ouverts dans un nouvel onglet) ou ancres `#…`. Le reste est retiré.
- **Images** : chemin relatif dans le dossier du thème (`images/logo.png`, servi depuis `/theme/`) ou image en
  `data:image/…;base64`. Pas d'adresse externe, pas de `..`.
- **`style="…"`** : accepté sauf s'il contient `url(`, `image(`, `image-set(`, `cross-fade(`, `element(`, `paint(`, `@import`,
  `expression`, `\`, `position: fixed` / `absolute` ou un `z-index` de 100 ou plus (pour la mise en page, utilise le CSS du thème).

### Ce qui est retiré

`<script>`, `<style>`, `<iframe>`, `<form>` et champs, `<object>`, `<embed>`, `<link>`, `<meta>`, `<base>`, `<template>`,
`<foreignObject>`… (avec leur contenu), tous les attributs `on…` (`onclick`, `onerror`…), les liens `javascript:` (même
encodés), les commentaires.

## 7. Script de style (`HarkTheme`)

Le script sert à ajouter un **petit peu** de vie : une teinte qui change avec l'heure, un style différent selon l'onglet
ouvert ou la taille de la fenêtre… Il ne peut **que** modifier des variables CSS et des classes `theme-…` sur `<html>`.

Il tourne dans une iframe isolée et invisible : il ne voit pas la page de Hark!, n'a pas accès au réseau, et ne reçoit que le
contexte ci-dessous. Il tourne sur l'accueil et le panel (pas dans les onglets des plugins, qui héritent des variables par le
CSS `all` / `plugins`).

```js
// theme.js
HarkTheme.onContext((ctx) => {
  // ctx = { page, section, mode, modeSetting, hour, minute, width, height, reducedMotion }
  const hue = Math.round((ctx.hour / 24) * 360);
  HarkTheme.setVar("--theme-hue", String(hue));
  HarkTheme.toggleClass("theme-nuit", ctx.hour >= 22 || ctx.hour < 6);
  HarkTheme.toggleClass("theme-calme", ctx.reducedMotion);
});
```

```css
/* theme.css */
:root { --theme-hue: 330; --accent: hsl(var(--theme-hue) 100% 62%); }
html.theme-nuit body { filter: saturate(.8); }
```

| API | Rôle |
|---|---|
| `HarkTheme.onContext(fn)` | appelle `fn(ctx)` à chaque nouveau contexte (au chargement, chaque minute, au changement d'onglet, de mode ou de taille). |
| `HarkTheme.context` | dernier contexte reçu, ou `null`. |
| `HarkTheme.setVar(nom, valeur)` | règle une variable CSS sur `<html>`. |
| `HarkTheme.setVars({ nom: valeur, … })` | plusieurs variables d'un coup (50 max). |
| `HarkTheme.toggleClass(nom, actif = true)` | ajoute ou retire une classe sur `<html>`. |

**Contexte** :

| Champ | Valeurs |
|---|---|
| `page` | `"home"` ou `"panel"` |
| `section` | section ouverte : `dashboard`, `sources`, `scene`, `plugins`, `about`, ou un onglet de « Paramètres » : `connexions`, `obs`, `bot`, `backup`, `settings`, `server` (accueil) ; `plugin:<id>:<onglet>` (panel) |
| `mode` | `"dark"` ou `"light"` (mode affiché) |
| `modeSetting` | `"auto"`, `"dark"` ou `"light"` |
| `hour`, `minute` | heure locale |
| `width`, `height` | taille de la fenêtre |
| `reducedMotion` | `true` si l'utilisateur a demandé moins d'animations : respecte-le |

**Règles** (une demande qui ne les respecte pas est ignorée, sans erreur) :

- nom de variable : `--` suivi de lettres, chiffres et tirets (50 caractères max) ;
- valeur : 300 caractères max, sans `url(`, `image-set`, `@import`, `expression(`, `javascript:`, `\`, `;`, `{`, `}`, `<`, `>` ;
- classe : `theme-` suivi de minuscules, chiffres et tirets ;
- 120 demandes par seconde au plus : n'anime pas image par image avec le script, utilise des transitions ou animations CSS.

## 8. Sécurité : ce qu'un thème ne peut pas faire

| Tentative | Résultat |
|---|---|
| exécuter du JavaScript dans la page (gabarit, attribut `on…`, lien `javascript:`) | retiré au nettoyage, et bloqué par la politique de sécurité (CSP) des pages |
| lire la page, les cookies, le stockage depuis le script de style | impossible : iframe isolée d'origine opaque |
| contacter Hark! ou Internet (`fetch`, WebSocket, images…) depuis le script | bloqué : le script n'a aucun accès réseau |
| charger une image, une police ou un CSS externe | bloqué par la CSP (seules Google Fonts sont permises) |
| lancer une connexion Twitch par une image ou un CSS (`url(/auth)`) | refusé par le serveur |
| imiter un élément de Hark! (`id="plugins"`…) | les `id` sont préfixés `theme-` |
| masquer les boutons d'action ou les crédits par le gabarit | ils sont rajoutés d'office |
| ouvrir une fenêtre, naviguer la page | bloqué par l'isolation de l'iframe |
| inonder la page de demandes | au-delà de 120 par seconde, ignorées |
| toucher aux overlays d'OBS | les overlays ne chargent jamais le thème |
| poser un fichier exécutable ou exotique | refusé à l'installation (liste fermée d'extensions) |

Un thème reste du CSS : il peut tout à fait **cacher** des éléments (`display: none`) ou rendre la page illisible. Si un
thème casse l'affichage, la page Paramètres → Apparence permet toujours de revenir à « Hark! (par défaut) » ; en dernier recours,
supprime son dossier dans `themes/` et relance Hark!.

Le thème de test `tools/test-themes/malveillant/` essaie tout ce qui précède : voir `tools/test-themes/README.md`.

## 9. Distribution (.zip) et licence

Zippe le dossier du thème : `theme.json` peut être à la racine du zip ou dans un unique dossier (`mon-theme/theme.json`).
Taille max : 100 Mo. Installer un thème déjà présent propose une mise à jour (ancienne → nouvelle version).

**Licence** : renseigne `author`, `license` et `licenseUrl`, et joins un fichier `LICENSE`. Ils sont affichés sur la carte du
thème, dans la fenêtre d'installation et dans le pied de page quand le thème est actif. Les thèmes officiels de Hark! sont sous
CC BY-NC-SA 4.0.

N'utilise que des images et des polices que tu as le droit de redistribuer, et cite-les dans ton `LICENSE`.

## 10. Débogage

- **Thème marqué invalide** : la raison s'affiche sur sa carte (fichier introuvable, `id` différent du nom du dossier…).
- **Après une modification** de fichier : clique sur « Rechercher dans le dossier themes » puis recharge la page. Les CSS
  sont relus à chaque chargement.
- **Le CSS ne s'applique pas** : vérifie la cible (`home`, `panel`, `plugins`) et regarde dans F12 → Réseau la feuille
  `/theme/@home.css` (ou `@panel.css`, `@plugins.css`) : c'est la concaténation de tes fichiers.
- **Un élément du gabarit a disparu** : il n'est pas dans la liste du §6 (balise, attribut, lien ou image refusés).
- **Le script ne fait rien** : sa console est celle de l'iframe `@sandbox.html` (F12 → sélecteur de contexte de la console).
  Vérifie les règles de nommage du §7. Certains navigateurs intégrés bloquent les iframes isolées : le thème s'affiche alors
  sans son script, le reste fonctionne.
