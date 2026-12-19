# 🎲 Jeux des viewers

Les viewers jouent depuis le chat, et tout s'anime à l'écran. Réglages et lancement : panel, onglet **Jeux des viewers**.

| Jeu | Dans le chat | |
|---|---|---|
| 🎡 Roue de la fortune | `!roue`, `!roue nom` | cases à écrire toi-même : gages, cadeaux, jetons ; plusieurs roues |
| 🎁 Tirage au sort | `!participer` | un gagnant parmi les inscrits ; tout le monde, followers ou abonnés |
| 🎲 Dés | `!des`, `!des 2d6`, `!des d20` | jusqu'à 5 dés de 100 faces |
| ⚔️ Duel | `!duel @pseudo 50`, puis `!accepter` ou `!refuser` | deux dés chacun, le plus fort prend la mise |
| 🪙 Pile ou face | `!pile 20`, `!face 20` | la mise est doublée ou perdue |
| 🎰 Machine à sous | `!slot 20` | deux pareils rendent la mise, trois la multiplient par 8 à 45 |
| 🎯 Roulette | `!roulette`, puis `!miser rouge 20` | rouge, noir, pair, impair, `1-18`, `19-36` (× 2), ou un numéro (× 36) |
| 🏁 Course d'animaux | `!course` | 12 au plus, avec bananes et fusées |
| 💀 Dernier survivant | `!survie` | 30 au plus, éliminés par des malheurs idiots |

Toutes les commandes se changent, et chaque jeu se désactive. Les messages acceptent les variables et conditions de Hark!.

## Déroulement

- **Une animation à la fois** : les suivantes attendent leur tour (8 au plus). Le chat n'apprend le résultat qu'à la fin.
  « Passer » coupe l'animation ; le résultat compte quand même.
- **Jeux à plusieurs** (roulette, course, survivant) : le premier qui écrit la commande ouvre les inscriptions, 45 secondes au
  départ. Seul en piste, il joue contre des robots. Si Hark! s'arrête ou si tu annules, les mises sont rendues.
- **Fermer** les jeux (accueil ou panel) : les viewers ne peuvent plus en lancer. Les modos, le panel et les récompenses, si.
- Les messages de test de l'accueil jouent à l'écran, sans écrire dans le chat ni toucher aux jetons.

## Tirage au sort

Écris le lot, choisis qui peut participer, les chances d'un abonné et la durée. Le gagnant doit ensuite écrire un mot dans le
chat : le panel et l'accueil montrent s'il a répondu. Sinon, « Tirer un autre gagnant ».

## Jetons

100 au départ, 10 en parlant dans le chat (au plus toutes les 5 minutes). `!jetons` montre les siens, `!topjetons` le
classement. Les bots de la liste « Bots ignorés » n'en gagnent pas. Un modo en donne ou en retire avec `!jetons @pseudo 50` (ou `-50`). Sans jetons, tous les jeux restent.

Ce sont des **points pour s'amuser, sans aucune valeur**. Ne les vends pas et ne les échange pas contre de l'argent ou des
lots : miser pour gagner quelque chose de réel relève des jeux d'argent, que la loi et Twitch encadrent. Pour un tirage avec un
vrai lot, garde la participation gratuite.

## Récompenses

Avec le plugin **Points de chaîne**, l'action « Jouer à un jeu » offre une partie (roue, dés, machine à sous, course…), une
participation au tirage en cours, ou des jetons.

## À l'écran

Source OBS : `http://jeux.localhost:3000/plugins/jeux/jeux.html` (900 × 760), invisible quand personne ne joue. Les sons sont
fabriqués par la page (volume réglable) : pour les entendre, coche « Contrôler l'audio via OBS » dans la source.

CSS personnalisé : `.box` (`#game`, `#lobby`, `#gift`), `.head`, `.who`, `.body`, `.result`, `.done`, `.good`, `.wait`, `.cmd`.

## Le hasard

Chaque résultat est tiré par Hark! avec le générateur aléatoire sécurisé du système, avant l'animation : la page OBS ne décide
rien. Les cases de la roue sont dessinées à la taille de leurs vraies chances.

## Permissions

Lire le chat (commandes), y écrire (résultats), et vérifier un follow (tirage réservé aux followers).
