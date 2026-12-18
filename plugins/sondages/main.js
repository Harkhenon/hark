// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Sondages » : un sondage à la fois, voté dans le chat avec « !vote 2 » (ou « !vote » + le texte du choix).
// Un vote par viewer (il peut changer d'avis). Lancé depuis le panel, ou par un modo :
//   !sondage Question ? | Choix 1 | Choix 2 | 60     (le dernier nombre = durée en secondes, facultatif)
//   !sondage stop                                    (arrête et donne les résultats)
// Les messages de test de l'accueil votent (pour voir l'overlay), mais rien n'est écrit dans le chat pour eux.

const MAX_OPTIONS = 6;

function roleOk(badges = []) {
  const sets = badges.map((b) => b.set_id);
  return sets.includes("broadcaster") || sets.includes("moderator");
}

module.exports = {
  start(hark) {
    const S = () => hark.settings.get();
    let poll = hark.storage.read("poll.json", null); // { question, options, votes: { userId: index }, startedAt, endsAt, ended }
    let timer = null;
    const say = (text, e) => {
      if (e && e._test) return hark.log("Test : message non envoyé :", text);
      return hark.chat.send(String(text).slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    };

    function view() {
      if (!poll) return { poll: null };
      const counts = poll.options.map(() => 0);
      for (const i of Object.values(poll.votes)) if (counts[i] != null) counts[i]++;
      const total = counts.reduce((a, b) => a + b, 0);
      const max = Math.max(0, ...counts);
      return { poll: {
        question: poll.question, options: poll.options, counts, total, startedAt: poll.startedAt, endsAt: poll.endsAt, ended: !!poll.ended,
        winners: poll.ended && total ? counts.map((c, i) => (c === max ? i : -1)).filter((i) => i >= 0) : [],
        hideAt: poll.ended ? poll.endedAt + Math.max(0, Number(S().showAfter) || 0) * 1000 : null,
      }, voteCommand: S().voteCommand };
    }

    function publish() {
      hark.storage.write("poll.json", poll);
      hark.broadcast("poll", view());
      const v = view().poll;
      // Accueil : le résultat en direct (rien tant qu'aucun sondage n'a été lancé).
      const part = (i) => (v.total ? Math.round((100 * v.counts[i]) / v.total) : 0);
      hark.home.set(v ? [{ icon: "📊", label: v.ended ? "Dernier sondage" : "Sondage en cours", value: `${v.total} vote${v.total > 1 ? "s" : ""}`, sub: v.question,
        highlight: !v.ended, bars: v.options.map((label, i) => ({ label, value: part(i) })) }] : []);
    }

    function schedule() {
      clearTimeout(timer);
      if (poll && !poll.ended && poll.endsAt) timer = setTimeout(() => stop(), Math.max(0, poll.endsAt - Date.now()));
    }

    function startPoll(question, options, seconds, e) {
      question = String(question || "").trim().slice(0, 150);
      options = options.map((o) => String(o || "").trim().slice(0, 60)).filter(Boolean).slice(0, MAX_OPTIONS);
      if (!question || options.length < 2) throw new Error("Il faut une question et au moins 2 choix");
      const secs = Math.min(3600, Math.max(0, Math.round(Number(seconds) || 0)));
      poll = { question, options, votes: {}, startedAt: Date.now(), endsAt: secs ? Date.now() + secs * 1000 : null, ended: false };
      publish();
      schedule();
      hark.log(`Sondage lancé : ${question} (${options.length} choix${secs ? ", " + secs + " s" : ""})`);
      const cmd = S().voteCommand;
      if (S().announce) say(`📊 ${question} → ` + options.map((o, i) => `${cmd} ${i + 1} : ${o}`).join(" · "), e);
    }

    function stop(e) {
      if (!poll || poll.ended) return;
      poll.ended = true;
      poll.endedAt = Date.now();
      clearTimeout(timer);
      publish();
      const v = view().poll;
      hark.log(`Sondage terminé : ${v.total} votes.`);
      if (S().announceResults) {
        say(!v.total ? `📊 Sondage terminé : aucun vote pour « ${v.question} ».`
          : `📊 Résultat : ${v.winners.map((i) => v.options[i]).join(" / ")} (${v.counts[v.winners[0]]} vote${v.counts[v.winners[0]] > 1 ? "s" : ""} sur ${v.total})`, e);
      }
      // L'overlay se cache tout seul après « showAfter » secondes : on lui renvoie l'état à ce moment-là.
      setTimeout(() => hark.broadcast("poll", view()), Math.max(0, Number(S().showAfter) || 0) * 1000 + 200);
    }

    hark.on("twitch:channel.chat.message", (e) => {
      const text = String(e.message?.text || "").trim();
      const lower = text.toLowerCase();
      const s = S();
      const voteCmd = String(s.voteCommand || "!vote").toLowerCase();
      const pollCmd = String(s.pollCommand || "!sondage").toLowerCase();
      if (lower.startsWith(pollCmd + " ") || lower === pollCmd) {
        if (!roleOk(e.badges) && !e._test) return;
        const rest = text.slice(pollCmd.length).trim();
        if (!rest || /^(stop|fin|end)$/i.test(rest)) return stop(e);
        const parts = rest.split("|").map((x) => x.trim()).filter(Boolean);
        let secs = 0;
        if (parts.length > 3 && /^\d+$/.test(parts[parts.length - 1])) secs = Number(parts.pop());
        try { startPoll(parts[0], parts.slice(1), secs, e); } catch (err) { say("📊 " + err.message + " : " + pollCmd + " Question ? | Choix 1 | Choix 2", e); }
        return;
      }
      if (!poll || poll.ended || !(lower === voteCmd || lower.startsWith(voteCmd + " "))) return;
      vote(e.chatter_user_id, text.slice(voteCmd.length));
    });

    // Vote : numéro du choix ou son texte. false si refusé (pas de sondage, choix inconnu).
    function vote(userId, arg) {
      arg = String(arg || "").trim();
      if (!poll || poll.ended || !userId) return false;
      const i = /^\d+$/.test(arg) ? Number(arg) - 1 : poll.options.findIndex((o) => o.toLowerCase() === arg.toLowerCase());
      if (i < 0 || i >= poll.options.length) return false;
      poll.votes[userId] = i;
      publish();
      return true;
    }
    // Vote par un autre plugin (Points de chaîne : récompense « Voter ») : { user_id, choice }.
    hark.http.post("/vote", (req) => ({ json: { ok: vote(String(req.json?.user_id || "").slice(0, 40), String(req.json?.choice ?? "").slice(0, 60)) } }), { shared: true });

    hark.http.get("/poll", () => ({ json: view() }));
    hark.http.post("/start", (req) => {
      try { startPoll(req.json?.question, Array.isArray(req.json?.options) ? req.json.options : [], req.json?.seconds); }
      catch (err) { return { status: 400, text: err.message }; }
      return { json: view() };
    });
    hark.http.post("/stop", () => { stop(); return { json: view() }; });
    hark.http.post("/clear", () => { clearTimeout(timer); poll = null; publish(); return { json: view() }; });
    schedule();
    if (poll && !poll.ended && poll.endsAt && poll.endsAt < Date.now()) stop();
    publish();
    // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
    const announce = () => hark.chat.commands([
      { name: S().voteCommand || "!vote", description: "Voter pendant un sondage" },
      { name: S().pollCommand || "!sondage", description: "Lancer ou arrêter un sondage", permission: "moderator" },
    ]);
    hark.on("settings", announce);
    announce();
  },
};
