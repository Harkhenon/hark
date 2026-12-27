// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Sondages » :
//  - sondage du chat, un à la fois, voté avec « !vote 2 » (ou « !vote » + le texte du choix). Un vote par viewer (il peut
//    changer d'avis) ; les abonnés peuvent compter plus. Lancé depuis le panel, l'accueil, ou par un modo :
//      !sondage Question ? | Choix 1 | Choix 2 | 60     (le dernier nombre = durée en secondes, facultatif)
//      !sondage stop                                    (arrête et donne les résultats)
//  - sondage de Twitch (interface de Twitch, points de chaîne en option) et prédictions, lancés ici ou sur Twitch :
//    l'overlay suit les votes dans les deux cas (chaînes affiliées ou partenaires) ;
//  - sondages préparés, lancés en un clic ; historique des résultats (lu par Fin de live).
// Les messages de test de l'accueil votent (pour voir l'overlay), mais rien n'est écrit dans le chat pour eux.

const MAX_OPTIONS = 6;
// Limites de Twitch : longueur de la question et des choix, nombre de choix, durée (secondes).
const TWITCH = {
  twitch: { title: 60, option: 25, max: 5, min: 15, time: 1800, what: "Un sondage Twitch" },
  prediction: { title: 45, option: 25, max: 10, min: 30, time: 1800, what: "Une prédiction Twitch" },
};
const KINDS = ["chat", "twitch", "prediction"];
const HISTORY_MAX = 100, PREPARED_MAX = 50;
// Délais (modifiables par les tests) : sans nouvelles de Twitch après l'heure de fin, on relit l'état.
const T = { late: 8000, retry: 15000, giveUp: 60000, notice: 20000 };

const clean = (v, n) => String(v ?? "").trim().slice(0, n);
const sets = (badges) => (badges || []).map((b) => b.set_id);
const roleOk = (badges) => sets(badges).some((x) => x === "broadcaster" || x === "moderator");
const isSub = (badges) => sets(badges).some((x) => x === "subscriber" || x === "founder");
const short = (t) => (t.length > 12 ? t.slice(0, 11) + "…" : t); // bouton de l'accueil : 12 caractères au plus

module.exports = {
  T,
  start(hark) {
    const S = () => hark.settings.get();
    // poll : { kind: "chat" | "twitch", question, options, seconds, startedAt, endsAt, ended, endedAt }
    //   chat : votes { userId: index }, weights { userId: poids } ; twitch : id, counts, points (points de chaîne par vote en plus)
    let poll = hark.storage.read("poll.json", null);
    // pred : { id, question, options, ids, users, points, startedAt, locksAt, status, winner, endedAt }
    let pred = hark.storage.read("prediction.json", null);
    let prepared = hark.storage.read("prepared.json", []).filter((x) => x && x.id && x.question);
    let history = hark.storage.read("history.json", []).filter((x) => x && x.question);
    let pollTimer = null, hideTimer = null, predTimer = null, predHide = null, noticeTimer = null;
    let ask = null;  // accueil : action de prédiction à confirmer (« win:0 », « cancel »)
    let notice = ""; // accueil : dernière erreur d'un bouton
    const say = (text, e) => {
      if (e && e._test) return hark.log("Test : message non envoyé :", text);
      return hark.chat.send(String(text).slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    };
    const scope = (x) => (hark.twitch.broadcaster?.scopes || []).includes(x);
    const predActive = () => !!pred && (pred.status === "active" || pred.status === "locked");
    const showMs = () => Math.max(0, Number(S().showAfter) || 0) * 1000;

    // --- État envoyé aux pages --------------------------------------------------------------------------
    function pollView() {
      if (!poll) return null;
      const counts = poll.options.map((_, i) => (poll.kind === "twitch" ? Number(poll.counts?.[i]) || 0 : 0));
      if (poll.kind !== "twitch") for (const [u, i] of Object.entries(poll.votes || {})) if (counts[i] != null) counts[i] += poll.weights?.[u] || 1;
      const total = counts.reduce((a, b) => a + b, 0);
      const max = Math.max(0, ...counts);
      return {
        kind: poll.kind || "chat", question: poll.question, options: poll.options, counts, total, startedAt: poll.startedAt, endsAt: poll.endsAt, ended: !!poll.ended,
        pointsPerVote: poll.points || 0,
        winners: poll.ended && total ? counts.map((c, i) => (c === max ? i : -1)).filter((i) => i >= 0) : [],
        hideAt: poll.ended ? poll.endedAt + showMs() : null,
      };
    }
    function predView() {
      if (!pred) return null;
      return {
        kind: "prediction", id: pred.id, question: pred.question, options: pred.options, counts: pred.points, users: pred.users,
        total: pred.points.reduce((a, b) => a + b, 0), voters: pred.users.reduce((a, b) => a + b, 0), startedAt: pred.startedAt, endsAt: pred.locksAt,
        status: pred.status, locked: pred.status !== "active", ended: !predActive(), winners: pred.winner != null ? [pred.winner] : [],
        hideAt: predActive() ? null : pred.endedAt + showMs(),
      };
    }
    const view = () => ({ poll: pollView(), prediction: predView(), voteCommand: S().voteCommand });
    const state = () => ({ ...view(), prepared, can: { polls: scope("channel:manage:polls"), predictions: scope("channel:manage:predictions") } });

    function predCard(p, bars) {
      const cancel = { label: "Annuler", title: "Annuler la prédiction et rendre les points", action: "pred?cancel" };
      const card = { icon: "🔮", label: p.locked ? "Prédiction : qui gagne ?" : "Prédiction en cours", value: `${p.voters} participant${p.voters > 1 ? "s" : ""}`, sub: p.question, highlight: true, bars };
      if (ask) {
        card.sub = ask === "cancel" ? "Annuler et rendre les points ?" : `Gagnant : ${p.options[Number(ask.slice(4))]} ? (définitif)`;
        card.buttons = [{ label: "Confirmer", title: card.sub, action: "pred!" + ask }, { label: "Retour", title: "Ne rien faire", action: "pred-back" }];
      } else if (!p.locked) card.buttons = [{ label: "Verrouiller", title: "Fermer les mises maintenant", action: "pred-lock" }, cancel];
      else if (p.options.length <= 4) card.buttons = [...p.options.map((o, i) => ({ label: short(o), title: "Gagnant : " + o, action: "pred?win:" + i })), cancel].slice(0, 4);
      else card.sub = "Choisis le gagnant dans le panel";
      return card;
    }
    function homeCards() {
      const cards = [];
      const bars = (v) => v.options.slice(0, 6).map((label, i) => ({ label, value: v.total ? Math.round((100 * v.counts[i]) / v.total) : 0 }));
      const p = predActive() ? predView() : null;
      if (p) cards.push(predCard(p, bars(p)));
      const v = pollView();
      if (v) {
        const buttons = v.ended ? [{ label: "Relancer", title: "Relancer ce sondage", action: "again" }] : [{ label: "Arrêter", title: "Arrêter et donner le résultat", action: "stop" }];
        if (!v.ended && v.kind === "chat" && v.endsAt) buttons.push({ label: "+1 min", title: "Prolonger d'une minute", action: "more" });
        cards.push({ icon: "📊", label: v.ended ? "Dernier sondage" : "Sondage en cours", value: `${v.total} vote${v.total > 1 ? "s" : ""}`, sub: v.question, highlight: !v.ended, bars: bars(v), buttons });
      }
      const ready = prepared.filter((x) => x.home).slice(0, 4);
      if (ready.length && !p && (!v || v.ended)) {
        cards.push({ icon: "🗂️", label: "Sondages préparés", value: `${ready.length} à lancer`, sub: ready.map((x) => x.question).join(" · "),
          buttons: ready.map((x) => ({ label: short(x.question), title: "Lancer : " + x.question, action: "go:" + x.id })) });
      }
      if (notice) cards.push({ icon: "⚠️", label: "Sondages", value: "Impossible", sub: notice, highlight: true });
      return cards;
    }
    function publish() {
      hark.storage.write("poll.json", poll);
      hark.storage.write("prediction.json", pred);
      hark.broadcast("poll", view());
      hark.home.set(homeCards());
    }
    const publishState = () => { hark.broadcast("state", state()); hark.home.set(homeCards()); };

    function remember(v, extra = {}) {
      history = [{ kind: v.kind, question: v.question, options: v.options, counts: v.counts, total: v.total, winners: v.winners, startedAt: v.startedAt, endedAt: Date.now(), ...extra }, ...history].slice(0, HISTORY_MAX);
      hark.storage.write("history.json", history);
      hark.broadcast("history", history);
    }

    // --- Sondage (chat ou Twitch) ---------------------------------------------------------------------------
    function schedule() {
      clearTimeout(pollTimer);
      if (!poll || poll.ended || !poll.endsAt) return;
      const left = Math.max(0, poll.endsAt - Date.now());
      pollTimer = poll.kind === "twitch" ? setTimeout(syncPoll, left + T.late) : setTimeout(finish, left);
    }

    function checkInput(kind, question, options) {
      question = clean(question, 150);
      options = (Array.isArray(options) ? options : []).map((o) => clean(o, 60)).filter(Boolean);
      if (!question || options.length < 2) throw new Error("Il faut une question et au moins 2 choix");
      const lim = TWITCH[kind];
      if (!lim) return { question, options: options.slice(0, MAX_OPTIONS) };
      if (question.length > lim.title) throw new Error(`${lim.what} accepte une question de ${lim.title} caractères au plus (ici ${question.length})`);
      if (options.length > lim.max) throw new Error(`${lim.what} accepte ${lim.max} choix au plus`);
      const long = options.find((o) => o.length > lim.option);
      if (long) throw new Error(`${lim.what} accepte des choix de ${lim.option} caractères au plus : « ${long} »`);
      return { question, options };
    }

    function startPoll(question, options, seconds, e) {
      ({ question, options } = checkInput("chat", question, options));
      if (poll && !poll.ended && poll.kind === "twitch") throw new Error("Un sondage Twitch est en cours : arrête-le d'abord");
      finish({ quiet: true });
      clearTimeout(hideTimer);
      const secs = Math.min(3600, Math.max(0, Math.round(Number(seconds) || 0)));
      poll = { kind: "chat", question, options, votes: {}, weights: {}, seconds: secs, startedAt: Date.now(), endsAt: secs ? Date.now() + secs * 1000 : null, ended: false };
      if (e?._test) poll.test = true;
      publish();
      schedule();
      hark.log(`Sondage lancé : ${question} (${options.length} choix${secs ? ", " + secs + " s" : ""})`);
      const cmd = S().voteCommand;
      if (S().announce) say(`📊 ${question} → ` + options.map((o, i) => `${cmd} ${i + 1} : ${o}`).join(" · "), e);
    }

    // Fin du sondage en cours. quiet : remplacé par un autre, sans message dans le chat.
    function finish({ e, quiet } = {}) {
      if (!poll || poll.ended) return;
      poll.ended = true;
      poll.endedAt = Date.now();
      clearTimeout(pollTimer);
      const v = pollView();
      if (!poll.test) remember(v);
      publish();
      hark.log(`Sondage terminé : ${v.total} votes.`);
      // Un sondage Twitch montre déjà son résultat dans le chat de Twitch.
      if (S().announceResults && !quiet && v.kind === "chat") {
        const n = v.counts[v.winners[0]];
        say(!v.total ? `📊 Sondage terminé : aucun vote pour « ${v.question} ».`
          : `📊 Résultat : ${v.winners.map((i) => v.options[i]).join(" / ")} (${n} vote${n > 1 ? "s" : ""} sur ${v.total})`, e || (poll.test ? { _test: true } : null));
      }
      // L'overlay se cache tout seul après « showAfter » secondes : on lui renvoie l'état à ce moment-là.
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => hark.broadcast("poll", view()), showMs() + 200);
    }

    function extend() {
      if (!poll || poll.ended) throw new Error("Aucun sondage en cours");
      if (poll.kind === "twitch") throw new Error("Twitch ne permet pas de prolonger un sondage");
      if (!poll.endsAt) throw new Error("Ce sondage n'a pas de durée : il dure jusqu'à « Arrêter »");
      poll.endsAt += 60000;
      publish();
      schedule();
    }

    // --- Twitch : appels et erreurs lisibles --------------------------------------------------------------------
    function channel(need) {
      const b = hark.twitch.broadcaster;
      if (!b) throw new Error("Compte Twitch non connecté");
      if (!scope(need)) throw new Error("Autorisation manquante : reconnecte ton compte Twitch sur l'accueil de Hark!");
      return b.id;
    }
    async function call(method, path, body, what) {
      try { return (await hark.twitch.helix(method, path, body))?.data?.[0] || null; }
      catch (err) {
        hark.log(`Twitch (${what}) :`, err.message);
        if (err.status === 401) throw new Error("Twitch refuse : reconnecte ton compte Twitch sur l'accueil de Hark!");
        if (err.status === 403) throw new Error("Twitch refuse : les sondages et prédictions de Twitch sont réservés aux chaînes affiliées ou partenaires");
        if (err.status === 400) throw new Error(`Twitch refuse (${what}) : un autre est peut-être déjà en cours sur Twitch, ou celui-ci est déjà terminé`);
        if (err.status === 429) throw new Error("Trop de demandes à Twitch : réessaie dans une minute");
        throw new Error("Twitch ne répond pas : réessaie");
      }
    }
    const twitchSeconds = (kind, s) => Math.min(TWITCH[kind].time, Math.max(TWITCH[kind].min, Math.round(Number(s) || 60)));

    async function startTwitchPoll(question, options, seconds, points) {
      ({ question, options } = checkInput("twitch", question, options));
      const id = channel("channel:manage:polls");
      if (poll && !poll.ended && poll.kind === "twitch") throw new Error("Un sondage Twitch est déjà en cours");
      const per = Math.min(1000000, Math.max(0, Math.round(Number(points) || 0)));
      const body = { broadcaster_id: id, title: question, choices: options.map((title) => ({ title })), duration: twitchSeconds("twitch", seconds) };
      if (per) Object.assign(body, { channel_points_voting_enabled: true, channel_points_per_vote: per });
      const r = await call("POST", "/polls", body, "sondage");
      if (r) onPoll(r);
      hark.log(`Sondage Twitch lancé : ${question}`);
    }

    // Sondage Twitch, tel que reçu (événement ou API) : lancé d'ici ou sur Twitch.
    function onPoll(p, ended = false) {
      const at = Date.parse(p.started_at) || Date.now();
      const known = poll?.kind === "twitch" && poll.id === p.id;
      if (known ? poll.ended : ended || (poll?.kind === "twitch" && poll.startedAt >= at)) return; // déjà fini, ou ancien
      const counts = (p.choices || []).map((c) => Number(c.votes) || 0);
      if (!known) {
        finish({ quiet: true });
        clearTimeout(hideTimer);
        const seconds = Number(p.duration) || Math.round((Date.parse(p.ends_at) - at) / 1000) || 60;
        const cp = p.channel_points_voting || {}; // événement ; l'API donne channel_points_voting_enabled
        poll = { kind: "twitch", id: p.id, question: clean(p.title, 150), options: (p.choices || []).map((c) => clean(c.title, 60)), counts, seconds,
          points: p.channel_points_voting_enabled ? Number(p.channel_points_per_vote) || 0 : cp.is_enabled ? Number(cp.amount_per_vote) || 0 : 0,
          startedAt: at, endsAt: Date.parse(p.ends_at) || at + seconds * 1000, ended: false };
        schedule();
      } else if (counts.length === poll.options.length) poll.counts = counts.map((c, i) => Math.max(c, poll.counts[i] || 0)); // un événement en retard ne fait pas reculer les barres
      if (ended) finish(); else publish();
    }

    // Plus de nouvelles après l'heure de fin, ou Hark! relancé entre-temps : on relit le sondage sur Twitch.
    async function syncPoll() {
      if (!poll || poll.ended || poll.kind !== "twitch") return;
      const id = poll.id;
      const current = () => poll && poll.id === id && !poll.ended;
      try {
        const p = await call("GET", `/polls?broadcaster_id=${channel("channel:manage:polls")}&id=${encodeURIComponent(id)}`, undefined, "lecture du sondage");
        if (!current()) return;
        if (!p) return finish();
        onPoll(p, p.status !== "ACTIVE");
      } catch { if (current() && Date.now() > poll.endsAt + T.giveUp) return finish(); }
      if (current()) { clearTimeout(pollTimer); pollTimer = setTimeout(syncPoll, Math.max(T.retry, poll.endsAt - Date.now() + T.late)); }
    }

    async function stopPoll(e) {
      if (!poll || poll.ended) return;
      if (poll.kind !== "twitch") return finish({ e });
      const id = poll.id;
      const p = await call("PATCH", "/polls", { broadcaster_id: channel("channel:manage:polls"), id, status: "TERMINATED" }, "arrêt du sondage");
      onPoll(p || { id }, true);
    }

    // --- Prédictions ----------------------------------------------------------------------------------------------
    async function startPrediction(question, options, seconds) {
      ({ question, options } = checkInput("prediction", question, options));
      const id = channel("channel:manage:predictions");
      if (predActive()) throw new Error("Une prédiction est déjà en cours : choisis le gagnant ou annule-la");
      const r = await call("POST", "/predictions", { broadcaster_id: id, title: question, outcomes: options.map((title) => ({ title })), prediction_window: twitchSeconds("prediction", seconds) }, "prédiction");
      if (r) onPred(r, "active");
      hark.log(`Prédiction lancée : ${question}`);
    }
    // Prédiction, telle que reçue (événement ou API). status : active, locked, resolved ou canceled.
    function onPred(p, status) {
      status = String(status || "active").toLowerCase();
      const done = status === "resolved" || status === "canceled";
      const at = Date.parse(p.started_at || p.created_at) || Date.now();
      const known = pred?.id === p.id;
      if (known ? !predActive() : done || (pred && pred.startedAt >= at)) return; // déjà finie, ou ancienne
      const outs = p.outcomes || [];
      if (!known) {
        ask = null;
        clearTimeout(predHide);
        pred = { id: p.id, question: clean(p.title, 150), options: outs.map((o) => clean(o.title, 60)), ids: outs.map((o) => o.id), users: outs.map(() => 0), points: outs.map(() => 0),
          startedAt: at, locksAt: Date.parse(p.locks_at) || at + (Number(p.prediction_window) || 60) * 1000, status: "active", winner: null };
      }
      pred.ids.forEach((id, i) => {
        const o = outs.find((x) => x.id === id);
        if (!o) return;
        pred.users[i] = Math.max(pred.users[i], Number(o.users) || 0);
        pred.points[i] = Math.max(pred.points[i], Number(o.channel_points) || 0);
      });
      if (pred.status !== "locked" || status !== "active") pred.status = status; // une mise en retard ne rouvre pas
      clearTimeout(predTimer);
      if (done) {
        ask = null;
        pred.endedAt = Date.now();
        const w = pred.ids.indexOf(p.winning_outcome_id);
        pred.winner = status === "resolved" && w >= 0 ? w : null;
        const v = predView();
        remember(v, { voters: v.voters, canceled: status === "canceled" });
        hark.log(status === "canceled" ? "Prédiction annulée : points rendus." : `Prédiction terminée : ${pred.options[pred.winner] ?? "?"} gagne.`);
        clearTimeout(predHide);
        predHide = setTimeout(() => hark.broadcast("poll", view()), showMs() + 200);
      } else if (pred.status === "active") predTimer = setTimeout(syncPred, Math.max(0, pred.locksAt - Date.now()) + T.late);
      publish();
    }
    async function syncPred() {
      if (!predActive()) return;
      const id = pred.id;
      const current = () => predActive() && pred.id === id;
      const retry = () => { if (current() && pred.status === "active") { clearTimeout(predTimer); predTimer = setTimeout(syncPred, Math.max(T.retry, pred.locksAt - Date.now() + T.late)); } };
      try {
        const p = await call("GET", `/predictions?broadcaster_id=${channel("channel:manage:predictions")}&id=${encodeURIComponent(id)}`, undefined, "lecture de la prédiction");
        if (current()) onPred(p || { id }, p ? p.status : "canceled");
      } catch {}
      retry();
    }
    // status : LOCKED, CANCELED ou RESOLVED (avec le numéro du gagnant).
    async function endPrediction(status, winner) {
      if (!predActive()) throw new Error("Aucune prédiction en cours");
      const id = pred.id;
      const body = { broadcaster_id: channel("channel:manage:predictions"), id, status };
      if (status === "RESOLVED") {
        if (!pred.ids[winner]) throw new Error("Gagnant inconnu");
        body.winning_outcome_id = pred.ids[winner];
      }
      const p = await call("PATCH", "/predictions", body, "prédiction");
      onPred({ ...(p || {}), id, winning_outcome_id: body.winning_outcome_id }, status);
    }

    hark.on("twitch:channel.poll.begin", (e) => onPoll(e));
    hark.on("twitch:channel.poll.progress", (e) => onPoll(e));
    hark.on("twitch:channel.poll.end", (e) => onPoll(e, true));
    hark.on("twitch:channel.prediction.begin", (e) => onPred(e, "active"));
    hark.on("twitch:channel.prediction.progress", (e) => onPred(e, "active"));
    hark.on("twitch:channel.prediction.lock", (e) => onPred(e, "locked"));
    hark.on("twitch:channel.prediction.end", (e) => onPred(e, e.status));

    // --- Lancer, quel que soit le genre ------------------------------------------------------------------------------
    async function launch(x) {
      if (x.kind === "twitch") return startTwitchPoll(x.question, x.options, x.seconds, x.points);
      if (x.kind === "prediction") return startPrediction(x.question, x.options, x.seconds);
      return startPoll(x.question, x.options, x.seconds);
    }
    function again() {
      if (!poll) throw new Error("Aucun sondage à relancer");
      if (!poll.ended) throw new Error("Le sondage est encore en cours");
      return launch({ ...poll, seconds: poll.seconds ?? (poll.endsAt ? Math.round((poll.endsAt - poll.startedAt) / 1000) : 0) });
    }

    // --- Sondages préparés -------------------------------------------------------------------------------------------
    function savePrepared(x) {
      const kind = KINDS.includes(x.kind) ? x.kind : "chat";
      const i = prepared.findIndex((p) => p.id === x.id);
      if (i < 0 && prepared.length >= PREPARED_MAX) throw new Error(`${PREPARED_MAX} sondages préparés au plus`);
      const entry = {
        id: i >= 0 ? prepared[i].id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, ...checkInput(kind, x.question, x.options),
        seconds: Math.min(3600, Math.max(0, Math.round(Number(x.seconds) || 0))), points: Math.min(1000000, Math.max(0, Math.round(Number(x.points) || 0))), home: x.home === true,
      };
      if (i >= 0) prepared[i] = entry; else prepared.push(entry);
      hark.storage.write("prepared.json", prepared);
    }

    // --- Accueil -------------------------------------------------------------------------------------------------------
    async function homeAction(a) {
      if (a === "stop") return stopPoll();
      if (a === "more") return extend();
      if (a === "again") return again();
      if (a.startsWith("go:")) { const x = prepared.find((p) => "go:" + p.id === a); return x && launch(x); }
      if (a === "pred-lock") return endPrediction("LOCKED");
      if (a === "pred-back") ask = null;
      else if (/^pred\?(cancel|win:\d)$/.test(a) && predActive()) ask = a.slice(5);
      else if (ask && a === "pred!" + ask) {
        const what = ask;
        ask = null;
        return what === "cancel" ? endPrediction("CANCELED") : endPrediction("RESOLVED", Number(what.slice(4)));
      }
    }
    hark.on("home:action", async (a) => {
      notice = "";
      try { await homeAction(String(a || "")); }
      catch (err) {
        notice = err.message;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { notice = ""; hark.home.set(homeCards()); }, T.notice);
      }
      hark.home.set(homeCards());
    });

    // --- Chat ------------------------------------------------------------------------------------------------------------
    hark.on("twitch:channel.chat.message", (e) => {
      const text = String(e.message?.text || "").trim();
      const lower = text.toLowerCase();
      const s = S();
      const voteCmd = String(s.voteCommand || "!vote").toLowerCase();
      const pollCmd = String(s.pollCommand || "!sondage").toLowerCase();
      if (lower.startsWith(pollCmd + " ") || lower === pollCmd) {
        if (!roleOk(e.badges) && !e._test) return;
        const rest = text.slice(pollCmd.length).trim();
        if (!rest || /^(stop|fin|end)$/i.test(rest)) {
          if (e._test && poll?.kind === "twitch") return; // un message de test n'agit pas sur Twitch
          return stopPoll(e).catch((err) => say("📊 " + err.message, e));
        }
        const parts = rest.split("|").map((x) => x.trim()).filter(Boolean);
        let secs = 0;
        if (parts.length > 3 && /^\d+$/.test(parts[parts.length - 1])) secs = Number(parts.pop());
        try { startPoll(parts[0], parts.slice(1), secs, e); }
        catch (err) { say("📊 " + err.message + (parts.length < 3 ? " : " + pollCmd + " Question ? | Choix 1 | Choix 2" : ""), e); }
        return;
      }
      if (!e._test && hark.excluded?.has(e.chatter_user_login, e.chatter_user_name)) return; // bots et pseudos exclus dans Hark!
      if (lower === voteCmd || lower.startsWith(voteCmd + " ")) vote(e.chatter_user_id, text.slice(voteCmd.length), isSub(e.badges));
    });

    // Vote : numéro du choix ou son texte. false si refusé (pas de sondage du chat, choix inconnu). sub : abonné (null : inconnu).
    function vote(userId, arg, sub = null) {
      arg = String(arg || "").trim();
      if (!poll || poll.ended || poll.kind === "twitch" || !userId) return false;
      const i = /^\d+$/.test(arg) ? Number(arg) - 1 : poll.options.findIndex((o) => o.toLowerCase() === arg.toLowerCase());
      if (i < 0 || i >= poll.options.length) return false;
      poll.votes[userId] = i;
      const weight = Math.min(10, Math.max(1, Math.round(Number(S().subWeight) || 1)));
      poll.weights ||= {};
      if (sub) poll.weights[userId] = weight;
      else if (sub === false) delete poll.weights[userId];
      publish();
      return true;
    }
    // Vote par un autre plugin (Points de chaîne : récompense « Voter ») : { user_id, choice }.
    hark.http.post("/vote", (req) => ({ json: { ok: vote(clean(req.json?.user_id, 40), clean(req.json?.choice, 60)) } }), { shared: true });

    // --- Pages ---------------------------------------------------------------------------------------------------------------
    hark.http.get("/poll", () => ({ json: view() }));
    hark.http.get("/state", () => ({ json: state() }));
    // Résultats (lus par Fin de live) : le plus récent en premier.
    hark.http.get("/history", () => ({ json: history }), { shared: true });
    const route = (path, fn) => hark.http.post(path, async (req) => {
      try { await fn(req.json || {}); } catch (err) { return { status: 400, text: err.message }; }
      return { json: state() };
    });
    route("/start", (j) => launch(j));
    route("/stop", () => stopPoll());
    route("/extend", () => extend());
    route("/again", () => again());
    route("/clear", () => {
      if (poll && !poll.ended && poll.kind === "twitch") throw new Error("Ce sondage est en cours sur Twitch : arrête-le d'abord");
      clearTimeout(pollTimer);
      clearTimeout(hideTimer);
      poll = null;
      if (!predActive()) pred = null;
      publish();
    });
    // id : la prédiction affichée dans le panel ; refusé si une autre a commencé entre-temps.
    const same = (j) => { if (!pred || j.id !== pred.id) throw new Error("Cette prédiction n'est plus en cours"); };
    route("/prediction/lock", (j) => { same(j); return endPrediction("LOCKED"); });
    route("/prediction/cancel", (j) => { same(j); return endPrediction("CANCELED"); });
    route("/prediction/resolve", (j) => { same(j); return endPrediction("RESOLVED", Number(j.winner)); });
    route("/prepared/save", (j) => { savePrepared(j); publishState(); });
    route("/prepared/delete", (j) => { prepared = prepared.filter((p) => p.id !== j.id); hark.storage.write("prepared.json", prepared); publishState(); });
    route("/prepared/launch", (j) => { const x = prepared.find((p) => p.id === j.id); if (!x) throw new Error("Sondage introuvable"); return launch(x); });
    route("/history/clear", () => { history = []; hark.storage.write("history.json", history); hark.broadcast("history", history); });

    const sync = () => { syncPoll(); syncPred(); };
    hark.on("connected", () => { publishState(); sync(); });
    schedule();
    if (hark.twitch.broadcaster) sync();
    publish();
    // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
    const announce = () => hark.chat.commands([
      { name: S().voteCommand || "!vote", description: "Voter pendant un sondage" },
      { name: S().pollCommand || "!sondage", description: "Lancer ou arrêter un sondage", permission: "moderator" },
    ]);
    hark.on("settings", announce);
    announce();
    return { stop: () => [pollTimer, hideTimer, predTimer, predHide, noticeTimer].forEach(clearTimeout) };
  },
};
