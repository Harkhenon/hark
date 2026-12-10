// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Alertes » : transforme les événements Twitch en alertes envoyées à l'overlay
// alerts.html, qui gère la file d'attente, le filtrage (alerte désactivée, bits minimum),
// l'image, le son et l'animation.

const TIERS = { 1000: "Tier 1", 2000: "Tier 2", 3000: "Tier 3" };
const tierLabel = (tier) => TIERS[tier] || tier;

// Exemples pour les boutons de test du panel.
const SAMPLES = {
  follow: { name: "TestFollower" },
  sub: { name: "TestAbonne", tier: "Tier 1" },
  resub: { name: "AbonneFidele", tier: "Tier 1", months: 12, message: "Toujours là après un an !" },
  gift: { name: "Genereux", tier: "Tier 1", amount: 5 },
  cheer: { name: "Cheerer", amount: 500, message: "Cheer500 Allez, on y croit !" },
  raid: { name: "StreamerAmi", amount: 42 },
  redeem: { name: "ViewerPoints", reward: "Hydrate-toi", message: "" },
};
const sample = (type) => (SAMPLES[type] ? { type, test: true, ...SAMPLES[type] } : null);

module.exports = {
  start(hark) {
    function send(alert) {
      hark.log("Alerte :", alert.type, alert.name, alert.amount ?? "");
      hark.broadcast("alert", alert);
    }

    hark.on("twitch:channel.follow", (e) => send({ type: "follow", name: e.user_name }));
    hark.on("twitch:channel.subscribe", (e) => {
      // Les resubs arrivent par channel.subscription.message. Un sub offert déclenche aussi
      // channel.subscription.gift : une seule alerte, pour la personne qui offre.
      if (!e.is_gift) send({ type: "sub", name: e.user_name, tier: tierLabel(e.tier) });
    });
    hark.on("twitch:channel.subscription.message", (e) => send({
      type: "resub", name: e.user_name, tier: tierLabel(e.tier), months: e.cumulative_months, message: e.message?.text || "",
    }));
    hark.on("twitch:channel.subscription.gift", (e) => send({
      type: "gift", name: e.is_anonymous ? "Anonyme" : e.user_name, tier: tierLabel(e.tier), amount: e.total,
    }));
    hark.on("twitch:channel.cheer", (e) => send({
      type: "cheer", name: e.is_anonymous ? "Anonyme" : e.user_name, amount: e.bits, message: e.message || "",
    }));
    hark.on("twitch:channel.raid", (e) => send({ type: "raid", name: e.from_broadcaster_user_name, amount: e.viewers }));
    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", (e) => send({
      type: "redeem", name: e.user_name, reward: e.reward?.title || "", amount: e.reward?.cost, message: e.user_input || "",
    }));

    hark.http.get("/sample", (req) => ({ json: sample(req.query.type) }));
    hark.http.post("/test", (req) => {
      const alert = sample(req.json?.type);
      if (!alert) return { status: 400, text: "Type d'alerte inconnu" };
      send(alert);
      return { json: alert };
    });

    // Carte de l'accueil : nombre d'alertes activées.
    const TYPES = Object.keys(SAMPLES);
    const card = (s) => hark.home.set([{
      icon: "🎉", label: "Alertes actives", value: `${TYPES.filter((t) => s[t + "Enabled"]).length} / ${TYPES.length}`, sub: "follow, sub, bits, raid…",
    }]);
    card(hark.settings.get());
    hark.on("settings", card);
  },
};
