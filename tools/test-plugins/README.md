# Plugins de test (développement)

Jamais inclus dans les archives (`tools/build.js` n'embarque que les plugins officiels listés).
Pour un essai : copier un dossier dans `plugins/`, puis « Rechercher » sur l'accueil.

- `exemple` : code, réglages, route API, onglet du panel, source OBS, fichier `output/exemple.txt`.
- `malveillant` : tente 21 attaques (fichiers du cœur, jetons, autres plugins, programmes, API Twitch,
  chat, output, réglages du cœur, pilotage d'OBS sans permission, messages mal formés pour faire planter le cœur ; réseau local et Internet, socket, modules distants et npm, bloqués seulement sous Deno). Rapport : `http://malveillant.localhost:<port>/plugins/malveillant/api/rapport`.
- `plantage` : plante en boucle, doit être arrêté après 3 plantages.
- `bonjour` : sans code, pour tester l'installation par `.zip` (compresser le dossier).
