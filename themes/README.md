# Thèmes de Hark!

Un thème change l'aspect de l'accueil, du panel et des onglets des plugins (jamais les overlays d'OBS).
Un dossier par thème ; le nom du dossier est l'identifiant du thème.

## Thèmes fournis

| Thème | Aspect |
|---|---|
| 🌃 Néon (`neon/`) | lueurs rose et cyan sur fond nuit, pastel en mode clair ; la teinte glisse au fil de la journée |
| 🎚️ Régie (`regie/`) | console de studio bleu-gris, touches ambrées, curseurs en faders ; s'allume en rouge pendant le live |
| 🖼️ Affiches (`affiches/`) | affiches sérigraphiées, un papier de couleur par sujet ; la bande du menu passe au rouge corail pendant le live |
| 🚇 Métro (`metro/`) | le seul à garder le menu à gauche, devenu une ligne de métro : chaque page une station ; les stations s'allument une à une quand le live démarre |
| 💼 Cabinet (`cabinet/`) | sobre et rigoureux : une seule couleur, des blocs alignés comme un rapport ; un filet rouge en haut pendant le live |
| 🎬 Marquise (`marquise/`) | enseigne de cinéma : velours bordeaux, panneau lettré et ampoules ; l'enseigne s'allume pendant le live |

## Gérer les thèmes

Accueil de Hark! (`http://localhost:3000`), **Paramètres → Apparence** :

- **Apparence** : automatique (réglage de l'ordinateur, sinon l'heure), clair ou sombre ;
- **Installer un thème (.zip)**, ou déposer son dossier ici puis **Rechercher dans le dossier themes** ;
- **Activer**, **Désinstaller** ; « Hark! (par défaut) » revient à l'aspect d'origine.

Un thème ne peut ni exécuter de code dans Hark!, ni lire tes données, ni contacter Internet : son HTML est nettoyé et son
script de style tourne isolé, sans réseau.

## Créer un thème

Tout est dans `DOC-THEMES.md`, à la racine de Hark!. Pars d'une copie de `neon/` (change son `id` et le nom du dossier).
