# Contribuer à Hark!

Merci de vouloir aider ! Idées, signalements de bugs, traductions, plugins, thèmes ou code : tout est bienvenu.
Hark! est un projet tenu sur son temps libre par une seule personne : les réponses peuvent prendre quelques jours.

## Avant de commencer

- **Une question, une idée, un bug ?** Ouvre une [issue](https://github.com/Harkhenon/hark/issues). Pour un bug,
  indique ton système (Windows, macOS, Linux), ta version de Hark! (en bas du menu de gauche, « HARK! v… ») et d'OBS, ce que tu
  as fait, ce que tu attendais et ce qui s'est passé. Le plus simple : page **À propos** de Hark! > « Signaler un problème » >
  « Préparer le rapport » (versions, système, outils actifs, plantages et journal, avec jetons, clés et mots de passe
  masqués), à relire puis coller dans l'issue. Sinon, joins les lignes utiles de `server.log` (dans ton dossier de
  données, voir le `README.md`), **après avoir retiré tout ce qui est personnel**.
- **Un changement important** (nouvelle fonctionnalité du cœur, nouvelle autorisation pour les plugins, nouvelle
  dépendance…) : ouvre d'abord une issue pour en discuter, avant d'écrire le code.
- **Un nouvel outil pour les lives** : la plupart du temps, il a sa place dans un **plugin** plutôt que dans le cœur.
  Tout ce qu'il faut savoir est dans `plugins/README.md` et `DOC-PLUGINS.md`. Pour un thème : `DOC-THEMES.md`.

## Faille de sécurité

**Ne l'expose pas dans une issue publique.** Hark! a accès au compte Twitch du streamer et peut piloter OBS :
une faille doit être corrigée avant d'être connue. Utilise « Report a vulnerability » dans l'onglet
[Security](https://github.com/Harkhenon/hark/security) du dépôt, ou écris à Harkhenon en privé
(https://twitch.tv/harkhenon).

Sont considérés comme des failles, par exemple : un plugin ou un thème qui sort de son isolement (fichiers, jetons
Twitch, autres plugins, réseau non déclaré), un site web qui peut lire ou modifier Hark!, une sauvegarde qui contient
un secret.

## Préparer son environnement

Il faut [Deno](https://deno.com) 2.9 ou plus récent, et Node.js 22 ou plus récent pour fabriquer les archives.
Aucun `npm install` : Hark! n'a **aucune dépendance**.

```sh
git clone https://github.com/Harkhenon/hark.git
cd hark
```

Lance le serveur avec un **dossier de données de test**, pour ne jamais toucher à ta vraie installation ni mélanger
tes données au dépôt, et sur un autre port que celui de ton Hark! habituel :

```sh
# macOS / Linux
HARK_DATA=/tmp/hark-dev PORT=3100 deno run --no-prompt --no-remote -A server/server.js
```

```powershell
# Windows (PowerShell)
$env:HARK_DATA = "$env:TEMP\hark-dev"; $env:PORT = "3100"; deno run --no-prompt --no-remote -A server/server.js
```

Puis ouvre http://localhost:3100. Les plugins se rechargent avec « Rechercher dans le dossier des outils » (page Mes outils de l'accueil, Options avancées) ;
une modification du cœur demande de relancer le serveur.

Sans compte Twitch connecté, le bouton **Tester** en haut des réglages d'un plugin (panel) lui envoie de faux événements
(follow, sub, raid, message du chat…) : c'est le moyen le plus rapide d'essayer un changement.

## Règles du code

- **Pas de dépendance** (npm, CDN, module distant). Les plugins sont lancés avec `--no-remote --cached-only` :
  une dépendance ne marcherait de toute façon pas pour eux.
- **JavaScript simple** : CommonJS (`require`) côté serveur, scripts classiques côté pages, sans étape de compilation.
  Le serveur doit tourner sous Deno 2.9+. Les tests le font tourner sous Node.js 22+ : le cœur doit y rester
  compatible (les plugins n'y sont lancés que pour les tests, voir `HARK_TEST_NODE_PLUGINS` dans `tools/test-lib.js`).
- **Français** pour les commentaires, les messages affichés et la documentation, en tutoyant l'utilisateur.
  Les textes s'adressent à des streamers, pas à des développeurs : simples, sans jargon.
- **Sécurité d'abord** :
  - toute donnée venue de Twitch, du chat, d'un plugin ou d'un thème est insérée avec `textContent`, ou échappée
    avant `innerHTML` ;
  - les actions du cœur (`POST`) vérifient l'origine `http://localhost:<port>` ;
  - un plugin n'obtient un nouveau pouvoir que par une **autorisation déclarée** dans `plugin.json`, affichée à
    l'utilisateur et validée par le cœur (`server/core/plugin-rpc.js`) ;
  - jamais de jeton, de mot de passe ni de chemin personnel dans le code, les journaux d'exemple ou les sauvegardes.
- **Événements de test** (`_test: true`) : un plugin ne doit jamais écrire dans le chat ni modifier quoi que ce soit
  sur Twitch pour eux (voir `DOC-PLUGINS.md`, § 7).
- **Fins de ligne LF** (`.gitattributes` s'en charge), indentation de 2 espaces, guillemets doubles, points-virgules.
- **Pas de code recopié** : regarde d'abord `server/core/files.js` et `packages.js` (serveur), `server/assets/shell/dom.js`
  (accueil et panel), `/core/client.js` et `/core/forms.js` (plugins), `tools/test-lib.js` (tests).
- Garde le style du fichier que tu modifies, et des commentaires qui expliquent **pourquoi** plutôt que quoi.

## Tester avant de proposer

1. Le serveur démarre sans erreur et `node --check` passe sur les fichiers modifiés.
2. Ton changement marche dans le navigateur (accueil, panel, overlays concernés), sans erreur dans la console.
3. Si tu touches à l'isolation des plugins ou des thèmes, essaie les plugins et thèmes de test de `tools/` :
   le plugin `malveillant` doit voir **toutes** ses attaques bloquées (rapport :
   `http://malveillant.localhost:3100/plugins/malveillant/api/rapport`), le thème `malveillant` ne doit rien
   pouvoir exécuter. Le détail est dans `tools/test-plugins/README.md` et `tools/test-themes/README.md`.
4. Pour un nouveau fichier du cœur : ajoute-le à `APP_FILES` dans `tools/build.js`, sinon il manquera dans les archives.
   Une archive de test se fabrique avec `HARK_DENO=/chemin/vers/deno node tools/build.js --local`.
5. Si tu touches à la mise à jour (`server/core/updater.js`, `rollback.js`, lanceurs, `hark.lua`) : lance
   `node tools/test-updater.js` et `node tools/test-update-e2e.js` sur une archive de test (voir le `README.md`).

À chaque pull request, GitHub fabrique les archives et vérifie qu'elles démarrent sur Windows, macOS et Linux, et que
le plugin malveillant reste bloqué. Si ce test échoue, la pull request doit être corrigée avant d'être intégrée.

## Proposer une modification

1. Fais un fork du dépôt et crée une branche depuis `main` (`correction-alertes-son`, `plugin-meteo`…).
2. Une pull request = un sujet. Des commits clairs, en français de préférence.
3. Décris ce que tu as changé, pourquoi, et comment tu l'as testé. Une capture d'écran aide beaucoup pour
   tout ce qui se voit.
4. Si ton changement modifie ce que voit l'utilisateur, mets à jour la documentation concernée et ajoute une
   ligne dans `CHANGELOG.md`.

## Licence des contributions

Hark! est sous licence [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr), avec une
autorisation supplémentaire pour les lives monétisés (fichier `NOTICE`).

En proposant une contribution, tu confirmes que tu en as le droit (c'est ton travail, ou il est sous une licence
compatible que tu indiques), et tu acceptes qu'elle soit intégrée à Hark! et que Harkhenon puisse la distribuer sous
la licence actuelle ou sous toute autre licence de son choix.

Les plugins et thèmes que tu publies **à part** (dans ton propre dépôt) restent à toi, sous la licence de ton choix.
