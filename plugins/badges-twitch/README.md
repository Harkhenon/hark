# Plugin « Badges Twitch »

Des cartes stylisées pour OBS, une source par badge, toutes réglées au même endroit :

| Badge | Page | Taille conseillée |
|---|---|---|
| 💜 Dernier follower | `follower.html` | 520 × 140 |
| ⭐ Dernier abonné (tier, mois) | `subscriber.html` | 520 × 140 |
| 👀 Spectateurs en direct | `viewers.html` | 420 × 140 |
| 💜 Nombre de followers (objectif facultatif) | `followers.html` | 420 × 160 |
| ⭐ Nombre d'abonnés ou de points d'abonnement (objectif facultatif) | `subscribers.html` | 420 × 160 |
| ✨ Nouveaux followers depuis le dernier live | `new-followers.html` | 420 × 140 |
| ⏱️ Temps de live, point rouge « En live » / noir « Hors live » | `uptime.html` | 420 × 150 |
| 🎮 Titre du live et jeu en dessous (jaquette du jeu) | `stream.html` | 700 × 170 |
| 🕐 Horloge et date | `clock.html` | 420 × 150 |
| ⏳ Compte à rebours, piloté depuis le panel | `countdown.html` | 460 × 150 |
| 📝 Texte libre | `text.html` | 600 × 150 |
| 🌐 Réseaux sociaux, un par un ou tous ensemble | `socials.html` | 600 × 140 |

Ce plugin remplace « Dernier follow / sub » : au premier lancement, ses réglages et ses données sont repris,
et toutes ses anciennes adresses mènent aux nouvelles. Comme ses autorisations ont changé, Hark! demande de
l'accepter à nouveau sur l'accueil.

## Dans OBS

Source **Navigateur**, une par badge. Le plus simple : « 🎬 Ajouter dans OBS » dans l'onglet du panel, ou
« + Ajouter un widget » sur l'accueil (« 🎬 Sources OBS »). Les adresses complètes sont aussi dans l'onglet du panel
(bouton « Copier »), par exemple `http://badges-twitch.localhost:3000/plugins/badges-twitch/viewers.html`.

Les anciennes adresses fonctionnent toujours : `http://localhost:3000/overlay/follower`, `/overlay/subscriber`, et
celles en `dernier-follow-sub.localhost`.

Options d'URL, pour qu'une source diffère des autres :
- `?style=neon` : style de cette source (`carte`, `neon`, `hud`, `pilule`, `minimal`) ;
- `?label=Merci` change le titre, `?label=` le masque ;
- `?mod=reverse` place le titre de l'autre côté de la valeur ;
- `?icon=0` retire l'icône ;
- elles se combinent : `?style=pilule&label=`.

Ou source **Texte (GDI+)** avec « Lire depuis un fichier » : `output/follower.txt` et `output/subscriber.txt`,
dans le dossier `output` à la racine de Hark! (à côté du dossier `server`).

## Réglages

Panel, onglet **🏷️ Badges Twitch**, avec l'aperçu de toutes les cartes (des exemples remplacent les valeurs que la
chaîne n'a pas encore, par exemple hors live). Ouvrir le groupe d'un badge fait défiler l'aperçu jusqu'à lui.

- **Style des cartes** : carte (barre de couleur), néon, HUD (coins coupés), pilule ou minimal (sans fond) ; couleur
  d'accent, fond et opacité, arrondi, halo, icônes, animations, largeur et alignement.
- **Textes et police** : position, couleurs et tailles des titres, des valeurs et des lignes du dessous, chiffres à
  largeur fixe, police (Google Fonts possible).
- **Un groupe par badge** : titre, icône (emoji) et options propres (objectif, texte en live / hors live, jaquette,
  secondes et format de l'horloge…).
- **Compte à rebours** : une durée ou une heure précise (« 21:00 »), boutons Lancer / Pause / Reprendre / Arrêter /
  ±1 min, texte de fin. Il continue si le panel est fermé, et même après un redémarrage de Hark!.
- **Réseaux sociaux** : Twitch, YouTube, X, Instagram, TikTok, Discord, Bluesky, Kick, Facebook, Threads ou site web,
  dans l'ordre choisi. Twitch laissé vide = ta chaîne.
- **CSS personnalisé** : classes `.badge`, `.b-icon`, `.b-label`, `.b-value`, `.b-sub`, `.b-progress`, et
  `.type-clock`, `.type-viewers`… ou `.style-neon`… pour cibler un badge ou un style.

Les boutons « Simuler un follow / un sub » affichent un pseudo de test 15 s dans OBS, puis le vrai revient
(rien n'est enregistré). « Actualiser les chiffres » interroge Twitch tout de suite.

## Bon à savoir

- Spectateurs, durée, titre et jeu : relevés toutes les 30 à 60 s, et tout de suite au début et à la fin du live.
- Followers, abonnés et nouveaux followers : relevés toutes les 2 minutes, et à chaque follow en temps réel.
- Nouveaux followers : comptés depuis la fin du dernier live. Hark! la retrouve grâce aux rediffusions de la chaîne,
  puis la retient lui-même ; sans rediffusion, il compte à partir de son premier lancement. Repart de zéro à la fin
  de chaque live.
- Abonnés : Twitch ne donne ce nombre qu'aux chaînes affiliées ou partenaires.
- Twitch ne permet pas de retrouver le dernier abonné par date : il est capté en temps réel pendant que Hark! tourne,
  puis mémorisé dans `data.json`. Au tout premier lancement, la carte reste vide jusqu'au premier abonnement.
- L'horloge, le temps de live et le compte à rebours avancent dans la page elle-même, à la seconde.

## API du plugin

| Route | Réponse |
|---|---|
| `/plugins/badges-twitch/api/state` | tout l'état en JSON : `follower`, `subscriber`, `login`, `live`, `channel`, `counts`, `countdown` |
| `/plugins/badges-twitch/api/latest` | `{ follower, subscriber }` (ancienne adresse : `/api/latest`) |
| `/plugins/badges-twitch/api/follower` | `{ name, date }` |
| `/plugins/badges-twitch/api/subscriber` | `{ name, date, tier, months, isGift }` |
| `/plugins/badges-twitch/api/follower.txt`, `…/subscriber.txt` | pseudo en texte brut (anciennes adresses : `/follower.txt`, `/subscriber.txt`) |
| `/plugins/badges-twitch/api/test` | POST `{ "type": "follower", "name": "X" }` : pseudo de test pendant 15 s |
| `/plugins/badges-twitch/api/countdown` | POST `{ "action": "start" }` (`pause`, `resume`, `stop`, ou `add` avec `"minutes": 1`) |
| `/plugins/badges-twitch/api/refresh` | POST : relève tout de suite les chiffres auprès de Twitch |

Événement en direct (`Hark.on("state")` dans une page du plugin) : le même objet que `/api/state`, à chaque changement.
