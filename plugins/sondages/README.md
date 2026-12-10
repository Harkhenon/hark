# 📊 Sondages

Sondages votés dans le chat, un à la fois. Réglages et lancement : panel, onglet **Sondages**.

- Vote : `!vote 2`, ou `!vote` suivi du texte du choix. Un vote par viewer, qu'il peut changer.
- Les modos peuvent lancer depuis le chat : `!sondage Question ? | Choix 1 | Choix 2 | 60` (le nombre final = durée en
  secondes, facultatif) et l'arrêter : `!sondage stop`.
- Annonce et résultat dans le chat (désactivables). 2 à 6 choix.

Source OBS : `http://sondages.localhost:3000/plugins/sondages/poll.html` (700 × 500), invisible sans sondage ; les résultats
restent affichés quelques secondes à la fin. CSS personnalisé : `.poll`, `.q`, `.meta`, `.opt`, `.opt.win`, `.bar`, `.row`, `.pct`.

Ce sont des votes du chat, pas les sondages officiels de Twitch (qui demandent d'être affilié et une autorisation de plus).
