# Plugin « Chat » — le chat Twitch pour OBS

Dans OBS : **Source → Navigateur**, URL `http://localhost:3000/chat` (Hark! doit tourner). Elle mène à la page du plugin,
`http://chat.localhost:3000/plugins/chat/chat.html` : les deux adresses fonctionnent.
Aucun compte ni token requis pour lire le chat : sans chaîne réglée, il lit celle du compte Twitch connecté à Hark!.

## Réglages

Tout se règle dans le panel (**http://localhost:3000/panel**, onglet **💬 Chat**) : police, tailles, couleurs, fond, badges,
CSS personnalisé… Les changements s'appliquent en direct dans OBS. Un aperçu (faux messages) s'affiche à droite, à la taille de ta source.

## Thèmes et dispositions

Dans le panel, section « Thème et disposition » :

| Réglage | Choix |
|---|---|
| Thème | Classique, Minimal (sans fond), Verre, Néon, Clair, Façon Twitch (compact), Rétro terminal, Bande dessinée |
| Disposition | Colonne (le plus récent en bas ou en haut), bandeau horizontal sur une ligne |
| Largeur des bulles | Toute la largeur ou ajustée au message |
| Alignement | Gauche, centré, droite |
| Position du pseudo | Sur la ligne du message, au-dessus (dans la bulle), en **onglet** sur le bord de la bulle, ou **au-dessus de la bulle** (dehors) ; décalage horizontal et vertical réglables pour l'onglet et le « dehors » |
| Fond du pseudo | Section « Pseudos » : pastille autour du pseudo, couleur du pseudo du viewer, **couleur du rang** (streamer, modo, VIP, sub : couleurs de la section Badges) ou couleur choisie ; texte **noir ou blanc automatique** selon la clarté du fond (ou couleur fixe) ; opacité ; arrondi (au maximum, pastille ronde) |
| Animation d'arrivée | Glisse (gauche, droite, bas), fondu, pop, ou aucune |

Choisir un thème remplace la police, les couleurs et le fond : retouche-les ensuite à volonté, le thème garde ses effets
(bordures néon, ombres BD…). Ces réglages s'appliquent à toutes les sources du chat, sauf si l'URL de la source en précise d'autres.

### Un style différent selon la scène

Ajoute des paramètres à l'URL de la source OBS. Ils ne concernent que cette source ; tout le reste vient du panel.

| Paramètre | Valeurs |
|---|---|
| `theme` | `classique`, `minimal`, `verre`, `neon`, `clair`, `twitch`, `retro`, `bd` (applique aussi sa police et ses couleurs) |
| `layout` | `bottom`, `top`, `horizontal` |
| `align` | `left`, `center`, `right` |
| `width` | `full`, `fit` |
| `name` | `inline`, `above`, `tab`, `outside` |
| `anim` | `slide-left`, `slide-right`, `slide-up`, `fade`, `pop`, `none` |

Exemples :
- scène « Discussion » : `http://localhost:3000/chat?theme=verre&width=fit&name=above`
- scène « Jeu » (bandeau en bas) : `http://localhost:3000/chat?theme=twitch&layout=horizontal`

Une valeur inconnue est ignorée (le réglage du panel s'applique).

Les thèmes sont définis dans `public/themes.js` (partagé par le chat et son onglet du panel).

## Effets Twitch affichés

| Effet | Détail |
|---|---|
| Vrais badges | Images officielles : abos personnalisés de la chaîne selon l'ancienneté, bits, Prime, fondateur… |
| Message mis en avant | Récompense de points de chaîne : fond et bordure colorés + mention « Message mis en avant » |
| Emote géante | Power-up : la dernière emote du message est agrandie |
| Cheers | `Cheer100` remplacé par l'emote animée et le montant en couleur |
| Premier message | Bordure + mention « Premier message » |
| Réponses | Ligne « ↪ pseudo : message » au-dessus |
| Événements | Subs, resubs (avec message), subs offerts, raids |
| Annonces | `/announce`, avec la couleur choisie sur Twitch |
| Messages animés | Effets de message payés en bits, **imités** en CSS (simmer, rainbow-eclipse, cosmic-abyss, et un effet générique pour les autres) |
| GIF | GIF envoyés par les viewers via Twitch |
| Emotes 7TV / BTTV / FFZ | Globales + celles de la chaîne, y compris les emotes superposées (ex. `RainTime`) |

Les emotes externes sont chargées à l'ouverture du chat : après avoir ajouté une emote sur 7TV/BTTV/FFZ,
actualise la source dans OBS (clic droit → Actualiser). Twitch ne documente pas officiellement les messages animés :
si Twitch change leurs noms, le chat bascule sur l'effet générique.

Tout s'active ou se désactive dans le panel (sections « Badges », « Effets Twitch » et « Événements dans le chat »).
Les images des badges et des cheers sont récupérées par le plugin avec le compte Twitch connecté (sinon, badges texte).

Il reste possible d'utiliser `plugins/chat/public/chat.html` en **Fichier local** : il récupère alors les réglages du panel si Hark!
tourne (ajoute `?port=` si Hark! n'utilise pas le port 3000), sinon il garde les valeurs par défaut.

## Paramètres d'URL (facultatifs, prioritaires sur le panel)

Exemple : `http://localhost:3000/chat?max=15&fade=60`

| Paramètre | Effet |
|---|---|
| `channel` | chaîne à lire |
| `max` | nombre de messages affichés |
| `fade` | secondes avant disparition (0 = jamais) |
| `hide` | pseudos masqués, séparés par des virgules (`nightbot,streamelements`) |
| `hidecmd` | `1` pour masquer les commandes `!xxx` |
| `size` | taille du texte en px |
| `demo` | `1` pour afficher de faux messages (aperçu) |
| `port` | port de Hark! (seulement en « Fichier local », 3000 par défaut) |
| `theme`, `layout`, `align`, `width`, `name`, `anim` | style propre à la source (voir « Un style différent selon la scène ») |
