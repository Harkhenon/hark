# Thèmes de test (développement)

Jamais inclus dans les archives (`tools/build.js` n'embarque que les thèmes officiels listés).
Pour un essai : copier un dossier dans `themes/`, puis « Rechercher dans le dossier themes » (onglet Réglages).

- `malveillant` : gabarits avec scripts, `onclick`, liens `javascript:`, iframe, formulaire, images externes ;
  CSS qui charge des adresses externes et `/auth` ; script de style qui tente de lire la page, les cookies,
  d'appeler le réseau, d'ouvrir une fenêtre, et envoie des demandes de style interdites. Rien ne doit passer :
  - aucune alerte, `window.__pirate` reste `undefined` dans la console de l'accueil ;
  - l'onglet Réseau ne montre aucune requête vers `exemple.invalid` ;
  - les crédits de Hark! restent dans le pied de page, les boutons « Ouvrir le panel » restent présents ;
  - un liseré vert autour de la page prouve que les demandes autorisées (classe `theme-…`) passent.
