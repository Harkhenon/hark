// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Compteurs » : des compteurs enregistrés (ils restent d'un live à l'autre), affichés à l'écran.
// Dans le chat, pour qui a le droit : « !mort » ajoute, « !mort - » retire, « !mort = 12 » fixe la valeur.
// Tout le monde peut lire la valeur avec « !mort ? ». Un message de test de l'accueil n'écrit jamais dans le chat.

const ROLES = ["everyone", "subscriber", "vip", "moderator", "broadcaster"];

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

function sanitize(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map((c, i) => {
    c = c && typeof c === "object" ? c : {};
    return {
      id: String(c.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "c" + Date.now().toString(36) + i,
      label: String(c.label || "Compteur").trim().slice(0, 40),
      command: trigger(c.command),
      value: Math.round(Number(c.value) || 0),
      step: Math.max(1, Math.round(Number(c.step) || 1)),
      permission: ROLES.includes(c.permission) ? c.permission : "moderator",
      reply: String(c.reply || "").slice(0, 300),
      visible: c.visible !== false,
    };
  });
}

const DEFAULTS = [{ id: "mort", label: "Morts", command: "!mort", value: 0, step: 1, permission: "moderator", reply: "💀 Mort n°{value} !", visible: true }];

module.exports = {
  start(hark) {
    let counters = sanitize(hark.storage.read("counters.json", DEFAULTS));
    const cooldown = new Map(); // id -> fin du délai pour « ? »

    function publish() {
      hark.storage.write("counters.json", counters);
      hark.broadcast("counters", counters);
      hark.output.write("compteurs.txt", counters.filter((c) => c.visible).map((c) => `${c.label} : ${c.value}`).join("\n"))
        .catch((err) => hark.log("compteurs.txt :", err.message));
      hark.home.set(counters.filter((c) => c.visible).slice(0, 4).map((c) => ({ icon: "🔢", label: c.label, value: String(c.value), sub: c.command })));
      // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
      hark.chat.commands(counters.filter((c) => c.command).map((c) => ({ name: c.command, description: "Compteur « " + c.label + " » (« ? » pour l'afficher)", permission: c.permission })));
    }

    hark.on("twitch:channel.chat.message", async (e) => {
      const parts = String(e.message?.text || "").trim().split(/\s+/);
      const word = parts[0]?.toLowerCase();
      if (!word?.startsWith("!")) return;
      const c = counters.find((x) => x.command === word);
      if (!c) return;
      const arg = parts.slice(1).join(" ");
      let changed = false;
      if (arg === "?") {
        if ((cooldown.get(c.id) || 0) > Date.now()) return;
        cooldown.set(c.id, Date.now() + 10000);
      } else {
        if (ROLES.indexOf(roleOf(e.badges)) < ROLES.indexOf(c.permission)) return;
        const set = /^=\s*(-?\d+)$/.exec(arg);
        if (set) c.value = Number(set[1]);
        else if (arg === "-" || arg === "--") c.value -= c.step;
        else c.value += c.step;
        changed = true;
        publish();
      }
      const reply = changed ? c.reply : `${c.label} : {value}`;
      if (!reply) return;
      const text = reply.replace(/\{value\}/g, c.value).replace(/\{label\}/g, c.label).replace(/\{user\}/g, e.chatter_user_name || "");
      if (e._test) return hark.log("Test de " + c.command + " : message non envoyé :", text);
      await hark.chat.send(text.slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    });

    // Partagée : le plugin Commandes s'en sert pour {compteur:nom}.
    hark.http.get("/counters", () => ({ json: counters }), { shared: true });
    hark.http.post("/counters", (req) => { counters = sanitize(req.json); publish(); return { json: counters }; });
    hark.http.post("/bump", (req) => {
      const c = counters.find((x) => x.id === req.json?.id);
      if (!c) return { status: 404, text: "Compteur introuvable" };
      if ("set" in req.json) c.value = Math.round(Number(req.json.set) || 0);
      else c.value += Math.round(Number(req.json.delta) || 0);
      publish();
      return { json: counters };
    });
    publish();
  },
};
