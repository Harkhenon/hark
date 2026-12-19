# 🙋 File d'attente

Pour jouer avec tes viewers. Réglages et gestion : panel, onglet **File d'attente**.

## Dans le chat

| Qui | Commande | Effet |
|---|---|---|
| Viewers | `!join` | s'inscrire ; `!join Pseudo#1234` garde aussi son pseudo de jeu (code ami, ID Riot…), que toi seul vois dans le panel |
| Viewers | `!leave` | se retirer (de la file, ou de la partie en cours) |
| Viewers | `!file` | sa place (ou la taille de la file), une fois toutes les 15 secondes |
| Modos | `!next` / `!next 3` | appeler les suivants : « joueurs par partie », ou le nombre donné |
| Modos | `!file open` / `close` / `clear` | ouvrir, fermer, vider la file |

## Dans le panel

- **Barre du haut**, toujours visible : état de la file, **Suivant** (× le nombre de joueurs), **Terminer la partie**,
  **Ouvrir / Fermer**, **Vider**.
- **En cours** : les joueurs appelés, depuis quand, et s'ils ont répondu ; **Terminé**, ou ↶ pour remettre un absent en
  fin de file.
- **En attente** : rang, pseudo, ⭐ abonné, pseudo de jeu et temps d'attente. **Appeler** maintenant, monter, retirer, ou
  **glisser** un nom pour changer l'ordre.
- **Ont joué pendant ce live** : qui, et combien de fois. Remis à zéro au début du live (ou avec « Effacer »).

## Règles

- **Joueurs par partie** : « Suivant » appelle tout un groupe (le groupe d'avant a fini).
- **Qui peut s'inscrire** : tout le monde, les followers (depuis N jours au moins), ou les abonnés. Le streamer et les modos
  passent toujours.
- **Une seule participation par live**, et un **délai** avant de pouvoir se réinscrire après avoir joué.
- **Absents** : un joueur appelé qui n'écrit rien dans le chat en N minutes est remis en fin de file (ou retiré), et le
  suivant prend sa place.
- **Abonnés en priorité**, et un nombre de places au maximum.

## Messages

Tous les messages se règlent (vide = aucun message), avec les variables et conditions de Hark! : `{user}`, `{place}`,
`{taille}`, `{suivant}`, `{commande}`, `{ouverte}`, `{raison}` (inscription refusée), `{action}` (absents : `fin` ou `retire`),
et `{si taille > 10}…{sinon}…{fin}`. Les erreurs s'affichent pendant la saisie.

## Accueil

La carte de la file a ses boutons **Suivant** et **Ouvrir / Fermer**.

## À l'écran

Source OBS : `http://file-attente.localhost:3000/plugins/file-attente/queue.html` (400 × 500). Joueurs en cours mis en avant,
étoile des abonnés, temps d'attente (au choix), animation des noms qui arrivent et qui partent (glissé, fondu ou aucune).
Les pseudos de jeu n'y apparaissent jamais.
CSS personnalisé : `.box`, `.title`, `.now`, `.now .player`, `ol`, `li`, `li.sub`, `li .since`, `.more`, `.enter`, `.leave`.

Autorisations : messages du chat et début du live (historique), envoi dans le chat, et lecture des follows
(seulement pour la règle « followers »).
