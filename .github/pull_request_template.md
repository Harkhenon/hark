<!--
Merci pour ta contribution ! Avant d'envoyer, jette un œil à CONTRIBUTING.md.
Une pull request = un sujet. Les commentaires comme celui-ci ne s'afficheront pas.
-->

## Ce que ça change

<!-- En quelques phrases : quoi, et pourquoi. -->

Issue liée : <!-- ex. « Corrige #12 » ou « Voir #12 » (« Corrige » ferme l'issue automatiquement). -->

## Type de changement

- [ ] Correction de bug
- [ ] Nouvelle fonctionnalité ou amélioration
- [ ] Plugin ou thème
- [ ] Documentation seulement
- [ ] Autre :

## Comment je l'ai testé

<!-- Système, étapes suivies, événements de test utilisés (« Tester les overlays »)… -->

## Captures d'écran

<!-- Pour tout ce qui se voit : accueil, panel, overlays. Supprime cette section sinon. -->

## Vérifications

- [ ] Le serveur démarre sans erreur et la console du navigateur n'affiche pas d'erreur.
- [ ] Aucune nouvelle dépendance (npm, CDN, module distant).
- [ ] Les données venues de Twitch, du chat, d'un plugin ou d'un thème sont insérées avec `textContent` ou échappées.
- [ ] Aucun jeton, mot de passe ni chemin personnel dans le code ou les captures.
- [ ] Les événements de test (`_test: true`) n'écrivent pas dans le chat et ne modifient rien sur Twitch.
- [ ] Si ça touche à l'isolation des plugins ou des thèmes : le plugin et le thème `malveillant` restent bloqués.
- [ ] Nouveau fichier du cœur ajouté à `APP_FILES` dans `tools/build.js` (sinon : sans objet).
- [ ] Documentation et `CHANGELOG.md` mis à jour si l'utilisateur voit une différence.

En envoyant cette pull request, j'accepte les conditions de la section « Licence des contributions » de `CONTRIBUTING.md`.
