// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « File d'attente » : les viewers s'inscrivent dans le chat, les modos (ou le panel, ou l'accueil) appellent
// les suivants, un ou plusieurs à la fois (groupe en cours).
//   !join [pseudo de jeu]   s'inscrire (le pseudo de jeu n'est montré qu'au streamer)
//   !leave                  se retirer        !file   sa place (ou la taille de la file)
//   !next [n]               (modos) appeler les suivants (n joueurs, sinon « joueurs par partie »)
//   !file open|close|clear  (modos) ouvrir, fermer, vider la file
// Règles d'inscription : tous, abonnés, ou followers depuis N jours ; une fois par live ; délai avant de revenir.
// Absents : un joueur appelé qui n'écrit rien dans le chat en N minutes est remis en fin de file (ou retiré), et
// remplacé par le suivant. Historique du live : qui a joué et combien de fois (remis à zéro au début du live).
// Messages de test de l'accueil : la file bouge (pour voir l'overlay), rien n'est écrit dans le chat.

const GAME_MAX = 40;
const HISTORY_MAX = 300;

function roles(badges = []) {
  const sets = badges.map((b) => b.set_id);
  return {
    mod: sets.includes("broadcaster") || sets.includes("moderator"),
    sub: sets.includes("subscriber") || sets.includes("founder"),
  };
}
const int = (v, def, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const cleanGame = (s) => String(s || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, GAME_MAX);
// « @a », « @a et @b », « @a, @b et @c »
const names = (list) => {
  const at = list.map((x) => "@" + x.name);
  return at.length > 1 ? at.slice(0, -1).join(", ") + " et " + at[at.length - 1] : at[0] || "";
};

// File enregistrée → forme actuelle (ancien format : current était un seul joueur ou null).
function loadQueue(stored = {}) {
  const entry = (x) => x && typeof x === "object" && x.id ? {
    id: String(x.id), name: String(x.name || x.id).slice(0, 60), sub: !!x.sub, at: Number(x.at) || Date.now(),
    ...(x.game ? { game: cleanGame(x.game) } : {}),
    ...(x.calledAt ? { calledAt: Number(x.calledAt), seen: !!x.seen } : {}),
  } : null;
  const cur = Array.isArray(stored.current) ? stored.current : stored.current ? [stored.current] : [];
  return {
    open: stored.open !== false,
    list: (Array.isArray(stored.list) ? stored.list : []).map(entry).filter(Boolean),
    current: cur.map(entry).filter(Boolean).map((x) => ({ calledAt: Date.now(), seen: true, ...x })),
    history: (Array.isArray(stored.history) ? stored.history : []).filter((h) => h && h.id).slice(0, HISTORY_MAX)
      .map((h) => ({ id: String(h.id), name: String(h.name || h.id).slice(0, 60), count: int(h.count, 1, 1, 1e6), last: Number(h.last) || 0 })),
    joined: Array.isArray(stored.joined) ? stored.joined.map(String).slice(-2000) : [],
    lastPlayed: stored.lastPlayed && typeof stored.lastPlayed === "object" ? stored.lastPlayed : {},
  };
}

module.exports = {
  loadQueue,
  start(hark) {
    const S = () => hark.settings.get();
    let q = loadQueue(hark.storage.read("queue.json", {}));
    const cooldowns = new Map();

    const say = (text, e) => {
      text = String(text || "").trim();
      if (!text) return;
      if (e && e._test) return hark.log("Test : message non envoyé :", text);
      return hark.chat.send(text.slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    };
    // Message réglé (moteur du cœur) : {user} {place} {taille} {suivant} {commande} {ouverte}…
    const fill = (key, extra = {}) => hark.template.fill(String(S()[key] || ""), {
      taille: q.list.length, left: q.list.length, suivant: q.list[0] ? "@" + q.list[0].name : "",
      commande: S().joinCommand || "", ouverte: q.open ? 1 : 0, joueurs: q.current.length, ...extra,
    });

    function sorted() {
      if (!S().subPriority) return q.list;
      return [...q.list.filter((x) => x.sub), ...q.list.filter((x) => !x.sub)];
    }

    function publish() {
      q.list = sorted();
      hark.storage.write("queue.json", q);
      hark.broadcast("queue", q);
      const cur = q.current.map((x) => x.name).join(", ");
      hark.home.set([{
        icon: "🙋", label: "File d'attente" + (q.open ? "" : " (fermée)"), value: q.list.length + " en attente",
        sub: cur ? "en cours : " + cur : q.list[0] ? "prochain : " + q.list[0].name : "",
        highlight: q.open && q.list.length > 0,
        buttons: [
          { label: "Suivant", title: "Appeler " + (Number(S().groupSize) > 1 ? "les " + S().groupSize + " suivants" : "le suivant"), action: "next" },
          { label: q.open ? "Fermer" : "Ouvrir", title: q.open ? "Fermer la file" : "Ouvrir la file", action: q.open ? "close" : "open" },
        ],
      }]);
    }

    function played(x) {
      q.lastPlayed[x.id] = Date.now();
      const h = q.history.find((y) => y.id === x.id);
      if (h) { h.count++; h.last = Date.now(); h.name = x.name; } else q.history.unshift({ id: x.id, name: x.name, count: 1, last: Date.now() });
      q.history.sort((a, b) => b.last - a.last);
      if (q.history.length > HISTORY_MAX) q.history.length = HISTORY_MAX;
    }
    function call(list, e) {
      for (const x of list) { x.calledAt = Date.now(); x.seen = false; played(x); }
      return list;
    }

    // Appelle les suivants : le groupe en cours a fini, les n premiers de la file le remplacent.
    function next(e, n) {
      const size = int(n ?? S().groupSize, 1, 1, 20);
      q.current = call(q.list.splice(0, size), e);
      publish();
      if (q.current.length && S().announceNext) say(fill("nextText", { user: names(q.current), place: 1 }), e);
      else if (!q.current.length) say(fill("emptyText"), e);
      return q.current;
    }
    // Appelle une personne précise tout de suite (panel), en plus du groupe en cours.
    function callOne(id) {
      const i = q.list.findIndex((x) => x.id === id);
      if (i < 0) return;
      const [x] = q.list.splice(i, 1);
      q.current.push(...call([x]));
      publish();
      if (S().announceNext) say(fill("nextText", { user: names([x]), place: 1 }));
    }
    // Joueur en cours qui laisse sa place : « fin » = remis en fin de file, sinon retiré.
    function release(id, back) {
      const i = q.current.findIndex((x) => x.id === id);
      if (i < 0) return null;
      const [x] = q.current.splice(i, 1);
      if (back && !q.list.some((y) => y.id === x.id)) q.list.push({ id: x.id, name: x.name, sub: x.sub, at: Date.now(), ...(x.game ? { game: x.game } : {}) });
      return x;
    }

    // Absents : vérifiés toutes les 10 s.
    function checkAbsent() {
      const s = S();
      const minutes = Number(s.noShowMinutes) || 0;
      if (minutes <= 0) return;
      const late = q.current.filter((x) => !x.seen && Date.now() - (x.calledAt || 0) > minutes * 60000);
      if (!late.length) return;
      const back = s.noShowAction !== "retirer";
      for (const x of late) release(x.id, back);
      say(fill("noShowText", { user: names(late), action: back ? "fin" : "retire" }));
      // Places libérées : les suivants prennent la relève.
      const added = call(q.list.filter((x) => !late.some((l) => l.id === x.id)).slice(0, late.length));
      q.list = q.list.filter((x) => !added.includes(x));
      q.current.push(...added);
      publish();
      if (added.length && s.announceNext) say(fill("nextText", { user: names(added), place: 1 }));
    }
    const absentTimer = setInterval(checkAbsent, 10000);
    absentTimer.unref?.();

    // Règles d'inscription : null si c'est bon, sinon la raison (pour le message {raison}).
    async function refusal(e, r) {
      const s = S();
      if (r.mod || e._test) return null;
      const id = e.chatter_user_id;
      if (s.oncePerLive && q.joined.includes(id)) return "tu as déjà participé pendant ce live.";
      const wait = (Number(s.rejoinMinutes) || 0) * 60000 - (Date.now() - (q.lastPlayed[id] || 0));
      if (q.lastPlayed[id] && wait > 0) return `tu pourras revenir dans ${Math.ceil(wait / 60000)} min.`;
      if (s.joinRule === "abonnes" && !r.sub) return "la file est réservée aux abonnés.";
      if (s.joinRule === "followers") {
        const b = hark.twitch.broadcaster;
        if (!b) return null;
        try {
          const f = (await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${b.id}&user_id=${encodeURIComponent(id)}`))?.data?.[0];
          const days = Number(s.followDays) || 0;
          if (!f) return "la file est réservée aux followers.";
          if (days > 0 && Date.now() - Date.parse(f.followed_at) < days * 86400000) return `la file est réservée aux followers depuis ${days} jour(s) au moins.`;
        } catch (err) { hark.log("Follow de", e.chatter_user_name, "illisible :", err.message); }
      }
      return null;
    }

    // Inscription (commande du chat, ou action d'un autre plugin) : null si inscrit, sinon la raison.
    async function join(e, r, gameText) {
      const s = S(), id = e.chatter_user_id, name = e.chatter_user_name;
      const pos = () => q.list.findIndex((x) => x.id === id);
      if (!q.open) { say(fill("closedText", { user: name }), e); return "file fermée"; }
      if (pos() >= 0 || q.current.some((x) => x.id === id)) return "déjà inscrit";
      if (q.list.length >= (Number(s.maxSize) || 50)) { say(fill("fullText", { user: name }), e); return "file pleine"; }
      const why = await refusal(e, r);
      if (why) { say(fill("ruleText", { user: name, raison: why }), e); return why; }
      if (pos() >= 0) return "déjà inscrit"; // inscrit pendant la vérification
      const game = s.allowGameName ? cleanGame(gameText) : "";
      q.list.push({ id, name, sub: r.sub, at: Date.now(), ...(game ? { game } : {}) });
      if (!e._test && !q.joined.includes(id)) q.joined.push(id);
      publish();
      if (s.confirmJoin) say(fill("joinText", { user: name, place: pos() + 1 }), e);
      return null;
    }

    hark.on("twitch:channel.chat.message", async (e) => {
      const s = S();
      const text = String(e.message?.text || "").trim();
      const parts = text.split(/\s+/);
      const word = (parts[0] || "").toLowerCase();
      const arg = (parts[1] || "").toLowerCase();
      const cmd = (k) => String(s[k] || "").toLowerCase();
      const r = roles(e.badges);
      const name = e.chatter_user_name;
      const id = e.chatter_user_id;
      const pos = () => q.list.findIndex((x) => x.id === id);

      // Un joueur appelé qui écrit dans le chat est là.
      const me = q.current.find((x) => x.id === id);
      if (me && !me.seen) { me.seen = true; publish(); }

      if (word === cmd("joinCommand")) {
        await join(e, r, text.slice(parts[0].length));
      } else if (word === cmd("leaveCommand")) {
        const i = pos();
        if (i >= 0) { q.list.splice(i, 1); publish(); }
        else if (release(id, false)) publish();
      } else if (word === cmd("nextCommand")) {
        if (r.mod || e._test) next(e, /^\d+$/.test(arg) ? Number(arg) : undefined);
      } else if (word === cmd("listCommand")) {
        if ((r.mod || e._test) && ["open", "ouvrir"].includes(arg)) { q.open = true; publish(); return say(fill("openText"), e); }
        if ((r.mod || e._test) && ["close", "fermer"].includes(arg)) { q.open = false; publish(); return say(fill("closeText"), e); }
        if ((r.mod || e._test) && ["clear", "vider"].includes(arg)) { q.list = []; q.current = []; publish(); return say(fill("clearText"), e); }
        if ((cooldowns.get(id) || 0) > Date.now()) return;
        cooldowns.set(id, Date.now() + 15000);
        const i = pos();
        say(i >= 0 ? fill("placeText", { user: name, place: i + 1 }) : fill("sizeText", { user: name }), e);
      }
    });

    // Début du live : historique et « une fois par live » remis à zéro.
    hark.on("twitch:stream.online", (e) => {
      if (e && e._test) return;
      q.history = []; q.joined = [];
      publish();
    });

    // Accueil : boutons de la carte.
    hark.on("home:action", (action) => {
      if (action === "next") next();
      else if (action === "open" || action === "close") { q.open = action === "open"; publish(); say(fill(q.open ? "openText" : "closeText")); }
    });

    // Partagée : le plugin Commandes s'en sert pour {file} et {place}. Les pseudos de jeu restent au streamer.
    const shared = () => ({ ...q, list: q.list.map(({ game, ...x }) => x), current: q.current.map(({ game, ...x }) => x), joined: undefined, lastPlayed: undefined });
    hark.http.get("/queue", () => ({ json: shared() }), { shared: true });
    // Pages du plugin (panel) : tout, pseudos de jeu compris.
    hark.http.get("/state", () => ({ json: q }));
    // Inscription par un autre plugin (Points de chaîne : récompense « Rejoindre la file ») : { user_id, user_name, input, test }.
    hark.http.post("/join", async (req) => {
      const j = req.json || {};
      const id = String(j.user_id || "").slice(0, 40), name = String(j.user_name || "").slice(0, 40);
      if (!id || !name) return { status: 400, text: "Viewer manquant" };
      const why = await join({ chatter_user_id: id, chatter_user_name: name, badges: [], _test: !!j.test }, roles([]), String(j.input || ""));
      return { json: { ok: !why, reason: why } };
    }, { shared: true });
    hark.http.post("/action", (req) => {
      const b = req.json || {};
      const id = String(b.id || "");
      if (b.action === "next") next(undefined, b.count);
      else if (b.action === "open") { q.open = !!b.open; publish(); }
      else if (b.action === "clear") { q.list = []; q.current = []; publish(); }
      else if (b.action === "done") { q.current = []; publish(); }
      else if (b.action === "call") callOne(id);
      else if (b.action === "finish") { release(id, false); publish(); }
      else if (b.action === "requeue") { release(id, true); publish(); }
      else if (b.action === "remove") { q.list = q.list.filter((x) => x.id !== id); publish(); }
      else if (b.action === "clearHistory") { q.history = []; q.joined = []; publish(); }
      else if (b.action === "up" || b.action === "move") {
        // Ordre choisi à la main : la priorité des abonnés ne le défait pas (il reste dans leur groupe).
        const i = q.list.findIndex((x) => x.id === id);
        const to = b.action === "up" ? i - 1 : int(b.to, i, 0, q.list.length - 1);
        if (i >= 0 && to >= 0 && to !== i) { const [x] = q.list.splice(i, 1); q.list.splice(to, 0, x); publish(); }
      } else return { status: 400, text: "Action inconnue" };
      return { json: q };
    });

    // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
    const announce = () => {
      const s = S();
      hark.chat.commands([
        { name: s.joinCommand, description: "Rejoindre la file d'attente" + (s.allowGameName ? " (pseudo de jeu après la commande)" : "") },
        { name: s.leaveCommand, description: "Quitter la file d'attente" },
        { name: s.listCommand, description: "Sa place dans la file (modos : open, close, clear)" },
        { name: s.nextCommand, description: "Appeler le suivant (ou « 3 » pour trois joueurs)", permission: "moderator" },
      ].filter((c) => c.name));
    };
    hark.on("settings", () => { publish(); announce(); });
    publish();
    announce();
    return { stop: () => clearInterval(absentTimer) };
  },
};
