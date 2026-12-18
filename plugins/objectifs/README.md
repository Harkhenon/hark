# 🎯 Objectifs

Barres de progression pour ton live, avec paliers : followers, abonnés, bits, dons Tipeee, l'objectif créé sur Twitch,
un compteur du plugin Compteurs, ou à la main.

Réglages : panel de Hark!, onglet **Objectifs**. Chaque objectif est une carte : sa progression et ses boutons + / −
restent visibles, ses réglages se déplient en encadrés (Source, Paliers, Chat, Affichage). 12 objectifs au plus.

## Sources OBS (« Navigateur »)

| Source | Adresse | Taille |
|---|---|---|
| Un objectif | `http://objectifs.localhost:3000/plugins/objectifs/goal.html?goal=<identifiant>` (bouton « Copier » de l'encadré Affichage) | 800 × 120 |
| Tous les objectifs activés | `…/goal.html?goal=all` | 800 × 420 |

Les objectifs d'avant (identifiants `follows`, `subs`, `bits`, `custom`) gardent leur adresse et leurs réglages.

## Sources

- **Followers / abonnés** : depuis le début du live (remis à zéro au lancement de chaque live, au choix, ou avec
  « Remettre le live à zéro »), ou total de la chaîne (relu sur Twitch toutes les 2 minutes, et avancé à chaque
  événement). Abonnés : nouveaux subs, réabonnements et subs offerts ; en nombre, ou **en points** comme Twitch
  (niveau 1 = 1, niveau 2 = 2, niveau 3 = 6).
- **Bits** : depuis le début du live.
- **Dons Tipeee** : depuis le début du live, ce mois-ci, depuis une date, ou depuis toujours (13 mois gardés par
  Tipeee). Demande le plugin **Tipeee**.
- **Objectif créé sur Twitch** (tableau de bord Twitch › Objectifs) : suivi en direct, seuil et titre repris de
  Twitch. Demande l'autorisation « lire tes objectifs » : reconnecte ton compte Twitch depuis l'accueil si besoin.
- **Un compteur** (plugin **Compteurs**) : son total ou sa valeur du live, relue toutes les 2 secondes. Tout ce qui fait
  avancer le compteur fait avancer la barre (`!pompes`, boutons de l'accueil, récompense…).
- **À la main** : + / − dans le panel et sur l'accueil.

Followers, abonnés, bits du live et objectifs à la main s'ajustent aussi avec « Fixer ».

## Paliers

Une liste de seuils (100 → 150 → 200), chacun avec une récompense facultative (« je chante une chanson »), puis
« tous les N » pour continuer sans fin. Seuil franchi : la barre passe au suivant, célèbre à l'écran (la barre brille,
confettis, son, au choix) et peut écrire un message dans le chat. Réglage « Longueur de la barre » : jusqu'au prochain
palier, ou jusqu'au dernier avec un repère par palier.

Textes (barre, message du chat, réponse de la commande) : `{label}`, `{current}`, `{target}` (palier visé),
`{restant}`, `{pourcent}`, `{palier}` (récompense du prochain palier), `{atteint}` (celle du palier franchi),
`{niveau}` (paliers franchis), et les conditions (`{si restant <= 5}Plus que {restant} !{fin}`).

## Chat

Commande facultative (Général › Commande, par exemple `!objectif`) : répond où en sont les objectifs activés, une fois
toutes les 10 secondes au plus.

Les événements de test de l'accueil s'affichent 15 secondes sans compter pour de vrai (et sans message dans le chat).
`output/objectifs.txt` contient « Titre : 12 / 20 » pour chaque objectif activé.

CSS personnalisé : `.goal`, `.goal.done`, `.goal.celebrating`, `.goal-track`, `.goal-fill`, `.goal-mark`, `.goal-text`,
`.goal-icon`, `.goal-label`, `.goal-count`, `.confetti`.
