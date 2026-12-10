// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Fin de live » : note ce qui se passe pendant le live (follows, subs, bits, raids, récompenses, chat,
// pic de spectateurs) et le montre en générique de fin (credits.html). Remis à zéro au début de chaque live.
// À la fin du live, message de remerciement facultatif dans le chat.
// Les événements de test de l'accueil ne comptent pas ; « Fin du live » en test relance le générique, sans message.

const empty = () => ({
  startedAt: null, endedAt: null,
  follows: [], subs: [], gifts: [], bits: [], raids: [], redemptions: 0, messages: 0, chatters: [], peakViewers: 0,
});

module.exports = {
  start(hark) {
    const S = () => hark.settings.get();
    let session = { ...empty(), ...hark.storage.read("session.json", {}) };
    const chatters = new Set(session.chatters);
    let saveTimer = null;

    const recap = () => ({ ...session, chatters: [...chatters].slice(0, 300), chatterCount: chatters.size });
    function changed() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        session.chatters = [...chatters].slice(0, 2000);
        hark.storage.write("session.json", session);
        hark.broadcast("recap", recap());
        homeCard();
      }, 1000);
    }
    const addName = (list, name, extra = {}) => {
      const found = list.find((x) => x.name === name);
      if (found) Object.assign(found, extra, { count: (found.count || 1) + (extra.count || 1) });
      else list.push({ name, ...extra });
    };
    const real = (e) => !e._test;

    hark.on("twitch:channel.follow", (e) => { if (real(e) && !session.follows.includes(e.user_name)) { session.follows.push(e.user_name); changed(); } });
    hark.on("twitch:channel.subscribe", (e) => { if (real(e) && !e.is_gift) { addName(session.subs, e.user_name); changed(); } });
    hark.on("twitch:channel.subscription.message", (e) => { if (real(e)) { addName(session.subs, e.user_name, { months: e.cumulative_months }); changed(); } });
    hark.on("twitch:channel.subscription.gift", (e) => {
      if (real(e)) { addName(session.gifts, e.is_anonymous ? "Anonyme" : e.user_name, { count: Number(e.total) || 1 }); changed(); }
    });
    hark.on("twitch:channel.cheer", (e) => {
      if (!real(e)) return;
      const name = e.is_anonymous ? "Anonyme" : e.user_name;
      const found = session.bits.find((x) => x.name === name);
      if (found) found.amount += Number(e.bits) || 0; else session.bits.push({ name, amount: Number(e.bits) || 0 });
      changed();
    });
    hark.on("twitch:channel.raid", (e) => { if (real(e)) { session.raids.push({ name: e.from_broadcaster_user_name, viewers: e.viewers }); changed(); } });
    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", (e) => { if (real(e)) { session.redemptions++; changed(); } });
    hark.on("twitch:channel.chat.message", (e) => {
      if (!real(e)) return;
      session.messages++;
      if (e.chatter_user_id !== hark.twitch.broadcaster?.id) chatters.add(e.chatter_user_name);
      changed();
    });

    hark.on("twitch:stream.online", (e) => {
      if (!real(e)) return;
      session = { ...empty(), startedAt: e.started_at || new Date().toISOString() };
      chatters.clear();
      hark.log("Nouveau live : récap remis à zéro.");
      changed();
    });
    hark.on("twitch:stream.offline", async (e) => {
      if (!real(e)) { hark.broadcast("restart", recap()); return hark.log("Fin du live (test) : générique relancé, aucun message."); }
      session.endedAt = new Date().toISOString();
      changed();
      const s = S();
      if (s.thanksEnabled && s.thanksText) {
        const subs = session.subs.length + session.gifts.reduce((n, g) => n + (g.count || 1), 0);
        const text = s.thanksText
          .replace(/\{follows\}/g, session.follows.length).replace(/\{subs\}/g, subs)
          .replace(/\{bits\}/g, session.bits.reduce((n, b) => n + b.amount, 0)).replace(/\{raids\}/g, session.raids.length)
          .replace(/\{chatters\}/g, chatters.size).replace(/\{messages\}/g, session.messages);
        await hark.chat.send(text.slice(0, 500)).catch((err) => hark.log("Remerciement impossible :", err.message));
      }
    });

    // Pic de spectateurs, relevé toutes les 2 minutes pendant le live.
    setInterval(async () => {
      const b = hark.twitch.broadcaster;
      if (!b || !session.startedAt || session.endedAt) return;
      try {
        const v = (await hark.twitch.helix("GET", "/streams?user_id=" + b.id)).data?.[0]?.viewer_count;
        if (v > session.peakViewers) { session.peakViewers = v; changed(); }
      } catch {}
    }, 120000);

    function homeCard() {
      const bits = session.bits.reduce((n, b) => n + b.amount, 0);
      hark.home.set([{ icon: "🎬", label: session.endedAt ? "Récap du dernier live" : "Récap du live en cours",
        value: `${session.follows.length} follows · ${session.subs.length + session.gifts.length} subs`,
        sub: `${bits} bits · ${session.raids.length} raids · ${chatters.size} viewers dans le chat` }]);
    }

    hark.http.get("/recap", () => ({ json: recap() }));
    hark.http.post("/reset", () => { session = { ...empty(), startedAt: new Date().toISOString() }; chatters.clear(); changed(); return { json: recap() }; });
    hark.http.post("/restart", () => { hark.broadcast("restart", recap()); return { json: { ok: true } }; });
    homeCard();
  },
};
