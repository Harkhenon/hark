# 🎯 Objectifs

Barres de progression pour ton live : followers, abonnés, bits, et un objectif libre que tu fais avancer à la main, ou qui suit un compteur du plugin Compteurs.

Réglages : panel de Hark!, onglet **Objectifs**.

## Sources OBS (« Navigateur »)

| Source | Adresse | Taille |
|---|---|---|
| Objectif followers | `http://objectifs.localhost:3000/plugins/objectifs/goal.html?goal=follows` | 800 × 120 |
| Objectif abonnés | `…/goal.html?goal=subs` | 800 × 120 |
| Objectif bits | `…/goal.html?goal=bits` | 800 × 120 |
| Objectif libre | `…/goal.html?goal=custom` | 800 × 120 |
| Tous les objectifs | `…/goal.html?goal=all` | 800 × 420 |

## Comptage

- **Depuis le début du live** : remis à zéro au lancement de chaque live (option), ou avec « Remettre le live à zéro ».
  Abonnés : nouveaux subs, réabonnements et subs offerts. Ajustable avec + / − / « Fixer ».
- **Total de la chaîne** (followers, abonnés) : relu sur Twitch toutes les 2 minutes, et avancé à chaque événement.
- **Bits** : depuis le début du live. **Objectif libre** : avec les boutons du panel, ou relié à un compteur
  (menu « Avancer » : « Suivre le compteur « Pompes » ») : il suit alors son total ou sa valeur du live, relue toutes les
  2 secondes. Tout ce qui fait avancer le compteur fait avancer la barre (`!pompes`, boutons de l'accueil, récompense de
  points de chaîne…). Cette option demande le plugin **Compteurs** ; sans lui, l'objectif reste à la main.

Quand l'objectif est atteint, la barre brille et le titre peut être remplacé (« Objectif atteint ! 🎉 »).
Les événements de test de l'accueil s'affichent 15 secondes sans compter pour de vrai.
`output/objectifs.txt` contient « Titre : 12 / 20 » pour chaque objectif activé.

CSS personnalisé : `.goal`, `.goal.done`, `.goal-track`, `.goal-fill`, `.goal-text`, `.goal-label`, `.goal-count`.
