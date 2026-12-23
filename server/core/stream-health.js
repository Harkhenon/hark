// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Alertes pendant le live, à partir des relevés d'OBS (core/obs.js, un toutes les 2 s) : images perdues, débit qui
// chute, reconnexion. Jugées sur les 30 dernières secondes, pas depuis le début du live : une alerte s'efface donc
// d'elle-même une fois le problème passé.

const WINDOW = 30000;       // durée jugée
const MEMORY = 300000;      // relevés gardés : le débit habituel est la médiane d'avant la fenêtre
const WARMUP = 20000;       // début du live : OBS se met en route
const MIN_SAMPLES = 5;
// Part d'images perdues sur la fenêtre : [avertissement, problème]. Encodeur et rendu : quelques images sautent
// normalement en changeant de scène.
const LOST = { network: [0.01, 0.05], encoder: [0.03, 0.1], render: [0.03, 0.1] };
const LOW = 0.7, RECOVERED = 0.85; // part du débit habituel
const CONGESTED = 0.15;

const TEXTS = {
  reconnect: ["OBS se reconnecte à Twitch", "Le live est coupé pour l'instant. Vérifie ta connexion Internet."],
  stall: ["Plus rien n'est envoyé à Twitch", "Le débit est tombé à zéro. Vérifie ta connexion Internet."],
  network: ["Images perdues par le réseau", "Ta connexion ne suit pas. Coupe les téléchargements, ou baisse le débit dans OBS."],
  encoder: ["L'encodeur ne suit pas", "Ton PC est trop chargé pour encoder toutes les images. Limite les images par seconde du jeu, ou allège l'encodeur dans OBS."],
  render: ["OBS n'affiche pas toutes les images", "Ta carte graphique est trop chargée. Limite les images par seconde du jeu ou baisse ses graphismes."],
  bitrate: ["Le débit a chuté", "Ta connexion est encombrée : l'image peut se dégrader."],
};
const COUNTERS = [["network", "skipped", "total"], ["encoder", "encoderSkipped", "encoderTotal"], ["render", "renderSkipped", "renderTotal"]];

const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
const mean = (list) => list.reduce((n, v) => n + v, 0) / list.length;

function createStreamHealth({ log = () => {} } = {}) {
  let samples = [], alerts = [];
  let usual = 0; // débit habituel, figé tant que le débit est en alerte : une longue panne ne devient pas « l'habitude »

  const make = (id, level, value = null) => ({ id, level, title: TEXTS[id][0], help: TEXTS[id][1], value });

  function judge(s) {
    if (s.reconnecting) return [make("reconnect", "ko")];
    const recent = samples.filter((x) => s.at - x.at <= WINDOW);
    if (s.duration < WARMUP || recent.length < MIN_SAMPLES) return [];
    const out = [];
    for (const [id, lost, total] of COUNTERS) {
      const all = s[total] - recent[0][total], part = all > 0 ? (s[lost] - recent[0][lost]) / all : 0;
      if (part >= LOST[id][0]) out.push(make(id, part >= LOST[id][1] ? "ko" : "warn", Math.round(part * 1000) / 10));
    }
    const before = samples.filter((x) => s.at - x.at > WINDOW).map((x) => x.kbps);
    if (!usual || !alerts.some((a) => a.id === "bitrate" || a.id === "stall")) usual = before.length >= MIN_SAMPLES * 3 ? median(before) : 0;
    if (usual) {
      // Le son part toujours : un débit nul n'est jamais une image fixe.
      if (recent.slice(-MIN_SAMPLES).every((x) => x.kbps < usual * 0.02)) out.push(make("stall", "ko"));
      else if (!out.some((a) => a.id === "network")) {
        // Une image fixe fait aussi baisser un débit variable : sans congestion, ce n'est pas un problème.
        const now = mean(recent.map((x) => x.kbps)) / usual, already = alerts.some((a) => a.id === "bitrate");
        if (already ? now < RECOVERED : now < LOW && Math.max(...recent.map((x) => x.congestion)) >= CONGESTED) out.push(make("bitrate", "warn", Math.round(now * 100)));
      }
    }
    return out.sort((a, b) => (a.level === "ko" ? 0 : 1) - (b.level === "ko" ? 0 : 1));
  }

  return {
    // s : { at, active, reconnecting, duration (ms), kbps, congestion (0 à 1), skipped, total, encoderSkipped, … }
    add(s) {
      if (!s.active) { samples = []; alerts = []; usual = 0; return alerts; }
      const last = samples[samples.length - 1];
      // Compteurs repartis de zéro (nouveau live, reconnexion) : rien à comparer avec avant.
      if (last && COUNTERS.some(([, lost, total]) => s[lost] < last[lost] || s[total] < last[total])) samples = [];
      samples.push(s);
      samples = samples.filter((x) => s.at - x.at <= MEMORY);
      const next = judge(s);
      for (const a of next) if (!alerts.some((x) => x.id === a.id)) log("Live : " + a.title + (a.id === "bitrate" ? ` (${a.value} % du débit habituel)` : a.value != null ? ` (${String(a.value).replace(".", ",")} %)` : "") + ".");
      if (alerts.length && !next.length) log("Live : retour à la normale.");
      alerts = next;
      return alerts;
    },
    reset() { samples = []; alerts = []; usual = 0; },
    alerts: () => alerts,
  };
}

module.exports = { createStreamHealth };
