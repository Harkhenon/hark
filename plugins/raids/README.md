# 🚀 Raids

Accueille les raids reçus, garde l'historique de tes fidèles et lance tes raids depuis Hark!. Réglages : panel de Hark!,
onglet **Raids**.

## Raids reçus

- **Bienvenue** dans le chat, avec les variables `{raider}`, `{login}`, `{viewers}`, `{game}`, `{titre}` (titre de son
  live), `{fois}` (combien de raids il t'a faits), `{grand}`, et les conditions de Hark! :
  `{si viewers >= 50}Énorme raid !{sinon}Merci !{fin}`, `{si fois > 1}Re-bienvenue !{fin}`.
- **Grand raid** à partir de N viewers : grande carte qui pulse, son titre, son texte et son son à part.
- **Carte du raideur** à l'écran : avatar, jeu, titre de son live, son dernier clip (image et titre) ; styles carte,
  bannière ou minimal ; animations glissement, zoom, rebond, fondu.
  Source OBS : `http://raids.localhost:3000/plugins/raids/card.html` (900 × 300, cocher « Contrôler l'audio via OBS »
  pour les sons).
- **Shoutout** après un délai : le shoutout officiel de Twitch si ton compte l'autorise (reconnecte-le une fois sur
  l'accueil ; il faut aussi être en live), sinon un message « Allez voir … ». Twitch n'en accepte qu'un toutes les
  2 minutes (et pas deux fois la même chaîne en une heure) : les suivants **attendent leur tour** (section Shoutouts du
  panel, et l'accueil). Les modos ont **`!so pseudo`** (commande réglable ; vide-la si un autre bot répond déjà à `!so`).

Section **Raids reçus** : chaque raid avec sa date, son nombre de viewers et le nombre de raids de la chaîne ; les fidèles ;
boutons **Shoutout** et **Raid retour**.

## Tes raids

Section **Lancer un raid** : tes **habitués en live** (ceux qui t'ont raidé ou que tu as raidés, du plus fidèle au moins
fidèle), les chaînes en live sur **ton jeu** (dans ta langue), ou une **recherche**. « Raider » demande confirmation, puis
Twitch lance le raid au bout de 90 secondes (ou tout de suite avec « Raid maintenant » sur Twitch). Pendant ce temps : message
« on part chez X » dans le chat, compte à rebours à l'écran, bouton **Annuler** sur le panel et sur l'accueil.

Le plugin Fin de live peut aussi envoyer un message quand le raid part : garde-en un seul si tu veux éviter les doublons.

## Mode protection

Désactivé par défaut. Après un raid suspect — chaîne du raideur créée il y a moins de N jours, ou la plupart des premiers à
écrire pendant la minute qui suit ont un compte tout neuf — le chat passe en **mode followers** pendant N minutes, puis
revient. Si le chat était déjà en mode followers, Hark! n'y touche pas. Bouton « Arrêter maintenant » dans le panel.

Autorisations de plus (reconnecte ton compte Twitch une fois) : lancer un raid, modes du chat, shoutout officiel.

Un raid de test (bouton « Tester » des réglages) n'affiche que la carte : rien dans le chat ni sur Twitch.
CSS personnalisé : `.card` (`.big`), `.avatar`, `.title`, `.name`, `.text`, `.game`, `.live`, `.clip` ; compte à rebours :
`.count`, `.what`, `.time`.
