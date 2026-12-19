# Plugin « Alertes »

Alertes animées pour OBS : follow, sub, resub, subs offerts, bits, raid et points de chaîne.

Une seule source **Navigateur** pour toutes les alertes, taille conseillée 800 × 600. Son adresse est sur l'accueil de Hark!
(`http://alertes.localhost:3000/plugins/alertes/alerts.html`). L'ancienne adresse `http://localhost:3000/overlay/alerts` fonctionne toujours.

| Alerte | Événement Twitch | Autorisation du compte |
|---|---|---|
| Follow | `channel.follow` | `moderator:read:followers` |
| Nouvel abonnement | `channel.subscribe` | `channel:read:subscriptions` |
| Réabonnement (avec message) | `channel.subscription.message` | `channel:read:subscriptions` |
| Subs offerts | `channel.subscription.gift` | `channel:read:subscriptions` |
| Bits (cheer) | `channel.cheer` | `bits:read` |
| Raid | `channel.raid` | aucune |
| Points de chaîne | `channel.channel_points_custom_reward_redemption.add` | `channel:read:redemptions` |

## Réglages

Panel, onglet **🎉 Alertes** : activation, texte avec variables (`{name}`, `{amount}`, `{months}`…), image/GIF/vidéo, son, durée,
animation et style. Chaque modification s'applique tout de suite dans OBS.

Dans « Style », **Décalage vertical du texte** règle l'espace entre l'image et le texte : une valeur négative remonte le texte
(et le message), qui passe par-dessus l'image au-delà de l'espace normal ; une valeur positive l'éloigne.

Les boutons « Aperçu » (dans le panel seulement) et « Tester dans OBS » permettent d'essayer chaque alerte.

## Images et sons

Formats : `.gif`, `.png`, `.jpg`, `.webp`, `.webm`, `.mp4`, `.mp3`, `.ogg`, `.wav`, `.m4a` (100 Mo max).

- bouton **📁** : choisis un fichier sur le PC. Il est copié dans le dossier `media/` du plugin (dossier de données de Hark!,
  `plugins/alertes/media/`) et le champ est rempli tout seul. Un navigateur ne peut pas lire le chemin d'origine d'un fichier, d'où la copie ;
- ou colle directement l'**URL d'un fichier externe** dans le champ ;
- ou dépose les fichiers à la main dans ce dossier `media/` : ils apparaissent dans la liste du champ (recharge l'onglet).

Le bouton **✕** vide le champ. Le fichier reste dans `media/` : supprime-le à la main si tu n'en veux plus.

## Bon à savoir

- Les subs, les bits et les points de chaîne n'existent que pour les chaînes **affiliées ou partenaires**.
- Un pack de subs offerts ne déclenche qu'une alerte (pour la personne qui offre), pas une par bénéficiaire.
- Les alertes s'affichent l'une après l'autre (file d'attente) : aucune n'est perdue pendant un raid ou une pluie de subs.
- **Pause** et **Passer**, sur l'accueil et en haut de l'onglet : en pause, les alertes attendent (200 au plus, oubliées si Hark!
  s'arrête) ; « Vider » oublie celles qui attendent. Les alertes de test passent même en pause.
- Les alertes du plugin **Tipeee** peuvent passer dans la même file : elles ne se superposent alors jamais à celles-ci.
- Les alertes ne sont reçues que pendant que Hark! tourne (il démarre avec OBS).
- Plugin désactivé : la source reste en place dans OBS mais n'affiche plus rien.

## API du plugin

| Route | Réponse |
|---|---|
| `/plugins/alertes/api/sample?type=follow` | exemple d'alerte (pour l'aperçu) |
| `/plugins/alertes/api/test` | POST JSON `{ "type": "follow" }` : envoie une alerte de test à OBS |
| `/plugins/alertes/api/file` | état de la file ; POST JSON `{ "action": "pause" }` (`resume`, `skip`, `clear`) |
| `/plugins/alertes/api/turn` | partagée : un plugin qui dépend d'Alertes y demande son tour |
