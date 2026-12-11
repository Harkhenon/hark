# 💸 Tipeee

Alertes animées pour **TipeeeStream** : les dons (et, si tu le veux, les follows, abonnements et hosts que TipeeeStream
relaie), avec image, son et texte. Même fonctionnement et même style que le plugin **Alertes**.

## Connexion

1. Connecte-toi sur [tipeeestream.com](https://www.tipeeestream.com/dashboard/api-key) → **Tableau de bord → Clé API**,
   et copie ta clé.
2. Dans Hark!, onglet **💸 Tipeee** : colle la clé dans **Clé API**, puis « Enregistrer et se connecter ».
   Le **pseudo TipeeeStream** est retrouvé avec la clé ; tape-le si ce n'est pas le cas.
3. L'état passe à **Connecté**. Hark! se reconnecte tout seul si la connexion tombe.

🔒 La clé est rangée dans `cle-api.secret.json` (dossier de données du plugin) : elle n'est jamais réaffichée, ni
envoyée aux sources OBS, ni copiée dans les sauvegardes de Hark!, ni écrite dans le journal. Elle ne part que vers
TipeeeStream. « Effacer la clé » la supprime.

## Source OBS

Une source **Navigateur** 800 × 600 : `http://tipeee.localhost:3000/plugins/tipeee/alerts.html` (bouton « Ajouter dans
OBS » sur l'accueil, page Sources OBS).

## Réglages

- **Dons** : texte avec `{name}`, `{amount}` (montant formaté, ex. `5,00 €`) et `{message}` ; image/GIF/vidéo, son.
  **Don minimum** : les dons plus petits ne déclenchent pas d'alerte.
- **Follows, abonnements, hosts (via TipeeeStream)** : désactivés par défaut, car Twitch les envoie déjà au plugin
  Alertes. Les activer ici et dans Alertes les afficherait deux fois.
- **Style** : police, tailles, couleurs (unies ou en dégradé), fond, arrondi (commun ou coin par coin), CSS personnalisé
  (`.alert`, `.media`, `.caption`, `.text`, `.accent`, `.message`).

« ▶ Aperçu » joue une alerte d'exemple dans le panel ; « Tester dans OBS » l'envoie à la source (sans passer par
TipeeeStream, donc sans clé).

## Autorisations

Réseau (HTTPS) : `api.tipeeestream.com`, `sso-cf.tipeeestream.com`, `sso.tipeeestream.com` (serveur des événements
en direct). Images et sons choisis sur le PC (`media`). Rien d'autre : pas de chat, pas de Twitch, pas d'OBS.
