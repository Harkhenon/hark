// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Alertes » : transforme les événements Twitch en alertes envoyées à l'overlay
// alerts.html, qui gère le filtrage (alerte désactivée, bits minimum), l'image, le son et l'animation.
// La file d'attente est ici (queue.js) : pause, passer, et tour de Tipeee dans la même file (route /turn).

const createQueue = require("./queue.js");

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

let stopFn = null;

module.exports = {
  start(hark) {
    const queue = createQueue({
      play: (alert, playId) => hark.broadcast("alert", { ...alert, playId }),
      stop: () => hark.broadcast("skip", {}),
      // Temps à l'écran, animation de sortie comprise ; 0 : alerte désactivée.
      length: (a) => {
        const s = hark.settings.get();
        if (!s[a.type + "Enabled"] || (a.type === "cheer" && Number(a.amount) < Number(s.minBits || 0))) return 0;
        return Math.max(1, Number(s.duration) || 6) * 1000 + 1250;
      },
      changed: (q) => { hark.broadcast("file", q); card(q); },
    });
    function card(q) {
      hark.home.set([{
        icon: "🎉", label: "Alertes", value: q.paused ? "En pause" : "En marche", sub: q.waiting ? `${q.waiting} en attente` : "", highlight: q.paused,
        buttons: [
          q.paused ? { label: "Reprendre", title: "Les alertes en attente passent l'une après l'autre", action: "resume" } : { label: "Pause", title: "Les alertes attendent, aucune n'est perdue", action: "pause" },
          ...(q.playing ? [{ label: "Passer", title: "Retirer de l'écran l'alerte en cours", action: "skip" }] : []),
        ],
      }]);
    }
    card(queue.state());
    hark.on("home:action", (action) => queue.act(action));
    stopFn = queue.close;

    function send(alert) {
      hark.log("Alerte :", alert.type, alert.name, alert.amount ?? "");
      queue.add(alert);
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

    // File : boutons du panel, et tour des alertes de Tipeee ({ id, ms, start, test } → { state }, ou { id, done: true }).
    hark.http.get("/file", () => ({ json: queue.state() }));
    hark.http.get("/en-cours", () => ({ json: queue.now() })); // overlay rechargé pendant une alerte
    hark.http.post("/file", (req) => (queue.act(req.json?.action) ? { json: queue.state() } : { status: 400, text: "Action inconnue" }));
    hark.http.post("/turn", (req) => {
      const b = req.json || {};
      if (b.done) { queue.done(String(b.id)); return { json: { state: "gone" } }; }
      return { json: { state: queue.ask(b) } };
    }, { shared: true });
  },
  stop() { if (stopFn) stopFn(); },
};
