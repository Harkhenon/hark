// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Répétition générale (carte de l'accueil) : un faux live d'environ une minute, pour voir ses overlays sans passer en direct.
//   GET  /api/repetition        -> { run: null | { running, message, steps: [{ id, title, state, detail }] } }
//   POST /api/repetition/start  -> lance ; refusé en live
//   POST /api/repetition/stop   -> arrête
// Rien ne sort de Hark! : événements marqués « _test » (core/test-events.js), aucun message sur Twitch ni sur Discord.
// - Pas de faux message du chat : il compterait comme de l'activité et pourrait déclencher un vrai message automatique.
// - La fausse récompense n'est celle de personne : aucune action des Points de chaîne (OBS, file, jeux) n'est lancée.
// - Outils d'un autre auteur, ou modifiés à la main : laissés de côté, rien ne garantit qu'ils respectent « _test ».
// - Pas gardé dans « Derniers événements » : les vrais y restent.

const { makeTestEvent } = require("../core/test-events");
const { rehearseHistory } = require("../core/live-history");

const T = { gap: 7000 }; // entre deux événements : le temps de voir une alerte
const REWARD = "channel.channel_points_custom_reward_redemption.add";
const EVENTS = [
  ["stream.online", "Début du live"],
  ["channel.follow", "Nouveau follower", { name: "Luna" }],
  ["channel.subscribe", "Abonnement", { name: "Milo" }],
  ["channel.subscription.message", "Réabonnement, 12 mois", { name: "Nora", amount: 12, message: "Un an déjà !" }],
  ["channel.subscription.gift", "5 abonnements offerts", { name: "Oscar", amount: 5 }],
  ["channel.cheer", "250 bits", { name: "Pixel", amount: 250, message: "Cheer250 Bravo !" }],
  [REWARD, "Points de chaîne", { name: "Ruby", reward: "Récompense de répétition" }],
  ["channel.raid", "Raid de 42 viewers", { name: "Sacha", amount: 42 }],
  ["stream.offline", "Fin du live"],
];

module.exports = ({ http, home, dataDir, twitch, obs, isLive, pluginManager, log }) => {
  const { send, sendJson, fromHome, isJson } = http;
  let run = null, starting = false;

  const discord = async () => {
    const p = pluginManager.get("annonce-discord");
    if (!p || p.status !== "active") return { state: "none", detail: "Outil Annonce Discord non activé." };
    if (run.foreign.some((x) => x.id === p.manifest.id)) return { state: "none", detail: "Outil modifié à la main : laissé de côté." };
    const r = await pluginManager.askPlugin("annonce-discord", "verifier");
    if (!r) return { state: "warn", detail: "L'outil Annonce Discord ne répond pas : mets-le à jour ou relance-le." };
    return { state: r.ok ? "ok" : "warn", detail: String(r.text || "").slice(0, 2500) };
  };
  const history = async () => {
    const r = await rehearseHistory({ dataDir, twitch });
    return { state: r.ok ? "ok" : "warn", detail: r.text };
  };
  const event = (type, input) => async () => {
    const e = makeTestEvent(type, input, twitch.user());
    e._rehearsal = true;
    if (type === REWARD) e.reward.id = "test-repetition";
    const got = pluginManager.dispatchEvent(type, e, (id) => !run.foreign.some((p) => p.id === id));
    return got.length ? { state: "ok", detail: "Envoyé à " + got.join(", ") + "." } : { state: "none", detail: "Aucun outil activé ne s'en sert." };
  };

  // En live, tes viewers verraient les fausses alertes. Dans le doute, on ne lance pas.
  async function refusal() {
    if (obs.status().streaming) return "Tu es en live : tes viewers verraient les fausses alertes.";
    if (!twitch.user()) return "";
    try { return (await isLive()) ? "Tu es en live : tes viewers verraient les fausses alertes." : ""; }
    catch { return "Twitch ne répond pas : impossible de vérifier que tu n'es pas en live. Réessaie dans un instant."; }
  }

  const pause = (r, ms) => new Promise((ok) => {
    const timer = setTimeout(ok, ms);
    r.wake = () => { clearTimeout(timer); ok(); };
  });
  function end(r, message) {
    if (!r.running) return;
    r.running = false;
    r.message = message;
    for (const s of r.steps) if (s.state === "wait" || s.state === "run") s.state = "skip";
    r.wake?.();
    log("Répétition générale :", message);
  }
  async function play(r) {
    for (const [i, s] of r.steps.entries()) {
      if (r.running && obs.status().streaming) end(r, "Arrêtée : ton live a commencé.");
      if (!r.running) return;
      s.state = "run";
      let res;
      try { res = await s.go(); } catch (err) { res = { state: "ko", detail: err.message }; }
      if (r.running || res.state !== "none") Object.assign(s, res);
      if (r.running && s.timed && i < r.steps.length - 1) await pause(r, T.gap);
    }
    const bad = r.steps.filter((s) => s.state === "warn" || s.state === "ko").length;
    end(r, bad ? `Terminée, ${bad} point${bad > 1 ? "s" : ""} à voir.` : "Terminée.");
  }

  const state = () => ({ run: run && { running: run.running, message: run.message, steps: run.steps.map(({ id, title, state: st, detail }) => ({ id, title, state: st, detail })) } });

  function show(req, res) {
    if (req.headers.origin && req.headers.origin !== home) return send(res, 403, "text/plain", "Réservé à l'accueil de Hark!");
    return sendJson(res, state());
  }

  async function act(req, res, action) {
    if (!fromHome(req, res)) return;
    if (!isJson(req, res)) return;
    if (action === "stop") {
      if (run) end(run, "Arrêtée.");
      return sendJson(res, state());
    }
    if (action !== "start") return send(res, 404, "text/plain", "Action inconnue");
    if (starting || run?.running) return send(res, 409, "text/plain", "Une répétition est déjà en cours.");
    starting = true;
    try {
      const no = await refusal();
      if (no) return send(res, 409, "text/plain", no);
      const step = (id, title, go, timed = false) => ({ id, title, state: "wait", detail: "", go, timed });
      const foreign = pluginManager.foreignPlugins();
      run = { running: true, message: "", foreign, steps: [
        ...(foreign.length ? [step("foreign", "Outils laissés de côté", async () => ({ state: "none", detail: `Pas livrés avec Hark!, ou modifiés : ${foreign.map((p) => p.name).join(", ")}.` }))] : []),
        step("history", "Historique des lives", history),
        step("discord", "Annonce Discord", discord),
        ...EVENTS.map(([type, title, input]) => step(type, title, event(type, input), true)),
      ] };
      log("Répétition générale lancée : faux live, rien n'est envoyé sur Twitch ni sur Discord.");
      play(run);
      return sendJson(res, state());
    } finally { starting = false; }
  }

  return { exact: { "/api/repetition": show }, under: { "/api/repetition/": act } };
};
module.exports.T = T;
