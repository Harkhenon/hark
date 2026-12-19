# 🛡️ Sécurité du chat

Modère le chat, te prévient, et le ferme à la fin du live. Réglages : panel, onglet **Sécurité du chat**.

## Pour commencer

1. Reconnecte ton compte Twitch depuis l'accueil de Hark! : effacer, exclure et avertir demandent de nouvelles autorisations.
2. Le plugin démarre en **mode essai** : les filtres notent dans le journal ce qu'ils auraient fait, sans toucher au chat.
3. Après un live ou deux, règle ce qui se trompe, puis **Activer la modération**.

## Fin du live

Au choix : followers (depuis N minutes), abonnés, ou emotes seulement. Un délai évite de fermer pour une petite coupure. Au live
suivant, les modes d'avant sont remis ; un mode que tu as changé à la main entre-temps est gardé. Si Hark! était fermé à ce moment-là,
il se rattrape en s'ouvrant.

## Filtres

| Filtre | Au départ |
|---|---|
| Mes mots interdits | effacer |
| Propos haineux, menaces (listes fournies) | exclure 10 minutes |
| Insultes (liste fournie) | me prévenir |
| Arnaques (liste fournie), liens hors des sites permis | effacer |
| Mes infos privées, coordonnées (téléphone, e-mail, adresse IP) | effacer, texte masqué |
| Trop de messages, message répété, texte déformé | effacer |
| Majuscules, trop d'emotes | ne rien faire |
| Compte de moins de 7 jours, à son premier message | me prévenir |

Chaque filtre peut : ne rien faire, te prévenir, effacer, avertir (avertissement officiel de Twitch), exclure ou bannir. Trois messages
retirés en 30 minutes entraînent une exclusion. Le streamer, les modérateurs et les « personnes de confiance » ne sont jamais filtrés ;
les VIP sont dispensés du spam et des liens.

Les mots sont reconnus malgré les accents, les majuscules, les chiffres à la place des lettres et les lettres répétées ou séparées. Un
filtre se trompe parfois : le journal permet de pardonner, et « Mots et phrases permis » d'éviter que ça recommence.

## Forteresse

Verrouille le chat quelques minutes (followers depuis 10 minutes, mode lent, messages uniques) : bouton de l'accueil ou du panel,
`!forteresse` et `!paix` pour les modérateurs, ou toute seule pendant une attaque (vague de follows, ou de comptes tout neufs).

## Être prévenu

Carte sur l'accueil, journal dans le panel, et page d'alertes avec un son à mettre dans un **dock** d'OBS (Docks → Docks de navigateur
personnalisés). Ne mets pas cette page dans une scène : elle montre les messages retirés.

## Bon à savoir

- Twitch montre le message un court instant avant que Hark! ne l'efface. Garde aussi AutoMod, qui retient les messages avant leur affichage.
- Hark! doit être ouvert pour modérer.
- Les modes du chat de la protection du plugin Raids sont les mêmes : si les deux agissent en même temps, le dernier réglage l'emporte.

## Vie privée

Mots interdits, infos privées et journal restent sur ton ordinateur, dans les données du plugin. Les infos privées sont dans un fichier à part,
hors des sauvegardes, et ne s'affichent plus une fois ajoutées.
