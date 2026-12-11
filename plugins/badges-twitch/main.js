// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Badges Twitch » : des cartes pour OBS (une page par badge, dans public/), qui affichent
// les infos de la chaîne. Ce code récupère les données auprès de Twitch et les envoie aux pages :
//   - dernier follower et dernier abonné (avec output/follower.txt et output/subscriber.txt) ;
//   - live en cours, spectateurs, durée, titre et jeu (relevés toutes les 30 s, et à chaque début / fin de live) ;
//   - nombre de followers, d'abonnés, et de nouveaux followers depuis le dernier live (toutes les 2 min) ;
//   - compte à rebours, piloté depuis le panel.
// L'horloge, le texte libre et les réseaux sociaux n'ont besoin que des réglages : tout se passe dans la page.
//
// Twitch ne permet pas de retrouver le dernier abonné par date : il est capté en temps réel (EventSub)
// pendant que Hark! tourne, puis mémorisé dans data.json.

const TEST_DURATION_MS = 15000;
const LIVE_POLL_MS = 30 * 1000;
const CHANNEL_POLL_MS = 60 * 1000;
const COUNTS_POLL_MS = 2 * 60 * 1000;
const MAX_FOLLOWER_PAGES = 10; // nouveaux followers : 1 000 au plus
const OLD_TEST_NAMES = ["", "Test", "TestFollower", "TestSub"];
const TIERS = { 1000: "Tier 1", 2000: "Tier 2", 3000: "Tier 3" };

// « 3h2m1s » (durée des vidéos Twitch) -> millisecondes.
function parseDuration(s) {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(String(s || ""));
  return m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000 : 0;
}

module.exports = {
  start(hark) {
    const stored = hark.storage.read("data.json", {});
    const data = {
      follower: stored.follower || null,
      subscriber: stored.subscriber || null,
      lastStreamEnd: stored.lastStreamEnd || null, // fin du dernier live connu (ISO)
      trackingSince: stored.trackingSince || null, // repli quand Twitch ne garde pas les vidéos
      countdown: stored.countdown || { status: "idle", endsAt: null, remaining: null },
    };
    for (const kind of ["follower", "subscriber"]) {
      if (data[kind] && OLD_TEST_NAMES.includes(String(data[kind].name ?? "").trim())) data[kind] = null;
    }
    // Compte à rebours terminé pendant que Hark! était arrêté.
    if (data.countdown.status === "running" && Date.parse(data.countdown.endsAt) <= Date.now()) data.countdown.status = "done";

    const live = { online: false, startedAt: null, viewers: null, checked: false };
    const channel = { title: null, game: null, gameId: null, boxArt: null };
    const counts = { followers: null, subscribers: null, subPoints: null, newFollowers: null, since: null };
    const boxArts = new Map(); // id du jeu -> image

    // Valeurs de test : affichées 15 s puis oubliées, jamais enregistrées.
    const testOverride = { follower: null, subscriber: null };
    const testTimers = {};
    const current = (kind) => testOverride[kind] ?? data[kind];
    const latest = () => ({ follower: current("follower"), subscriber: current("subscriber") });

    const state = () => ({
      ...latest(),
      login: hark.twitch.broadcaster ? hark.twitch.broadcaster.login : null,
      live: { ...live },
      channel: { ...channel },
      counts: { ...counts },
      countdown: { ...data.countdown },
      now: new Date().toISOString(),
    });

    const ago = (date) => {
      if (!date) return "";
      const min = Math.floor((Date.now() - new Date(date)) / 60000);
      if (min < 1) return "à l'instant";
      if (min < 60) return `il y a ${min} min`;
      if (min < 1440) return `il y a ${Math.floor(min / 60)} h`;
      const d = Math.floor(min / 1440);
      return d < 60 ? `il y a ${d} jour${d > 1 ? "s" : ""}` : "le " + new Date(date).toLocaleDateString("fr-FR");
    };
    const nf = (n) => (n == null ? "—" : Number(n).toLocaleString("fr-FR"));

    function homeCards() {
      const f = current("follower");
      const s = current("subscriber");
      hark.home.set([
        { icon: "💜", label: "Dernier follower", value: f?.name || "—", sub: ago(f?.date), tag: testOverride.follower ? "test" : "", highlight: true },
        { icon: "⭐", label: "Dernier abonné", value: s?.name || "—", tag: testOverride.subscriber ? "test" : "", highlight: true,
          sub: s ? [s.tier, ago(s.date)].filter(Boolean).join(" · ") : "Pas encore… ça viendra !" },
        { icon: live.online ? "🔴" : "⚫", label: live.online ? "En live" : "Hors live", value: live.online ? nf(live.viewers) + " spectateurs" : "—",
          sub: channel.game || "" },
        { icon: "📈", label: "Followers · abonnés", value: nf(counts.followers) + " · " + nf(counts.subscribers),
          sub: counts.newFollowers != null ? "+" + nf(counts.newFollowers) + " depuis le dernier live" : "" },
      ]);
    }

    // Pages, fichiers texte et cartes de l'accueil.
    let publishTimer = null;
    function publish() {
      clearTimeout(publishTimer);
      publishTimer = setTimeout(() => {
        const f = current("follower");
        const s = current("subscriber");
        hark.output.write("follower.txt", f?.name || "").catch((err) => hark.log("follower.txt :", err.message));
        hark.output.write("subscriber.txt", s?.name || "").catch((err) => hark.log("subscriber.txt :", err.message));
        hark.broadcast("latest", latest()); // anciennes pages
        hark.broadcast("state", state());
        homeCards();
      }, 50);
    }

    function save() {
      hark.storage.write("data.json", data);
      publish();
    }

    // --- Dernier follower / abonné -------------------------------------------------------

    function setFollower(name, date) {
      data.follower = { name, date: date || new Date().toISOString() };
      save();
      hark.log("Nouveau follower :", name);
    }

    function setSubscriber(name, info) {
      data.subscriber = { name, date: new Date().toISOString(), ...info };
      save();
      hark.log("Nouveau subscriber :", name);
    }

    function setTest(kind, value) {
      testOverride[kind] = value;
      publish();
      clearTimeout(testTimers[kind]);
      testTimers[kind] = setTimeout(() => {
        testOverride[kind] = null;
        publish();
      }, TEST_DURATION_MS);
    }

    // --- Données Twitch ------------------------------------------------------------------

    const b = () => hark.twitch.broadcaster;
    const quiet = (label) => (err) => hark.log(label + " :", err.message);

    // Live en cours : spectateurs, début, titre et jeu.
    async function pollLive() {
      if (!b()) return;
      const res = await hark.twitch.helix("GET", `/streams?user_id=${b().id}`);
      const s = res.data[0];
      const wasOnline = live.online;
      live.checked = true;
      if (s && s.type === "live") {
        Object.assign(live, { online: true, startedAt: s.started_at, viewers: s.viewer_count });
        if (s.title) channel.title = s.title;
        if (s.game_name) { channel.game = s.game_name; setGame(s.game_id); }
      } else {
        if (wasOnline) streamEnded();
        Object.assign(live, { online: false, startedAt: null, viewers: null });
      }
      publish();
    }

    // Titre et jeu, même hors live.
    async function pollChannel() {
      if (!b()) return;
      const res = await hark.twitch.helix("GET", `/channels?broadcaster_id=${b().id}`);
      const c = res.data[0];
      if (!c) return;
      channel.title = c.title || null;
      channel.game = c.game_name || null;
      await setGame(c.game_id);
      publish();
    }

    async function setGame(id) {
      channel.gameId = id || null;
      if (!id) { channel.boxArt = null; return; }
      if (!boxArts.has(id)) {
        try {
          const res = await hark.twitch.helix("GET", `/games?id=${encodeURIComponent(id)}`);
          const g = res.data[0];
          boxArts.set(id, g && g.box_art_url ? g.box_art_url.replace("{width}", "144").replace("{height}", "192") : null);
        } catch { boxArts.set(id, null); }
      }
      channel.boxArt = boxArts.get(id);
    }

    function streamEnded() {
      data.lastStreamEnd = new Date().toISOString();
      counts.newFollowers = 0;
      counts.since = data.lastStreamEnd;
      hark.storage.write("data.json", data);
    }

    // Fin du dernier live : retenue par le plugin, sinon retrouvée grâce aux vidéos (rediffusions) de la chaîne.
    async function findLastStreamEnd() {
      if (data.lastStreamEnd) return data.lastStreamEnd;
      try {
        const res = await hark.twitch.helix("GET", `/videos?user_id=${b().id}&type=archive&first=3`);
        const startedAt = live.online && live.startedAt ? Date.parse(live.startedAt) : Infinity;
        for (const v of res.data || []) {
          // Pendant un live, la première vidéo est souvent celle du live en cours : on prend la précédente.
          if (Date.parse(v.created_at) >= startedAt - 5 * 60000) continue;
          return new Date(Date.parse(v.created_at) + parseDuration(v.duration)).toISOString();
        }
      } catch {}
      // Ni live retenu ni vidéo : on compte à partir de maintenant.
      if (!data.trackingSince) {
        data.trackingSince = new Date().toISOString();
        hark.storage.write("data.json", data);
      }
      return data.trackingSince;
    }

    // Followers (total et dernier), abonnés, nouveaux followers depuis le dernier live.
    async function pollCounts() {
      if (!b()) return;
      const id = b().id;
      const res = await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${id}&first=100`);
      counts.followers = res.total ?? null;
      const f = res.data[0];
      if (!f) {
        if (data.follower) { data.follower = null; save(); }
      } else if (!data.follower || data.follower.name !== f.user_name) {
        setFollower(f.user_name, f.followed_at);
      }

      // Nouveaux followers : la liste va du plus récent au plus ancien, on s'arrête à la fin du dernier live.
      const since = await findLastStreamEnd();
      const cutoff = Date.parse(since);
      let n = 0, page = res, pages = 1, done = false;
      for (;;) {
        for (const x of page.data) {
          if (Date.parse(x.followed_at) <= cutoff) { done = true; break; }
          n++;
        }
        if (done || !page.pagination || !page.pagination.cursor || pages >= MAX_FOLLOWER_PAGES) break;
        page = await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${id}&first=100&after=${encodeURIComponent(page.pagination.cursor)}`);
        pages++;
      }
      counts.newFollowers = n;
      counts.since = since;

      // Abonnés : Twitch refuse cette route aux chaînes qui ne sont ni affiliées ni partenaires.
      try {
        const subs = await hark.twitch.helix("GET", `/subscriptions?broadcaster_id=${id}&first=1`);
        counts.subscribers = subs.total ?? null;
        counts.subPoints = subs.points ?? null;
      } catch {
        counts.subscribers = counts.subPoints = null;
      }
      publish();
    }

    const pollAll = () => {
      pollLive().catch(quiet("Live"));
      pollChannel().catch(quiet("Infos du stream"));
      pollCounts().catch(quiet("Followers"));
    };

    // --- Compte à rebours ----------------------------------------------------------------

    // Prochaine occurrence d'une heure « HH:MM » (aujourd'hui, ou demain si elle est passée).
    function nextTime(hhmm) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
      if (!m) throw new Error("Heure invalide (format 21:00)");
      const d = new Date();
      d.setHours(+m[1], +m[2], 0, 0);
      if (d <= new Date()) d.setDate(d.getDate() + 1);
      return d;
    }

    let countdownTimer = null;
    function scheduleCountdownEnd() {
      clearTimeout(countdownTimer);
      const c = data.countdown;
      if (c.status !== "running") return;
      countdownTimer = setTimeout(() => {
        c.status = "done";
        c.remaining = 0;
        hark.log("Compte à rebours terminé.");
        save();
      }, Math.max(0, Date.parse(c.endsAt) - Date.now()));
    }

    function countdown(action, minutes) {
      const s = hark.settings.get();
      const c = data.countdown;
      const remaining = () => Math.max(0, Date.parse(c.endsAt) - Date.now());
      switch (action) {
        case "start": {
          const end = s.countdownMode === "heure" ? nextTime(s.countdownTarget) : new Date(Date.now() + Math.max(0.1, Number(s.countdownMinutes) || 5) * 60000);
          Object.assign(c, { status: "running", endsAt: end.toISOString(), remaining: null });
          break;
        }
        case "pause":
          if (c.status !== "running") throw new Error("Le compte à rebours ne tourne pas");
          Object.assign(c, { status: "paused", remaining: remaining(), endsAt: null });
          break;
        case "resume":
          if (c.status !== "paused") throw new Error("Le compte à rebours n'est pas en pause");
          Object.assign(c, { status: "running", endsAt: new Date(Date.now() + c.remaining).toISOString(), remaining: null });
          break;
        case "stop":
          Object.assign(c, { status: "idle", endsAt: null, remaining: null });
          break;
        case "add": {
          const ms = (Number(minutes) || 0) * 60000;
          if (c.status === "running") c.endsAt = new Date(Math.max(Date.now() + 1000, Date.parse(c.endsAt) + ms)).toISOString();
          else if (c.status === "paused") c.remaining = Math.max(1000, c.remaining + ms);
          else throw new Error("Lance d'abord le compte à rebours");
          break;
        }
        default:
          throw new Error("Action inconnue : " + action);
      }
      scheduleCountdownEnd();
      save();
      return c;
    }

    // --- Événements Twitch ---------------------------------------------------------------

    hark.on("connected", pollAll);
    // Événements de test (bouton « 🧪 Tester » des réglages) : affichage temporaire, rien n'est enregistré.
    const testDate = () => new Date().toISOString();
    hark.on("twitch:channel.follow", (e) => {
      if (e._test) return setTest("follower", { name: e.user_name, date: testDate(), test: true });
      setFollower(e.user_name, e.followed_at);
      if (counts.followers != null) counts.followers++;
      if (counts.newFollowers != null) counts.newFollowers++;
      publish();
    });
    hark.on("twitch:channel.subscribe", (e) => {
      // Les resubs arrivent par channel.subscription.message.
      if (e._test) return setTest("subscriber", { name: e.user_name, date: testDate(), tier: TIERS[e.tier] || e.tier, isGift: false, months: 1, test: true });
      setSubscriber(e.user_name, { tier: TIERS[e.tier] || e.tier, isGift: e.is_gift, months: 1 });
      setTimeout(() => pollCounts().catch(quiet("Abonnés")), 10000);
    });
    hark.on("twitch:channel.subscription.message", (e) => {
      if (e._test) return setTest("subscriber", { name: e.user_name, date: testDate(), tier: TIERS[e.tier] || e.tier, isGift: false, months: e.cumulative_months, test: true });
      setSubscriber(e.user_name, { tier: TIERS[e.tier] || e.tier, isGift: false, months: e.cumulative_months });
    });
    hark.on("twitch:stream.online", (e) => {
      if (e._test) return; // le vrai état du live est relu sur Twitch
      Object.assign(live, { online: true, startedAt: e.started_at || new Date().toISOString() });
      publish();
      // Twitch met quelques secondes à publier le live (spectateurs, titre).
      setTimeout(() => pollLive().catch(quiet("Live")), 5000);
      setTimeout(() => pollLive().catch(quiet("Live")), 30000);
    });
    hark.on("twitch:stream.offline", (e) => {
      if (e?._test) return;
      if (live.online) streamEnded();
      Object.assign(live, { online: false, startedAt: null, viewers: null });
      publish();
    });
    hark.on("settings", () => publish());

    // --- Routes des pages ----------------------------------------------------------------

    hark.http.get("/state", () => ({ json: state() }));
    hark.http.get("/latest", () => ({ json: latest() }));
    hark.http.get("/follower", () => ({ json: current("follower") }));
    hark.http.get("/subscriber", () => ({ json: current("subscriber") }));
    hark.http.get("/follower.txt", () => ({ text: current("follower")?.name || "" }));
    hark.http.get("/subscriber.txt", () => ({ text: current("subscriber")?.name || "" }));
    hark.http.post("/test", (req) => {
      const kind = req.json?.type === "subscriber" ? "subscriber" : "follower";
      const name = String(req.json?.name || (kind === "follower" ? "TestFollower" : "TestSub")).slice(0, 40);
      const date = new Date().toISOString();
      setTest(kind, kind === "subscriber" ? { name, date, tier: "Tier 1", isGift: false, months: 1, test: true } : { name, date, test: true });
      return { json: { ok: true } };
    });
    hark.http.post("/countdown", (req) => {
      try {
        return { json: countdown(String(req.json?.action || ""), req.json?.minutes) };
      } catch (err) {
        return { status: 400, text: err.message };
      }
    });
    hark.http.post("/refresh", () => { pollAll(); return { json: { ok: true } }; });

    scheduleCountdownEnd();
    publish();
    pollAll();
    setInterval(() => pollLive().catch(quiet("Live")), LIVE_POLL_MS);
    setInterval(() => pollChannel().catch(quiet("Infos du stream")), CHANNEL_POLL_MS);
    // Filet de sécurité en plus d'EventSub (unfollow, coupure réseau…), et nouveaux followers.
    setInterval(() => pollCounts().catch(quiet("Followers")), COUNTS_POLL_MS);
    setInterval(homeCards, 60000);
  },
};
