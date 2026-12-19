# 🏆 Points de chaîne

Tes récompenses de points de chaîne, créées, réglées et animées depuis Hark! (il faut être affilié ou partenaire Twitch).

Réglages : panel de Hark!, onglet **Points de chaîne** : **une carte par récompense**. « + Ajouter une récompense », puis
choisis une récompense de ta chaîne dans la liste **« Quand un viewer utilise »**, ou « Nouvelle récompense » pour en
créer une. Sous le choix, un état : créée par Hark! ou sur Twitch, son prix, désactivée, en pause, ou ⚠️ déjà utilisée par
une autre carte (seule la première compte). Une récompense est reconnue par son titre (majuscules sans importance).

## Créer et régler les récompenses

Section **Réglages sur Twitch** d'une carte : coût, couleur, description, délai entre deux utilisations, maximum par live et
par viewer, texte demandé au viewer, puis **Créer sur Twitch** (ou **Enregistrer sur Twitch** pour une récompense déjà
créée). Ensuite **Activer / Désactiver** et **Pause / Reprendre** en un clic, ou **Supprimer de Twitch**.

> Twitch ne laisse Hark! modifier, mettre en pause, valider ou rembourser **que les récompenses créées depuis Hark!**.
> Celles faites sur le tableau de bord Twitch gardent leurs actions ici, mais se règlent sur Twitch.
> Il faut aussi l'autorisation « gérer les récompenses » : **reconnecte ton compte Twitch** (accueil de Hark!) une fois.

## Quand est-elle disponible ?

- **Scènes** : la récompense n'est active que sur les scènes OBS cochées (aucune = toutes).
- **N premières minutes du live** : active au début du live, désactivée ensuite (et hors live).
- **Scène « Pause »** (réglages généraux) : sur cette scène, toutes les récompenses créées par Hark! sont en pause.

Hark! fait ces changements sur Twitch tout seul, seulement quand quelque chose change.

## Actions

Chaque carte enchaîne ses actions **dans l'ordre** (flèches pour les ranger) :

- **Message dans le chat** : `{user}`, `{reward}`, `{input}` (texte saisi par le viewer), `{cost}`, `{fois}` (combien de
  fois pendant ce live), et les conditions de Hark! : `{si input}« {input} »{sinon}sans texte{fin}`.
- **Action OBS** : passer sur une scène, afficher / cacher une source, couper / rétablir un son, avec **retour en arrière**
  après une durée. Il faut cocher « Autoriser les plugins à piloter OBS » (accueil → Connexions → OBS).
- **Son, image / GIF / vidéo et texte** au centre de l'écran.
- **Attendre** N secondes avant l'action suivante (ex. : son, puis scène « Cam » 10 s, puis retour).
- **Compteur** (plugin Compteurs) : ajouter ou retirer.
- **Voter au sondage** (plugin Sondages) : le choix donné, ou le texte saisi par le viewer.
- **Rejoindre la file d'attente** (plugin File d'attente) : le texte saisi devient le pseudo de jeu ; les règles de la
  file s'appliquent.
- **Jouer à un jeu** (plugin Jeux des viewers) : partie offerte (roue, dés, machine à sous, course…), participation au
  tirage au sort en cours, ou don de jetons.

## Validation et remboursement

- **Après validation à la main** : la demande arrive dans **À valider** (panel) et sur l'accueil ; **Valider** fait les
  actions, **Refuser** rembourse les points.
- **Rembourser si une action échoue** : OBS pas connecté, pas de sondage en cours, file fermée… les points reviennent
  au viewer. Sinon la demande est validée sur Twitch.

## À l'écran

Source OBS du plugin : `http://points-de-chaine.localhost:3000/plugins/points-de-chaine/overlay.html` (800 × 600 ou la
taille de ton écran, cocher « Contrôler l'audio via OBS »).

- **Carte « X a utilisé Y »** dans un coin : avatar, titre, coût et texte du viewer ; position, animation (glissement,
  zoom, rebond, fondu), durée, couleurs. Pour les récompenses qui ont une carte ici, pour toutes, ou pour aucune.
- **Sons, images et textes** des actions, au centre.

## Statistiques

**Ce live** (panel) et l'accueil : nombre d'utilisations, points dépensés, récompenses les plus utilisées. Remises à zéro
au début de chaque live (le live précédent reste affiché).

« Essayer » fait tout comme une vraie récompense, sauf le message dans le chat, le compteur et le vote ; rien n'est envoyé
à Twitch (de même pour le test de l'accueil).

L'alerte « Points de chaîne » du plugin **Alertes** reste la même pour toutes les récompenses ; ce plugin-ci sert pour des
effets propres à chaque récompense.
