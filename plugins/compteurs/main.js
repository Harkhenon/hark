// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Compteurs » : des compteurs enregistrés (ils restent d'un live à l'autre), affichés à l'écran.
//  - Dans le chat, pour qui a le droit : « !mort » ajoute, « !mort - » retire, « !mort +5 » / « !mort -2 », « !mort = 12 »
//    fixe la valeur, « !mort annule » revient sur le dernier changement. Tout le monde peut lire la valeur avec « !mort ? ».
//  - Anti-doublon : deux « !mort » tapés presque en même temps (deux modos) ne comptent qu'une fois.
//  - Deux valeurs : le total ({value}) et celle du live ({session}), remise à zéro au début de chaque live (option).
//  - Avance tout seul sur des événements Twitch : récompense de points de chaîne, follow, sub, bits, raid.
//  - Boutons + / − sur l'accueil de Hark!.
// Un événement de test (accueil, « Tester ») s'affiche quelques secondes dans l'overlay sans rien compter pour de vrai,
// et un message de test n'écrit jamais dans le chat.

const ROLES = ["everyone", "subscriber", "vip", "moderator", "broadcaster"];
const AUTO_TYPES = ["reward", "follow", "sub", "bits", "raid"];
const UNDO_MAX = 20;
const TEST_MS = 10000;

function roleOf(badges = []) {
  const sets = badges.map((b) => b.set_id);
  if (sets.includes("broadcaster")) return "broadcaster";
  if (sets.includes("moderator")) return "moderator";
  if (sets.includes("vip")) return "vip";
  if (sets.includes("subscriber") || sets.includes("founder")) return "subscriber";
  return "everyone";
}

const trigger = (s) => {
  const t = String(s || "").trim().toLowerCase().split(/\s+/)[0] || "";
  return !t ? "" : (t.startsWith("!") ? t : "!" + t).slice(0, 40);
};
const int = (v, def, min, max) => {
  const n = Math.round(Number(v));
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : def));
};
// Limite facultative : null = aucune.
const limit = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : int(v, 0, -1e9, 1e9));
const color = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : "");

function sanitize(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map((c, i) => {
    c = c && typeof c === "object" ? c : {};
    let min = limit(c.min), max = limit(c.max);
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    const value = int(c.value, 0, min ?? -1e9, max ?? 1e9);
    return {
      id: String(c.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "c" + Date.now().toString(36) + i,
      label: String(c.label || "Compteur").trim().slice(0, 40),
      icon: String(c.icon || "").trim().slice(0, 8),
      command: trigger(c.command),
      value,
      session: c.session === undefined ? 0 : int(c.session, 0, -1e9, 1e9),
      step: int(c.step, 1, 1, 1e6),
      min,
      max,
      permission: ROLES.includes(c.permission) ? c.permission : "moderator",
      reply: String(c.reply ?? "").slice(0, 300),
      autoReply: String(c.autoReply ?? "").slice(0, 300),
      antiDouble: int(c.antiDouble, 5, 0, 120),
      resetOnLive: c.resetOnLive !== false,
      visible: c.visible !== false,
      home: c.home !== false,
      labelColor: color(c.labelColor),
      valueColor: color(c.valueColor),
      auto: (Array.isArray(c.auto) ? c.auto : []).slice(0, 10).map((a) => ({
        type: AUTO_TYPES.includes(a?.type) ? a.type : "follow",
        reward: String(a?.reward || "").trim().slice(0, 60),
        amount: int(a?.amount, 1, -1e6, 1e6),
        per: int(a?.per, 100, 1, 1e6),
      })),
    };
  });
}

const DEFAULTS = [{ id: "mort", label: "Morts", icon: "💀", command: "!mort", value: 0, min: 0, step: 1, permission: "moderator",
  reply: "💀 Mort n°{value} !{si session != value} ({session} ce live){fin}", visible: true }];

module.exports = {
  // Pour les tests.
  sanitize,
  start(hark) {
    let counters = sanitize(hark.storage.read("counters.json", DEFAULTS));
    const cooldown = new Map(); // id -> fin du délai pour « ? »
    const lastChat = new Map(); // id -> horodatage du dernier changement venu du chat (anti-doublon)
    const undo = new Map(); // id -> [{ value, session }] (plus récent à la fin)
    let saveTimer = null;

    function publish() {
      hark.storage.write("counters.json", counters);
      hark.broadcast("counters", counters);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        hark.output.write("compteurs.txt", counters.filter((c) => c.visible).map((c) => `${c.label} : ${c.value}`).join("\n"))
          .catch((err) => hark.log("compteurs.txt :", err.message));
      }, 100);
      hark.home.set(counters.filter((c) => c.home).slice(0, 4).map((c) => ({
        icon: c.icon || "🔢", label: c.label, value: String(c.value),
        sub: [c.command, c.session !== c.value ? "ce live : " + c.session : ""].filter(Boolean).join(" · "),
        buttons: [
          { label: "−", title: "Retirer " + c.step, action: c.id + ":-" },
          { label: "+", title: "Ajouter " + c.step, action: c.id + ":+" },
        ],
      })));
      // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
      hark.chat.commands(counters.filter((c) => c.command).map((c) => ({ name: c.command, description: "Compteur « " + c.label + " » (« ? » pour l'afficher)", permission: c.permission })));
    }

    // Un changement : { delta } ou { set }. Garde de quoi l'annuler.
    function change(c, { delta, set }) {
      const stack = undo.get(c.id) || [];
      stack.push({ value: c.value, session: c.session });
      if (stack.length > UNDO_MAX) stack.shift();
      undo.set(c.id, stack);
      const before = c.value;
      // Limites du compteur (ex. jamais sous 0) : la valeur s'arrête à la borne.
      c.value = set !== undefined ? int(set, 0, c.min ?? -1e9, c.max ?? 1e9) : int(c.value + delta, 0, c.min ?? -1e9, c.max ?? 1e9);
      if (c.value === before) { stack.pop(); return 0; } // déjà à la limite : rien à annuler ni à annoncer
      c.session = int(c.session + (c.value - before), 0, -1e9, 1e9);
      publish();
      return c.value - before;
    }
    function undoLast(c) {
      const prev = (undo.get(c.id) || []).pop();
      if (!prev) return false;
      Object.assign(c, prev);
      publish();
      return true;
    }

    const message = (text, c, user, delta) => hark.template.fill(text, {
      value: c.value, session: c.session, label: c.label, user: user || "", step: c.step,
      delta: delta === undefined ? "" : (delta > 0 ? "+" : "") + delta,
    }).slice(0, 500);
    async function say(text) {
      if (!text) return;
      await hark.chat.send(text).catch((err) => hark.log("Message impossible :", err.message));
    }

    // --- Chat -----------------------------------------------------------------------------------------
    hark.on("twitch:channel.chat.message", async (e) => {
      const parts = String(e.message?.text || "").trim().split(/\s+/);
      const word = parts[0]?.toLowerCase();
      if (!word?.startsWith("!")) return;
      const c = counters.find((x) => x.command === word);
      if (!c) return;
      const arg = parts.slice(1).join(" ").toLowerCase();
      const user = e.chatter_user_name || "";
      let text = "";
      if (arg === "?") {
        if ((cooldown.get(c.id) || 0) > Date.now()) return;
        cooldown.set(c.id, Date.now() + 10000);
        text = message("{label} : {value}{si session != value} ({session} ce live){fin}", c, user);
      } else {
        if (ROLES.indexOf(e._test ? "broadcaster" : roleOf(e.badges)) < ROLES.indexOf(c.permission)) return;
        if (e._test) return hark.log(`Test de ${c.command}${arg ? " " + arg : ""} : rien n'est compté ni écrit dans le chat`);
        if (arg === "annule" || arg === "annuler" || arg === "undo") {
          if (!undoLast(c)) return;
          hark.log(`${c.label} : dernier changement annulé par ${user}`);
          text = message("↩️ {label} : retour à {value}", c, user);
        } else {
          const set = /^=\s*(-?\d+)$/.exec(arg);
          const rel = /^([+-])\s*(\d+)?$/.exec(arg);
          if (!set && arg && !rel) return; // « !mort blabla » : ce n'est pas pour le compteur
          // Anti-doublon : deux changements relatifs presque en même temps (deux modos sur la même mort).
          const now = Date.now();
          if (!set && c.antiDouble && now - (lastChat.get(c.id) || 0) < c.antiDouble * 1000) {
            return hark.log(`${c.label} : ${c.command} de ${user} ignoré (anti-doublon ${c.antiDouble} s)`);
          }
          lastChat.set(c.id, now);
          const delta = set ? change(c, { set: Number(set[1]) })
            : change(c, { delta: (rel?.[1] === "-" ? -1 : 1) * (rel?.[2] ? Number(rel[2]) : c.step) });
          if (!delta && !set) return hark.log(`${c.label} : ${c.command} de ${user} sans effet (limite ${c.value})`);
          text = c.reply ? message(c.reply, c, user, delta) : "";
        }
      }
      await say(text);
    });

    // --- Événements Twitch : le compteur avance tout seul -----------------------------------------------
    const testShown = new Map(); // id -> minuteur de l'aperçu d'un événement de test
    function auto(type, e, amountOf, user) {
      for (const c of counters) {
        let delta = 0;
        for (const a of c.auto.filter((x) => x.type === type)) {
          if (type === "reward" && a.reward && a.reward.toLowerCase() !== String(e.reward?.title || "").trim().toLowerCase() && !(e._test && e.reward?.id === "test-reward")) continue;
          delta += amountOf(a);
        }
        if (!delta) continue;
        if (e._test) {
          // Test : l'overlay montre ce que ça donnerait, sans rien enregistrer.
          hark.broadcast("preview", { id: c.id, value: c.value + delta, session: c.session + delta });
          clearTimeout(testShown.get(c.id));
          testShown.set(c.id, setTimeout(() => hark.broadcast("counters", counters), TEST_MS));
          hark.log(`Test : ${c.label} ${delta > 0 ? "+" : ""}${delta} (affiché ${TEST_MS / 1000} s, non compté)`);
          continue;
        }
        const done = change(c, { delta });
        if (!done) { hark.log(`${c.label} : ${type} sans effet (limite ${c.value})`); continue; }
        hark.log(`${c.label} ${done > 0 ? "+" : ""}${done} (${type}${user ? ", " + user : ""})`);
        if (c.autoReply) say(message(c.autoReply, c, user, done));
      }
    }
    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", (e) => auto("reward", e, (a) => a.amount, e.user_name));
    hark.on("twitch:channel.follow", (e) => auto("follow", e, (a) => a.amount, e.user_name));
    hark.on("twitch:channel.subscribe", (e) => { if (!e.is_gift) auto("sub", e, (a) => a.amount, e.user_name); }); // les subs offerts arrivent par « gift »
    hark.on("twitch:channel.subscription.message", (e) => auto("sub", e, (a) => a.amount, e.user_name));
    hark.on("twitch:channel.subscription.gift", (e) => {
      const n = Math.max(1, Number(e.total) || 1);
      auto("sub", e, (a) => a.amount * n, e.is_anonymous ? "" : e.user_name);
    });
    hark.on("twitch:channel.cheer", (e) => {
      const bits = Math.max(0, Number(e.bits) || 0);
      auto("bits", e, (a) => Math.floor(bits / a.per) * a.amount, e.is_anonymous ? "" : e.user_name);
    });
    hark.on("twitch:channel.raid", (e) => auto("raid", e, (a) => a.amount, e.from_broadcaster_user_name));
    hark.on("twitch:stream.online", (e) => {
      if (e._test) return;
      const reset = counters.filter((c) => c.resetOnLive && c.session);
      reset.forEach((c) => { c.session = 0; });
      if (reset.length) { hark.log("Début du live : valeur du live remise à 0 (" + reset.map((c) => c.label).join(", ") + ")"); publish(); }
    });

    // --- Accueil : boutons + / − ------------------------------------------------------------------------
    hark.on("home:action", (action) => {
      const [id, op] = String(action).split(":");
      const c = counters.find((x) => x.id === id);
      if (c && (op === "+" || op === "-")) change(c, { delta: op === "+" ? c.step : -c.step });
    });

    // --- Pages du panel -------------------------------------------------------------------------------
    // Partagée : le plugin Commandes s'en sert pour {compteur:nom}.
    hark.http.get("/counters", () => ({ json: counters }), { shared: true });
    hark.http.post("/counters", (req) => {
      // Les valeurs ne changent que par /bump : un panel ouvert depuis longtemps n'écrase pas le dernier « !mort ».
      const old = new Map(counters.map((c) => [c.id, c]));
      // Nouvelles limites : la valeur gardée y est ramenée.
      counters = sanitize(req.json).map((c) => (old.has(c.id)
        ? { ...c, value: int(old.get(c.id).value, 0, c.min ?? -1e9, c.max ?? 1e9), session: old.get(c.id).session } : c));
      publish();
      return { json: counters };
    });
    // Aussi appelée par les plugins qui dépendent de Compteurs (Points de chaîne) : seulement ajouter / retirer.
    hark.http.post("/bump", (req) => {
      const c = counters.find((x) => x.id === req.json?.id);
      if (!c) return { status: 404, text: "Compteur introuvable" };
      if (req.from) change(c, { delta: Math.max(-1000, Math.min(1000, Math.round(Number(req.json.delta) || 0))) });
      else if (req.json.undo) undoLast(c);
      else if (req.json.resetSession) { c.session = 0; publish(); }
      else if ("set" in req.json) change(c, { set: req.json.set });
      else change(c, { delta: Math.round(Number(req.json.delta) || 0) });
      return { json: counters };
    }, { shared: true });
    hark.http.post("/session/reset", () => {
      counters.forEach((c) => { c.session = 0; });
      publish();
      return { json: counters };
    });
    // Récompenses de points de chaîne de la chaîne (pour choisir dans le panel).
    hark.http.get("/rewards", async () => {
      const b = hark.twitch.broadcaster;
      if (!b) return { json: [] };
      try {
        const r = await hark.twitch.helix("GET", `/channel_points/custom_rewards?broadcaster_id=${b.id}`);
        return { json: (r.data || []).map((x) => ({ title: x.title, cost: x.cost })) };
      } catch (err) {
        hark.log("Récompenses illisibles :", err.message);
        return { json: [] };
      }
    });
    hark.http.get("/undo", () => ({ json: Object.fromEntries(counters.map((c) => [c.id, (undo.get(c.id) || []).length])) }));
    publish();
  },
};
