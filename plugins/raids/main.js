// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Raids » :
//  - raids reçus : message de bienvenue (variables et conditions de Hark!), shoutout, carte du raideur à l'écran (avatar,
//    titre de son live, dernier clip ; petite ou grande carte selon la taille du raid, son différent) ;
//  - historique et fidèles (« 3e raid »), bouton « raid retour » ;
//  - file des shoutouts (Twitch : un toutes les 2 minutes, et pas deux fois la même chaîne en 1 heure), « !so pseudo » ;
//  - lancer un raid depuis Hark! (recherche, même jeu, habitués), message « on part chez X », compte à rebours ;
//  - mode protection : chat en mode followers N minutes après un raid suspect (comptes tout neufs).
// Raid de test (bouton « Tester » des réglages) : seulement la carte et le son, rien dans le chat ni sur Twitch.

// Délais (modifiables par les tests) : Twitch accepte un shoutout toutes les 2 minutes, et pas deux fois la même chaîne
// en une heure ; il lance le raid au bout de 90 s (ou avant, avec « Raid maintenant ») ; on regarde qui écrit pendant
// la première minute après un raid reçu.
const T = { soGap: 2 * 60000, soSame: 60 * 60000, raidWait: 90000, watch: 60000, minute: 60000 };
const DAY = 86400000;
const clean = (v, n) => String(v ?? "").trim().slice(0, n);
const loginOk = (l) => /^\w{1,25}$/.test(l);

function roleOk(badges = []) {
  const sets = badges.map((b) => b.set_id);
  return sets.includes("broadcaster") || sets.includes("moderator");
}

module.exports = {
  T,
  start(hark) {
    const S = () => hark.settings.get();
    // Raids reçus (anciennes versions : 20 au plus, sans identifiant).
    let history = hark.storage.read("history.json", []).filter((x) => x && x.raider);
    let outs = hark.storage.read("out.json", []); // raids lancés : { id, login, name, at }
    let pending = null;  // raid lancé depuis Hark!, pas encore parti : { id, login, name, avatar, at, endsAt }
    let pendingTimer = null;
    const soQueue = [];  // { id, login, name, why }
    let soLast = 0;
    const soDone = new Map(); // id -> heure du dernier shoutout
    let soTimer = null;
    let soAllowed = true;
    let protection = null; // { until, timer } : mode followers mis par le plugin
    const scopes = () => hark.twitch.broadcaster?.scopes || [];
    const say = (text, e) => {
      text = String(text || "").trim().slice(0, 500);
      if (!text) return;
      if (e?._test) return hark.log("Test : message non envoyé :", text);
      return hark.chat.send(text).catch((err) => hark.log("Message impossible :", err.message));
    };
    const fill = (text, v) => hark.template.fill(String(text || ""), v).trim();
    const saveHistory = () => hark.storage.write("history.json", history);

    // --- Accueil ----------------------------------------------------------------------------------
    function publish() {
      const cards = [];
      if (pending) {
        cards.push({ icon: "🚀", label: "Raid en préparation", value: pending.name, highlight: true, sub: "Départ au plus tard à " + new Date(pending.endsAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          buttons: [{ label: "Annuler", title: "Annuler le raid", action: "cancel" }] });
      }
      if (soQueue.length) cards.push({ icon: "📣", label: "Shoutouts en attente", value: String(soQueue.length), sub: soQueue.map((x) => x.name).join(", ").slice(0, 120) });
      hark.home.set(cards);
      hark.broadcast("state", state());
    }
    const state = () => ({ pending, soQueue, soNext: soQueue.length ? Math.max(Date.now(), soLast + T.soGap) : null, protection: protection ? { until: protection.until } : null,
      can: { raid: scopes().includes("channel:manage:raids"), shoutout: scopes().includes("moderator:manage:shoutouts"), chat: scopes().includes("moderator:manage:chat_settings") } });

    // --- Infos d'une chaîne ---------------------------------------------------------------------------
    async function channelInfo(id, base = {}) {
      const s = S();
      const info = { avatar: "", game: "un jeu mystère", title: "", clip: null, createdAt: null, ...base };
      try {
        const [u, c, clips] = await Promise.all([
          hark.twitch.helix("GET", "/users?id=" + encodeURIComponent(id)),
          hark.twitch.helix("GET", "/channels?broadcaster_id=" + encodeURIComponent(id)),
          s.cardClip ? hark.twitch.helix("GET", `/clips?broadcaster_id=${encodeURIComponent(id)}&first=5`).catch(() => ({ data: [] })) : { data: [] },
        ]);
        const user = u.data?.[0];
        info.avatar = user?.profile_image_url || "";
        info.createdAt = user?.created_at || null;
        info.game = c.data?.[0]?.game_name || info.game;
        info.title = c.data?.[0]?.title || "";
        // Dernier clip : le plus récent des 5 plus vus (Twitch les trie par vues).
        const clip = (clips.data || []).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
        if (clip) info.clip = { title: clip.title, thumbnail: clip.thumbnail_url, views: clip.view_count };
      } catch (err) {
        hark.log("Infos de la chaîne indisponibles :", err.message);
      }
      return info;
    }

    // --- Shoutouts ----------------------------------------------------------------------------------
    function queueShoutout(t) {
      if (!t?.id) return "chaîne inconnue";
      if (soQueue.some((x) => x.id === t.id)) return "déjà dans la file";
      const last = soDone.get(t.id);
      if (last && Date.now() - last < T.soSame) return `déjà fait il y a moins d'une heure`;
      soQueue.push({ id: t.id, login: t.login, name: t.name, why: t.why || "", game: t.game || "", title: t.title || "" });
      if (soQueue.length > 20) soQueue.shift();
      runShoutouts();
      publish();
      return null;
    }
    function runShoutouts() {
      clearTimeout(soTimer);
      if (!soQueue.length) return;
      const wait = Math.max(0, soLast + T.soGap - Date.now());
      soTimer = setTimeout(async () => {
        const t = soQueue.shift();
        soLast = Date.now();
        await shoutout(t);
        publish();
        runShoutouts();
      }, wait);
    }
    async function shoutout(t) {
      const b = hark.twitch.broadcaster;
      soDone.set(t.id, Date.now());
      if (soAllowed && b && scopes().includes("moderator:manage:shoutouts")) {
        try {
          await hark.twitch.helix("POST", `/chat/shoutouts?from_broadcaster_id=${b.id}&to_broadcaster_id=${t.id}&moderator_id=${b.id}`);
          hark.log("Shoutout officiel envoyé à", t.name);
          return;
        } catch (err) {
          if (err.status === 401 || err.status === 403) { soAllowed = false; hark.log("Shoutout officiel impossible (reconnecte ton compte Twitch sur l'accueil) : message à la place."); }
          else if (err.status === 429) { soQueue.unshift(t); soDone.delete(t.id); hark.log("Twitch demande d'attendre avant le prochain shoutout : nouvel essai dans 2 minutes."); return; }
          else hark.log("Shoutout officiel refusé :", err.message, "→ message à la place.");
        }
      }
      const s = S();
      if (s.soText) await say(fill(s.soText, { raider: t.name, login: t.login, game: t.game || "un jeu mystère", titre: t.title || "", viewers: "" }));
    }

    // --- Mode protection ------------------------------------------------------------------------------
    async function protect(reason) {
      const s = S();
      const b = hark.twitch.broadcaster;
      if (!b || !scopes().includes("moderator:manage:chat_settings")) return hark.log("Mode protection impossible : reconnecte ton compte Twitch (autorisation des modes du chat).");
      const minutes = Math.max(1, Number(s.protectMinutes) || 10);
      const ms = minutes * T.minute;
      try {
        if (!protection) {
          const cur = (await hark.twitch.helix("GET", `/chat/settings?broadcaster_id=${b.id}`)).data?.[0];
          if (cur?.follower_mode) return hark.log("Raid suspect, mais le chat est déjà en mode followers.");
          await hark.twitch.helix("PATCH", `/chat/settings?broadcaster_id=${b.id}&moderator_id=${b.id}`, { follower_mode: true, follower_mode_duration: Math.max(0, Number(s.protectFollowMinutes) || 0) });
          if (s.protectText) await say(s.protectText);
        } else clearTimeout(protection.timer);
        const until = Date.now() + ms;
        protection = { until, timer: setTimeout(unprotect, ms) };
        hark.log(`Mode protection (${reason}) : chat en mode followers pendant ${minutes} min.`);
        publish();
      } catch (err) { hark.log("Mode protection impossible :", err.message); }
    }
    async function unprotect() {
      if (!protection) return;
      clearTimeout(protection.timer);
      protection = null;
      const b = hark.twitch.broadcaster;
      try { await hark.twitch.helix("PATCH", `/chat/settings?broadcaster_id=${b.id}&moderator_id=${b.id}`, { follower_mode: false }); hark.log("Mode protection terminé : mode followers retiré."); }
      catch (err) { hark.log("Fin du mode protection impossible (retire le mode followers à la main) :", err.message); }
      publish();
    }
    // Après un raid : premiers viewers qui écrivent, dont on vérifie l'âge du compte.
    let watch = null; // { until, ids: Set }
    async function checkWatch(w) {
      if (watch === w) watch = null;
      const s = S();
      const ids = [...w.ids].slice(0, 100);
      if (ids.length < (Number(s.protectMinChatters) || 5)) return;
      try {
        const users = (await hark.twitch.helix("GET", "/users?" + ids.map((i) => "id=" + encodeURIComponent(i)).join("&"))).data || [];
        const young = users.filter((u) => Date.now() - Date.parse(u.created_at) < (Number(s.protectDays) || 7) * DAY).length;
        if (young / Math.max(1, users.length) >= (Number(s.protectShare) || 50) / 100) await protect(`${young} comptes sur ${users.length} créés il y a moins de ${s.protectDays} jours`);
      } catch (err) { hark.log("Vérification des comptes impossible :", err.message); }
    }

    // --- Raid reçu -----------------------------------------------------------------------------------
    let shown = null; // dernière carte montrée : un overlay rechargé en plein milieu la reprend (GET /card)
    hark.on("twitch:channel.raid", async (e) => {
      const s = S();
      const viewers = Number(e.viewers) || 0;
      if (viewers < (Number(s.minViewers) || 0)) return;
      const id = String(e.from_broadcaster_user_id || "");
      const base = { raider: e.from_broadcaster_user_name, login: e.from_broadcaster_user_login, viewers };
      const info = e._test ? { ...base, avatar: "", game: "Jeu de test", title: "Titre du live de test", clip: null } : await channelInfo(id, base);
      const fois = (e._test ? 0 : history.filter((h) => (h.id && h.id === id) || String(h.login).toLowerCase() === String(base.login).toLowerCase()).length) + 1;
      const big = Number(s.bigRaid) > 0 && viewers >= Number(s.bigRaid);
      const values = { ...base, game: info.game, titre: info.title, fois, grand: big ? 1 : 0 };
      if (s.cardEnabled) {
        const at = Math.max(Date.now(), (shown?.at || 0) + 1); // unique : la page y reconnaît une carte déjà montrée
        shown = { at, card: { ...info, fois, big, sound: big ? s.bigSound : s.smallSound, volume: s.soundVolume, at,
          text: fill(big && s.bigText ? s.bigText : s.cardText, values), heading: big && s.bigTitle ? s.bigTitle : s.cardTitle } };
        hark.broadcast("raid", shown.card);
      }
      if (e._test) { hark.log("Raid de test : carte seulement (rien dans le chat ni sur Twitch)."); return; }
      history.unshift({ id, raider: base.raider, login: base.login, viewers, at: new Date().toISOString() });
      history.splice(500);
      saveHistory();
      if (s.welcomeEnabled && s.welcomeText) await say(fill(s.welcomeText, values));
      if (s.shoutoutEnabled) setTimeout(() => queueShoutout({ id, login: base.login, name: base.raider, why: "raid", game: info.game, title: info.title }), Math.max(0, Number(s.shoutoutDelay) || 0) * 1000);
      // Protection : raideur au compte tout neuf, ou premiers messages venant surtout de comptes neufs.
      if (s.protectEnabled && viewers >= (Number(s.protectMinViewers) || 0)) {
        if (info.createdAt && Date.now() - Date.parse(info.createdAt) < (Number(s.protectDays) || 7) * DAY) protect("chaîne du raideur créée il y a moins de " + s.protectDays + " jours");
        else { const w = { ids: new Set() }; watch = w; setTimeout(() => checkWatch(w), T.watch); }
      }
      publish();
    });

    // --- Chat : !so, et premiers messages après un raid --------------------------------------------------
    hark.on("twitch:channel.chat.message", async (e) => {
      if (watch && !e._test && e.chatter_user_id) watch.ids.add(e.chatter_user_id);
      const s = S();
      const cmd = String(s.soCommand || "").toLowerCase();
      const text = String(e.message?.text || "").trim();
      const [word, arg] = text.split(/\s+/);
      if (!cmd || word?.toLowerCase() !== cmd || !(roleOk(e.badges) || e._test)) return;
      const login = String(arg || "").replace(/^@/, "").toLowerCase();
      if (!loginOk(login)) return say(`📣 ${cmd} pseudo`, e);
      try {
        const u = (await hark.twitch.helix("GET", "/users?login=" + login)).data?.[0];
        if (!u) return say(`📣 Chaîne « ${login} » introuvable.`, e);
        if (e._test) return hark.log("Test : shoutout non envoyé pour", u.display_name);
        const why = queueShoutout({ id: u.id, login: u.login, name: u.display_name, why: "!so" });
        const pos = soQueue.findIndex((x) => x.id === u.id);
        if (why) say(`📣 Shoutout pour ${u.display_name} : ${why}.`, e);
        else if (pos > 0 || soLast + T.soGap > Date.now()) say(`📣 Shoutout pour ${u.display_name} dans ${Math.ceil((Math.max(soLast + T.soGap, Date.now()) + pos * T.soGap - Date.now()) / 60000)} min (Twitch limite à un toutes les 2 minutes).`, e);
      } catch (err) { hark.log("!so impossible :", err.message); }
    });
    const announce = () => {
      const s = S();
      hark.chat.commands(s.soCommand ? [{ name: s.soCommand, description: "Shoutout pour une chaîne (file d'attente : un toutes les 2 minutes)", permission: "moderator" }] : []);
    };
    announce();
    hark.on("settings", () => { soAllowed = true; announce(); });

    // --- Raid sortant --------------------------------------------------------------------------------
    async function startRaid(id) {
      const b = hark.twitch.broadcaster;
      if (!b) throw new Error("Compte Twitch non connecté");
      if (!scopes().includes("channel:manage:raids")) throw new Error("Autorisation manquante : reconnecte ton compte Twitch sur l'accueil de Hark!");
      const u = (await hark.twitch.helix("GET", "/users?id=" + encodeURIComponent(id))).data?.[0];
      if (!u) throw new Error("Chaîne introuvable");
      try { await hark.twitch.helix("POST", `/raids?from_broadcaster_id=${b.id}&to_broadcaster_id=${u.id}`); }
      catch (err) {
        if (err.status === 409) throw new Error("Un raid est déjà en préparation sur Twitch");
        if (err.status === 400) throw new Error("Twitch refuse ce raid (chaîne pas en live, ou qui n'accepte pas les raids)");
        throw err;
      }
      pending = { id: u.id, login: u.login, name: u.display_name, avatar: u.profile_image_url || "", at: Date.now(), endsAt: Date.now() + T.raidWait };
      clearTimeout(pendingTimer);
      pendingTimer = setTimeout(() => { pending = null; publish(); hark.broadcast("countdown", null); }, T.raidWait + 30000);
      const s = S();
      if (s.raidOutEnabled) await say(fill(s.raidOutText, { cible: u.display_name, login: u.login }));
      if (s.countdownEnabled) hark.broadcast("countdown", { name: u.display_name, avatar: pending.avatar, endsAt: pending.endsAt, text: s.countdownText });
      hark.log("Raid vers", u.display_name, "en préparation.");
      publish();
      return pending;
    }
    async function cancelRaid() {
      const b = hark.twitch.broadcaster;
      if (!b) throw new Error("Compte Twitch non connecté");
      await hark.twitch.helix("DELETE", `/raids?broadcaster_id=${b.id}`);
      hark.log("Raid annulé" + (pending ? " (" + pending.name + ")" : "") + ".");
      pending = null;
      clearTimeout(pendingTimer);
      hark.broadcast("countdown", null);
      publish();
    }
    hark.on("twitch:channel.raid.out", (e) => {
      if (e._test) return;
      outs.unshift({ id: String(e.to_broadcaster_user_id || ""), login: e.to_broadcaster_user_login, name: e.to_broadcaster_user_name, viewers: Number(e.viewers) || 0, at: new Date().toISOString() });
      outs.splice(200);
      hark.storage.write("out.json", outs);
      pending = null;
      clearTimeout(pendingTimer);
      hark.broadcast("countdown", null);
      publish();
    });
    hark.on("home:action", (a) => { if (a === "cancel" && pending) cancelRaid().catch((err) => hark.log("Annulation impossible :", err.message)); });

    // Chaînes à raider : recherche, même jeu (et même langue), habitués (ceux qui t'ont raidé ou que tu as raidés).
    const fromStream = (x) => ({ id: x.user_id, login: x.user_login, name: x.user_name, game: x.game_name, title: x.title, viewers: x.viewer_count, live: true, thumbnail: (x.thumbnail_url || "").replace("{width}", "320").replace("{height}", "180") });
    async function suggestions(kind, q) {
      const b = hark.twitch.broadcaster;
      if (!b) throw new Error("Compte Twitch non connecté");
      if (kind === "recherche") {
        q = clean(q, 60);
        if (!q) return [];
        const r = (await hark.twitch.helix("GET", `/search/channels?query=${encodeURIComponent(q)}&live_only=true&first=20`)).data || [];
        return r.filter((x) => x.id !== b.id).map((x) => ({ id: x.id, login: x.broadcaster_login, name: x.display_name, game: x.game_name, title: x.title, live: x.is_live, thumbnail: x.thumbnail_url }));
      }
      if (kind === "jeu") {
        const me = (await hark.twitch.helix("GET", "/channels?broadcaster_id=" + b.id)).data?.[0];
        if (!me?.game_id) return [];
        const lang = me.broadcaster_language && me.broadcaster_language !== "other" ? "&language=" + me.broadcaster_language : "";
        return ((await hark.twitch.helix("GET", `/streams?game_id=${me.game_id}${lang}&first=40`)).data || []).filter((x) => x.user_id !== b.id).map(fromStream);
      }
      // Habitués : en live maintenant, du plus fidèle au moins fidèle.
      const score = new Map();
      for (const h of [...history, ...outs]) if (h.id && h.id !== b.id) score.set(h.id, (score.get(h.id) || 0) + 1);
      const ids = [...score.keys()].sort((a, c) => score.get(c) - score.get(a)).slice(0, 100);
      if (!ids.length) return [];
      const live = ((await hark.twitch.helix("GET", "/streams?" + ids.map((i) => "user_id=" + i).join("&") + "&first=100")).data || []).map(fromStream);
      return live.map((x) => ({ ...x, raids: score.get(x.id) })).sort((a, c) => c.raids - a.raids);
    }

    // --- Routes ---------------------------------------------------------------------------------------
    // Raids reçus, avec le nombre de fois pour chaque raideur ; raids lancés.
    hark.http.get("/history", () => {
      // Une chaîne = son identifiant de connexion (les raids des anciennes versions n'ont pas d'identifiant Twitch).
      const key = (h) => String(h.login || "").toLowerCase();
      const count = new Map(), ids = new Map();
      for (const h of history) { count.set(key(h), (count.get(key(h)) || 0) + 1); if (h.id && !ids.has(key(h))) ids.set(key(h), h.id); }
      return { json: { received: history.slice(0, 100).map((h) => ({ ...h, id: h.id || ids.get(key(h)) || "", fois: count.get(key(h)) })), out: outs.slice(0, 50),
        fideles: [...count.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => { const h = history.find((x) => key(x) === k); return { id: ids.get(k) || "", login: h.login, raider: h.raider, fois: n }; }) } };
    });
    hark.http.get("/state", () => ({ json: state() }));
    hark.http.get("/card", () => {
      const from = shown ? Math.max(0, Date.now() - shown.at) : 0;
      return { json: shown && from < Math.max(3, Number(S().cardSeconds) || 12) * 1000 ? { card: shown.card, from } : { card: null } };
    });
    hark.http.get("/suggest", async (req) => {
      try { return { json: await suggestions(["recherche", "jeu", "habitues"].includes(req.query.kind) ? req.query.kind : "habitues", req.query.q) }; }
      catch (err) { return { status: 502, text: err.message }; }
    });
    hark.http.post("/raid", async (req) => {
      const id = String(req.json?.id || "");
      if (!/^\d{1,20}$/.test(id)) return { status: 400, text: "Chaîne invalide" };
      try { return { json: { ...state(), pending: await startRaid(id) } }; } catch (err) { return { status: 409, text: err.message }; }
    });
    hark.http.post("/raid/cancel", async () => {
      try { await cancelRaid(); return { json: state() }; } catch (err) { return { status: 502, text: err.message }; }
    });
    hark.http.post("/shoutout", async (req) => {
      const id = String(req.json?.id || "");
      const h = history.find((x) => x.id === id);
      if (!h) return { status: 404, text: "Raideur introuvable" };
      const why = queueShoutout({ id, login: h.login, name: h.raider, why: "panel" });
      return why ? { status: 409, text: why } : { json: state() };
    });
    hark.http.post("/protection/stop", async () => { await unprotect(); return { json: state() }; });

    publish();
    return { stop: () => { clearTimeout(soTimer); clearTimeout(pendingTimer); if (protection) clearTimeout(protection.timer); } };
  },
};
