// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Fin de live » : note ce qui se passe pendant le live (follows, subs, bits, raids, récompenses, chat,
// pic de spectateurs) et le montre en générique de fin (credits.html). Remis à zéro au début de chaque live.
// À la fin du live, message de remerciement facultatif dans le chat ; un autre quand tu lances un raid.
// Le générique repart quand OBS passe sur la scène choisie, et peut changer de scène à la fin.
// Les bots et pseudos exclus (hark.excluded) sont retirés à la lecture : la liste vaut aussi pour le live déjà noté.
// Les événements de test de l'accueil ne comptent pas ; « Fin du live » en test relance le générique, sans message.

const empty = () => ({
  startedAt: null, endedAt: null,
  follows: [], subs: [], gifts: [], bits: [], raids: [], redemptions: 0, rewards: {}, messages: 0,
  chatters: [], chatCounts: {}, peakViewers: 0, logins: {}, raidOut: null,
});

// Sections du générique, dans l'ordre par défaut (le streamer les range, les renomme, les masque).
const SECTIONS = ["follows", "subs", "gifts", "bits", "raids", "first", "top", "chatters", "rewards", "counters", "polls", "stats"];
const LEGACY = { follows: "showFollows", subs: "showSubs", gifts: "showGifts", bits: "showBits", raids: "showRaids", chatters: "showChatters", stats: "showStats" };

// « 3 h 05 », « 47 min ».
function duration(from, to) {
  const min = Math.max(0, Math.round((to - from) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

module.exports = {
  SECTIONS,
  duration,
  start(hark) {
    const S = () => hark.settings.get();
    let session = { ...empty(), ...hark.storage.read("session.json", {}) };
    const chatters = new Set(session.chatters);
    let counters = [], polls = [];
    let saveTimer = null;

    // Anciens réglages (une case par section, « Recommencer en boucle ») : repris dans les nouveaux, une seule fois.
    (async () => {
      const s = S(), patch = {};
      const hidden = Object.entries(LEGACY).filter(([, k]) => s[k] === false).map(([id]) => id);
      if (hidden.length) {
        const list = Array.isArray(s.sections) ? s.sections : SECTIONS.map((id) => ({ id }));
        patch.sections = list.map((x) => (hidden.includes(x.id) ? { ...x, show: false } : x));
        for (const id of hidden) patch[LEGACY[id]] = true;
      }
      if (s.loop === false) { patch.endAction = "arret"; patch.loop = true; }
      if (Object.keys(patch).length) await hark.settings.set(patch).catch((err) => hark.log("Reprise des anciens réglages :", err.message));
    })();

    async function readCounters() {
      if (!hark.dependencies.has("compteurs")) { counters = []; return; }
      try {
        const list = await hark.dependencies.read("compteurs", "/counters");
        counters = (Array.isArray(list) ? list : []).filter((c) => Number(c.session)).map((c) => ({ name: String(c.name || ""), icon: c.icon || "", value: Number(c.session) }));
      } catch { counters = []; }
    }

    // Résultats des sondages et prédictions terminés pendant le live (plugin Sondages).
    async function readPolls() {
      polls = [];
      if (!session.startedAt || !hark.dependencies.has("sondages")) return;
      const from = Date.parse(session.startedAt), to = session.endedAt ? Date.parse(session.endedAt) + 60000 : Infinity;
      try {
        const list = await hark.dependencies.read("sondages", "/history");
        polls = (Array.isArray(list) ? list : []).filter((p) => p.endedAt >= from && p.endedAt <= to && p.winners?.length)
          .map((p) => ({ question: String(p.question || ""), winner: p.winners.map((i) => p.options?.[i]).filter(Boolean).join(" / ") })).slice(0, 20).reverse();
      } catch {}
    }
    const readOthers = () => Promise.all([readCounters(), readPolls()]);

    function recap() {
      const end = session.endedAt ? Date.parse(session.endedAt) : Date.now();
      const out = (name) => !!hark.excluded?.has(name, session.logins[name]);
      const keep = (list) => list.filter((x) => !out(x.name));
      const counts = Object.entries(session.chatCounts);
      const hidden = counts.reduce((n, [name, c]) => n + (out(name) ? c : 0), 0);
      const top = counts.filter(([name]) => !out(name)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count }));
      const rewardsTop = Object.entries(session.rewards).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([title, count]) => ({ title, count }));
      const list = [...chatters].filter((name) => !out(name));
      return {
        ...session, chatCounts: undefined, logins: undefined,
        follows: session.follows.filter((name) => !out(name)), subs: keep(session.subs), gifts: keep(session.gifts), bits: keep(session.bits), raids: keep(session.raids),
        messages: Math.max(0, session.messages - hidden),
        chatters: list.slice(0, 300), chatterCount: list.length, first: list.slice(0, 3), top, rewardsTop, counters, polls,
        duration: session.startedAt ? duration(Date.parse(session.startedAt), end) : "",
      };
    }
    function changed() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        session.chatters = [...chatters].slice(0, 2000);
        hark.storage.write("session.json", session);
        await readOthers();
        hark.broadcast("recap", recap());
      }, 1000);
    }
    const addName = (list, name, extra = {}) => {
      const found = list.find((x) => x.name === name);
      if (found) Object.assign(found, extra, { count: (found.count || 1) + (extra.count || 1) });
      else list.push({ name, ...extra });
    };
    const login = (name, l) => { if (name && l && Object.keys(session.logins).length < 3000) session.logins[name] = l; };
    const real = (e) => !e._test;

    hark.on("twitch:channel.follow", (e) => {
      if (real(e) && !session.follows.includes(e.user_name)) { session.follows.push(e.user_name); login(e.user_name, e.user_login); changed(); }
    });
    hark.on("twitch:channel.subscribe", (e) => { if (real(e) && !e.is_gift) { addName(session.subs, e.user_name); login(e.user_name, e.user_login); changed(); } });
    hark.on("twitch:channel.subscription.message", (e) => {
      if (real(e)) { addName(session.subs, e.user_name, { months: e.cumulative_months }); login(e.user_name, e.user_login); changed(); }
    });
    hark.on("twitch:channel.subscription.gift", (e) => {
      if (!real(e)) return;
      addName(session.gifts, e.is_anonymous ? "Anonyme" : e.user_name, { count: Number(e.total) || 1 });
      if (!e.is_anonymous) login(e.user_name, e.user_login);
      changed();
    });
    hark.on("twitch:channel.cheer", (e) => {
      if (!real(e)) return;
      const name = e.is_anonymous ? "Anonyme" : e.user_name;
      const found = session.bits.find((x) => x.name === name);
      if (found) found.amount += Number(e.bits) || 0; else session.bits.push({ name, amount: Number(e.bits) || 0 });
      if (!e.is_anonymous) login(e.user_name, e.user_login);
      changed();
    });
    hark.on("twitch:channel.raid", (e) => {
      if (!real(e)) return;
      session.raids.push({ name: e.from_broadcaster_user_name, viewers: e.viewers });
      login(e.from_broadcaster_user_name, e.from_broadcaster_user_login);
      changed();
    });
    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", (e) => {
      if (!real(e)) return;
      session.redemptions++;
      const title = String(e.reward?.title || "").slice(0, 60);
      if (title && (title in session.rewards || Object.keys(session.rewards).length < 100)) session.rewards[title] = (session.rewards[title] || 0) + 1;
      changed();
    });
    hark.on("twitch:channel.chat.message", (e) => {
      if (!real(e)) return;
      session.messages++;
      if (e.chatter_user_id !== hark.twitch.broadcaster?.id) {
        const name = e.chatter_user_name;
        chatters.add(name);
        login(name, e.chatter_user_login);
        if (name in session.chatCounts || Object.keys(session.chatCounts).length < 5000) session.chatCounts[name] = (session.chatCounts[name] || 0) + 1;
      }
      changed();
    });

    hark.on("twitch:stream.online", (e) => {
      if (!real(e)) return;
      session = { ...empty(), startedAt: e.started_at || new Date().toISOString() };
      chatters.clear();
      hark.log("Nouveau live : récap remis à zéro.");
      changed();
    });

    // Variables des messages : {follows}, {subs}, {bits}, {raids}, {chatters}, {messages}, {duree}, {pic}, {top}, {cible}, {viewers}.
    function values(extra = {}) {
      const r = recap();
      return {
        follows: r.follows.length,
        subs: r.subs.length + r.gifts.reduce((n, g) => n + (g.count || 1), 0),
        bits: r.bits.reduce((n, b) => n + b.amount, 0),
        raids: r.raids.length,
        chatters: r.chatterCount,
        messages: r.messages,
        duree: r.duration,
        pic: session.peakViewers,
        top: r.top[0]?.name || "",
        ...extra,
      };
    }
    const send = (text, extra) => {
      const msg = hark.template.fill(text, values(extra)).trim().slice(0, 500);
      return msg ? hark.chat.send(msg).catch((err) => hark.log("Message impossible :", err.message)) : null;
    };

    hark.on("twitch:stream.offline", async (e) => {
      if (!real(e)) { hark.broadcast("restart", recap()); return hark.log("Fin du live (test) : générique relancé, aucun message."); }
      session.endedAt = new Date().toISOString();
      changed();
      const s = S();
      if (s.thanksEnabled && s.thanksText) await send(s.thanksText);
    });
    hark.on("twitch:channel.raid.out", async (e) => {
      if (!real(e)) return;
      session.raidOut = { name: e.to_broadcaster_user_name, viewers: e.viewers };
      changed();
      const s = S();
      if (s.raidOutEnabled && s.raidOutText) await send(s.raidOutText, { cible: e.to_broadcaster_user_name, viewers: e.viewers });
    });

    // Lancement automatique : OBS passe sur la scène choisie.
    hark.on("obs:scene", (scene) => {
      const s = S();
      if (scene && s.autoScene && scene === s.autoScene) { hark.broadcast("restart", recap()); hark.log(`Scène « ${scene} » : générique relancé.`); }
    });
    hark.on("dependencies", () => changed());
    hark.on("excluded", () => changed());

    // Pic de spectateurs, relevé toutes les 2 minutes pendant le live.
    const peak = setInterval(async () => {
      const b = hark.twitch.broadcaster;
      if (!b || !session.startedAt || session.endedAt) return;
      try {
        const v = (await hark.twitch.helix("GET", "/streams?user_id=" + b.id)).data?.[0]?.viewer_count;
        if (v > session.peakViewers) { session.peakViewers = v; changed(); }
      } catch {}
    }, 120000);

    // Avatars des viewers (cartes) : lus sur Twitch par paquets de 100, gardés jusqu'au redémarrage.
    const avatars = new Map();
    async function avatarsOf(names) {
      const want = [...new Set(names)].filter((n) => n && n !== "Anonyme").slice(0, 300)
        .map((n) => [n, (session.logins[n] || n).toLowerCase()]).filter(([, l]) => /^\w{1,25}$/.test(l));
      const missing = want.filter(([, l]) => !avatars.has(l)).map(([, l]) => l);
      for (let i = 0; i < missing.length; i += 100) {
        const part = missing.slice(i, i + 100);
        try {
          const r = await hark.twitch.helix("GET", "/users?" + part.map((l) => "login=" + l).join("&"));
          for (const u of r.data || []) avatars.set(u.login, u.profile_image_url || "");
        } catch (err) { hark.log("Avatars :", err.message); break; }
        for (const l of part) if (!avatars.has(l)) avatars.set(l, "");
      }
      return Object.fromEntries(want.map(([n, l]) => [n, avatars.get(l) || ""]).filter(([, u]) => u));
    }

    // Fin du générique dans OBS : changement de scène facultatif (une fois toutes les 10 secondes au plus).
    // La page envoie la scène de sa version, et si OBS la montre (onAir : null s'il ne l'a pas dit) : un générique qui se
    // termine hors de l'antenne ne change jamais la scène. loadedAgo : âge de la page si le générique n'a
    // jamais été relancé ; ouverte en même temps que Hark!, elle s'est lancée toute seule.
    const bootedAt = Date.now();
    let lastEnd = 0;
    hark.http.post("/ended", async (req) => {
      const scene = typeof req.json?.scene === "string" ? req.json.scene.slice(0, 200) : "";
      if (!scene || Date.now() - lastEnd < 10000) return { json: { ok: true } };
      const kept = (why) => { hark.log(`Générique terminé : la scène « ${scene} » n'est pas lancée, ${why}.`); return { json: { ok: true } }; };
      if (req.json.onAir === false) return kept("le générique n'était plus à l'antenne");
      const ago = req.json.loadedAgo;
      if (req.json.onAir !== true && typeof ago === "number" && Date.now() - ago < bootedAt + 20000) return kept("il s'était lancé tout seul au démarrage de Hark!");
      lastEnd = Date.now();
      try { await hark.obs.setScene(scene); hark.log(`Générique terminé : scène « ${scene} ».`); }
      catch (err) { hark.log("Changement de scène impossible :", err.message); }
      return { json: { ok: true } };
    });

    hark.http.get("/recap", async () => { await readOthers(); return { json: recap() }; });
    hark.http.get("/avatars", async () => {
      const r = recap();
      return { json: await avatarsOf([...r.follows, ...r.subs.map((x) => x.name), ...r.gifts.map((x) => x.name), ...r.bits.map((x) => x.name),
        ...r.raids.map((x) => x.name), ...r.first, ...r.top.map((x) => x.name), ...r.chatters]) };
    });
    hark.http.get("/scenes", async () => {
      try { return { json: (await hark.obs.scenes()).scenes || [] }; } catch { return { json: [] }; }
    });
    hark.http.post("/reset", () => { session = { ...empty(), startedAt: new Date().toISOString() }; chatters.clear(); changed(); return { json: recap() }; });
    hark.http.post("/restart", () => { hark.broadcast("restart", recap()); return { json: { ok: true } }; });

    return { stop: () => { clearInterval(peak); clearTimeout(saveTimer); } };
  },
};
