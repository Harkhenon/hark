# 📊 Sondages

Sondages du chat, sondages de Twitch et prédictions, avec les résultats en direct à l'écran. Réglages et lancement : panel,
onglet **Sondages**.

## Lancer

Section **Nouveau sondage**, trois genres :

- **Sondage du chat** (pour toutes les chaînes) : vote avec `!vote 2`, ou `!vote` suivi du texte du choix. Un vote par viewer,
  qu'il peut changer. 2 à 6 choix. Le vote d'un abonné peut compter plus (réglage « Le vote d'un abonné compte pour »).
- **Sondage Twitch** : un vrai sondage de Twitch, où les viewers cliquent dans le chat. 2 à 5 choix de 25 caractères au plus,
  question de 60, de 15 secondes à 30 minutes ; votes en plus contre des points de chaîne, au choix.
- **Prédiction Twitch** : les viewers misent leurs points de chaîne. Verrouille les mises, puis choisis le gagnant (définitif)
  ou annule (points rendus), depuis le panel ou l'accueil. 2 à 10 choix.

Twitch réserve ses sondages et ses prédictions aux chaînes **affiliées ou partenaires**. Reconnecte ton compte Twitch une
fois sur l'accueil : ils demandent une autorisation de plus. Ceux que tu lances directement sur Twitch s'affichent aussi.

« Garder pour plus tard » range le sondage dans **Sondages préparés**, lancés en un clic ; les 4 premiers cochés « Accueil »
ont leur bouton sur l'accueil de Hark!. L'accueil permet aussi d'arrêter, d'ajouter une minute (sondage du chat) et de
relancer le dernier.

Les modos peuvent lancer un sondage du chat : `!sondage Question ? | Choix 1 | Choix 2 | 60` (le nombre final = durée en
secondes, facultatif) et l'arrêter : `!sondage stop`. Annonce et résultat dans le chat : désactivables, et jamais pour les
sondages de Twitch, que Twitch annonce déjà.

Section **Résultats** : les 100 derniers. Ceux du live peuvent apparaître dans le générique du plugin **Fin de live**.

## À l'écran

Source OBS : `http://sondages.localhost:3000/plugins/sondages/poll.html` (700 × 500), invisible sans sondage ; les résultats
restent affichés quelques secondes à la fin. Une prédiction et un sondage en même temps s'affichent l'un sous l'autre.

Disposition en liste ou en cartes, animation d'arrivée et des barres, temps restant en barre, mise en avant du gagnant
(halo, grossit, confettis).

CSS personnalisé : `.poll` (`.prediction`, `.won`), `.q`, `.meta`, `.opts`, `.opt`, `.opt.win`, `.bar`, `.row`, `.label`,
`.pct`, `.time`.
