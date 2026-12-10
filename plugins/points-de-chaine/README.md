# 🏆 Points de chaîne

Des actions pour tes récompenses de points de chaîne (il faut être affilié ou partenaire Twitch).

Réglages : panel de Hark!, onglet **Points de chaîne** : une carte par récompense, reconnue par son **titre exact**
(les majuscules ne comptent pas ; les titres de ta chaîne sont proposés).

Pour chaque récompense, au choix :

- **Message dans le chat** : `{user}`, `{reward}`, `{input}` (texte saisi par le viewer), `{cost}`.
- **Action OBS** : passer sur une scène, afficher / cacher une source, couper / rétablir un son, avec **retour en arrière**
  après une durée (ex. : « Cache la cam » 30 secondes). Il faut cocher « Autoriser les plugins à piloter OBS »
  (accueil → Connexion OBS).
- **Son, image / GIF / vidéo et texte à l'écran**, joués par la source OBS du plugin :
  `http://points-de-chaine.localhost:3000/plugins/points-de-chaine/overlay.html` (800 × 600, cocher « Contrôler l'audio via OBS »).

« ▶ Essayer » fait tout comme une vraie récompense, sauf le message dans le chat (de même pour le test de l'accueil).
Le plugin ne valide ni ne rembourse les récompenses : elles restent gérées par Twitch.
