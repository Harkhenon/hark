# 🎧 Chillhop

Le fond musical [Chillhop Music](https://chillhop.com) dans ton live : les radios Chillhop jouées dans OBS, et le morceau
en cours (titre, artiste, pochette) à l'écran, dans un fichier texte et dans le chat.

Réglages : panel de Hark!, onglet **Chillhop**.

## Mise en place dans OBS

| Source « Navigateur » | Adresse | Taille |
|---|---|---|
| 🎧 Lecteur (le son) | `http://chillhop.localhost:3000/plugins/chillhop/player.html` | 400 × 80 |
| 🎵 Titre en cours | `http://chillhop.localhost:3000/plugins/chillhop/now-playing.html` | 640 × 160 |

Le plus simple : « 🎬 Ajouter dans OBS » dans l'onglet Chillhop, ou « + Ajouter un widget » sur l'accueil
(« 🎬 Sources OBS »). Les adresses sont aussi dans l'onglet Chillhop, avec un bouton « Copier ».

Pour le **lecteur**, coche **« Contrôler l'audio via OBS »** dans les propriétés de la source. La musique arrive alors dans
le mixeur d'OBS : tu peux y régler son volume, la couper, ou l'écouter au casque
(clic droit → Propriétés audio avancées → Monitoring : « Monitoring et sortie »).
Le lecteur n'affiche rien : place-le n'importe où, même caché derrière une autre source
(mais **ne coche pas** « Arrêter la source quand elle n'est pas visible », sinon la musique s'arrête).

Mets la source du lecteur dans chaque scène où tu veux de la musique, ou dans une scène commune ajoutée aux autres.

## Lecture

- **Radio** : Chillhop Radio, Lofi Hip Hop Beats, Chill Study Beats, Late Night Vibes, Endless Sunday… (liste de Chillhop,
  mise à jour au démarrage de Hark!).
- Les radios sont **synchronisées**, comme l'application Chillhop : tout le monde entend le même morceau au même moment.
  Il n'y a donc pas de « morceau suivant » à la demande. Après une pause, la musique reprend là où en est la radio.
- **Pause / Lecture** dans l'onglet, avec un fondu réglable. Le volume se règle dans l'onglet ou dans le mixeur d'OBS.
- **🎧 Écouter ici** : pré-écoute dans l'onglet du panel, sans rien envoyer au live (pratique pour choisir une radio quand
  OBS est fermé). Le navigateur peut demander un clic avant de jouer le son.

## Titre en cours

Pochette, titre, artiste, barre de progression, égaliseur animé, et en dessous le crédit demandé par Chillhop :
« Music provided by Chillhop Music - https://chillhop.com/creatorcred » (texte modifiable, défile s'il est trop long).
Cinq styles : carte, néon, pilule, vinyle (la pochette tourne sur un disque, et s'arrête en pause) et minimal.
Couleurs, tailles, police et alignement se règlent dans l'onglet. Les titres trop longs défilent (ou finissent par « … »).

Affichage : tout le temps, ou quelques secondes à chaque nouveau morceau. Masqué pendant les pauses (réglable).

Options d'URL : `?style=vinyle` (carte, neon, pilule, vinyle, minimal), `?label=Musique` (`?label=` masque le titre),
`?cover=0` sans pochette. Elles se combinent : `now-playing.html?style=pilule&cover=0`.

## Fichier texte et chat

- `output/chillhop.txt` : « artiste — titre » (format réglable), pour une source « Texte (GDI+) ». Vide pendant les pauses.
- `!musique` (réglable) : Hark! répond dans le chat avec le morceau en cours, avec ton compte Twitch.
  Délai entre deux réponses réglable.

Variables des textes : `{titre}`, `{artiste}`, `{station}`, `{spotify}` (lien Spotify du morceau, s'il existe).

## Droits : créditer Chillhop

La musique Chillhop **n'est pas libre de droits** : Chillhop autorise les streamers à l'utiliser à condition de la créditer.

1. Inscris-toi (gratuitement) au [Creators Program](https://chillhop.com/creators).
2. Relie ta chaîne Twitch à ton compte Chillhop : elle est alors protégée des réclamations.
3. Ajoute dans la description de ta chaîne : `Music provided by Chillhop Music - https://chillhop.com/creatorcred`.

Les conditions exactes sont celles de Chillhop ([Creator Terms of Service](https://chillhop.com/about/creator-terms-of-service/)).
Ce crédit est aussi affiché sous le titre en cours (source « Titre en cours »), et `!musique` le rappelle dans le chat.
Garde quand même la ligne dans la description de ta chaîne : c'est là que Chillhop la demande.

## Fonctionnement

Hark! lit le programme de la radio choisie sur `stream.chillhop.com` (le seul site que ce plugin peut contacter) et
l'envoie aux sources. Le lecteur joue les fichiers MP3 de Chillhop directement depuis leurs serveurs, à la bonne position.
Aucun compte Chillhop n'est nécessaire pour écouter.

Adresses du plugin (pour des outils externes) : `GET /plugins/chillhop/api/now` (morceau en cours),
`/api/stations`, `/api/schedule`, et `POST /api/control` avec `{ "action": "play" | "pause" | "toggle" }`,
`{ "action": "station", "station": 12355 }` ou `{ "action": "volume", "volume": 40 }`.

Licence : CC BY-NC-SA 4.0 (le plugin). La musique et les pochettes appartiennent à Chillhop Music et à leurs artistes.
