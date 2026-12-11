// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Commandes » :
//  - commandes du chat (!discord, !uptime…) : lecture via EventSub, réponse avec le compte Twitch connecté ;
//  - messages automatiques (timers) : un message part quand son intervalle est écoulé ET que le chat a eu
//    assez de messages depuis le précédent (pas de spam dans un chat vide). Un écart minimum entre deux
//    messages évite qu'ils partent tous en même temps.
//  - action OBS facultative par commande (changer de scène, afficher / cacher une source, couper un son),
//    seulement si le streamer a autorisé le pilotage d'OBS sur l'accueil de Hark!.
// Tout est enregistré dans commands.json (dossier de données du plugin).

const PERMISSIONS = ["everyone", "subscriber", "vip", "moderator", "broadcaster"];
// Actions OBS possibles pour une commande.
const OBS_ACTIONS = ["", "scene", "show", "hide", "toggle", "mute", "unmute", "togglemute"];

function sanitizeObsAction(o) {
  o = o && typeof o === "object" ? o : {};
  const clean = (v) => String(v || "").trim().slice(0, 200);
  return { action: OBS_ACTIONS.includes(o.action) ? o.action : "", target: clean(o.target), scene: clean(o.scene) };
}

const DEFAULT_COMMANDS = {
  enabled: true,
  list: [
    { id: "discord", name: "!discord", aliases: "", response: "Rejoins le Discord : https://discord.gg/ton-lien", permission: "everyone", cooldown: 10, userCooldown: 0, reply: false, enabled: false },
    { id: "uptime", name: "!uptime", aliases: "!live", response: "{channel} est en live depuis {uptime}", permission: "everyone", cooldown: 10, userCooldown: 0, reply: true, enabled: true },
    { id: "followage", name: "!followage", aliases: "", response: "{user} suit la chaîne depuis {followage}", permission: "everyone", cooldown: 0, userCooldown: 30, reply: true, enabled: true },
    { id: "jeu", name: "!jeu", aliases: "!game", response: "On joue à {game}", permission: "everyone", cooldown: 10, userCooldown: 0, reply: false, enabled: true },
    { id: "commandes", name: "!commandes", aliases: "!commands", response: "Commandes : {commands}", permission: "everyone", cooldown: 30, userCooldown: 0, reply: false, enabled: true },
    { id: "so", name: "!so", aliases: "", response: "Allez voir {touser} sur https://twitch.tv/{touserlogin} ! Il ou elle jouait à {togame}.", permission: "moderator", cooldown: 0, userCooldown: 0, reply: false, enabled: true },
  ],
  timersEnabled: true,
  timersOffline: false,
  timerGap: 3,
  timers: [
    { id: "follow", message: "Si le live te plaît, pense à follow, ça aide énormément 💜", interval: 20, minLines: 5, enabled: true },
    { id: "cmds", message: "Les commandes du chat : {commands}", interval: 30, minLines: 10, enabled: true },
    { id: "discord", message: "Rejoins la commu sur Discord : https://discord.gg/ton-lien", interval: 25, minLines: 5, enabled: false },
  ],
};

// Normalise un déclencheur : minuscules, sans espace, préfixé par « ! ».
function normalizeTrigger(s) {
  const t = String(s || "").trim().toLowerCase().split(/\s+/)[0] || "";
  return !t ? "" : t.startsWith("!") ? t.slice(0, 50) : ("!" + t).slice(0, 50);
}

function sanitizeCommands(input, previous) {
  const src = input && typeof input === "object" ? input : {};
  const list = (Array.isArray(src.list) ? src.list : []).slice(0, 200).map((c, i) => {
    c = c && typeof c === "object" ? c : {};
    const num = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
    return {
      id: String(c.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "cmd" + Date.now().toString(36) + i,
      name: normalizeTrigger(c.name),
      aliases: String(c.aliases || "").split(/[\s,]+/).map(normalizeTrigger).filter(Boolean).join(", "),
      response: String(c.response || "").slice(0, 500),
      permission: PERMISSIONS.includes(c.permission) ? c.permission : "everyone",
      cooldown: num(c.cooldown, 86400),
      userCooldown: num(c.userCooldown, 86400),
      reply: c.reply === true,
      enabled: c.enabled !== false,
      obs: sanitizeObsAction(c.obs),
    };
  });
  // Les compteurs ({count}) ne sont modifiés que par le plugin (ou remis à zéro explicitement).
  const counts = { ...(previous?.counts || {}) };
  for (const id of Array.isArray(src.resetCounts) ? src.resetCounts : []) delete counts[id];
  const timers = (Array.isArray(src.timers) ? src.timers : []).slice(0, 50).map((t, i) => {
    t = t && typeof t === "object" ? t : {};
    return {
      id: String(t.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "tmr" + Date.now().toString(36) + i,
      message: String(t.message || "").slice(0, 500),
      interval: Math.min(1440, Math.max(1, Math.round(Number(t.interval) || 15))),
      minLines: Math.min(1000, Math.max(0, Math.round(Number(t.minLines) || 0))),
      enabled: t.enabled !== false,
    };
  });
  return {
    enabled: src.enabled !== false, list, counts,
    timersEnabled: src.timersEnabled !== false,
    timersOffline: src.timersOffline === true,
    timerGap: Math.min(120, Math.max(0, Number(src.timerGap ?? 3) || 0)),
    timers,
  };
}

function roleOf(badges = []) {
  const sets = badges.map((b) => b.set_id);
  if (sets.includes("broadcaster")) return "broadcaster";
  if (sets.includes("moderator")) return "moderator";
  if (sets.includes("vip")) return "vip";
  if (sets.includes("subscriber") || sets.includes("founder")) return "subscriber";
  return "everyone";
}

// Durée lisible : « 2 ans, 3 mois et 5 jours », « 1 h 23 min »…
function joinFr(parts) {
  return parts.length <= 1 ? parts[0] || "" : parts.slice(0, -1).join(", ") + " et " + parts[parts.length - 1];
}
const plural = (n, word, many = word + "s") => `${n} ${n > 1 ? many : word}`;

function formatUptime(ms) {
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  return h ? `${h} h ${String(min % 60).padStart(2, "0")} min` : plural(min, "minute");
}

function formatSince(date) {
  const from = new Date(date);
  const now = new Date();
  let months = (now.getFullYear() - from.getFullYear()) * 12 + now.getMonth() - from.getMonth();
  if (now.getDate() < from.getDate()) months--;
  const anchor = new Date(from);
  anchor.setMonth(anchor.getMonth() + months);
  const days = Math.floor((now - anchor) / 86400000);
  const parts = [];
  if (months >= 12) parts.push(plural(Math.floor(months / 12), "an"));
  if (months % 12) parts.push(`${months % 12} mois`);
  if (days || !parts.length) parts.push(plural(days, "jour"));
  return joinFr(parts);
}

module.exports = {
  start(hark) {
    const helix = (endpoint) => hark.twitch.helix("GET", endpoint);
    const stored = hark.storage.read("commands.json", DEFAULT_COMMANDS);
    if (!Array.isArray(stored.timers)) Object.assign(stored, {
      timers: DEFAULT_COMMANDS.timers, timersEnabled: true, timersOffline: false, timerGap: DEFAULT_COMMANDS.timerGap,
    });
    let commands = sanitizeCommands(stored, stored);
    const save = () => {
      hark.storage.write("commands.json", commands);
      homeCard();
    };

    const cooldowns = new Map(); // "id" ou "id:user" -> horodatage de fin

    function findCommand(trigger) {
      return commands.list.find((c) => c.enabled && c.name &&
        (c.name === trigger || c.aliases.split(", ").includes(trigger)));
    }

    // Remplace les variables d'une réponse. L'API n'est appelée que si la variable est utilisée.
    async function renderResponse(cmd, ctx) {
      const b = hark.twitch.broadcaster;
      const args = ctx.args;
      const toLogin = (args[0] || "").replace(/^@/, "") || ctx.login;
      const values = {
        user: ctx.name,
        channel: b?.login || "",
        args: args.join(" "),
        touser: (args[0] || "").replace(/^@/, "") || ctx.name,
        touserlogin: toLogin.toLowerCase(),
      };
      args.slice(0, 9).forEach((a, i) => { values[String(i + 1)] = a; });

      const text = cmd.response;
      const uses = (name) => text.includes("{" + name + "}");
      const tasks = [];

      if (uses("count")) {
        commands.counts[cmd.id] = (commands.counts[cmd.id] || 0) + (ctx.dryRun ? 0 : 1);
        values.count = commands.counts[cmd.id] || 0;
        if (!ctx.dryRun) save();
      }
      if (uses("commands")) {
        values.commands = commands.list
          .filter((c) => c.enabled && c.name && c.permission === "everyone")
          .map((c) => c.name).join(" ");
      }
      // Variables lues sur Twitch : seulement avec un compte connecté (un message de test peut arriver sans).
      if (b && uses("uptime")) tasks.push(helix(`/streams?user_id=${b.id}`).then((r) => {
        values.uptime = r.data[0] ? formatUptime(Date.now() - new Date(r.data[0].started_at)) : "… ah non, hors ligne pour le moment";
      }));
      if (b && (uses("game") || uses("title"))) tasks.push(helix(`/channels?broadcaster_id=${b.id}`).then((r) => {
        values.game = r.data[0]?.game_name || "rien de précis";
        values.title = r.data[0]?.title || "";
      }));
      if (b && uses("followage")) tasks.push((async () => {
        if (ctx.userId === b.id) { values.followage = "toujours (c'est sa chaîne !)"; return; }
        const r = await helix(`/channels/followers?broadcaster_id=${b.id}&user_id=${ctx.userId}`);
        values.followage = r.data[0] ? formatSince(r.data[0].followed_at) : "… pas encore (follow pour soutenir !)";
      })());
      if (b && uses("togame")) tasks.push((async () => {
        const u = (await helix("/users?login=" + encodeURIComponent(toLogin))).data[0];
        if (!u) { values.togame = "un jeu mystère"; return; }
        values.touser = u.display_name;
        values.touserlogin = u.login;
        const r = await helix(`/channels?broadcaster_id=${u.id}`);
        values.togame = r.data[0]?.game_name || "un jeu mystère";
      })());
      await Promise.all(tasks.map((t) => t.catch((err) => hark.log("Commande", cmd.name, ":", err.message))));

      return text
        .replace(/\{random:(-?\d+)-(-?\d+)\}/g, (m, a, c) => {
          const [lo, hi] = [Number(a), Number(c)].sort((x, y) => x - y);
          return String(lo + Math.floor(Math.random() * (hi - lo + 1)));
        })
        .replace(/\{(\w+)\}/g, (m, key) => (key in values ? String(values[key] ?? "") : m))
        .trim()
        .slice(0, 500);
    }

    async function onChatMessage(e) {
      const b = hark.twitch.broadcaster;
      // Un message de test (accueil) marche même sans compte Twitch connecté : pour essayer une action OBS.
      if (!b && !e._test) return;
      if (b && e.source_broadcaster_user_id && e.source_broadcaster_user_id !== b.id) return; // chat partagé
      for (const state of timerState.values()) state.lines++; // activité du chat, pour les timers
      if (!commands.enabled) return;

      const parts = String(e.message?.text || "").trim().split(/\s+/);
      const trigger = parts[0]?.toLowerCase();
      if (!trigger?.startsWith("!")) return;
      const cmd = findCommand(trigger);
      if (!cmd) return;

      // Message de test (accueil) : traité comme s'il venait du streamer, pour essayer toutes les commandes.
      const role = e._test ? "broadcaster" : roleOf(e.badges);
      if (PERMISSIONS.indexOf(role) < PERMISSIONS.indexOf(cmd.permission)) return;

      // Les modos et le streamer ne sont pas soumis aux délais.
      const now = Date.now();
      const privileged = role === "moderator" || role === "broadcaster";
      const userKey = cmd.id + ":" + e.chatter_user_id;
      if (!privileged && ((cooldowns.get(cmd.id) || 0) > now || (cooldowns.get(userKey) || 0) > now)) return;
      if (cmd.cooldown) cooldowns.set(cmd.id, now + cmd.cooldown * 1000);
      if (cmd.userCooldown) cooldowns.set(userKey, now + cmd.userCooldown * 1000);

      try {
        await runObsAction(cmd);
        const message = await renderResponse(cmd, {
          name: e.chatter_user_name, login: e.chatter_user_login, userId: e.chatter_user_id, args: parts.slice(1),
          dryRun: !!e._test, // un test ne fait pas avancer {count}
        });
        // Message de test (bouton « 🧪 Tester » des réglages) : l'action OBS est faite, la réponse n'est pas envoyée.
        if (e._test) { hark.log(`Test de ${cmd.name} : réponse non envoyée : ${message || "(aucune)"}`); return; }
        if (message) await hark.chat.send(message, cmd.reply ? e.message_id : null);
        hark.log(`Commande ${cmd.name} (${e.chatter_user_login})`);
      } catch (err) {
        hark.log("Commande", cmd.name, "en échec :", err.message);
      }
    }

    // Action OBS de la commande (si elle en a une). Une erreur (OBS fermé, pilotage non autorisé, nom introuvable)
    // est notée dans le journal et la réponse part quand même.
    async function runObsAction(cmd) {
      const o = cmd.obs;
      if (!o || !o.action || !o.target) return;
      try {
        if (o.action === "scene") await hark.obs.setScene(o.target);
        else if (["show", "hide", "toggle"].includes(o.action)) {
          await hark.obs.setSourceVisible(o.target, o.action === "toggle" ? "toggle" : o.action === "show", o.scene || undefined);
        } else await hark.obs.setMute(o.target, o.action === "togglemute" ? "toggle" : o.action === "mute");
      } catch (err) {
        hark.log("Commande", cmd.name, ": action OBS impossible :", err.message);
      }
    }

    // --- Messages automatiques ------------------------------------------------------------

    const timerState = new Map(); // id -> { nextAt, lines, lastAt }
    let lastTimerAt = 0;
    let liveCache = { at: 0, live: false };

    function timerStateOf(t) {
      let state = timerState.get(t.id);
      if (!state) {
        state = { nextAt: Date.now() + t.interval * 60000, lines: 0 };
        timerState.set(t.id, state);
      }
      // Intervalle raccourci dans le panel : la prochaine échéance suit.
      state.nextAt = Math.min(state.nextAt, (state.lastAt || Date.now()) + t.interval * 60000);
      return state;
    }

    async function isLive() {
      if (Date.now() - liveCache.at < 60000) return liveCache.live;
      const r = await helix(`/streams?user_id=${hark.twitch.broadcaster.id}`);
      liveCache = { at: Date.now(), live: !!r.data[0] };
      return liveCache.live;
    }

    async function sendTimer(t) {
      const b = hark.twitch.broadcaster;
      const message = await renderResponse({ id: "timer-" + t.id, name: "timer", response: t.message }, {
        name: b.login, login: b.login, userId: b.id, args: [],
      });
      const state = timerStateOf(t);
      state.lastAt = lastTimerAt = Date.now();
      state.nextAt = state.lastAt + t.interval * 60000;
      state.lines = 0;
      if (message) await hark.chat.send(message);
      hark.log("Message automatique envoyé :", message.slice(0, 60));
    }

    let timerBusy = false;
    async function timerTick() {
      if (timerBusy || !commands.timersEnabled || !hark.twitch.broadcaster) return;
      const now = Date.now();
      // Prépare l'état de chaque message (compte à rebours démarré dès le lancement).
      const active = commands.timers.filter((t) => t.enabled && t.message.trim());
      active.forEach(timerStateOf);
      if (now - lastTimerAt < commands.timerGap * 60000) return;
      const due = active
        .map((t) => [t, timerStateOf(t)])
        .filter(([t, st]) => now >= st.nextAt && st.lines >= t.minLines)
        .sort((a, b) => a[1].nextAt - b[1].nextAt);
      if (!due.length) return;
      timerBusy = true;
      try {
        if (!commands.timersOffline && !(await isLive())) return;
        await sendTimer(due[0][0]);
      } catch (err) {
        hark.log("Message automatique en échec :", err.message);
      } finally {
        timerBusy = false;
      }
    }
    setInterval(timerTick, 15000);

    // --- Accueil et pages du panel ----------------------------------------------------------

    function homeCard() {
      const cmdsOn = commands.enabled ? commands.list.filter((c) => c.enabled && c.name).length : 0;
      const timersOn = commands.timersEnabled ? commands.timers.filter((t) => t.enabled && t.message.trim()).length : 0;
      hark.home.set([{ icon: "🤖", label: "Commandes · messages auto", value: `${cmdsOn} · ${timersOn}`, sub: "actifs en ce moment" }]);
    }

    hark.on("twitch:channel.chat.message", onChatMessage);

    hark.http.get("/commands", () => ({ json: { ...commands, defaults: DEFAULT_COMMANDS } }));
    hark.http.post("/commands", (req) => {
      commands = sanitizeCommands({ ...commands, ...(req.json || {}) }, commands);
      save();
      return { json: commands };
    });

    // Noms de scènes, sources et sons d'OBS, pour aider à remplir les actions OBS dans le panel.
    hark.http.get("/obs", async () => {
      let status;
      try { status = await hark.obs.status(); } catch (err) { return { json: { connected: false, error: err.message } }; }
      if (!status.connected) return { json: status };
      const [scenes, sources, audio] = await Promise.all([
        hark.obs.scenes().catch(() => ({ scenes: [] })),
        hark.obs.sources().catch(() => ({ sources: [] })),
        hark.obs.audioInputs().catch(() => ({ inputs: [] })),
      ]);
      // Sources de toutes les scènes (sans doublon), pour les sources qui ne sont pas dans la scène en cours.
      const all = new Set(sources.sources.map((x) => x.name));
      await Promise.all(scenes.scenes.map((sc) => hark.obs.sources(sc).then((r) => r.sources.forEach((x) => all.add(x.name))).catch(() => {})));
      return { json: { ...status, scenes: scenes.scenes, sources: [...all], inputs: audio.inputs.map((i) => i.name) } };
    });

    // Essai depuis le panel : calcule la réponse sans rien envoyer dans le chat.
    hark.http.post("/try", async (req) => {
      const parts = String(req.json?.text || "").trim().split(/\s+/);
      const cmd = findCommand((parts[0] || "").toLowerCase());
      if (!cmd) return { json: { found: false } };
      const b = hark.twitch.broadcaster;
      if (!b) return { json: { found: true, name: cmd.name, response: cmd.response, offline: true } };
      const response = await renderResponse(cmd, { name: b.login, login: b.login, userId: b.id, args: parts.slice(1), dryRun: true });
      return { json: { found: true, name: cmd.name, response } };
    });

    hark.http.get("/timers/status", () => {
      const now = Date.now();
      return { json: {
        live: now - liveCache.at < 120000 ? liveCache.live : null,
        gapLeft: Math.max(0, Math.round((lastTimerAt + commands.timerGap * 60000 - now) / 1000)),
        timers: Object.fromEntries([...timerState].map(([id, st]) => [id, {
          nextIn: Math.max(0, Math.round((st.nextAt - now) / 1000)), lines: st.lines,
        }])),
      } };
    });

    // « Envoyer maintenant » depuis le panel.
    hark.http.post("/timers/send", async (req) => {
      const t = commands.timers.find((x) => x.id === req.json?.id);
      if (!t) return { status: 404, text: "Message introuvable (enregistre d'abord)" };
      if (!hark.twitch.broadcaster) return { status: 409, text: "Compte Twitch non connecté" };
      await sendTimer(t);
      return { json: { ok: true } };
    });

    homeCard();
  },
};
