// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Commandes » :
//  - commandes du chat (!discord, !uptime…) : lecture via EventSub, réponse avec le compte Twitch connecté ;
//  - messages automatiques (timers) : un message part quand son intervalle est écoulé ET que le chat a eu
//    assez de messages depuis le précédent (pas de spam dans un chat vide). Un écart minimum entre deux
//    messages évite qu'ils partent tous en même temps.
//    Mode « rotation » : les messages passent à tour de rôle, un toutes les N minutes. Un message peut être
//    réservé à une scène OBS.
//  - file d'envoi anti-spam commune aux commandes et aux messages auto : écart minimum entre deux messages,
//    plafond par 30 secondes, file limitée (le surplus est ignoré plutôt que d'inonder le chat).
//  - statistiques d'utilisation (stats.json) : utilisations, refus pour délai, dernier usage.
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
  sendGap: 2,
  rateMax: 15,
  queueMax: 5,
  timersEnabled: true,
  timersOffline: false,
  timerGap: 3,
  timersMode: "interval",
  rotationInterval: 15,
  rotationMinLines: 5,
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
      scene: String(t.scene || "").trim().slice(0, 100),
      enabled: t.enabled !== false,
    };
  });
  const range = (v, def, min, max, round = true) => {
    const n = Number(v ?? def);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, round ? Math.round(n) : n)) : def;
  };
  return {
    enabled: src.enabled !== false, list, counts,
    sendGap: range(src.sendGap, DEFAULT_COMMANDS.sendGap, 0, 30, false),
    rateMax: range(src.rateMax, DEFAULT_COMMANDS.rateMax, 1, 90),
    queueMax: range(src.queueMax, DEFAULT_COMMANDS.queueMax, 1, 20),
    timersEnabled: src.timersEnabled !== false,
    timersOffline: src.timersOffline === true,
    timerGap: Math.min(120, Math.max(0, Number(src.timerGap ?? 3) || 0)),
    timersMode: src.timersMode === "rotation" ? "rotation" : "interval",
    rotationInterval: range(src.rotationInterval, DEFAULT_COMMANDS.rotationInterval, 1, 1440),
    rotationMinLines: range(src.rotationMinLines, DEFAULT_COMMANDS.rotationMinLines, 0, 1000),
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

// --- Modèles de réponse : variables et conditions ------------------------------------------------------------------
// {variable} ou {variable:argument} (ex. {random:1-100}, {compteur:morts}) ;
// {si condition}…{sinon si condition}…{sinon}…{fin} (imbricables). Une condition :
//   « count »  (vraie si la valeur n'est ni vide ni 0)      « non musique »
//   « count > 10 », « role = modo », « mot1 != pile »       opérateurs = != > < >= <= et « contient »
//   plusieurs conditions avec « et » / « ou » (« et » d'abord).
// De chaque côté : un nom de variable (sans accolades ; mot1 à mot9 pour les mots après la commande), sinon le texte
// tel quel (guillemets facultatifs : "en pause"). Les nombres se comparent comme des nombres, le texte sans tenir
// compte des majuscules.
const CONTROL = /^(si|sinon si|sinon|fin)(?:\s+(.*))?$/i;
const VAR_TAG = /^([a-zà-ÿ]\w*|[1-9])(?::(.*))?$/i;

function parseTemplate(text) {
  const root = { nodes: [] };
  const stack = [];
  let cur = root.nodes;
  const errors = [];
  const re = /\{([^{}\n]{1,200})\}/g;
  let last = 0, m;
  const push = (s) => { if (s) cur.push(s); };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index));
    last = re.lastIndex;
    const tag = m[1].trim();
    const ctl = CONTROL.exec(tag);
    if (ctl) {
      const kw = ctl[1].toLowerCase().replace(/\s+/, " "), arg = (ctl[2] || "").trim();
      const top = stack[stack.length - 1];
      if (kw === "si") {
        if (!arg) { errors.push("{si} sans condition"); push(m[0]); continue; }
        const node = { branches: [{ cond: parseCondition(arg), nodes: [] }], otherwise: null };
        cur.push(node);
        stack.push(node);
        cur = node.branches[0].nodes;
      } else if (!top) {
        errors.push("{" + kw + "} sans {si} avant");
        push(m[0]);
      } else if (kw === "sinon si") {
        if (top.otherwise) errors.push("{sinon si} après {sinon}");
        const b = { cond: parseCondition(arg), nodes: [] };
        top.branches.push(b);
        cur = b.nodes;
      } else if (kw === "sinon") {
        top.otherwise = [];
        cur = top.otherwise;
      } else { // fin
        stack.pop();
        const up = stack[stack.length - 1];
        cur = !up ? root.nodes : up.otherwise || up.branches[up.branches.length - 1].nodes;
      }
      continue;
    }
    const v = VAR_TAG.exec(tag);
    if (v) cur.push({ name: v[1].toLowerCase(), arg: v[2] === undefined ? null : v[2].trim() });
    else push(m[0]); // texte entre accolades qui n'est pas une variable : gardé tel quel
  }
  push(text.slice(last));
  if (stack.length) errors.push(stack.length > 1 ? stack.length + " {si} sans {fin}" : "{si} sans {fin}");
  return { nodes: root.nodes, errors };
}

const OPS = ["!=", ">=", "<=", "=", ">", "<"];
function parseOperand(s) {
  s = s.trim();
  const q = /^"(.*)"$|^'(.*)'$|^«\s*(.*?)\s*»$/.exec(s);
  if (q) return { text: q[1] ?? q[2] ?? q[3] };
  const v = /^(mot)([1-9])$/i.exec(s);
  if (v) return { name: v[2], arg: null };
  const n = VAR_TAG.exec(s);
  if (n && !/^\d+$/.test(s)) return { name: n[1].toLowerCase(), arg: n[2] === undefined ? null : n[2].trim(), raw: s };
  return { text: s };
}
function parseCondition(s) {
  return s.split(/\s+ou\s+/i).map((part) => part.split(/\s+et\s+/i).map((atom) => {
    atom = atom.trim();
    let not = false;
    if (/^non\s+/i.test(atom)) { not = true; atom = atom.replace(/^non\s+/i, ""); }
    const c = /^(.*?)\s+contient\s+(.*)$/i.exec(atom);
    if (c) return { not, op: "contient", a: parseOperand(c[1]), b: parseOperand(c[2]) };
    for (const op of OPS) {
      const i = atom.indexOf(op);
      if (i > 0) return { not, op, a: parseOperand(atom.slice(0, i)), b: parseOperand(atom.slice(i + op.length)) };
    }
    return { not, op: null, a: parseOperand(atom) };
  }));
}

// Variables citées dans un modèle (réponses et conditions), pour ne lire que ce qui sert : [{ name, arg }].
function templateVars(nodes, out = []) {
  const operand = (o) => { if (o && o.name) out.push({ name: o.name, arg: o.arg }); };
  for (const n of nodes) {
    if (typeof n === "string") continue;
    if (n.name) out.push(n);
    else {
      for (const b of n.branches) { b.cond.forEach((and) => and.forEach((x) => { operand(x.a); operand(x.b); })); templateVars(b.nodes, out); }
      if (n.otherwise) templateVars(n.otherwise, out);
    }
  }
  return out;
}

// value(name, arg) → texte de la variable, ou undefined si elle n'existe pas.
function renderTemplate(nodes, value) {
  const operandValue = (o) => {
    if (!o) return "";
    if (o.text !== undefined) return o.text;
    const v = value(o.name, o.arg);
    return v === undefined ? o.raw ?? o.name : String(v ?? "");
  };
  const truthy = (v) => { v = String(v).trim(); return v !== "" && v !== "0"; };
  const num = (v) => (/^-?\d+(?:[.,]\d+)?$/.test(String(v).trim()) ? Number(String(v).trim().replace(",", ".")) : null);
  const test = (x) => {
    const a = operandValue(x.a);
    let r;
    if (!x.op) r = truthy(a);
    else {
      const b = operandValue(x.b);
      const na = num(a), nb = num(b);
      const la = String(a).trim().toLowerCase(), lb = String(b).trim().toLowerCase();
      if (x.op === "contient") r = la.includes(lb);
      else if (x.op === "=" || x.op === "!=") r = (na !== null && nb !== null ? na === nb : la === lb) === (x.op === "=");
      else {
        const [p, q] = na !== null && nb !== null ? [na, nb] : [la, lb];
        r = x.op === ">" ? p > q : x.op === "<" ? p < q : x.op === ">=" ? p >= q : p <= q;
      }
    }
    return x.not ? !r : r;
  };
  let out = "";
  for (const n of nodes) {
    if (typeof n === "string") out += n;
    else if (n.name) {
      const v = value(n.name, n.arg);
      out += v === undefined ? "{" + n.name + (n.arg !== null ? ":" + n.arg : "") + "}" : String(v ?? "");
    } else {
      const b = n.branches.find((br) => br.cond.some((and) => and.every(test)));
      out += renderTemplate(b ? b.nodes : n.otherwise || [], value);
    }
  }
  return out;
}

const ROLE_NAMES = { broadcaster: "streamer", moderator: "modo", vip: "vip", subscriber: "abonné", everyone: "viewer" };
const pad2 = (n) => String(n).padStart(2, "0");
let flushStats = null; // écrit les statistiques en attente (arrêt du plugin)

module.exports = {
  // Pour les tests : moteur des modèles de réponse.
  template: { parse: parseTemplate, render: renderTemplate, vars: templateVars },
  stop() { flushStats?.(); },
  start(hark) {
    const helix = (endpoint) => hark.twitch.helix("GET", endpoint);
    const stored = hark.storage.read("commands.json", DEFAULT_COMMANDS);
    if (!Array.isArray(stored.timers)) Object.assign(stored, {
      timers: DEFAULT_COMMANDS.timers, timersEnabled: true, timersOffline: false, timerGap: DEFAULT_COMMANDS.timerGap,
    });
    let commands = sanitizeCommands(stored, stored);
    // Commandes connues des autres plugins aussi.
    const announce = () => hark.chat.commands(commands.enabled ? commands.list.filter((c) => c.enabled && c.name)
      .map((c) => ({ name: c.name, description: c.response.slice(0, 120), permission: c.permission })) : []);
    const save = () => {
      hark.storage.write("commands.json", commands);
      announce();
    };
    announce();

    const cooldowns = new Map(); // "id" ou "id:user" -> horodatage de fin

    // --- File d'envoi anti-spam -------------------------------------------------------------
    // Tous les messages du plugin (réponses et messages auto) passent par ici, dans l'ordre.
    const MAX_AGE = 60000; // une réponse qui attend depuis plus d'une minute n'a plus de sens
    const outbox = [];
    const sentAt = []; // horodatages des envois des 30 dernières secondes
    let lastSentAt = 0, sending = false, dropped = 0;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    function enqueue(text, replyTo, label) {
      if (outbox.length >= commands.queueMax) {
        dropped++;
        hark.log(`File d'envoi pleine (${commands.queueMax}) : ${label} ignoré`);
        return false;
      }
      outbox.push({ text, replyTo, label, at: Date.now() });
      pump();
      return true;
    }
    async function pump() {
      if (sending) return;
      sending = true;
      try {
        while (outbox.length) {
          const now = Date.now();
          while (sentAt.length && now - sentAt[0] >= 30000) sentAt.shift();
          let wait = Math.max(0, lastSentAt + commands.sendGap * 1000 - now);
          if (sentAt.length >= commands.rateMax) wait = Math.max(wait, sentAt[0] + 30000 - now);
          if (wait > 0) { await sleep(Math.min(wait, 5000)); continue; }
          const m = outbox.shift();
          if (now - m.at > MAX_AGE) { dropped++; hark.log(`${m.label} : trop d'attente, non envoyé`); continue; }
          lastSentAt = now;
          sentAt.push(now);
          try {
            const r = await hark.chat.send(m.text, m.replyTo || null);
            if (r && r.sent === false) hark.log(`${m.label} refusé par Twitch : ${r.reason || "raison inconnue"}`);
          } catch (err) {
            hark.log(`${m.label} non envoyé :`, err.message);
          }
        }
      } finally {
        sending = false;
      }
    }

    // --- Statistiques ---------------------------------------------------------------------------
    const emptyStats = () => ({ since: new Date().toISOString(), commands: {}, timers: {} });
    let stats = hark.storage.read("stats.json", null);
    if (!stats || typeof stats !== "object" || !stats.commands) stats = emptyStats();
    let statsTimer = null;
    const saveStats = () => {
      clearTimeout(statsTimer);
      statsTimer = setTimeout(() => hark.storage.write("stats.json", stats), 10000);
    };
    flushStats = () => { if (statsTimer) { clearTimeout(statsTimer); hark.storage.write("stats.json", stats); } };
    function countUse(kind, id, user, field = "uses") {
      const bucket = stats[kind];
      const st = bucket[id] || (bucket[id] = {});
      st[field] = (st[field] || 0) + 1;
      if (field === "uses" || field === "sent") { st.lastAt = new Date().toISOString(); if (user) st.lastUser = user; }
      saveStats();
    }

    function findCommand(trigger) {
      return commands.list.find((c) => c.enabled && c.name &&
        (c.name === trigger || c.aliases.split(", ").includes(trigger)));
    }

    // Variables lues dans d'autres plugins (« dependencies » de plugin.json) : vides s'ils sont absents ou en pause.
    async function fromPlugin(id, route) {
      if (!hark.dependencies.has(id)) return null;
      try { return await hark.dependencies.read(id, route); } catch (err) { hark.log("Lecture de", id, ":", err.message); return null; }
    }
    const findCounter = (list, key) => {
      const k = String(key || "").trim().toLowerCase();
      return (list || []).find((c) => [c.id, c.label, c.command, String(c.command || "").replace(/^!/, "")].some((x) => String(x || "").toLowerCase() === k));
    };

    // Liste pour {commands} : les commandes ouvertes à tous, d'ici et des autres plugins.
    async function commandList() {
      const own = commands.list.filter((c) => c.enabled && c.name && c.permission === "everyone").map((c) => c.name);
      const others = await hark.chat.allCommands().catch(() => []);
      return [...new Set([...own, ...others.filter((c) => c.permission === "everyone").map((c) => c.name)])].join(" ");
    }

    // Calcule une réponse : variables et conditions (voir parseTemplate). L'API n'est appelée que si la variable sert.
    async function renderResponse(cmd, ctx) {
      const b = hark.twitch.broadcaster;
      const args = ctx.args;
      const toLogin = (args[0] || "").replace(/^@/, "") || ctx.login;
      const now = new Date();
      const values = {
        user: ctx.name,
        channel: b?.login || "",
        args: args.join(" "),
        touser: (args[0] || "").replace(/^@/, "") || ctx.name,
        touserlogin: toLogin.toLowerCase(),
        role: ROLE_NAMES[ctx.role || "everyone"],
        heure: pad2(now.getHours()) + " h " + pad2(now.getMinutes()),
        date: now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }),
      };
      for (let i = 1; i <= 9; i++) values[String(i)] = args[i - 1] || "";

      const { nodes } = parseTemplate(cmd.response);
      const used = new Set(templateVars(nodes).map((v) => v.name));
      const uses = (...names) => names.some((n) => used.has(n));
      const tasks = [];
      let counters = null;

      if (uses("count")) {
        commands.counts[cmd.id] = (commands.counts[cmd.id] || 0) + (ctx.dryRun ? 0 : 1);
        values.count = commands.counts[cmd.id] || 0;
        if (!ctx.dryRun) save();
      }
      if (uses("commands")) tasks.push(commandList().then((t) => { values.commands = t; }));
      // Variables lues sur Twitch : seulement avec un compte connecté (un message de test peut arriver sans).
      if (b && uses("uptime", "viewers", "live")) tasks.push(helix(`/streams?user_id=${b.id}`).then((r) => {
        const s = r.data[0];
        values.uptime = s ? formatUptime(Date.now() - new Date(s.started_at)) : "… ah non, hors ligne pour le moment";
        values.viewers = s ? s.viewer_count : 0;
        values.live = s ? "oui" : "";
      }));
      if (b && uses("game", "title")) tasks.push(helix(`/channels?broadcaster_id=${b.id}`).then((r) => {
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
      if (uses("compteur")) tasks.push(fromPlugin("compteurs", "/counters").then((r) => { counters = Array.isArray(r) ? r : []; }));
      if (uses("musique", "artiste")) tasks.push(fromPlugin("chillhop", "/now").then((r) => {
        const t = r?.playing ? r.track : null;
        values.musique = t ? t.title : "";
        values.artiste = t ? t.artists : "";
      }));
      if (uses("file", "place")) tasks.push(fromPlugin("file-attente", "/queue").then((q) => {
        const list = Array.isArray(q?.list) ? q.list : [];
        values.file = q ? list.length : "";
        const i = list.findIndex((x) => x.id === ctx.userId);
        values.place = i >= 0 ? i + 1 : "";
      }));
      await Promise.all(tasks.map((t) => t.catch((err) => hark.log("Commande", cmd.name, ":", err.message))));

      const value = (name, arg) => {
        if (name === "random" && arg !== null) {
          const range = /^(-?\d+)\s*-\s*(-?\d+)$/.exec(arg);
          if (range) {
            const [lo, hi] = [Number(range[1]), Number(range[2])].sort((x, y) => x - y);
            return String(lo + Math.floor(Math.random() * (hi - lo + 1)));
          }
          const choices = arg.split("|").map((x) => x.trim()).filter(Boolean);
          return choices.length ? choices[Math.floor(Math.random() * choices.length)] : "";
        }
        if (name === "compteur") return counters ? String(findCounter(counters, arg)?.value ?? "") : "";
        if (arg !== null) return undefined;
        return name in values ? values[name] ?? "" : undefined;
      };
      return renderTemplate(nodes, value).replace(/[ \t]{2,}/g, " ").trim().slice(0, 500);
    }

    async function onChatMessage(e) {
      const b = hark.twitch.broadcaster;
      // Un message de test (accueil) marche même sans compte Twitch connecté : pour essayer une action OBS.
      if (!b && !e._test) return;
      if (b && e.source_broadcaster_user_id && e.source_broadcaster_user_id !== b.id) return; // chat partagé
      for (const state of timerState.values()) state.lines++; // activité du chat, pour les timers
      rotation.lines++;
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
      if (!privileged && ((cooldowns.get(cmd.id) || 0) > now || (cooldowns.get(userKey) || 0) > now)) {
        if (!e._test) countUse("commands", cmd.id, null, "blocked");
        return;
      }
      if (cmd.cooldown) cooldowns.set(cmd.id, now + cmd.cooldown * 1000);
      if (cmd.userCooldown) cooldowns.set(userKey, now + cmd.userCooldown * 1000);

      try {
        await runObsAction(cmd);
        const message = await renderResponse(cmd, {
          name: e.chatter_user_name, login: e.chatter_user_login, userId: e.chatter_user_id, args: parts.slice(1), role,
          dryRun: !!e._test, // un test ne fait pas avancer {count}
        });
        // Message de test (bouton « Tester » des réglages) : l'action OBS est faite, la réponse n'est pas envoyée.
        if (e._test) { hark.log(`Test de ${cmd.name} : réponse non envoyée : ${message || "(aucune)"}`); return; }
        if (message) enqueue(message, cmd.reply ? e.message_id : null, "Réponse à " + cmd.name);
        countUse("commands", cmd.id, e.chatter_user_name);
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
    // Mode rotation : un message à tour de rôle, quand l'intervalle commun est écoulé et que le chat a parlé.
    const rotation = { nextAt: Date.now() + commands.rotationInterval * 60000, lines: 0, lastId: null };
    let sceneCache = { at: 0, scene: null };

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

    // Scène OBS en cours (pour les messages réservés à une scène) ; null si OBS n'est pas connecté.
    async function currentScene() {
      if (Date.now() - sceneCache.at < 15000) return sceneCache.scene;
      let scene = null;
      try { const st = await hark.obs.status(); scene = st.connected ? st.scene || null : null; } catch {}
      sceneCache = { at: Date.now(), scene };
      return scene;
    }
    const sceneOk = (t, scene) => !t.scene || (scene && t.scene.toLowerCase() === scene.toLowerCase());

    async function sendTimer(t) {
      const b = hark.twitch.broadcaster;
      const message = await renderResponse({ id: "timer-" + t.id, name: "timer", response: t.message }, {
        name: b.login, login: b.login, userId: b.id, args: [], role: "broadcaster",
      });
      const state = timerStateOf(t);
      state.lastAt = lastTimerAt = Date.now();
      state.nextAt = state.lastAt + t.interval * 60000;
      state.lines = 0;
      rotation.lastId = t.id;
      rotation.lines = 0;
      rotation.nextAt = Date.now() + commands.rotationInterval * 60000;
      if (message && enqueue(message, null, "Message automatique")) {
        countUse("timers", t.id, null, "sent");
        hark.log("Message automatique envoyé :", message.slice(0, 60));
      }
    }

    // Prochain message de la rotation : celui qui suit le dernier envoyé, parmi ceux qui peuvent partir.
    function nextInRotation(active) {
      if (!active.length) return null;
      const i = active.findIndex((t) => t.id === rotation.lastId);
      if (i < 0 && rotation.lastId) {
        // Dernier message supprimé ou désactivé : on reprend au suivant dans la liste complète.
        const all = commands.timers.map((t) => t.id);
        const from = all.indexOf(rotation.lastId);
        return active.find((t) => all.indexOf(t.id) > from) || active[0];
      }
      return active[(i + 1) % active.length];
    }

    let timerBusy = false;
    async function timerTick() {
      if (timerBusy || !commands.timersEnabled || !hark.twitch.broadcaster) return;
      const now = Date.now();
      // Prépare l'état de chaque message (compte à rebours démarré dès le lancement).
      let active = commands.timers.filter((t) => t.enabled && t.message.trim());
      active.forEach(timerStateOf);
      let next;
      if (commands.timersMode === "rotation") {
        rotation.nextAt = Math.min(rotation.nextAt, (lastTimerAt || now) + commands.rotationInterval * 60000);
        if (now < rotation.nextAt || rotation.lines < commands.rotationMinLines) return;
      } else {
        if (now - lastTimerAt < commands.timerGap * 60000) return;
        active = active
          .map((t) => [t, timerStateOf(t)])
          .filter(([t, st]) => now >= st.nextAt && st.lines >= t.minLines)
          .sort((a, b) => a[1].nextAt - b[1].nextAt)
          .map(([t]) => t);
      }
      if (!active.length) return;
      timerBusy = true;
      try {
        if (active.some((t) => t.scene)) {
          const scene = await currentScene();
          active = active.filter((t) => sceneOk(t, scene));
        }
        next = commands.timersMode === "rotation" ? nextInRotation(active) : active[0];
        if (!next) return;
        if (!commands.timersOffline && !(await isLive())) return;
        await sendTimer(next);
      } catch (err) {
        hark.log("Message automatique en échec :", err.message);
      } finally {
        timerBusy = false;
      }
    }
    setInterval(timerTick, 15000);

    // --- Accueil et pages du panel ----------------------------------------------------------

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

    // Pour le panel : compteurs du plugin Compteurs (variables à cliquer) et commandes des autres plugins.
    hark.http.get("/extras", async () => {
      const counters = await fromPlugin("compteurs", "/counters");
      const others = await hark.chat.allCommands().catch(() => []);
      return { json: {
        counters: (Array.isArray(counters) ? counters : []).map((c) => ({ id: c.id, label: c.label, command: c.command })),
        others,
      } };
    });

    // Essai depuis le panel : calcule la réponse sans rien envoyer dans le chat.
    hark.http.post("/try", async (req) => {
      const parts = String(req.json?.text || "").trim().split(/\s+/);
      const cmd = findCommand((parts[0] || "").toLowerCase());
      if (!cmd) return { json: { found: false } };
      const b = hark.twitch.broadcaster;
      if (!b) return { json: { found: true, name: cmd.name, response: cmd.response, offline: true } };
      const response = await renderResponse(cmd, { name: b.login, login: b.login, userId: b.id, args: parts.slice(1), role: "broadcaster", dryRun: true });
      return { json: { found: true, name: cmd.name, response } };
    });

    hark.http.get("/timers/status", async () => {
      const now = Date.now();
      const active = commands.timers.filter((t) => t.enabled && t.message.trim());
      const scene = active.some((t) => t.scene) ? await currentScene() : sceneCache.scene;
      const ready = active.filter((t) => sceneOk(t, scene));
      return { json: {
        live: now - liveCache.at < 120000 ? liveCache.live : null,
        mode: commands.timersMode,
        scene,
        rotation: {
          nextIn: Math.max(0, Math.round((rotation.nextAt - now) / 1000)), lines: rotation.lines,
          nextId: nextInRotation(ready)?.id || null,
        },
        gapLeft: commands.timersMode === "rotation" ? 0 : Math.max(0, Math.round((lastTimerAt + commands.timerGap * 60000 - now) / 1000)),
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

    hark.http.get("/stats", () => ({ json: { ...stats, queue: outbox.length, dropped, sentLast30s: sentAt.filter((t) => Date.now() - t < 30000).length } }));
    hark.http.post("/stats/reset", () => {
      stats = emptyStats();
      dropped = 0;
      hark.storage.write("stats.json", stats);
      return { json: stats };
    });

  },
};
