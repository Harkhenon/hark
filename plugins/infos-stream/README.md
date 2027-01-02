# 📝 Infos de stream

Règle les infos de ton live **depuis Hark!**, comme sur Twitch. La page de l'outil règle tout :

- **Titre** (140 caractères au plus) ;
- **Catégorie** : recherche pendant la frappe, comme sur Twitch, avec la jaquette et le nombre de spectateurs ;
- **Tags** (10 au plus, 25 caractères, lettres et chiffres) et **tags suggérés** pour la catégorie choisie (voir plus bas) ;
- **Langue** du live ;
- **Classification du contenu** (politique, drogues, paris, vulgarité, thèmes sexuels, violence) ;
- **Contenu promotionnel** (placement de produit, sponsor…).

Rien n'est envoyé à Twitch avant **« Enregistrer sur Twitch »** ; « Annuler les changements » reprend les infos de Twitch.
Si tu modifies tes infos ailleurs (site de Twitch, dock d'OBS…), la page se met à jour toute seule.

## Pré-réglages

Un **pré-réglage** garde un jeu d'infos complet (titre, catégorie, tags, langue, classification, contenu promotionnel) pour le
renvoyer sur Twitch d'un coup : un pré-réglage « Minecraft », un « Discussion », un « Fin de live »…

- **Sur l'accueil de Hark!**, la boîte « Infos du stream » montre une carte par pré-réglage (jaquette et nom) : **Régler**
  l'envoie sur Twitch, le crayon ouvre la page pour le modifier, et **Ajouter un pré-réglage** pour en créer un.
- **Gérer** → donne un nom → **Enregistrer le formulaire comme pré-réglage** : le pré-réglage prend ce qui est dans le formulaire
  (même pas encore envoyé à Twitch).
- **Un clic sur la pastille d'un pré-réglage** l'envoie sur Twitch. La pastille en surbrillance est celle qui correspond à tes
  infos actuelles.
- **Charger** met le pré-réglage dans le formulaire sans l'envoyer (pour le retoucher), **Remplacer** l'écrase avec le
  formulaire, **Supprimer** l'efface. 20 pré-réglages au plus.
- **Scène d'OBS** : un pré-réglage lié à une scène est envoyé quand tu passes sur cette scène dans OBS (une scène ne sert qu'à
  un pré-réglage). Rien n'est envoyé au démarrage de Hark! ni quand OBS se connecte : seulement un vrai changement de scène.
  OBS doit être connecté à Hark! (accueil → Connexions → OBS) ; le pilotage d'OBS n'a pas besoin d'être autorisé.
- **Début ou fin du live** : dans le même menu, un pré-réglage peut être envoyé automatiquement quand le live commence ou
  quand il s'arrête (par exemple un titre « Hors ligne, à demain 20 h »). Un seul pré-réglage pour chacun ; les tests
  d'événements de l'accueil ne l'envoient pas. Demande la permission de recevoir le début et la fin du live.

Les pré-réglages sont dans `profils.json`, dans le dossier de données du plugin (et donc dans les sauvegardes).

## Quand tu lances un jeu

Quand OBS montre un jeu, Hark! cherche sa catégorie sur Twitch. Si ce n'est pas celle de ta chaîne, il te la propose sur l'accueil
et en haut de la page de l'outil :

- **Régler sur « … »** si un pré-réglage a cette catégorie, **Mettre cette catégorie** sinon (le reste ne change pas).
- **Autre catégorie…** (page de l'outil) : cherche la bonne. Hark! s'en souvient pour ce jeu.
- **Pas maintenant** : la proposition revient au prochain lancement du jeu.

**Rien n'est envoyé à Twitch sans ton clic**, et fermer le jeu ne change rien. Il faut qu'OBS lance Hark! (script `hark.lua`) et
que le jeu soit dans une « Capture de jeu », ou dans une capture de fenêtre que tu as cochée dans la Scène Hark!. Une capture
d'écran ne dit pas quel jeu tourne. Les catégories choisies à la main sont dans `jeux.json`, dans les données du plugin.

## Première utilisation

Le plugin a besoin d'une autorisation de plus : **« gérer les infos de la chaîne »** (`channel:manage:broadcast`).
Clique sur **Reconnecter Twitch** dans la boîte et accepte. Sans elle, le plugin affiche tes infos sans pouvoir les changer.

## Ce que Twitch ne permet pas

L'API officielle de Twitch ne donne pas accès à la **notification de live**, à la case **rediffusion** ni au **live réservé
aux abonnés**. Le bouton **« Autres réglages sur Twitch »** ouvre la page « Infos du stream » de ton tableau de bord Twitch
dans une petite fenêtre (la même que le dock d'OBS). Twitch interdit de l'afficher à l'intérieur d'une autre page.

## Tags suggérés

Hark! regarde les tags des lives de la catégorie (jusqu'à 300, et ceux dans ta langue comptent double) et garde ceux
qui sont **propres au jeu** : bien plus fréquents dans cette catégorie que sur l'ensemble de Twitch. Sont écartés les tags
de langue, ceux qui parlent du streameur (Vtuber, 18+, SafeSpace…), la rediffusion, les noms et sigles d'autres jeux
(« CS2 », « gta »…), les tags d'un autre alphabet que celui de ta langue, et ceux d'un seul live. Les tags qui reprennent
le nom du jeu passent devant (3 au plus). Une catégorie avec peu de lives propose donc peu de tags, mais pertinents.

**Pendant la frappe**, une liste propose les tags connus qui commencent par ce que tu tapes (puis ceux qui le
contiennent) : tes tags déjà utilisés d'abord, puis ceux de la catégorie, des lives dans ta langue et de l'ensemble de
Twitch (environ 900 lives relus toutes les 30 min). Flèches pour choisir, Entrée pour ajouter, Échap pour fermer.
Twitch n'ouvre pas sa liste de tags aux autres applis : un tag que personne n'utilise en ce moment n'est pas proposé,
mais tu peux toujours l'ajouter tel quel.

Les **spectateurs** d'une catégorie sont une estimation : la somme des 100 plus gros lives (« plus de … » quand il y en
a davantage). Twitch ne donne pas le nombre de followers d'une catégorie.

## Autorisations

- API Twitch : lire les infos de la chaîne (`GET /channels`), les modifier (`PATCH /channels`), chercher les catégories
  (`GET /search/categories`, `GET /games`), compter les spectateurs et les tags des lives (`GET /streams`), jeux les plus
  regardés pour écarter leurs tags (`GET /games/top`), noms des classifications (`GET /content_classification_labels`).
- Événement `channel.update` : changements faits ailleurs.
- OBS (`watch`) : savoir quelle scène est affichée, pour les pré-réglages liés à une scène. Le plugin ne pilote pas OBS.
- OBS (`game`) : savoir quel jeu OBS montre (nom du programme et titre de sa fenêtre), pour proposer sa catégorie. Ce
  titre et ce nom servent de recherche sur Twitch ; rien d'autre n'est envoyé.
