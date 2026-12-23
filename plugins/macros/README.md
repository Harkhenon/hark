# ⚡ Macros

Enchaîne des actions quand il se passe quelque chose sur ton live. Réglages : panel de Hark!, onglet **Macros**.

## Créer une macro

1. Choisis un **modèle**, ou **Nouvelle macro**.
2. **Quand** : raid, follow, abonnement, réabonnement, abonnements offerts, bits (avec minimum et maximum), début ou fin du
   live, scène affichée dans OBS, ou bouton seulement.
3. **Actions** : message, action OBS, son / image / texte à l'écran, attente, compteur. 20 au plus, dans l'ordre.
4. **Essayer**, puis coche la case à gauche du nom pour l'activer.

Les actions OBS demandent « Autoriser les plugins à piloter OBS » (accueil → Connexion OBS). Les sons, images et textes demandent
la source « Macros » dans OBS, avec « Contrôler l'audio via OBS ».

## Bon à savoir

- **Essayer** agit vraiment sur OBS, mais n'écrit pas dans le chat et ne touche pas aux compteurs.
- Pendant une **répétition générale** ou un test de l'accueil, rien n'est exécuté : le journal dit ce qui aurait été fait.
- **Revenir comme avant** remet la scène, la source ou le son. Si tu as changé de scène toi-même entre-temps, Hark! n'y touche
  pas. Si Hark! redémarre pendant ce délai, le retour n'a pas lieu.
- Une scène changée par une macro n'en déclenche pas une autre.
- Une macro déjà en cours attend son tour (5 en attente au plus). **Tout arrêter** abandonne la suite.
- Les commandes du chat se règlent dans **Commandes**, les récompenses dans **Points de chaîne**. Si l'outil Raids remercie déjà
  le raideur, évite un second message ici.

Variables : `{user}`, `{nombre}`, `{palier}`, `{message}`, `{scene}`, et les conditions de Hark! (`{si nombre > 100}…{fin}`).
