// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la durée du live (server/core/live-clock.js et obs.js), avec une fausse horloge puis un faux obs-websocket :
// diffusion améliorée (chrono d'OBS 5 fois trop rapide), coupures, relances, live pris en cours.
//   node tools/test-live-clock.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLiveClock } = require("../server/core/live-clock");
const { check, finish } = require("./test-lib");

const MIN = 60000, H = 60 * MIN;
let t, twitch, asks;
const rest = async () => { for (let i = 0; i < 6; i++) await null; };
const make = () => { t = 1e12; twitch = null; asks = 0; return createLiveClock({ now: () => t, startedAt: async () => { asks++; if (twitch instanceof Error) throw twitch; return twitch; } }); };
// Relevés toutes les 2 s pendant « ms », d'un live lancé à « from » dont OBS compte « speed » fois les images.
const run = async (c, ms, from, speed) => { for (const end = t + ms; t < end;) { t += 2000; c.update(true, (t - from) * speed); await rest(); } };
const near = (v, want, by = 3000) => v !== null && Math.abs(v - want) <= by;

(async () => {
  let c = make(), from = t;
  check("hors live : pas de durée", c.duration() === null);
  c.started();
  await run(c, 108 * MIN, from, 5);
  check("diffusion améliorée : 1 h 48, et non 9 h", c.duration() === 108 * MIN, c.duration());
  check("début annoncé par OBS : Twitch n'est pas interrogé", asks === 0);
  c.started();
  check("début annoncé deux fois : la durée ne repart pas de zéro", c.duration() === 108 * MIN);

  c.lost();
  check("connexion à OBS perdue : pas de durée", c.duration() === null);
  t += 5 * MIN;
  c.update(true, (t - from) * 5);
  check("reconnexion pendant le même live : la durée continue", c.duration() === 113 * MIN);

  c.lost();
  t += 10 * MIN;
  const second = t - 2 * MIN;
  twitch = second;
  c.update(true, 2 * MIN * 5);
  check("autre live lancé pendant la coupure : l'ancien début est oublié", c.duration() === null);
  await rest();
  check("autre live : début donné par Twitch", c.duration() === 2 * MIN);

  c.lost();
  t += MIN;
  c.update(false, 0);
  check("live fini pendant la coupure : pas de durée", c.duration() === null);

  c = make(); from = t;
  c.started();
  t += H;
  c.stopped(); c.stopped();
  check("live arrêté : pas de durée", c.duration() === null);
  t += 1000;
  c.started();
  t += 5000;
  check("relance rapide : la durée repart de zéro", c.duration() === 5000);
  c.update(false, 0, t - 5500);
  check("relevé parti avant le début du live : ignoré", c.duration() === 5000);
  c.stopped();
  c.update(true, 9000, t - 100);
  check("relevé parti avant l'arrêt : ignoré", c.duration() === null && asks === 0);

  c = make(); from = t - 2 * H; twitch = from;
  c.update(true, 10 * H);
  check("live pris en cours : inconnue en attendant Twitch", c.duration() === null);
  await rest();
  check("live pris en cours : durée d'après Twitch", c.duration() === 2 * H);

  c = make(); twitch = t + 5000;
  c.update(true, 10); await rest();
  check("horloge de Twitch en avance : jamais de durée négative", c.duration() === 0);

  c = make(); from = t - H; twitch = new Error("panne");
  await run(c, MIN, from, 5);
  check("Twitch en panne et chrono trop rapide : inconnue plutôt que fausse", c.duration() === null);
  check("Twitch redemandé toutes les 30 s au plus", asks === 2, asks);
  twitch = from;
  await run(c, 32000, from, 5);
  check("Twitch revenu : durée juste", c.duration() === t - from);

  c = make(); from = t - H;
  await run(c, 12000, from, 1);
  check("sans Twitch, diffusion simple : le chrono d'OBS est juste, on s'en sert", near(c.duration(), t - from));

  // Réponse de Twitch arrivée après un nouveau départ.
  let answer; t = 1e12;
  c = createLiveClock({ now: () => t, startedAt: () => new Promise((r) => { answer = r; }) });
  c.update(true, 1000); await rest();
  c.stopped(); t += 1000; c.started(); t += 1000;
  answer(t - H); await rest();
  check("réponse de Twitch en retard : ignorée", c.duration() === 1000);

  // Dans le client OBS : ce que reçoivent l'accueil et la barre du haut.
  let socket, on = false, raw = 0;
  globalThis.WebSocket = class {
    constructor() { socket = this; this.readyState = 1; setTimeout(() => { this.onopen?.(); this.emit({ op: 0, d: { obsStudioVersion: "32.0.0" } }); }, 0); }
    emit(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
    event(outputState) { this.emit({ op: 5, d: { eventType: "StreamStateChanged", eventData: { outputState: "OBS_WEBSOCKET_OUTPUT_" + outputState } } }); }
    send(text) {
      const { op, d } = JSON.parse(text);
      if (op === 1) return setTimeout(() => this.emit({ op: 2, d: {} }), 0);
      const responseData = d.requestType === "GetStreamStatus" ? { outputActive: on, outputDuration: raw } : {};
      setTimeout(() => this.emit({ op: 7, d: { requestId: d.requestId, requestStatus: { result: true }, responseData } }), 0);
    }
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  };
  const { createObsClient } = require("../server/core/obs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-duree-"));
  const obs = createObsClient({ file: path.join(dir, "obs.json"), log: () => {}, liveStartedAt: async () => Date.now() - 2 * H });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  obs.connect();
  await wait(150);
  check("client OBS, hors live : durée 0", obs.snapshot().stream?.active === false && obs.snapshot().stream.duration === 0);
  on = true; raw = 9 * H;
  socket.event("STARTED");
  await wait(150);
  check("client OBS, live lancé : le chrono d'OBS n'est pas repris", obs.snapshot().stream.active && obs.snapshot().stream.duration < 2000, obs.snapshot().stream.duration);
  on = false;
  socket.event("STOPPED");
  await wait(150);
  check("client OBS, live arrêté", obs.snapshot().stream.duration === 0);
  on = true;
  obs.reconnect();
  await wait(200);
  check("client OBS, connecté en cours de live : 2 h d'après Twitch, et non 9 h", near(obs.snapshot().stream.duration, 2 * H), obs.snapshot().stream.duration);
  obs.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  finish();
})();
