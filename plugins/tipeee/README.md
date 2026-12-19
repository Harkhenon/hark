# 💸 Tipeee

Alertes animées pour les **tips Tipeee** (fr.tipeee.com), avec image, son et texte. Même fonctionnement et même style
que le plugin **Alertes**. **TipeeeStream** est aussi pris en charge (dons, et en option follows, abonnements, hosts).

## Connexion (Tipeee)

1. Sur [fr.tipeee.com](https://fr.tipeee.com/) : ton tableau de bord → **Streaming** → **Alerte de Tip** → bouton
   **« Copier »** à côté de l'URL.
2. Dans Hark!, onglet **💸 Tipeee** : colle cette adresse dans **Adresse du widget**, puis « Enregistrer et se connecter ».
   Hark! en tire la clé de ton projet (`api_key=` dans l'adresse) et vérifie que Tipeee l'accepte.
3. L'état passe à **Connecté**. Pour essayer : « Relancer l'animation » dans ton tableau de bord Tipeee envoie une
   alerte de test, qui s'affiche aussi dans Hark!.

TipeeeStream : choisis « TipeeeStream » dans **Service** et colle ta clé API
([tableau de bord → Clé API](https://www.tipeeestream.com/dashboard/api-key)).

🔒 La clé est rangée dans `cle-api.secret.json` (dossier de données du plugin) : elle n'est jamais réaffichée, ni
envoyée aux sources OBS, ni copiée dans les sauvegardes de Hark!, ni écrite dans le journal. Elle ne part que vers
Tipeee. « Effacer la clé » la supprime. Ne montre pas l'adresse du widget en live : elle contient la clé.

## Source OBS

Une source **Navigateur** 800 × 600 : `http://tipeee.localhost:3000/plugins/tipeee/alerts.html` (bouton « Ajouter dans
OBS » sur l'accueil, page Dans OBS).

## Réglages

- **Tips** : texte avec `{name}`, `{amount}` (ex. `5,00 €`), `{periode}` (« par mois », « par contenu » ou rien) et
  `{message}` (seulement si le tipeur l'a rendu public) ; image/GIF/vidéo, son ; **tip minimum**. Les tips privés ne
  s'affichent jamais.
- **Même file que les alertes Twitch** (activé, avec le plugin **Alertes** actif) : une alerte attend la fin de l'autre. La
  pause d'Alertes retient alors aussi les tips ; celle de Tipeee ne retient que les tips.
- **Paliers 1 à 3** : une autre alerte à partir d'un montant (5, 20 et 50 au départ). Seul le plus haut palier atteint est
  joué ; un texte, une image ou un son vides reprennent ceux des tips.
- **Lecture à voix haute** : voix installées dans Windows, sans service en ligne. Montant minimum, longueur, vitesse, volume.
  Seulement les messages publics ; les adresses sont remplacées par « lien ». La voix sort sur la sortie audio de Windows : si
  les viewers ne l'entendent pas, vérifie que l'audio du bureau est capturé dans OBS. Avec deux sources Tipeee ouvertes en
  même temps, elle est lue deux fois.
- **Filtre de mots** : un message qui contient un mot bloqué n'est jamais lu, ni affiché (au choix). `mot*` bloque tout ce
  qui commence par « mot ».
- **Merci dans le chat** : message avec les variables et conditions de Hark!, à partir d'un montant.
- **Follows, abonnements, hosts** : TipeeeStream seulement, désactivés par défaut (Twitch les envoie déjà au plugin
  Alertes ; les activer aux deux endroits les afficherait deux fois).
- **Style** : police, tailles, couleurs (unies ou en dégradé), fond, arrondi (commun ou coin par coin), CSS personnalisé
  (`.alert`, `.media`, `.caption`, `.text`, `.accent`, `.message`).

**Pause**, **Passer** et **Vider** : en haut de l'onglet ; les deux premiers aussi sur l'accueil, avec l'état de la connexion et
le dernier don. En pause, les alertes attendent (200 au plus, oubliées si Hark! s'arrête : « Rejouer » les retrouve).

« Aperçu » joue une alerte d'exemple dans le panel ; « Tester dans OBS » l'envoie à la source.

## Dons reçus

Totaux du live, du mois, depuis la date de ton choix et en tout, plus gros don, et les 200 derniers dons avec leur message
public. « Rejouer » remontre l'alerte dans OBS, sans recompter le don ni remercier de nouveau. Une coupure du live de moins de
15 minutes ne remet pas le total du live à zéro.

Dans les réponses du plugin **Commandes** : `{tipeee:live}`, `{tipeee:mois}`, `{tipeee:depuis}`, `{tipeee:total}` (nombres),
`{tipeee:dernier}` et `{tipeee:record}` (pseudo et montant).

## Fonctionnement

Le serveur temps réel de Tipeee (`sso.tipeee.com`, socket.io) envoie un `new-event` à chaque tip ; Hark! le parle
directement en WebSocket. `tools/essai-tipeee.js` permet de vérifier la connexion avec ta propre adresse de widget
(clé masquée dans tout ce qu'il affiche).

Les tips reçus (hors tests et tips privés) sont gardés 13 mois dans `dons.json` (date, pseudo, montant, message
public). Le plugin
**Objectifs** s'en sert pour ses barres de dons (live en cours, mois, depuis une date, total), par la route
partagée `GET /donations` → `{ donations, total, last, biggest, totals, vars }` (sans les messages).

## Autorisations

Réseau (HTTPS) : `sso.tipeee.com`, `api.tipeee.com`, et pour TipeeeStream `api.tipeeestream.com`,
`sso-cf.tipeeestream.com`, `sso.tipeeestream.com`. Images et sons choisis sur le PC (`media`).
Twitch : début et fin du live (total du live), et envoi dans le chat (remerciement, désactivé au départ).
