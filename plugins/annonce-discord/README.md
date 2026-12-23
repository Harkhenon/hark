# 📣 Annonce Discord

Envoie un message dans un salon Discord quand ton live commence. Réglages : panel de Hark!, onglet **Annonce Discord**.

## Relier un salon

1. Dans Discord : **Paramètres du serveur → Intégrations → Webhooks → Nouveau webhook**.
2. Choisis le salon, puis **Copier l'URL du webhook**.
3. Colle-la dans l'onglet **Annonce Discord**, clique sur **Relier**, puis sur **Envoyer un essai**.

L'adresse du webhook suffit pour écrire dans ton salon : ne la montre pas en live. Hark! la garde sur ton PC
(`webhook.secret.json`), ne la réaffiche jamais et ne la met pas dans les sauvegardes. Si elle a fuité, supprime le webhook dans
Discord et crées-en un autre.

## Message

- Variables : `{chaine}`, `{titre}`, `{jeu}`, `{lien}`, et les conditions de Hark! (`{si jeu}On est sur {jeu}.{fin}`).
- **Carte** : titre, catégorie et lien vers ta chaîne. Sans elle, le lien est ajouté au message.
- **Prévenir** : personne, `@here`, `@everyone` ou un rôle. Un `@everyone` écrit dans ton titre ne prévient personne.

## Quand l'annonce part

- Une seule fois par live, même si Hark! redémarre.
- Pas de nouvelle annonce si le live reprend après une coupure courte (30 minutes, réglable).
- Hark! doit être ouvert au début du live. Annonce manquée ou en échec : bouton **Annoncer maintenant**. Un live déjà annoncé ne peut pas l'être deux fois ; si l'envoi est incertain, Hark! te demande d'abord de regarder dans ton salon.
- Les événements de test de Hark! n'envoient rien.
- N'active pas ce plugin dans deux Hark! ouverts en même temps : chacun enverrait son annonce.
