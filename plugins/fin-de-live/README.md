# 🎬 Fin de live

Le récap de ton live, remis à zéro au début de chaque live : nouveaux followers, abonnés, subs offerts, bits, raids,
viewers qui ont écrit dans le chat, nombre de messages, pic de spectateurs, récompenses utilisées.

- **Générique de fin** qui défile : `http://fin-de-live.localhost:3000/plugins/fin-de-live/credits.html` (1920 × 1080),
  dans ta scène de fin. Il repart du début quand la scène s'affiche (option d'OBS « Rafraîchir le navigateur quand la scène
  devient active ») ou avec « Relancer le générique dans OBS ».
- **Remerciement** facultatif dans le chat quand le live s'arrête : `{follows}`, `{subs}`, `{bits}`, `{raids}`, `{chatters}`, `{messages}`.

Les événements de test ne comptent pas ; « Fin du live » en test relance le générique, sans message.
CSS personnalisé : `.roll`, `h1`, `.sub`, `h2`, `.names`, `.stats`.
