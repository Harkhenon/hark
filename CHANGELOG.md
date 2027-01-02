# Journal des versions

## 0.8.8 — scène verticale et transition douce (2 janvier 2027)

- Scène Hark! : **une version verticale de chaque mise en page**, pour un live en 1080×1920 en même temps que l'horizontal. Le
  bouton « + Verticale » la crée avec les mêmes overlays, déjà rangés ; tu les déplaces ensuite sans toucher à l'horizontale.
  L'éditeur hachure ce que TikTok, YouTube ou Twitch recouvre à peu près sur un téléphone. Une seule source suffit : elle
  suit tes scènes d'OBS et le jeu, et reste muette pour ne pas jouer les sons en double. Avec le plugin Aitum Vertical, coche
  ses scènes et Hark! l'y pose lui-même ; sinon, l'adresse est à copier.
- Scène Hark! : **transition douce**. Quand un jeu est détecté ou fermé, les overlays glissent vers leur autre place au lieu d'y
  sauter ; ceux qui ne servent qu'avec ou sans jeu apparaissent en fondu. Pour la couper : vue « Avec un jeu ».
- Scène Hark! : dans l'éditeur sous Firefox, le texte d'un overlay en perspective ne disparaît plus sur un fond opaque (bulles du
  chat, par exemple).
- Linux : **le retour à « Sans jeu » prend aussi 1 à 2 secondes pour les jeux Steam/Proton** et ceux dont la fenêtre ne porte pas le
  nom du programme, au lieu d'une dizaine.
- Infos de stream 1.4.0 : **quand tu lances un jeu, sa catégorie Twitch t'est proposée**, ou le pré-réglage qui l'utilise. Rien ne
  part sans ton clic. Pour un jeu mal reconnu, choisis la catégorie une fois : Hark! s'en souvient. L'outil demande une
  autorisation de plus (savoir quel jeu OBS montre) : accepte-la dans « Mes outils » après la mise à jour, il est en pause d'ici là.

## 0.8.7 — menu en haut et nouveaux thèmes (1er janvier 2027)

- Scène Hark! : **quand tu fermes ton jeu, les overlays reprennent leur place « Sans jeu » en 1 à 2 secondes**, au lieu d'une
  dizaine. Un simple Alt+Tab ne les fait toujours pas bouger.
- **Le menu passe en haut**, à l'horizontale, et la page gagne toute la largeur. Quand tu descends, il se détache et te suit.
  Tes raccourcis tiennent dans une liste déroulante. Seul le thème Métro garde son menu à gauche.
- Apparence : l'aspect d'origine a maintenant sa vignette et sa licence, comme les autres thèmes.
- **Nouveau thème « Régie »**, en clair et en sombre : une console de studio bleu-gris, avec des touches qui s'allument et des
  curseurs en forme de faders. Pendant ton live, elle s'allume en rouge. À activer dans Paramètres › Apparence.
- **Nouveau thème « Affiches »**, en clair et en sombre : des papiers de couleur, un par sujet, et de gros titres imprimés. Pendant
  ton live, la bande du menu passe au rouge corail.
- **Nouveau thème « Métro »**, en clair et en sombre : le menu est une ligne de métro et chaque page une station, avec plaques
  émaillées et carreaux blancs. Quand ton live démarre, les stations s'allument une à une.
- **Nouveau thème « Cabinet »**, en clair et en sombre : sobre et professionnel. Une seule couleur, des blocs alignés comme dans un
  rapport, des icônes en gris. Pendant ton live, un simple filet rouge en haut de la fenêtre.
- **Nouveau thème « Marquise »**, en clair et en sombre : le menu devient l'enseigne d'un cinéma, en
  velours bordeaux. Pendant ton live, ses ampoules s'allument.

## 0.8.6 — overlays selon le jeu (28 décembre 2026)

- Scène Hark! : **tes overlays se placent autrement quand un jeu est détecté**. Dans l'éditeur, choisis « Avec un jeu », puis
  change la place, la taille, la visibilité ou la version de ceux que tu veux ; les autres restent comme sans jeu. Hark! passe
  de l'un à l'autre tout seul, même s'il est relancé en pleine partie.
- Tu choisis **les sources d'OBS qui montrent tes jeux** : captures de jeu, de fenêtre ou d'écran, sur Windows, Linux et macOS.
  Le bouton « Choisir les sources… » apparaît quand tu règles « Avec un jeu ». Les captures de jeu comptent d'office.
  Redémarre OBS une fois après la mise à jour pour voir la liste.
- Fin de live : la scène de fin est bien lancée quand OBS s'ouvre directement sur la scène du générique.

## 0.8.5 — corrections après un vrai live (28 décembre 2026)

- Infos de stream : **un jeu écrit en entier apparaît toujours**, en premier, même peu regardé (Resident Evil 6 restait
  introuvable). La liste montre jusqu'à 20 jeux, et les majuscules, accents et apostrophes ne comptent plus.
- **La durée du live est juste** avec la diffusion améliorée de Twitch : elle pouvait avancer plusieurs fois trop vite sur
  l'accueil et dans la barre du haut (9 h affichées pour moins de 2 h de live). Le succès « Stream parfait » attend
  vraiment une heure.
- **Bots et pseudos exclus** : une seule liste pour tout Hark!, dans Paramètres › Connexions. Ces comptes disparaissent du
  générique de fin (même pour le live déjà enregistré) et du résumé du live, ne jouent pas et ne votent pas. Le Chat peut aussi
  les masquer, avec une case à cocher. Elle remplace les « Bots ignorés » de Jeux, repris automatiquement.
- Fin de live : **le passage sur la scène choisie marche aussi dans une version** (« Outro »…), chacune avec la sienne. Il était
  ignoré ailleurs que dans la Principale. Un générique qui n'est plus à l'antenne ne change jamais ta scène.
- Raids, Points de chaîne, Macros : les réglages que les versions ne pouvaient pas changer (sons, textes de la carte, scène de
  pause, protection…) sont maintenant marqués « Commun à toutes les versions », au lieu d'être ignorés sans le dire.
- **Le jeu est détecté bien plus vite** : environ 1 seconde après son accroche par OBS, au lieu de 5, et sa fin en 10 secondes au
  lieu de 20. Redémarre OBS une fois après la mise à jour.

## 0.8.4 — Hark! reconnaît ton jeu (27 décembre 2026)

- Hark! sait maintenant **à quel jeu tu joues**, grâce à la source « Capture de jeu » d'OBS. Pour l'instant, l'accueil affiche
  seulement une alerte « Jeu détecté » ; les outils s'en serviront plus tard. Redémarre OBS une fois après la mise à jour. Se
  coupe dans Outils › Scripts › hark.lua.
- Sous Windows, Hark! se lance bien depuis OBS même rangé dans un dossier dont le nom contient un accent.

## 0.8.3 — placer les overlays dans la Scène Hark! (26 décembre 2026)

- Scène Hark!, placer à la souris : des poignées sur les quatre coins et les quatre côtés, toujours entières au bord de la
  scène ; des lignes de repère quand un overlay s'aligne avec un autre ou avec la scène ; la position et la taille
  affichées pendant le geste. Un nouveau clic au même endroit choisit l'overlay du dessous.
- Scène Hark!, **perspective** : tire chaque coin d'un overlay pour le coller à un écran, un mur ou un panneau de ton décor.
  Il reste animé, et le rendu est le même dans OBS. « Remettre à plat » annule la déformation. Aussi au clavier.
- Éditeur de la Scène Hark! : **des exemples dans les overlays vides** (fausse alerte, faux chat, raid, sondage, jeu…), avec tes
  réglages, pour voir ce que tu places. Jamais dans le stream ; un interrupteur les coupe.
- Un **cadenas** par overlay : il ne bouge plus par erreur, et le clic passe à celui du dessous.
- **Plusieurs overlays à la fois** : Maj + clic, ou un cadre tracé dans le vide. Déplace-les ensemble, aligne-les entre eux,
  espace-les régulièrement ou centre-les dans la scène.
- **Copier vers une autre mise en page**, à la même place et à la même taille. Si l'overlay y est déjà, Hark! propose de l'y
  replacer au lieu de le mettre en double.
- Panneau de gauche plus clair : la **Scène Automatique Hark!** d'abord, puis « Ou intégrer cette scène uniquement » avec son
  adresse. « Éditeur » et « Cette mise en page » se replient.
- L'aimant attire aussi vers les autres overlays. Il reste coupé par défaut.
- Un changement fait pendant que l'éditeur relit ses mises en page n'est plus perdu.
- Dupliquer avec Ctrl+D choisit la copie, et non plus l'original.

## 0.8.2 — Scène Hark! avec plusieurs onglets (26 décembre 2026)

- Scène Hark! : avec deux onglets de Hark! ouverts, les changements ne s'enregistraient plus et « Poser dans mes scènes… »
  ne faisait rien. Toutes les pages de Hark! partagent maintenant une seule connexion.
- Si un enregistrement n'aboutit pas, l'éditeur le dit au lieu de rester sur « … ».

## 0.8.1 — connexion Twitch plus fiable (26 décembre 2026)

- Connexion Twitch : un jeton expiré n'est plus renouvelé deux fois quand plusieurs demandes partent en même temps.

## 0.8.0 — accueil, outils et réglages plus simples (25 décembre 2026)

- **Sélecteur de couleur intégré**, le même dans tous les navigateurs : zone de couleur, teinte, code hexa, RVB, palette
  et couleurs déjà utilisées dans l'outil. « Annuler » revient à la couleur d'avant, et tout se fait aussi au clavier. Il
  sert pour les couleurs unies comme pour les dégradés. Un code de couleur incomplet n'est plus enregistré.
- **L'accueil suit le moment** : « Préparation » avant le live (Avant le live, Répétition générale, Tes lives), puis
  « En direct » dès que le live commence (Ta chaîne, Infos des outils). Deux boutons en haut permettent de passer de l'un
  à l'autre. En mode « Disposer l'accueil », chaque conteneur peut s'afficher toujours, ou à un seul des deux moments.
  Ta disposition est gardée.
- Accueil plus calme : les avis répétés d'« Avant le live » tiennent en une ligne, avec le détail à la demande, et les
  points déjà prêts sont repliés. La liste des visuels n'apparaît dans les titres qu'en mode « Disposer ». Les détails
  techniques sont dans Paramètres › Serveur, sauf si tu les avais gardés dans une disposition personnalisée.
- Disposer l'accueil se fait aussi au clavier, avec les flèches.
- **Mes outils** rangés par besoin (Afficher à l'écran, Gérer le chat, Jouer avec les viewers, Préparer et annoncer le
  live, Musique et dons). Sur chaque carte : « Régler », l'interrupteur, et « … » pour le reste (ajouter dans OBS, épingler,
  autorisations, désinstaller). La carte dit si l'outil est dans OBS ou dans une Scène Hark!.
- Accueil, nouvelle carte **File des alertes** : ce qui est à l'écran, ce qui attend, la dernière alerte, et les boutons Pause,
  Passer et Vider. La ligne Alertes quitte « Infos des outils », et la partie « En direct » disparaît des réglages
  d'Alertes et de Tipeee. « Vider » rejoint la ligne Tipeee de l'accueil ; l'état de sa connexion et le dernier événement
  reçu sont dans l'encadré « Connexion ».
- Un don Tipeee qui attend la fin d'une alerte Twitch est compté dans l'attente, et « Vider » l'oublie aussi.
- Accueil : déplacer un conteneur à la souris ne change plus la place d'un outil en pause.
- Menu : une seule page **Overlays**, avec deux onglets, « Dans OBS » et « Scène Hark! ».
- Un seul mot par chose : « outil » partout à la place de « plugin », et « mise en page » pour ce qu'on compose dans la
  Scène Hark!.
- Au clavier : l'ordre des sections de Fin de live se change avec ↑ et ↓, la musique de Chillhop se lance avec Entrée, et
  le bouton en cours reste sélectionné quand une liste se met à jour. Boutons et fenêtres mieux nommés pour les lecteurs
  d'écran, statut « échec » du journal de sécurité plus lisible.
- Une couleur refusée est expliquée en toutes lettres, et la direction ou la durée d'un dégradé reste dans ses limites.
- Tipeee : le service choisi et le pseudo saisi ne reviennent plus à l'ancien réglage avant l'enregistrement.
- Messages plus justes : copie du rapport qui échoue, nouvel essai de connexion à OBS, Tipeee qui parlait d'une adresse
  au lieu d'une clé API, réglage d'estompage du Chat, doublon possible entre Raids et Fin de live.

## 0.7.15 — scène automatique, résumé de fin de live et assistant de démarrage (24 décembre 2026)

- Scène Hark!, nouvelle **scène automatique** : une seule source dans OBS, qui change de mise en page selon la scène
  affichée. Chaque mise en page se lie à une ou plusieurs scènes d'OBS, et l'une d'elles peut servir partout ailleurs. Un
  overlay présent dans les deux mises en page est déplacé sans être rechargé : le chat garde ses messages. Les scènes
  Hark! déjà posées dans OBS ne changent pas. Un délai en millisecondes cale le changement sur le point de transition
  d'un stinger.
- Changement de scène dans OBS suivi dès le début de la transition, et non plus à la fin (scène automatique, versions
  « selon la scène », macros).
- **Résumé de fin de live** en haut de l'accueil, pendant 24 heures ou jusqu'à « Fermer » : durée, spectateurs, followers,
  abonnements, bits, raids et chat, comparés à tes derniers lives, avec un bouton pour le copier. Les lives précédents ont
  le leur dans « Tes lives ». Hark! ne garde que des chiffres, aucun pseudo.
- **Assistant de démarrage** : à la première ouverture, une seule fenêtre guide pas à pas (compte Twitch, OBS, choix des
  outils, premier overlay, fausse alerte). On peut le quitter et le reprendre ; il revient depuis Paramètres › Connexions.
- Dupliquer une mise en page garde son format (vertical, 1440p…).

## 0.7.14 — répétition générale et macros (23 décembre 2026)

- Nouveau plugin **Macros** (page Mes outils, à installer) : « quand… » puis des actions dans l'ordre. Déclencheurs : raid,
  follow, abonnement, réabonnement, abonnements offerts, bits, début et fin du live, scène affichée, ou un bouton sur
  l'accueil. Actions : message, scène, source, son d'OBS, son / image / texte à l'écran, attente, compteur. Quatre modèles
  pour commencer. « Essayer » n'écrit pas dans le chat, et un journal montre ce que chaque macro a fait.
- Accueil, nouvelle carte **Répétition générale** : un faux live d'une minute (début, follow, abonnements, bits, points de
  chaîne, raid, fin) pour voir tes overlays réagir dans OBS sans passer en direct. Elle vérifie aussi l'historique des lives
  et montre l'annonce Discord prévue. Rien n'est envoyé sur Twitch ni sur Discord. Impossible à lancer en live, et elle
  s'arrête si ton live commence. Le chat et les actions de tes récompenses n'en font pas partie.
  Les outils d'un autre auteur, ou modifiés à la main, sont laissés de côté.

## 0.7.13 — historique des lives et annonce Discord (23 décembre 2026)

- Nouveau plugin **Annonce Discord** (page Mes outils, à installer) : un message dans ton salon quand le live commence, avec
  titre, catégorie et lien, et la mention de ton choix. Une seule annonce par live, même après un redémarrage ou une coupure
  courte. L'adresse du salon reste sur ton PC, hors des sauvegardes. Les événements de test n'envoient rien.
- Accueil, nouvelle carte **Tes lives** : durée, pic observé, moyenne de spectateurs et évolution des followers de chaque
  live, avec les totaux de la semaine, du mois et depuis le début. L'historique commence à ton prochain live et ne contient
  aucun pseudo. Hark! doit être ouvert pendant le live : ce qu'il n'a pas pu mesurer est indiqué.
  - Une panne de Twitch, un redémarrage de Hark! ou le passage de minuit ne coupent pas un live en deux.
  - L'historique entre dans les sauvegardes ; en restaurer une ne fait perdre aucun live récent.

## 0.7.12 — reprise des overlays, « Avant le live », sauvegardes et alertes (23 décembre 2026)

- Accueil, nouvelle carte **Avant le live** : Twitch, bot, OBS, outils et overlays vérifiés d'un coup d'œil, ce qui demande
  ton attention en premier. « Cocher pour moi » active le rafraîchissement au changement de scène sur les sources de Hark!
  déjà dans OBS. Un cadre nettement plus petit que conseillé est signalé, jamais modifié (« C'est voulu » pour le taire).
- **Sauvegardes automatiques** : une copie de tes réglages par jour s'ils ont changé, les sept dernières gardées et
  restaurables en un clic (page Sauvegarde). Jamais tes connexions Twitch. Désactivables.
- **Alertes pendant le live** en haut de l'accueil : débit qui chute, images perdues (connexion, encodeur ou carte
  graphique), reconnexion. Chacune dit quoi faire et disparaît seule une fois le problème passé. Notées dans le journal.
- Accueil en demi-écran : les textes de « Infos des outils » et « Ta chaîne » ne se chevauchent plus dans les cartes étroites.
- Changement de scène dans OBS : avec « Rafraîchir le navigateur quand la scène devient active » (cochée d'office depuis
  la 0.7.11), les overlays reprennent où ils en étaient au lieu de repartir vides.
  - Chat : les derniers messages réapparaissent aussitôt, sans rejouer leur animation ; ceux que la modération a effacés
    ne reviennent pas.
  - Alertes et Tipeee : l'alerte en cours finit son temps à l'écran et son son reprend en route. La lecture à voix haute
    est relue si elle n'avait pas pu finir.
  - Points de chaîne (carte, image, texte, son) et carte des raids : même reprise.

## 0.7.11 — bouton I/O, halos, raids et générique de fin (21 décembre 2026)

- Bouton I/O dans la barre du haut (accueil et panel) : arrête Hark! sans le relancer. Dans OBS, le script a un
  nouveau bouton « Démarrer Hark! » (Outils › Scripts › hark.lua) pour le rallumer sans redémarrer OBS.
- Halos et ombres coupés par le bord de leur cadre (scène Hark! et sources OBS) : la grande carte des raids a un cadre
  plus grand (1200×520) et son halo ne dépasse plus la place libre ; badges un peu plus hauts avec plus de marge pour
  l'ombre du style « carte » ; ombre de la carte des points de chaîne ajustée. Les tailles s'appliquent aux overlays
  ajoutés ensuite : agrandis les cadres déjà placés si leur halo est coupé.
- Raids : dans l'aperçu du panel, une nouvelle animation de la carte ne se joue plus deux fois.
- Raids : le décompte d'un raid lancé depuis Hark! s'affiche aussi sur une carte chargée (ou rechargée) après le
  lancement, au lieu de n'apparaître que sur les cartes déjà ouvertes à ce moment-là.
- Fin de live : le générique repart du début, avec le récap à jour, chaque fois que sa scène passe à l'antenne, seul ou
  dans une scène Hark!.
- Chillhop : dans le style « Vinyle », la pochette tourne de nouveau (elle restait immobile après l'animation d'entrée).
- Les sources ajoutées dans OBS par Hark! (overlays et scènes Hark!) ont d'office « Rafraîchir le navigateur quand la
  scène devient active ». Pour les sources déjà en place, coche-la dans leurs propriétés.

## 0.7.10 — jeux des viewers et sécurité du chat (19 décembre 2026)

- Nouveau plugin **Jeux des viewers** (à installer depuis l'accueil) : roue de la fortune à remplir soi-même, tirage au
  sort, dés, duels, pile ou face, machine à sous, roulette, course d'animaux et dernier survivant. Les viewers jouent
  depuis le chat, tout est animé et sonorisé à l'écran, avec des jetons fictifs à gagner et à miser.
- Nouveau plugin **Sécurité du chat** (à installer depuis l'accueil) : ferme le chat aux non-followers ou aux
  non-abonnés à la fin du live et le remet comme avant au suivant ; efface les propos interdits (tes mots, et des listes
  fournies : propos haineux, menaces, insultes, arnaques), les liens, le spam et tes infos privées, et te prévient sur
  l'accueil, dans le panel et dans un dock d'OBS avec un son ; « Forteresse » verrouille le chat en un clic, ou tout seul
  pendant une attaque. Démarre en mode essai : il signale sans toucher au chat. **Reconnecte ton compte Twitch** depuis
  l'accueil : trois autorisations de modération s'ajoutent.
- Points de chaîne 1.2.0 : action « Jouer à un jeu » (partie offerte, participation au tirage, ou jetons).
- Alertes et Tipeee : un tip reçu à la même milliseconde qu'une alerte Twitch s'affichait par-dessus au lieu d'attendre son
  tour.

## 0.7.9 — plugins enrichis et sécurité (19 décembre 2026)

- Sécurité (audit) : une adresse de média visant un dossier (`/plugins/<id>/media/..%2f`) faisait planter Hark!
  depuis n'importe quelle page web ouverte dans le navigateur ; elle répond maintenant « Introuvable ».
- Sécurité : l'état d'OBS, la liste des outils et des thèmes, le compte Twitch, le bot, les chemins des dossiers et
  les mises à jour ne sont plus lisibles par les pages des plugins (accueil et panel seulement).
- Sécurité : les pages des plugins reçoivent une politique de contenu (CSP) : aucun script venu d'un site, pas
  d'objet ni de formulaire vers un site, affichage en cadre réservé à Hark!. Voir DOC-PLUGINS.md.
- Sécurité : sans Deno (Hark! lancé avec Node.js), les plugins ne se lancent plus, car Node ne sait pas leur couper
  le réseau. Le cœur démarre quand même et l'explique dans le journal.
- Sécurité : au tout premier lancement, un plugin n'est accepté d'office que si tout son dossier est identique à la
  copie officielle (et plus seulement son plugin.json).
- Sécurité : une sauvegarde ne peut plus glisser un fichier `….secret.json.` (point ou espace final) que Windows
  aurait enregistré comme un vrai `….secret.json`.
- Sécurité : les gabarits des thèmes ne peuvent plus appeler une adresse par `image-set(`, `image(`… ni se
  superposer à l'accueil (`position: fixed` / `absolute`, `z-index` de 100 ou plus).
- File d'attente, refonte : la file se pilote en direct depuis le panel (barre toujours visible avec Suivant, Terminer
  la partie, Ouvrir / Fermer, Vider ; chaque nom avec son rang, son temps d'attente, Appeler, Monter, Retirer, et le
  glisser-déposer pour changer l'ordre). La carte de l'accueil a ses boutons Suivant et Ouvrir / Fermer.
- File d'attente : plusieurs joueurs à la fois (« joueurs par partie », ou « !next 3 ») ; pseudo de jeu avec
  « !join Pseudo#1234 », montré au streamer seulement ; règles d'inscription (tout le monde, followers depuis N jours,
  abonnés), une participation par live, délai avant de revenir ; absents remis en fin de file (ou retirés) s'ils
  n'écrivent rien dans le chat en N minutes, et remplacés ; historique de ceux qui ont joué pendant le live.
- File d'attente : tous les messages se règlent, avec les variables et conditions de Hark! (`{user}`, `{place}`,
  `{taille}`, `{suivant}`… `{si}…{fin}`). À l'écran : joueurs en cours mis en avant, étoile des abonnés, temps
  d'attente au choix, noms qui arrivent et partent en glissé ou en fondu. Nouvelles autorisations : début du live
  (historique) et lecture des follows (règle « followers »).
- Fin de live : quatre nouvelles animations en plus du défilement : pages (une section à la fois, en fondu ou en
  glissé), mur de noms, cartes avec l'avatar Twitch de chacun, bandeau horizontal ; machine à écrire pour les titres. À la
  fin : boucle, arrêt sur la fin ou fondu, puis changement de scène OBS si tu veux.
- Fin de live : les sections se rangent par glisser-déposer, se renomment et ont leur emoji. Nouvelles sections :
  premiers arrivés, top chatteurs, récompenses les plus utilisées, compteurs du live (plugin Compteurs) ; durée du live
  dans les chiffres.
- Fin de live : musique de fond (volume, fondu avec la fin du générique) ; le générique repart quand OBS passe sur la
  scène choisie ; message de remerciement avec les variables et conditions de Hark! (`{duree}`, `{pic}`, `{top}`…) et
  message quand tu lances un raid ; aperçu avec des noms fictifs tant que le live est vide. Tes anciens réglages
  (sections masquées, boucle) sont repris.
- Points de chaîne : les récompenses se créent et se règlent depuis Hark! (titre, coût, couleur, délai, limites par
  live et par viewer, texte demandé), et s'activent, se désactivent ou se mettent en pause en un clic. Twitch ne
  laisse Hark! modifier que les récompenses qu'il a créées : celles faites sur Twitch restent réglables sur Twitch.
  **Reconnecte ton compte Twitch** (accueil) pour donner la nouvelle autorisation « gérer les récompenses ».
- Points de chaîne : une récompense peut n'être active que sur certaines scènes OBS ou pendant les N premières
  minutes du live ; toutes se mettent en pause sur la scène « Pause » de ton choix.
- Points de chaîne : chaque récompense enchaîne ses actions dans l'ordre (message, scène ou source OBS avec retour
  arrière, son / image / texte, attente, compteur + 1, vote au sondage, rejoindre la file d'attente). Validation à la
  main (panel et accueil, Refuser rembourse), et remboursement automatique si une action échoue.
- Points de chaîne : messages avec les variables et conditions de Hark! (`{user}`, `{reward}`, `{input}`, `{cost}`,
  `{fois}`, `{si}…{fin}`) ; carte « X a utilisé Y » à l'écran (avatar, coût, texte du viewer ; position, animation,
  couleurs) ; statistiques du live (utilisations, points dépensés, récompenses les plus utilisées) sur le panel et
  l'accueil. Tes anciennes cartes sont reprises telles quelles.
- Raids : message de bienvenue avec les variables et conditions de Hark! (`{si viewers >= 50}…{fin}`, `{fois}` pour un
  habitué, `{titre}` de son live) ; grand raid à partir de N viewers : grande carte qui pulse, titre, texte et son à part.
- Raids : la carte du raideur montre le titre de son live et son dernier clip, en trois styles (carte, bannière, minimal)
  et quatre animations.
- Raids : historique des raids reçus avec le nombre de raids de chacun et les fidèles ; boutons « Shoutout » et « Raid
  retour ». Les shoutouts attendent leur tour (Twitch : un toutes les 2 minutes) au lieu d'être perdus, et les modos
  ont « !so pseudo ».
- Raids : lance tes raids depuis Hark! (habitués en live, même jeu, recherche), avec un message dans le chat et un compte
  à rebours à l'écran ; annulation depuis le panel ou l'accueil.
- Raids : mode protection (désactivé par défaut) : après un raid suspect (chaîne du raideur ou premiers à écrire aux
  comptes tout neufs), le chat passe en mode followers N minutes. **Reconnecte ton compte Twitch** pour les nouvelles
  autorisations (lancer un raid, modes du chat).
- Sondages : en plus des sondages du chat, vrais sondages de Twitch (avec points de chaîne au choix) et prédictions
  (verrouiller, choisir le gagnant, annuler), lancés depuis le panel ; l'overlay suit aussi ceux lancés sur Twitch. Pour
  les chaînes affiliées ou partenaires ; **reconnecte ton compte Twitch** pour les nouvelles autorisations.
- Sondages : sondages préparés, lancés en un clic depuis le panel ou l'accueil ; boutons de l'accueil pour arrêter,
  prolonger d'une minute, relancer le dernier ; les abonnés peuvent compter plus ; résultats gardés.
- Sondages : à l'écran, temps restant en barre, disposition en cartes, animations d'arrivée et des barres, gagnant mis en
  avant (halo, grossit, confettis).
- Fin de live : section « Sondages » du générique (questions et gagnants du live).
- Tipeee : jusqu'à trois paliers d'alerte selon le montant (texte, image, son et durée à part) ; lecture des messages à
  voix haute avec les voix de Windows (montant minimum, filtre de mots) ; remerciement dans le chat.
- Tipeee : onglet « Dons reçus » (totaux du live, du mois, depuis une date, plus gros don ; historique avec « Rejouer »)
  et variables `{tipeee:live}`, `{tipeee:dernier}`… dans Commandes. État de la connexion et dernier événement reçu visibles
  dans l'onglet et sur l'accueil ; une connexion morte sans prévenir (PC sorti de veille) est maintenant relancée.
- Alertes et Tipeee : pause, passer l'alerte en cours et vider la file, depuis l'onglet et l'accueil. Les alertes des deux
  plugins passent dans la même file et ne se superposent plus (réglage dans Tipeee).
- Plugins : un plugin peut proposer des actions à ceux qui dépendent de lui (route POST `{ shared: true }`, appelée avec
  `hark.dependencies.call`) ; Compteurs (ajouter), Sondages (voter) et File d'attente (rejoindre) en proposent. Les
  erreurs de `hark.twitch.helix` portent le code HTTP de Twitch (`err.status`). Voir DOC-PLUGINS.md.
- Plugins : nouvel événement `channel.raid.out`, les raids lancés par la chaîne (voir DOC-PLUGINS.md).
- Réglages des plugins : un champ de message peut afficher ses erreurs (`{si}` sans `{fin}`…) et ses variables
  inconnues pendant la saisie (option `vars` de HarkForms, voir DOC-PLUGINS.md).
- Infos de stream : les infos lues sont gardées 10 secondes et une même recherche de catégorie une minute
  (30 recherches par minute au plus) : une page web qui appellerait ces adresses en boucle n'use plus le quota de
  l'API Twitch. Un changement fait sur Twitch ou depuis Hark! est toujours relu tout de suite.

## 0.7.8 — plus fluide (18 décembre 2026)

- Couleurs : un seul aperçu cliquable par couleur (la couleur, ou le dégradé). Il ouvre une fenêtre avec Uni ou
  Dégradé, les deux couleurs (et un bouton pour les inverser), la direction, et une animation du dégradé :
  défilement, reflet brillant ou rotation, avec sa vitesse. Valable pour tous les outils.
- Moitié d'écran : reconnue d'après la largeur de ton écran (fenêtre de 62 % de l'écran au plus), et non plus à un
  nombre de pixels fixe : la bonne mise en page sur un écran 1080p, 1440p ou 4K.
- Chat : en moitié d'écran, l'aperçu ne rétrécit plus jusqu'à devenir minuscule ; il prend la moitié de la hauteur.
- Chat, partie Général plus légère : un encadré de trois phrases réglables (disparition des messages, nombre de
  messages affichés, et nouveau : le prochain message à partir s'affiche estompé, à l'opacité choisie).
- Chat : la chaîne lue peut changer d'une version à l'autre.
- Chat : dans chaque partie des réglages, les réglages sont rangés par catégorie dans des encadrés (Disposition,
  Police, Fond…). « Masquer les commandes !xxx » rejoint l'encadré des messages du Général.
- Chat : plus de noir sur noir. Une couleur de texte, d'événement ou de pseudo trop proche du fond des bulles passe
  d'elle-même en noir ou en blanc (fond opaque à 50 % ou plus ; les dégradés choisis restent tels quels). Idem sur
  la teinte d'un message mis en avant ; les messages animés (bits) s'écrivent en blanc ombré, comme sur Twitch.
- Alertes et Tipeee : réglages rangés en encadrés comme le chat. Durée, volume, message du viewer et montant minimum
  deviennent des phrases réglables ; chaque alerte a ses encadrés « Texte et image » et « Son ».
- Alertes et Tipeee : levier « Garder l'alerte affichée dans l'aperçu » sous chaque type d'alerte. L'alerte reste à
  l'écran et suit les réglages en direct, le temps de les ajuster (aperçu du panel seulement, jamais dans OBS).
- Accueil personnalisable : le titre de chaque conteneur est une liste pour y afficher un autre visuel (Ta chaîne,
  Infos des outils, Détails techniques, la page d'accueil d'un outil) ; en choisir un déjà affiché échange les deux.
  « Disposer l'accueil » déverrouille la grille, comme les docks d'OBS : on déplace un conteneur par sa poignée
  (il suit la souris, son emplacement d'arrivée est en surbrillance et les autres glissent en direct), on change
  sa largeur et sa hauteur par son coin, on en ajoute ou on en retire. La disposition est enregistrée par Hark!
  (la même dans le dock d'OBS et le navigateur) et fait partie des sauvegardes.
- Accueil : le bandeau de bienvenue (y compris celui d'un thème) est masqué d'office, la place va aux conteneurs.
  Il revient depuis Paramètres › Apparence › Accueil.
- Commandes : conditions dans les réponses ({si count > 10}…{sinon si …}…{sinon}…{fin}, avec =, !=, >, <, contient, et / ou),
  builder (variables fréquentes en un clic, menu de toutes les variables avec recherche, complétion en tapant « { »,
  « + Condition… » écrit la condition, les erreurs s'affichent en direct), liste des commandes plus large,
  commandes repliées sur une ligne de résumé et réglages en encadrés (Réponse, Qui et quand, Action OBS). Nouvelles variables :
  {role}, {viewers}, {live}, {heure}, {date}, {random:pile|face}, et avec d'autres plugins {compteur:nom} (Compteurs), {file} et
  {place} (File d'attente), {musique} et {artiste} (Chillhop) : vides et signalées tant que le plugin manque.
- Commandes : anti-spam commun aux réponses et aux messages auto (écart entre deux messages, plafond par 30 secondes,
  file limitée : le surplus est ignoré plutôt que d'inonder le chat) et statistiques d'utilisation (utilisations, refus pour
  délai, dernier usage, messages auto envoyés).
- Messages auto : mode « Rotation » (à tour de rôle, dans l'ordre de la liste, avec un intervalle commun) et message réservé à
  une scène OBS.
- Commandes : nouvelle section « Autres plugins » qui liste les commandes du chat de Compteurs, File d'attente, Sondages et
  Chillhop ; un doublon avec l'une d'elles est signalé, et celles ouvertes à tous apparaissent dans {commands}.
- Compteurs, refonte : anti-doublon (deux « !mort » de deux modos à quelques secondes ne comptent qu'une fois, délai réglable),
  « !mort annule » et bouton Annuler, « !mort +5 » / « !mort -2 », et deux valeurs par compteur : le total et celle du live
  ({session}, remise à 0 au début de chaque live, au choix). Un compteur peut avancer tout seul sur une récompense de points de
  chaîne, un follow, un sub (offerts compris), des bits (par tranche) ou un raid, avec son propre message. Les messages acceptent
  les conditions ({si value >= 100}…{fin}). Boutons + / − sur l'accueil. Panel en cartes (valeur et + / − toujours visibles,
  réglages en encadrés Valeur, Chat, Automatique, Affichage). Overlay : icône et couleurs par compteur, disposition en grille,
  valeur du live affichable, et animation au choix (saut, éclat, secousse, chiffres qui défilent).
  Compteurs demande une nouvelle autorisation après la mise à jour (événements Twitch et liste des récompenses).
- Objectifs : l'objectif libre peut suivre un compteur de Compteurs (son total ou sa valeur du live) : « !pompes », les boutons
  de l'accueil ou une récompense font avancer la barre. Sans Compteurs, il reste à la main.
- Compteurs : limites facultatives (jamais en dessous de 0, jamais au-dessus de 100…) ; à la limite, la commande ne fait rien.
- Objectifs, refonte : autant d'objectifs que tu veux (12 au plus), chacun avec sa source OBS (?goal=identifiant ; les
  adresses follows, subs, bits et custom ne changent pas et les réglages sont repris). Sources : followers, abonnés (en
  nombre, ou en points comme Twitch : niveau 2 = 2, niveau 3 = 6), bits, dons Tipeee (live, mois, depuis une date,
  total), objectif créé sur Twitch, un compteur, ou à la main. Paliers successifs (100 → 150 → 200, avec une récompense
  facultative pour chacun, et « puis tous les N » sans fin) : la barre passe au suivant, avec des repères au choix.
  Palier franchi : célébration (la barre brille, confettis, son) et message facultatif dans le chat. Commande
  « !objectif » au choix. Accueil : une barre par objectif, + / − pour ceux à la main. Panel en cartes (progression et
  + / − toujours visibles, réglages en encadrés Source, Paliers, Chat, Affichage). Overlay : texte en modèle ({restant},
  {pourcent}, {palier}…), animation au choix quand la barre avance (glisse, rebond, nombres qui défilent).
  Objectifs demande une nouvelle autorisation après la mise à jour (chat, objectifs Twitch).
- Tipeee : les tips reçus sont gardés 13 mois (date, pseudo, montant), pour les objectifs de dons.
- Twitch : nouvelle autorisation facultative « lire tes objectifs Twitch » (reconnecte ton compte pour t'en servir).
- Plugins : le moteur des messages de Commandes (variables et conditions) passe dans le cœur, pour tous les plugins
  (hark.template côté serveur, /core/template.js côté pages), et les cartes de l'accueil peuvent avoir des boutons
  (hark.on("home:action")).
- Plugins : un plugin peut lire les données qu'un plugin dont il dépend partage (hark.dependencies.read, routes GET
  { shared: true }), et annoncer ses commandes du chat aux autres (hark.chat.commands).
- Mes outils : une dépendance facultative manquante affiche « Fonctionnalités limitées » sans ranger l'outil dans « À vérifier ».
- Mes outils : chaque outil est dans sa carte encadrée, un peu plus claire que le fond, pour bien les distinguer.
- Plugins : dépendances entre plugins (« dependencies » dans plugin.json). Quand un plugin dont un outil se sert
  n'est pas installé ou est en pause, l'outil est marqué « Fonctionnalités limitées » dans Mes outils (et compte
  parmi ceux « À vérifier »), son onglet du panel l'annonce avec la liste des plugins nécessaires, et les réglages
  concernés sont grisés. Hark! prévient aussi avant d'installer un tel outil, et avant de mettre en pause ou de
  désinstaller un plugin dont un autre se sert. Le code et les pages du plugin sont prévenus de chaque changement
  (hark.dependencies, Hark.dependencies()) pour couper eux-mêmes la partie concernée.

## 0.7.7 — cœur plus solide (18 décembre 2026)

- Twitch : si la connexion échoue au lancement (réseau pas encore prêt quand OBS démarre Hark!, panne de Twitch),
  Hark! réessaie seul, de plus en plus espacé (jusqu'à 5 minutes), au lieu d'attendre un redémarrage.
- Twitch : un appel sans réponse est abandonné au bout de 15 s, et « trop de requêtes » est suivi d'une attente
  puis d'un nouvel essai. Un appel bloqué ne retient plus les suivants.
- Twitch : un événement envoyé deux fois n'est traité qu'une fois (plus d'alerte en double). Un abonnement
  retiré par Twitch est refait seul ; si le compte a été délié, l'accueil demande de le reconnecter.
- Twitch : le jeton est vérifié toutes les heures, comme Twitch le demande (compte principal et bot du chat).
  Un compte délié depuis Twitch est repéré même pendant un moment calme.
- Twitch : un événement qu'un outil attend mais que Twitch refuse d'envoyer (autorisation manquante, panne) est
  affiché dans Paramètres → Connexions avec sa raison, et la pastille Twitch de la barre du haut passe au rouge.
- Twitch : quand le temps réel est coupé à répétition (panne), les nouveaux essais s'espacent (5 s, 10 s, 20 s…
  jusqu'à 2 minutes) au lieu de revenir toutes les 5 s.
- Journal : `server.log` passe dans `server.1.log` puis `server.2.log` au-delà de 5 Mo (20 Mo au plus en tout).
  Un plugin écrit 120 lignes par minute au plus ; au-delà, une seule ligne dit combien ont été ignorées.
- Journal : les messages du tout début du lancement ne se retrouvent plus dans `server-precedent.log`, et restent
  dans `server.log` si Hark! plante avant d'avoir démarré.
- Correction : un texte long (réglages d'un outil de plus de 64 Ko) pouvait perdre des accents ou des emojis.
- Développement : `tools/test-core.js` (journal, lecture des requêtes) ; `test-twitch` teste aussi réseau absent,
  Twitch muet, « trop de requêtes », jeton refusé, abonnements refusés et coupures à répétition.

## 0.7.6 — nouvelle interface (17 décembre 2026)

- Panel : nouvelle présentation, pensée pour un écran entier ou une moitié d'écran. Fond sombre adouci, menu plus
  simple, barre du haut compacte avec l'état de Twitch, d'OBS et du live.
- Panel : les réglages d'un outil s'affichent une partie à la fois (liste à gauche), avec l'aperçu toujours visible à côté.
  Sur une moitié d'écran, le menu se réduit aux icônes et l'aperçu passe au-dessus des réglages.
- Panel : interrupteurs à la place des cases à cocher, textes d'aide plus lisibles, une seule barre de défilement.
- Menu : « Pilotage » et « Raccourcis » restent en haut, « Paramètres » et « À propos » sont en bas, toujours visibles.
- **Paramètres** : Connexions, Sauvegarde, Apparence et Serveur sont réunis sur une page, en onglets.
- La version de Hark! est dans la barre du haut, sur toutes les pages. Un clic ouvre « À propos ».
- Accueil : trois cartes de même taille en haut. **Infos du stream** (une mini-carte par pré-réglage, avec la jaquette du jeu :
  « Régler » l'envoie sur Twitch, le crayon le modifie), **Ta chaîne** (chiffres et derniers événements) et **Infos des
  outils** (sondage avec ses résultats, file d'attente, compteurs). Juste dessous, les **détails techniques**, dont le titre
  résume le débit et les images perdues pendant un live.
- Accueil : plus de bloc « Actions rapides », et les outils n'y affichent plus que ce qui sert pendant un live.
- Infos de stream : les « profils » s'appellent maintenant « pré-réglages ». Le formulaire complet est dans la page de l'outil.
- Accueil : le message de bienvenue est masqué ; il se réaffiche dans Apparence. La mise en route tient en une ligne.
- Mes outils : une ligne par outil, avec sa place dans OBS, « Régler » et l'interrupteur. Version, autorisations et
  désinstallation sont derrière « ⋯ ».
- Scène Hark! : l'éditeur prend toute la page, en trois colonnes : éditeur et mise en page à gauche, aperçu au milieu,
  overlays et leurs réglages à droite. Sur une moitié d'écran, les deux panneaux passent sous l'aperçu,
  qui reste visible pendant les réglages.
- Scène Hark! : le fond tiré d'OBS est une **image figée** (« Actualiser l'image » la reprend), et peut montrer **une seule
  source** de la scène : plus d'overlays en double pendant qu'on les place.
- Accueil : mêmes champs et interrupteurs que le panel sur toutes les pages, éditeur de la scène Hark! compris.
- Correction : l'aperçu des alertes restait sur fond blanc en mode sombre.
- Correction : dans l'éditeur de la scène Hark!, choisir un overlay qui dépasse du bas décalait l'aperçu.
- Chat : l'aperçu tient en entier dans la colonne, au lieu de dépasser de l'écran.
- Thèmes : nouvelles variables `--field`, `--active`, `--on-active`, `--live`, `--side`. Les thèmes existants restent compatibles.
- Plugins : `data-section="Titre"` et `HarkForms.sections` pour ranger une page de réglages en parties (DOC-PLUGINS.md, § 10).
- Accueil et panel : des icônes au trait, de la couleur du thème, remplacent les emojis des boutons, des événements et des
  états. Les outils gardent leur emoji.
- Plugins : `hark.home.set` accepte des barres (`bars`) ; `hark.home.actions` n'a plus d'effet (DOC-PLUGINS.md).
- Plugins : `data-icon="save"` ajoute une de ces icônes à un bouton (DOC-PLUGINS.md).
- Développement : icônes de Lucide (licence ISC, voir NOTICE) dans `/core/icons.css`, fabriqué par `tools/icons.js`.
- Développement : les champs de formulaire viennent d'Oat (licence MIT, voir NOTICE), dans `/core/oat.css`.

## 0.7.5 — cœur allégé (16 décembre 2026)

- Développement : la page d'accueil sort de `server.js` (`assets/home/home.html`, `assets/home/home.js`), assemblée
  avec le panel par `core/pages.js`. Rien ne change à l'écran. La fabrication refuse maintenant tout fichier de
  `server/assets` oublié dans sa liste.
- Développement : la connexion Twitch et les événements en temps réel sont dans `core/twitch.js`, les messages du chat
  dans `core/chat.js`. Nouveau test `tools/test-twitch.js` (faux Twitch, rien ne sort de l'ordinateur), dans la CI.
- Développement : les actions de l'accueil sont rangées par sujet dans `server/routes/` (plugins, OBS, scène Hark!,
  thèmes, Twitch, système), avec les réponses et contrôles communs dans `core/http.js`, les adresses dans
  `core/addresses.js` et les mesures dans `core/stats.js`. `server.js` passe de 2 440 à environ 400 lignes. Nouveau test
  `tools/test-routes.js`, dans la CI.
- Développement : la gestion des plugins est découpée par sujet (`core/plugin-*.js` : contrôle de `plugin.json`,
  processus, autorisations, pages, versions, plugins officiels). `plugins.js` passe de 1 186 à environ
  360 lignes. Nouveau test `tools/test-plugins-core.js`, dans la CI.
- Développement : le code écrit plusieurs fois n'existe plus qu'à un endroit. Connexion Twitch du compte et du bot :
  `core/twitch-auth.js` ; installation des plugins et des thèmes : `core/packages.js` ; fichiers JSON :
  `core/files.js` ; outils de l'accueil et du panel : `assets/shell/dom.js` ; alertes d'Alertes et de Tipeee :
  `/core/alerts.js`, `/core/alerts.css` et `/core/alerts-panel.js`. Nouveau test `tools/test-themes.js`, dans la CI.
- Plugins : `Hark.overlay`, `Hark.look`, `Hark.fromPanel` et `HarkForms.sourcesList` évitent de récrire dans chaque
  overlay les réglages, la police, le CSS personnalisé et les adresses (voir `plugins/README.md`).
- Correction : la mémoire affichée sur l'accueil et le panel était bien trop haute (environ 800 Mo au lieu de 300 avec
  tous les outils) : le programme commun à tous les outils était compté une fois par outil.
- Correction : dans une scène Hark!, le chat suit maintenant la version prévue pour la scène d'OBS en cours, comme les
  autres outils.
- Correction : mettre un outil en pause pendant qu'une de ses pages lui envoyait des données arrêtait tout Hark!
  quelques secondes plus tard. Les pages qui attendent la réponse d'un outil arrêté sont aussi prévenues tout de suite,
  au lieu de 15 secondes après.

## 0.7.4 — test de l'interface dans la CI (14 décembre 2026)

- Développement : **test de l'interface dans un vrai navigateur** (`tools/test-ui.js`, Chrome ou Edge sans fenêtre,
  sans dépendance) : l'accueil et ses onglets, le panel, chaque page des outils et l'éditeur de la scène Hark! ; il
  échoue sur toute erreur JavaScript. Lancé par la CI sur Linux.

## 0.7.3 — formats de scène, raccourcis et profils automatiques (14 décembre 2026)

- **Scène Hark! : formats** 1920×1080, 2560×1440, 1280×720 et **vertical 1080×1920**, au choix pour chaque mise en
  page (les overlays suivent ; « Ajouter à OBS » crée la source à la bonne taille).
- **Scène Hark! : alignement et raccourcis** : boutons pour aligner un overlay sur les bords ou le centre, Ctrl+Z /
  Ctrl+Y pour annuler / refaire, Ctrl+D pour dupliquer, Suppr pour retirer, Échap pour désélectionner.
- **Infos de stream 1.2.0** : un profil peut partir tout seul **au début ou à la fin du live** (par exemple un titre
  « hors live ») ; les profils épinglés (⚡, 6 au plus) ont leur bouton dans **Actions rapides** de l'accueil. Nouvelle
  permission (début et fin du live) : l'outil demande ton accord une fois.
- Plugins : `hark.home.actions` pour proposer des boutons dans « Actions rapides » (voir DOC-PLUGINS.md).

## 0.7.2 — scène Hark! : adapter le contenu et fond de l'aperçu (14 décembre 2026)

- **Scène Hark! : « Adapter le contenu à la taille du cadre »** (pour chaque overlay) : la page garde sa taille prévue
  et elle est agrandie ou réduite pour remplir le cadre, sans être déformée, comme une source redimensionnée dans OBS.
  Marche avec tous les outils.
- **Scène Hark! : fond de l'aperçu** pour placer les overlays par rapport au reste de la scène : l'image de la scène
  d'OBS choisie (reprise toutes les 3 secondes), ou une image du PC (gardée pour la mise en page, réduite à
  1920×1080). Opacité réglable. Le fond n'apparaît que dans l'éditeur, jamais dans le stream.
- **Éditeur de la scène Hark!** : leviers au lieu de cases à cocher ; options (aimant, aperçu, fond) au-dessus de
  l'aperçu ; sans aimant par défaut, Ctrl pendant le geste pour aimanter (le choix du levier est retenu) ; cadres des
  overlays réduits à leur bordure (plus d'étiquette ni de fond coloré, nom au survol).

## 0.7.1 — correctifs et bouton Redémarrer (14 décembre 2026)

- **Scène Hark!** : l'aperçu de l'éditeur est muet (une alerte ou la musique ne jouait plus pendant qu'on place les
  overlays) ; les overlays portent le même nom dans l'éditeur et dans la page de la scène.
- **Mises à jour** : une version publiée pendant que Hark! tourne s'annonce sans le redémarrer (vérification toutes les
  heures, et à l'ouverture de l'accueil si la dernière a plus de 15 minutes ; l'accueil ouvert est prévenu en direct).
- **Bouton « Redémarrer »** (↻) dans la barre du haut de l'accueil et du panel : Hark! s'arrête puis son lanceur le
  relance (script OBS, `Lancer Hark.bat`, `lancer-hark.sh`), et la page se recharge toute seule. Absent si Hark! a été
  lancé sans lanceur (il ne pourrait pas repartir seul) ; refusé pendant une mise à jour.
- Les cartes qui se replient s'ouvrent et se ferment en douceur, sur l'accueil, le panel et les pages des outils, y
  compris dans le dock d'OBS (pas avec « réduire les animations »).
- **Profils d'Infos de stream** : la liste des classifications du contenu vient de Twitch (une nouvelle classification
  ajoutée par Twitch est bien décochée par un profil qui ne la contient pas).
- Développement : plugin d'essai `tools/test-plugins/plantage-hark` pour essayer la relance automatique (refusé tant
  qu'un fichier `autoriser-test-plantage` n'existe pas dans le dossier de données).

## 0.7.0 — profils d'Infos de stream et scène Hark! (13 décembre 2026)

- **Profils d'Infos de stream** : enregistre tes infos (titre, catégorie, tags, langue, classification, contenu
  promotionnel) sous un nom, puis renvoie-les sur Twitch **en un clic** depuis la boîte de l'accueil. Un profil peut être
  lié à une **scène d'OBS** : passer sur cette scène l'envoie tout seul (pas au démarrage). Le plugin demande pour cela
  une nouvelle autorisation, « savoir quelle scène d'OBS est affichée », à accepter à la mise à jour.
- **Scène Hark!** (menu Pilotage) : plusieurs overlays de tes outils (alertes, chat, objectifs, compteurs…) dans
  **une seule source** d'OBS en plein écran (1920×1080). Place-les et redimensionne-les à la souris sur un aperçu en
  direct (aimant sur une grille, les bords et le centre), choisis leur version d'affichage, l'ordre et ceux qui sont
  visibles. Plusieurs mises en page (« Jeu », « Discussion »…), chacune avec sa propre adresse, et « Ajouter à OBS »
  pour créer la source dans la scène voulue. Les changements arrivent dans OBS en direct, sans recharger les overlays.
  Les mises en page sont dans `scenes-hark.json` et dans les sauvegardes.
- Plugins : nouvelle autorisation OBS `"watch"` (lire la scène affichée, sans piloter OBS) et événement `obs:scene`.

## 0.6.1 — relance après un plantage et signalement (13 décembre 2026)

- **Hark! redémarre tout seul après une erreur** : lancé par OBS, `Lancer Hark.bat` ou `lancer-hark.sh`, il est relancé
  en 3 secondes au lieu de rester arrêté (« localhost n'autorise pas la connexion »). Trois plantages en 5 minutes : il
  reste arrêté, pour ne pas tourner en boucle. L'accueil affiche ensuite un avis, avec « Signaler le problème ».
- **Signaler un problème** (page À propos) : Hark! prépare un rapport à coller dans un signalement (versions, système,
  outils actifs, derniers plantages, fin du journal et de celui du lancement précédent), avec les jetons, clés, mots de
  passe, adresses e-mail et le nom du compte de l'ordinateur masqués. Copie, fichier .txt, ou lien vers GitHub.
- Le journal du lancement précédent est gardé (`server-precedent.log`) et chaque plantage est détaillé dans
  `plantages.log` (dossier de données ; jamais dans les sauvegardes).

## 0.6.0 — nouvelle interface et infos de stream (13 décembre 2026)

- **Corrigé** : désinstaller ou désactiver un outil pouvait arrêter Hark! d'un coup (« Erreur fatale : IPC channel is
  already disconnected », puis « localhost n'autorise pas la connexion »).
- **Nouveau plugin « Infos de stream »** (fourni, à installer depuis Mes outils) : règle le titre, la catégorie, les tags,
  la langue, la classification du contenu et le contenu promotionnel de ton live, **directement sur l'accueil**.
  Recherche de catégorie comme sur Twitch (suggestions pendant la frappe, jaquette, spectateurs estimés), tags
  suggérés propres au jeu choisi (ceux de ses lives, sans les tags génériques, de langue ou d'autres jeux) et proposés
  pendant la frappe, mise à jour en direct si tu changes tes infos ailleurs. Les réglages que Twitch n'ouvre pas
  aux autres applis (notification de live, rediffusion, live réservé aux abonnés) s'ouvrent sur Twitch en un clic.
  Il faut **reconnecter Twitch** une fois (nouvelle autorisation « gérer les infos de la chaîne »).
- Plugins : un plugin peut afficher une page sur l'accueil (`homePanel`), suivre les changements d'infos de la chaîne
  (événement `channel.update`) et connaître les autorisations Twitch accordées (`hark.twitch.broadcaster.scopes`).

- **Menu plus court** : Pilotage (Accueil, Mes outils, Dans OBS), puis **Raccourcis** vers les réglages des outils
  épinglés (5 par défaut, 📌 sur la carte de l'outil pour en ajouter ou en retirer), puis les réglages de Hark!.
- **Mes outils** remplace la page Plugins : une carte par outil avec un interrupteur, sa place dans OBS (« Dans Jeu »,
  « Pas encore dans OBS »…) et le bon bouton (Ajouter dans OBS, Régler, Examiner et activer). Recherche, filtres par
  rayon (À l'écran, Chat et bot, Interaction, Musique, Dons) et « À vérifier ». Version, mémoire, autorisations et
  désinstallation sont dans « Détails » ; l'installation depuis le dossier dans « Options avancées ».
- **Réglages en mode Simple ou Avancé** : l'essentiel d'abord (textes, images, sons, couleurs principales), la police,
  les réglages fins et le CSS en mode Avancé. Le choix vaut pour tous les outils. Recherche dans les réglages.
- **Accueil guidé** : une **mise en route** en 4 étapes (Twitch, OBS, choix des outils, premier outil dans une scène),
  avec le bouton de l'étape suivante ; elle disparaît une fois finie (ou avec « Masquer »). **Actions rapides** :
  tester une alerte, régler les alertes, ajouter dans OBS… Chaque bloc de l'accueil (Mise en route, Actions
  rapides, OBS, Activité du live, Détails techniques, Infos des outils) se replie d'un clic sur son titre, et Hark!
  retient ce qui est ouvert ; « Détails techniques » (processeur, mémoire, Hark! en détail) est replié au départ.
- Le message de bienvenue de l'accueil se ferme d'une croix ; il revient avec la case « Afficher le message de bienvenue » dans **Apparence**. La version de Hark! et le bouton « Connecter / Reconnecter Twitch » passent dans la barre du haut, et ce bouton n'apparaît que si c'est nécessaire. La version est un lien vers **À propos** ; une nouvelle version s'annonce dans la même bulle, et la mise à jour se lance depuis À propos, avec les nouveautés sous les yeux.
- Les **mises à jour** (avis, bouton « Mettre à jour », retour à la version précédente) passent de la page Sauvegarde à
  la page **À propos**, avec le point qui signale une nouvelle version.
- **Page Connexions** : Twitch, OBS et le bot du chat sur une seule page, avec leur état et le bon bouton ; une seule
  entrée « Connexions » dans le menu au lieu de deux. Le rappel « Connecte Twitch » ne fait plus doublon avec l'accueil.
- « Sources OBS » s'appelle maintenant « Dans OBS », et le « Tableau de bord » « Accueil ».

## 0.5.0 — alertes Tipeee (11 décembre 2026)

- **Nouveau plugin « Tipeee »** (à installer depuis l'accueil) : alertes animées pour les tips Tipeee, avec image,
  son, texte (`{name}`, `{amount}`, `{periode}`, `{message}` si public) et tip minimum ; mêmes réglages de style que
  les Alertes. Connexion en collant l'adresse du widget « Alerte de Tip » de Tipeee (Hark! en tire la clé). La clé
  reste sur le PC : jamais réaffichée, ni envoyée aux sources OBS, ni copiée dans les sauvegardes. TipeeeStream est
  aussi pris en charge (clé API ; follows, abonnements et hosts en option).
- **À propos : liste complète des tipeurs** : Hark! lisait seulement la liste « top » de Tipeee, qui n'en contient
  qu'une partie ; il lit maintenant aussi la liste de tous les tipeurs (sans doublon, anonymes exclus).
- **Plugins : secrets hors des sauvegardes** : un fichier `*.secret.json` du dossier de données d'un plugin n'est plus
  copié dans les sauvegardes, ni restauré depuis elles (documenté dans DOC-PLUGINS).

## 0.4.2 — sources OBS à jour (11 décembre 2026)

- **Sources OBS actualisées après une mise à jour** : à la première connexion à OBS dans une nouvelle version,
  Hark! actualise une fois ses sources navigateur (comme « Actualiser le cache de la page actuelle »). Les sources
  ouvertes avant la 0.4.1 gardaient sinon leurs anciens fichiers, jusqu'à une actualisation à la main (d'où la
  jaquette des badges toujours absente dans OBS sans les icônes). Seules les sources de Hark! sont touchées.

## 0.4.1 — finitions (11 décembre 2026)

- **Sources OBS à jour après une mise à jour** : une source ouverte dans OBS se recharge d'elle-même quand Hark! ou
  son plugin a changé. Jusqu'ici, elle gardait l'ancienne page jusqu'à un rafraîchissement manuel (d'où, par
  exemple, la jaquette du jeu des badges absente dans OBS alors qu'elle s'affichait dans l'aperçu).
- **Arrondis coin par coin** (Alertes, Badges, Chat, Chillhop, Compteurs, Objectifs) : une valeur commune, et le
  bouton ▾ à côté ouvre un réglage pour chacun des quatre coins.
- **Raids** : la carte affiche l'avatar du raideur (désactivable). Sans photo (aperçu, test), une pastille avec son
  initiale.
- **Tableau de bord** : chaque section s'ouvre en haut de la page, au lieu de garder le défilement de la précédente
  ou de descendre toute seule. Thèmes : la zone des cartes du tableau de bord s'appelle désormais `#dashboard-cards`.

## 0.4.0 — stabilité et confort (11 décembre 2026)

- **Plugins officiels installés depuis l'accueil mis à jour avec Hark!** (Objectifs, Raids, Sondages, File d'attente,
  Compteurs, Fin de live, Points de chaîne) : jusqu'ici, la mise à jour ne remplaçait que leur copie de référence et
  la copie installée restait à sa version d'origine (d'où, par exemple, les dégradés absents de leurs réglages). Au
  lancement, une copie non modifiée suit maintenant la nouvelle version ; une copie modifiée à la main est gardée.
  Les installations d'avant ce suivi sont mises à jour une fois, l'ancienne copie étant gardée dans
  `plugins-anciens` (dossier des données).
- **Tester un plugin depuis ses réglages** : bouton « 🧪 Tester » à côté de « Ajouter dans OBS », avec seulement les
  événements utiles à ce plugin, envoyés à lui seul. La section « Tester les overlays » du Pilotage est retirée.
- **Badges Twitch** : « Afficher la jaquette du jeu » marche aussi quand les icônes sont désactivées.
- **Réglages des plugins** : formulaire plus large sur les grands écrans (620 à 900 px), la barre de version tient
  sur une ligne ; les aperçus se font défiler quand leur contenu dépasse du cadre.
- **Chat** : emotes Twitch, 7TV, BTTV, FFZ et cheermotes en grande taille, nettes même agrandies.
- **Menu principal réductible** : bouton « « » en haut du menu pour ne garder que les icônes (nom au survol) et
  laisser plus de place au reste ; le choix est retenu pour l'accueil et le panel.
- **Points de chaîne** : chaque carte se lie à sa récompense par une liste « Quand un viewer utilise » (récompenses de
  ta chaîne), avec un état visible : trouvée sur Twitch et son prix, introuvable, ou déjà prise par une autre carte.
  Explication en haut de la page ; l'alerte « Points de chaîne » du plugin Alertes précise qu'elle vaut pour toutes.
- **Bot du chat** : le tuto précise qu’un numéro de téléphone est obligatoire sur le compte du bot pour qu’il puisse
  écrire dans le chat.
- **Connexion OBS** : le tuto « Activer le serveur WebSocket » ne se referme plus tout seul pendant la lecture
  (il n’était remis ouvert ou fermé qu’à chaque relevé de l’état d’OBS, toutes les 4 s).
- **Nouveautés dans Hark!** : la description de chaque version sur GitHub reprend sa partie du journal des versions,
  affichée mise en forme dans « Mise à jour » (Sauvegarde) avant d'installer.

## 0.3.1 — À propos et soutien (11 décembre 2026)

- **Bouton « Soutenez mon travail »** avec le logo Tipeee, discret, à côté de l'heure (accueil et panel).
- **« À propos »** dans le menu Pilotage : version, liens de Harkhenon (Twitch, GitHub, Tipeee), licence, et la liste
  des tipeurs. La liste est lue sur la page publique Tipeee à chaque lancement de Hark! et gardée dans
  `supporters.json` : sans réponse de Tipeee (hors ligne…), la dernière liste connue reste affichée.

## 0.3.0 — une source, un style par scène (11 décembre 2026)

Fin du chantier « moins de sources, un style par scène » (0.2.2 : versions, 0.2.3 : ajout dans OBS).

- **Version selon la scène** (à activer, plugin par plugin) : « 🔀 Selon la scène » sur l'onglet « Sources OBS », ou
  dans le menu « ⋯ » des réglages. Tu choisis les scènes de chaque version (« Jeu » → scènes Jeu et Pause…) : une
  seule source posée dans toutes tes scènes change de style toute seule quand tu changes de scène dans OBS.
- Les sources sans version choisie (la Principale) suivent la scène ; dans une scène sans version, elles affichent la
  Principale. Les sources d'une version précise (`?v=…`) ne changent jamais. Désactivé, rien ne change.
- Une scène ne mène qu'à une version. Les règles sont incluses dans les sauvegardes.
- L'onglet « Sources OBS » montre les scènes de chaque version (« Jeu (auto : Pause) »).
- Limites : la position et la taille restent celles de la source dans chaque scène d'OBS ; pendant une transition, la
  source affiche déjà le style de la scène d'arrivée.

## 0.2.3 — ajouter les widgets dans OBS en un clic (11 décembre 2026)

- **« 🎬 Ajouter dans OBS »** dans la page de réglages de chaque plugin, à côté du menu « Version » : Hark! crée la
  source « Navigateur » dans la scène choisie, à la bonne taille, avec un nom clair (« Hark! · Chat · Jeu »).
  Plus de lien à copier ni de taille à recopier. Une source qui affiche déjà la même page (même avec une ancienne
  adresse) est réutilisée : un seul navigateur dans OBS. Sans connexion à OBS, la même fenêtre donne le lien à copier.
- **Onglet « Sources OBS » de l'accueil** : à la place des 27 liens, une carte par plugin avec ses versions et les
  scènes d'OBS où elles sont (● dans Jeu, Discussion / ○ pas encore dans OBS), et un bouton « Ajouter ».
  Les badges, objectifs et Chillhop ont « + Ajouter un widget » pour choisir lequel.
- À l'activation d'un plugin, Hark! propose une fois de l'ajouter dans OBS (« Plus tard » pour passer).
- L'ajout passe par la connexion OBS de Hark! et se fait toujours depuis une page du cœur : un plugin ne peut pas
  créer de source lui-même, ni lire la liste des sources d'OBS.

## 0.2.2 — versions d'affichage des widgets (11 décembre 2026)

- **Versions** : en haut de la page de réglages d'un plugin, le menu « Version » permet de créer des versions
  nommées (Jeu, Discussion, Pause…) du même widget. Une version garde seulement ce qui la distingue de la Principale
  et suit le reste : changer la police de la Principale change aussi celle des versions qui ne l'ont pas modifiée.
- Les réglages propres à une version sont marqués d'une pastille, avec « ↺ Principale » pour revenir au réglage
  commun. Les réglages qui pilotent le plugin (commandes, objectifs, compte à rebours, radio…) restent communs à
  toutes les versions, grisés.
- Chaque version a son lien (`…/chat.html?v=jeu`), à copier depuis le menu « ⋯ » ou l'encadré « Source OBS ».
  Renommer une version ne change pas son lien. Les sources OBS déjà en place affichent la Principale, comme avant.
- Les versions sont incluses dans les sauvegardes.
- Plugins : `sharedSettings` dans plugin.json, `Hark.versions()` et `Hark.versionAction()` (voir DOC-PLUGINS.md).

## 0.2.1 — dégradés et tableau de bord (11 décembre 2026)

- **Tableau de bord** : l'en-tête affiche la version installée et, quand une nouvelle version sort, un bouton
  « Mettre à jour » (le bouton « Ouvrir le panel », devenu inutile, disparaît).
- **Menu de gauche** : les pages des plugins affichent désormais tous les liens « Pilotage » (Connexion OBS, Bot du chat,
  Tester les overlays, Sauvegarde manquaient), avec le nombre de sources et de plugins.
- **Fond en dégradé** : le chat (bulles), les alertes (boîte) et les badges Twitch (cartes) peuvent avoir un fond en
  dégradé de deux couleurs, avec la direction au choix, en plus de la couleur unie.
- **Textes en dégradé** : chaque couleur de texte des overlays (chat, alertes, badges Twitch, Chillhop, compteurs,
  objectifs, file d'attente, générique de fin, raids, sondages, points de chaîne) peut passer de « Uni » à « Dégradé ».
  Les emoji gardent leurs couleurs ; l'ombre du texte devient une ombre portée. Points de chaîne : nouvelle couleur
  pour les textes affichés. Pour les créateurs de plugins : `gradient: true` sur un champ couleur et `Hark.fill()`
  dans l'overlay (voir DOC-PLUGINS.md).
- **Dégradés partout** : toutes les couleurs des overlays peuvent passer en dégradé : fonds (cartes, boîtes,
  compteurs, générique, fond de la barre d'objectif), accents (barres, pastilles, barre de côté, égaliseur), badges et
  fond du pseudo du chat, messages mis en avant et premiers messages, barres et gagnant des sondages. Les contours et
  les halos gardent la 1re couleur. Le réglage tient sur une ligne ; un clic sur l'aperçu du dégradé ouvre une petite
  fenêtre (2e couleur, direction). La colonne des réglages des plugins est plus large.

## 0.2.0 — mise à jour en un clic (10 décembre 2026)

- **Mise à jour en un clic** : bouton « Mettre à jour » dans la section Sauvegarde de l'accueil. Hark! télécharge la
  nouvelle version, vérifie sa signature et chacun de ses fichiers, l'installe en gardant réglages, connexions, médias et
  plugins ajoutés à la main, puis redémarre tout seul (script OBS ou « Lancer Hark »). Les plugins officiels se mettent à
  jour avec lui, sauf ceux modifiés à la main. Si la nouvelle version ne démarre pas, l'ancienne est remise
  automatiquement ; bouton « Revenir à la version précédente ». Confirmation demandée si tu es en live.
  La mise à jour depuis la 0.1.1 se fait encore à la main (voir le README) ; les suivantes passeront par le bouton.
- Versions publiées signées (Ed25519) ; chaque archive contient la liste de ses fichiers et leurs empreintes
  (`hark-build.json`).

## 0.1.1 — première bêta publique (10 décembre 2026)

La 0.1.0 n'a jamais été publiée (échec du test automatique de GitHub, sans lien avec Hark!) : la 0.1.1 est
la première version disponible.

Licence : CC BY-NC-SA 4.0 + autorisation pour les lives monétisés (voir `NOTICE`).

- Chat personnalisable : thèmes, dispositions, badges, emotes 7TV / BTTV / FFZ, effets Twitch, bulle du pseudo.
- Alertes animées : follow, sub, resub, subs offerts, bits, raid, points de chaîne. Images, sons, décalage du texte.
- Badges Twitch (remplace « Dernier follow / sub ») : cartes stylisées pour OBS, une source par badge — dernier follower,
  dernier abonné, spectateurs, followers, abonnés (avec objectif), nouveaux followers depuis le dernier live, temps de live
  (« En live » / « Hors live »), titre et jeu du stream, horloge et date, compte à rebours piloté depuis le panel, texte
  libre, réseaux sociaux. Cinq styles (carte, néon, HUD, pilule, minimal), couleurs, police, animations, aperçu de toutes
  les cartes dans le panel. Réglages, données et anciennes adresses repris automatiquement.
- Chillhop : fond musical Chillhop Music. Les radios Chillhop (synchronisées, comme l'application officielle) jouées dans
  une source OBS, avec pause / reprise en fondu, volume et pré-écoute depuis le panel. Titre, artiste et pochette du morceau
  en overlay (cinq styles, dont un vinyle qui tourne) avec le crédit « Music provided by Chillhop Music », dans
  `output/chillhop.txt`, et `!musique` dans le chat.
- Commandes du chat avec variables, permissions et délais, et une action OBS facultative par commande (`!cam` affiche /
  cache la webcam, `!pause` change de scène, `!micro` coupe le son…).
- Plugins officiels à installer en un clic depuis la page Plugins :
  - Objectifs : barres de progression (followers, abonnés, bits, objectif libre), sur le live ou au total de la chaîne.
  - Points de chaîne : pour chaque récompense, message dans le chat, action OBS (avec retour en arrière après une durée),
    son, image et texte à l'écran.
  - Raids : message de bienvenue, shoutout officiel de Twitch (ou message à la place), carte du raideur à l'écran.
  - Compteurs : `!mort`, `!win`… à l'écran, gardés d'un live à l'autre, modifiables depuis le chat ou le panel.
  - Fin de live : générique de fin qui défile (nouveaux followers, abonnés, bits, raids, viewers du chat, chiffres du live)
    et remerciement facultatif dans le chat.
  - Sondages : vote dans le chat (`!vote 2`), lancé depuis le panel ou par les modos (`!sondage`), résultats en direct.
  - File d'attente : `!join`, `!leave`, `!file`, `!next` pour les modos, abonnés en priorité au choix, affichée à l'écran.
- Pilotage d'OBS par les plugins (facultatif, désactivé par défaut) : changer de scène, afficher / cacher une source, couper
  un son, avec la permission « 🎬 Pilote OBS ». Jamais le lancement ou l'arrêt du live.
- Tester les overlays : faux événements Twitch (follow, sub, raid, points de chaîne, message du chat…) envoyés aux plugins
  depuis l'accueil, sans rien écrire dans le chat ; les commandes (`!cam`, `!mort`…) s'y essaient même avant de connecter Twitch.
- Sauvegarde et restauration des réglages (un fichier, sans les connexions Twitch ni le mot de passe d'OBS), et avis de
  nouvelle version (dès qu'une version sera publiée).
- Messages automatiques (timers).
- Bot du chat (facultatif) : un second compte Twitch, connecté depuis l'accueil, envoie les messages de Hark! (commandes,
  messages automatiques, `!musique`…) sous son propre pseudo. Il n'écrit que dans le chat, refus si c'est
  le compte principal qui valide, message de test, et repli automatique sur le compte du streamer si le bot ne peut pas écrire.
  Guide pas à pas pour créer le compte du bot et ce que cela implique. Tous les plugins en profitent sans modification.
- Style des messages de Hark!, sans compte à créer : préfixe (« 🤖 ») et/ou messages `/me` (italique, couleur du pseudo,
  envoyés par le chat IRC de Twitch), avec aperçu. Repli sur un message normal si le `/me` est impossible.
- Interface façon tableau de bord : menu latéral commun à l'accueil et au panel, page d'accueil avec la consommation en
  direct (processeur, mémoire, détail par plugin, événements du live, « Hype-mètre ») en graphiques ronds mis à jour toutes
  les 5 secondes, sans rien enregistrer. Le panel s'ouvre directement sur un onglet (`/panel#server`). Quelques secrets
  pour les curieux.
- Connexion à OBS (obs-websocket) : live et sa durée, enregistrement, courbe de débit, congestion, images
  perdues, performances d'OBS et scène affichée, sur le tableau de bord. Section « Connexion OBS » avec les étapes pour
  activer le serveur WebSocket et l'aide en cas d'échec.
- Panel de réglages et page d'accueil (sections « Tableau de bord », « Sources OBS », « Plugins », « Apparence »), ouverte
  par OBS au lancement.
- Windows, macOS et Linux, avec le moteur Deno embarqué (exécutable signé par Deno Land, archive portable).
- Serveur limité à l'ordinateur local, protection contre le « DNS rebinding » ; un site web ouvert dans le navigateur ne peut
  rien lire de Hark! (compte Twitch, dossiers, état d'OBS). Un plugin qui envoie des messages mal formés ne peut pas arrêter Hark!,
  et un plugin déposé à la main n'est jamais activé sans ton accord, même au premier lancement.
- Connexion Twitch par code (sans clé secrète).
- Données rangées dans le dossier utilisateur du système.
- Système de plugins : chat, alertes, commandes et dernier follow / sub (devenu Badges Twitch) deviennent des plugins, désactivables pour économiser
  des ressources, désinstallables et réinstallables. Installation de nouveaux plugins par .zip ou par dossier, avec accord
  sur leurs autorisations. Chaque plugin tourne dans un processus isolé et a sa propre adresse dans le navigateur.
- Guide « Créer un plugin » (`plugins/README.md`) et outils communs pour leurs pages (`/core/client.js`, `/core/forms.js`).
  Les pages d'un même plugin partagent une seule connexion en direct : plus de source vide au-delà de 6 sources OBS
  d'un même plugin.
- Menus déroulants dans les pages de réglages (option `collapsible` de `HarkForms`) : activés pour les plugins Chat,
  Alertes, Commandes et Badges Twitch ; le panel retient les menus ouverts.
- Thèmes : un dossier par thème dans `themes/`, installés par .zip ou par dossier depuis la section « Apparence »
  de l'accueil. CSS pour l'accueil, le panel et les onglets des plugins (jamais les overlays), gabarits HTML nettoyés dans
  des emplacements prévus, script de style isolé sans réseau. Auteur et licence affichés. Thème officiel « Néon ».
  Guide « Créer un thème » (`DOC-THEMES.md`).
- Mode clair / sombre : automatique (réglage de l'ordinateur, sinon l'heure), clair ou sombre, appliqué à l'accueil, au panel
  et aux onglets des plugins.
- Licence des plugins : champs `license` et `licenseUrl` dans `plugin.json`, affichés sur l'accueil.
- Politique de sécurité (CSP) sur les pages du cœur.
- Plugins sous Deno : chaque plugin tourne sans réseau (ni Internet, ni serveur local), sans programmes ni variables
  d'environnement, et ne télécharge aucun module. Nouvelle autorisation `network` pour déclarer des sites (HTTPS seulement),
  affichée avant l'installation.
- Migration automatique des anciennes données (avec sauvegarde) ; les anciennes adresses des sources OBS restent valables.
