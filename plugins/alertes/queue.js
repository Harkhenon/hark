// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// File d'attente des alertes, côté serveur : une alerte à la fois, pause, passer, vider. Fichier identique dans les plugins
// « Alertes » et « Tipeee » (un plugin ne lit que son dossier ; tools/test-tipeee.js vérifie que les deux sont pareils).
//
// File commune : Tipeee demande son tour à Alertes (option « turn »), qui range la demande parmi ses propres alertes
// (« ask »). Tant que l'alerte passe, Tipeee redemande : « gone » = elle a été passée depuis Alertes.

const T = { gap: 1100, claim: 4000, stale: 5000, poll: 400, max: 200 };

module.exports = function createQueue({ play, length, stop, changed = () => {}, turn = null }) {
  const items = [];
  let current = null; // { id, alert?, test, foreign?, playing, gone }
  let paused = false, closed = false, count = 0;

  // Une alerte qui attend son tour dans la file commune n'est pas encore à l'écran : elle compte dans l'attente.
  const pending = () => (current && !current.playing ? 1 : 0);
  const state = () => ({ paused, waiting: items.length + pending(), playing: !!current?.playing });
  // Alerte à l'écran et depuis combien de temps : un overlay rechargé en plein milieu (changement de scène) la reprend.
  // Celles d'un autre plugin sont affichées par sa propre page.
  const now = () => (current?.playing && !current.foreign && !current.gone
    ? { id: current.id, alert: current.alert, elapsed: Date.now() - current.since, left: Math.max(0, current.since + current.ms - Date.now()) } : { alert: null });

  function add(alert) {
    if (items.length >= T.max) return false;
    items.push({ id: "a" + Date.now().toString(36) + ++count, alert, test: !!alert.test });
    pump();
    return true;
  }

  function pump() {
    if (!current && !closed) {
      const now = Date.now();
      for (let i = items.length - 1; i >= 0; i--) if (items[i].foreign && now - items[i].seen > T.stale) items.splice(i, 1); // l'autre plugin est parti
      const i = items.findIndex((x) => !paused || x.test); // une alerte de test passe même en pause
      if (i >= 0) {
        current = items.splice(i, 1)[0];
        if (current.foreign) hold(current, T.claim); // l'autre plugin doit venir prendre son tour
        else run(current);
      }
    }
    changed(state());
  }
  function hold(it, ms) { clearTimeout(it.timer); it.timer = setTimeout(() => end(it), ms); }
  function end(it) {
    if (current !== it) return;
    clearTimeout(it.timer);
    current = null;
    if (it.turn) turn.done(it.id).catch(() => {});
    pump();
  }

  async function run(it) {
    const ms = length(it.alert); // 0 : alerte désactivée, la page l'ignorera
    if (!ms) { play(it.alert); return end(it); }
    if (turn?.on()) {
      it.turn = true;
      const r = await wait(it, ms);
      if (closed || current !== it) return;
      if (r === "gone") return end(it);
      if (r === "paused") { items.unshift(it); it.turn = false; turn.done(it.id).catch(() => {}); current = null; return pump(); }
      if (r === "alone") it.turn = false;
    }
    it.playing = true;
    it.since = Date.now();
    it.ms = ms;
    play(it.alert, it.id);
    hold(it, ms);
    changed(state());
    if (it.turn) watch(it, ms);
  }
  // Attend son tour dans la file commune. Alertes ne répond plus (en pause, redémarrage) : on joue sans attendre.
  async function wait(it, ms) {
    for (let start = true; ; start = false) {
      let r;
      try { r = await turn.ask({ id: it.id, ms, test: it.test, start }); } catch { return "alone"; }
      if (closed || current !== it || r === "go" || r === "gone") return r;
      if (paused && !it.test) return "paused";
      await new Promise((done) => setTimeout(done, T.poll));
      if (closed || current !== it) return "gone";
    }
  }
  async function watch(it, ms) {
    for (;;) {
      await new Promise((done) => setTimeout(done, T.poll));
      if (closed || current !== it || it.gone) return;
      let r;
      try { r = await turn.ask({ id: it.id, ms, test: it.test, start: false }); } catch { return; }
      if (r === "gone" && current === it && !it.gone) return void skip();
    }
  }

  // Passe l'alerte en cours : la page la fait sortir, la suivante arrive après l'animation.
  function skip() {
    if (!current?.playing || current.gone) return false;
    current.gone = true;
    if (!current.foreign) stop();
    hold(current, T.gap);
    return true;
  }

  // Demande d'un autre plugin : "wait" (pas encore son tour), "go" (à lui), "gone" (finie ou passée).
  function ask({ id, ms, test, start }) {
    id = String(id || "").slice(0, 60);
    // « foreign » : une alerte d'ici, créée à la même milliseconde, peut porter le même identifiant.
    let it = [current, ...items].find((x) => x?.foreign && x.id === id);
    if (!it) {
      if (!start || !id || items.length >= T.max) return "gone";
      it = { id, foreign: true, test: !!test, seen: Date.now() };
      items.push(it);
      pump();
    }
    it.seen = Date.now();
    if (current !== it) return "wait";
    if (it.gone) return "gone";
    if (!it.playing) {
      it.playing = true;
      hold(it, Math.min(180000, Math.max(1000, Number(ms) || 6000)) + 500);
      changed(state());
    }
    return "go";
  }
  function done(id) {
    if (current?.id === id && current.foreign) return end(current);
    const i = items.findIndex((x) => x.id === id && x.foreign);
    if (i >= 0) { items.splice(i, 1); changed(state()); }
  }

  function pause(on) { paused = !!on; pump(); }
  function clear() {
    items.length = 0;
    if (pending()) end(current); else changed(state());
  }
  function close() { closed = true; if (current) { clearTimeout(current.timer); if (current.turn) turn.done(current.id).catch(() => {}); } }
  // Boutons du panel et de l'accueil.
  function act(action) {
    if (action === "pause" || action === "resume") pause(action === "pause");
    else if (action === "skip") skip();
    else if (action === "clear") clear();
    else return false;
    return true;
  }
  return { add, act, ask, done, state, now, close };
};
module.exports.T = T;
