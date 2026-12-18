# 🔢 Compteurs

Des compteurs à l'écran (morts, victoires, pompes…), gardés d'un live à l'autre. Réglages : panel, onglet **Compteurs**.
Chaque compteur est une carte : son nom, sa valeur et ses boutons + / − restent visibles ; la flèche déplie ses réglages,
rangés en encadrés **Valeur**, **Chat**, **Automatique** et **Affichage**.

## Dans le chat

Pour qui en a le droit (modos par défaut) :

| Commande | Effet |
|---|---|
| `!mort` / `!mort -` | ajoute / retire le pas (1 par défaut) |
| `!mort +5` / `!mort -2` | ajoute / retire ce nombre |
| `!mort = 12` | fixe la valeur |
| `!mort annule` | revient sur le dernier changement (20 en mémoire, jusqu'au redémarrage de Hark!) |

Tout le monde peut demander la valeur avec `!mort ?` (une fois toutes les 10 secondes).

**Limites** (encadré « Valeur ») : « Jamais en dessous de » / « Jamais au-dessus de », vides par défaut. Arrivé à la limite, la
commande ne change plus rien et n'écrit rien dans le chat.

Pour une **barre d'objectif** (« 100 pompes »), relie l'objectif libre du plugin **Objectifs** à ce compteur : la barre le suit.

**Anti-doublon** : deux `!mort` à moins de 5 secondes (réglable, 0 = désactivé) ne comptent qu'une fois. Deux modos qui
voient la même mort ne la comptent pas deux fois. `!mort = 12` et `!mort annule` passent toujours.

## Total et valeur du live

Chaque compteur a deux valeurs : le **total** (`{value}`), gardé d'un live à l'autre, et la **valeur du live** (`{session}`),
remise à 0 au début de chaque live (case à cocher dans « Automatique »), ou à la main avec « Live à 0 ».

## Automatique

Le compteur peut avancer tout seul sur des événements Twitch, chacun avec sa valeur (négative pour retirer) :

- **Récompense de points de chaîne** : son nom exact (la liste de tes récompenses est proposée) ;
- **Nouveau follow** ;
- **Sub** : nouveau, réabonnement, ou par sub offert (5 subs offerts → 5 fois) ;
- **Bits** : par tranche (par exemple +1 tous les 100 bits) ;
- **Raid**.

Un message à part peut partir après un changement automatique. Un événement de test (« Tester » de l'accueil) montre le
résultat quelques secondes dans l'overlay (encadré en pointillés) sans rien compter ni écrire dans le chat.

## Messages

Variables : `{value}` le total, `{session}` la valeur du live, `{label}` le nom, `{user}` qui l'a fait avancer, `{delta}` le changement
(+1, −2…), `{step}` le pas, `{random:a|b}` au hasard. Conditions comme dans Commandes :
`💀 Mort n°{value} !{si value >= 100} Centième !{fin}`. Vide = aucun message.

## Accueil

Chaque compteur (4 au plus) a sa ligne dans « Infos des outils » avec des boutons − et +. Décoche « Afficher sur l'accueil »
dans « Affichage » pour l'en retirer.

## Overlay

Source OBS : `http://compteurs.localhost:3000/plugins/compteurs/counter.html` (tous les compteurs affichés),
ou `…/counter.html?c=mort` pour un seul (l'identifiant est dans l'encadré « Affichage »). `output/compteurs.txt` les contient aussi.

Par compteur : icône (emoji) et couleurs du nom et du nombre. Pour tous : disposition (côte à côte, les uns sous les autres,
grille), espace, police, couleurs, fond, arrondi, valeur du live affichée ou non, et animation au changement (petit saut,
éclat lumineux, secousse, chiffres qui défilent).

CSS personnalisé : `.counter`, `.counter[data-id="mort"]`, `.icon`, `.label`, `.value`, `.session`.

## API (pages du plugin)

| Route | Rôle |
|---|---|
| `GET /counters` | les compteurs (partagée : Commandes s'en sert pour `{compteur:nom}`) |
| `POST /counters` | enregistre les réglages (les valeurs ne changent que par `/bump`) |
| `POST /bump` | `{ id, delta }`, `{ id, set }`, `{ id, undo: true }` ou `{ id, resetSession: true }` |
| `POST /session/reset` | valeur du live à 0 pour tous |
| `GET /rewards` | récompenses de points de chaîne de la chaîne |
