// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Durée du live. OBS la déduit du nombre d'images envoyées : avec la diffusion améliorée de Twitch (plusieurs versions de
// l'image à la fois), il compte les images de toutes les versions et son chrono avance plusieurs fois trop vite.
// Hark! retient donc l'heure de début : celle où OBS annonce le live, sinon (Hark! arrivé en cours de live) celle de
// Twitch, sinon le chrono d'OBS s'il avance à la bonne vitesse. À défaut, la durée est inconnue (null), jamais fausse.

const ASK_EVERY = 30000; // nouvel essai auprès de Twitch
const MEASURE = 8000;    // recul nécessaire pour juger la vitesse du chrono d'OBS

function createLiveClock({ startedAt = async () => null, now = Date.now } = {}) {
  let start = null;       // heure de début, null = inconnue
  let active = false;     // en live, d'après OBS
  let seen = null;        // dernier relevé { at, raw } (raw : chrono d'OBS, en ms)
  let first = null;       // premier relevé d'un live pris en cours, pour juger la vitesse
  let live = 0;           // numéro du live : une réponse de Twitch arrivée trop tard est ignorée
  let changedAt = 0;      // dernier début ou arrêt annoncé par OBS
  let askedAt = -Infinity, asking = false;

  function clear() {
    live++;
    start = seen = first = null;
    active = asking = false;
    askedAt = -Infinity;
  }

  // Annonces d'OBS. Répétées (OBS en envoie parfois deux), elles ne changent rien.
  function started() {
    if (active && start !== null) return;
    clear();
    active = true;
    start = changedAt = now();
  }
  function stopped() { clear(); changedAt = now(); }

  // Connexion à OBS perdue : le live continue peut-être, son début est gardé jusqu'au prochain relevé.
  function lost() { active = false; first = null; }

  // Après une coupure, est-ce toujours le même live ? Son chrono doit avoir continué à la même vitesse.
  function sameLive(raw, at) {
    if (!seen || seen.at <= start) return false;
    const speed = seen.raw / (seen.at - start), expected = speed * (at - start);
    return Math.abs(raw - expected) <= expected * 0.1 + 10000 * speed;
  }

  function ask(at) {
    if (asking || at - askedAt < ASK_EVERY) return;
    asking = true;
    askedAt = at;
    const mine = live;
    Promise.resolve().then(startedAt).catch(() => null).then((t) => {
      if (mine !== live) return;
      asking = false;
      if (start === null && Number.isFinite(t) && t > 0) start = Math.min(t, now());
    });
  }

  // Relevé d'OBS, demandé à « asked » : un relevé parti avant un début ou un arrêt n'en sait rien, il est ignoré.
  function update(on, raw, asked = now()) {
    if (asked < changedAt) return;
    if (!on) { if (active || start !== null) clear(); return; }
    const at = now();
    if (!active && start !== null && !sameLive(raw, at)) clear();
    active = true;
    seen = { at, raw };
    if (start !== null) return;
    if (!first || raw < first.raw) first = { at, raw };
    const wall = at - first.at;
    if (wall >= MEASURE) {
      if (Math.abs((raw - first.raw) / wall - 1) < 0.05) { start = at - raw; return; }
      first = { at, raw };
    }
    ask(at);
  }

  return { started, stopped, lost, update, duration: () => (active && start !== null ? Math.max(0, now() - start) : null) };
}

module.exports = { createLiveClock };
