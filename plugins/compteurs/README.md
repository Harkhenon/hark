# 🔢 Compteurs

Des compteurs à l'écran (morts, victoires, pompes…), gardés d'un live à l'autre. Réglages : panel, onglet **Compteurs**.

Dans le chat, pour qui en a le droit (modos par défaut) : `!mort` ajoute, `!mort -` retire, `!mort = 12` fixe la valeur.
Tout le monde peut demander la valeur avec `!mort ?`. Message après un changement : `{value}`, `{label}`, `{user}` (vide = aucun).

Source OBS : `http://compteurs.localhost:3000/plugins/compteurs/counter.html` (tous les compteurs affichés),
ou `…/counter.html?c=mort` pour un seul (l'identifiant est indiqué sur chaque compteur). `output/compteurs.txt` les contient aussi.

CSS personnalisé : `.counter`, `.counter[data-id="mort"]`, `.label`, `.value`.
