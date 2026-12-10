// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Mode test : des événements Twitch inventés, de la même forme que ceux d'EventSub, envoyés aux plugins pour
// vérifier les overlays sans attendre un vrai follow ou un vrai raid. Chacun porte « _test: true » : un plugin
// ne doit jamais agir hors de Hark! pour un test (écrire dans le chat, appeler l'API Twitch…).

const crypto = require("crypto");

const TEST_TYPES = {
  "channel.follow": "Follow",
  "channel.subscribe": "Abonnement",
  "channel.subscription.message": "Réabonnement",
  "channel.subscription.gift": "Subs offerts",
  "channel.cheer": "Bits",
  "channel.raid": "Raid",
  "channel.channel_points_custom_reward_redemption.add": "Points de chaîne",
  "channel.chat.message": "Message du chat",
  "stream.online": "Début du live",
  "stream.offline": "Fin du live",
};

const clean = (v, max, d) => {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "";
  return s || d;
};
const num = (v, min, max, d) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min ? Math.min(max, n) : d;
};

function makeTestEvent(type, input = {}, broadcaster = null) {
  if (!TEST_TYPES[type]) throw new Error("Événement de test inconnu : " + type);
  const name = clean(input.name, 25, "Testeur");
  const login = name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "testeur";
  const message = clean(input.message, 300, "");
  const b = {
    broadcaster_user_id: broadcaster?.id || "0",
    broadcaster_user_login: broadcaster?.login || "hark",
    broadcaster_user_name: broadcaster?.login || "Hark",
  };
  const user = { user_id: "test-" + login, user_login: login, user_name: name };
  const tier = ["1000", "2000", "3000"].includes(String(input.tier)) ? String(input.tier) : "1000";
  const now = new Date().toISOString();
  let e;
  switch (type) {
    case "channel.follow": e = { ...b, ...user, followed_at: now }; break;
    case "channel.subscribe": e = { ...b, ...user, tier, is_gift: false }; break;
    case "channel.subscription.message":
      e = { ...b, ...user, tier, cumulative_months: num(input.amount, 1, 240, 12), streak_months: null, duration_months: 1,
        message: { text: message || "Toujours là !", emotes: [] } };
      break;
    case "channel.subscription.gift":
      e = { ...b, ...user, tier, total: num(input.amount, 1, 100, 5), cumulative_total: null, is_anonymous: false };
      break;
    case "channel.cheer": e = { ...b, ...user, is_anonymous: false, bits: num(input.amount, 1, 100000, 100), message: message || "Cheer100 Bravo !" }; break;
    case "channel.raid":
      e = { from_broadcaster_user_id: user.user_id, from_broadcaster_user_login: login, from_broadcaster_user_name: name,
        to_broadcaster_user_id: b.broadcaster_user_id, to_broadcaster_user_login: b.broadcaster_user_login,
        to_broadcaster_user_name: b.broadcaster_user_name, viewers: num(input.amount, 1, 100000, 42) };
      break;
    case "channel.channel_points_custom_reward_redemption.add":
      e = { ...b, ...user, id: crypto.randomUUID(), user_input: message, status: "unfulfilled", redeemed_at: now,
        reward: { id: "test-reward", title: clean(input.reward, 45, "Récompense de test"), cost: num(input.amount, 1, 1000000, 500), prompt: "" } };
      break;
    case "channel.chat.message": {
      const text = message || "Ceci est un message de test 👋";
      e = { ...b, chatter_user_id: user.user_id, chatter_user_login: login, chatter_user_name: name,
        message_id: "test-" + crypto.randomUUID(), message: { text, fragments: [{ type: "text", text }] },
        message_type: "text", color: "#9147FF", badges: [], reply: null, cheer: null, channel_points_custom_reward_id: null };
      break;
    }
    case "stream.online": e = { ...b, id: "test", type: "live", started_at: now }; break;
    case "stream.offline": e = { ...b }; break;
  }
  return { ...e, _test: true };
}

module.exports = { TEST_TYPES, makeTestEvent };
