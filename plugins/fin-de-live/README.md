# 🎬 Fin de live

Le récap de ton live, remis à zéro au début de chaque live : nouveaux followers, abonnés, subs offerts, bits, raids,
premiers arrivés, top chatteurs, viewers qui ont écrit dans le chat, récompenses les plus utilisées, ce qui a été compté
avec le plugin **Compteurs**, les résultats du plugin **Sondages**, et les chiffres du live (durée, messages, pic de spectateurs).

## Le générique

Source OBS : `http://fin-de-live.localhost:3000/plugins/fin-de-live/credits.html` (1920 × 1080), dans ta scène de fin.

- **Animations** : défilement vertical, **pages** (une section à la fois, en fondu ou en glissé), **mur de noms**,
  **cartes avec avatars**, ou **bandeau** horizontal en haut ou en bas. Machine à écrire au choix pour les titres.
- **À la fin** : recommencer en boucle, s'arrêter sur la fin, ou disparaître en fondu ; puis, si tu veux, passer sur une
  autre scène OBS (il faut avoir coché « Autoriser les plugins à piloter OBS »).
- **Sections** : glisse-les pour changer l'ordre, renomme-les, change ou retire leur emoji, masque celles que tu ne veux pas.
  Une section vide n'apparaît pas.
- **Musique de fond** : un fichier du PC ou une adresse, avec son volume ; elle baisse et s'arrête avec la fin du générique.
- **Lancement automatique** : le générique repart du début quand OBS passe sur la scène choisie. Il repart aussi quand la
  source s'affiche (option d'OBS « Rafraîchir le navigateur quand la scène devient active ») ou avec « Relancer le
  générique dans OBS ».

L'aperçu du panel montre des noms fictifs tant que le live est vide (bouton **Exemple** / **Live en cours**).

## Dans le chat

- **Remerciement** quand le live s'arrête.
- **Message de raid** quand tu lances un raid.

Variables : `{follows}`, `{subs}`, `{bits}`, `{raids}`, `{chatters}`, `{messages}`, `{duree}`, `{pic}`, `{top}`, et pour le
raid `{cible}` et `{viewers}` ; conditions `{si follows}…{sinon}…{fin}`. Les erreurs s'affichent pendant la saisie.

Les événements de test ne comptent pas ; « Fin du live » en test relance le générique, sans message.
CSS personnalisé : `.roll`, `.page`, `.wall`, `.cards`, `.card`, `.ticker`, `h1`, `.sub`, `h2`, `.names`, `.stats`, `.typing`.

Autorisations : événements du live (follows, abonnements, bits, raids reçus et lancés, récompenses, chat, début et fin),
spectateurs du live et avatars (lecture des profils), envoi dans le chat, scène OBS (savoir laquelle est affichée, en
changer à la fin), musique (médias).
