// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « File d'attente » : les viewers s'inscrivent dans le chat, les modos (ou le panel) appellent le suivant.
//   !join            s'inscrire          !leave   se retirer          !file   sa place (ou la taille de la file)
//   !next            (modos) joueur suivant
//   !file open|close|clear   (modos) ouvrir, fermer, vider la file
// Option : les abonnés passent avant les autres (dans l'ordre d'arrivée entre eux).
// Messages de test de l'accueil : la file bouge (pour voir l'overlay), rien n'est écrit dans le chat.

function roles(badges = []) {
  const sets = badges.map((b) => b.set_id);
  return {
    mod: sets.includes("broadcaster") || sets.includes("moderator"),
    sub: sets.includes("subscriber") || sets.includes("founder"),
  };
}

module.exports = {
  start(hark) {
    const S = () => hark.settings.get();
    const stored = hark.storage.read("queue.json", {});
    let q = { open: stored.open !== false, list: Array.isArray(stored.list) ? stored.list : [], current: stored.current || null };
    const cooldowns = new Map();

    const say = (text, e) => {
      if (!text) return;
      if (e && e._test) return hark.log("Test : message non envoyé :", text);
      return hark.chat.send(String(text).slice(0, 500)).catch((err) => hark.log("Message impossible :", err.message));
    };

    function sorted() {
      if (!S().subPriority) return q.list;
      return [...q.list.filter((x) => x.sub), ...q.list.filter((x) => !x.sub)];
    }

    function publish() {
      q.list = sorted();
      hark.storage.write("queue.json", q);
      hark.broadcast("queue", q);
      // Accueil : rien quand la file est fermée et vide.
      hark.home.set(!q.open && !q.list.length && !q.current ? [] : [{ icon: "🙋", label: "File d'attente" + (q.open ? "" : " (fermée)"), value: q.list.length + " en attente",
        sub: q.current ? "en cours : " + q.current.name : q.list[0] ? "prochain : " + q.list[0].name : "", highlight: q.open && q.list.length > 0 }]);
    }

    function next(e) {
      q.current = q.list.shift() || null;
      publish();
      if (q.current && S().announceNext) {
        say(String(S().nextText || "").replace(/\{user\}/g, "@" + q.current.name).replace(/\{left\}/g, q.list.length), e);
      } else if (!q.current) say("La file d'attente est vide.", e);
      return q.current;
    }

    hark.on("twitch:channel.chat.message", (e) => {
      const s = S();
      const parts = String(e.message?.text || "").trim().split(/\s+/);
      const word = (parts[0] || "").toLowerCase();
      const arg = (parts[1] || "").toLowerCase();
      const cmd = (k) => String(s[k] || "").toLowerCase();
      const r = roles(e.badges);
      const name = e.chatter_user_name;
      const pos = () => q.list.findIndex((x) => x.id === e.chatter_user_id);

      if (word === cmd("joinCommand")) {
        if (!q.open) return say(`@${name} la file d'attente est fermée.`, e);
        if (pos() >= 0 || q.current?.id === e.chatter_user_id) return;
        if (q.list.length >= (Number(s.maxSize) || 50)) return say(`@${name} la file est pleine.`, e);
        q.list.push({ id: e.chatter_user_id, name, sub: r.sub, at: Date.now() });
        publish();
        if (s.confirmJoin) say(`@${name} tu es n°${pos() + 1} dans la file.`, e);
      } else if (word === cmd("leaveCommand")) {
        const i = pos();
        if (i < 0) return;
        q.list.splice(i, 1);
        publish();
      } else if (word === cmd("nextCommand")) {
        if (r.mod || e._test) next(e);
      } else if (word === cmd("listCommand")) {
        if ((r.mod || e._test) && ["open", "ouvrir"].includes(arg)) { q.open = true; publish(); return say("La file d'attente est ouverte : " + s.joinCommand + " pour t'inscrire !", e); }
        if ((r.mod || e._test) && ["close", "fermer"].includes(arg)) { q.open = false; publish(); return say("La file d'attente est fermée.", e); }
        if ((r.mod || e._test) && ["clear", "vider"].includes(arg)) { q.list = []; q.current = null; publish(); return say("La file d'attente est vidée.", e); }
        if ((cooldowns.get(e.chatter_user_id) || 0) > Date.now()) return;
        cooldowns.set(e.chatter_user_id, Date.now() + 15000);
        const i = pos();
        say(i >= 0 ? `@${name} tu es n°${i + 1} sur ${q.list.length}.` : `${q.list.length} personne(s) dans la file` + (q.open ? ` (${s.joinCommand} pour t'inscrire).` : " (fermée)."), e);
      }
    });

    // Partagée : le plugin Commandes s'en sert pour {file} et {place}.
    hark.http.get("/queue", () => ({ json: q }), { shared: true });
    hark.http.post("/action", (req) => {
      const b = req.json || {};
      if (b.action === "next") next();
      else if (b.action === "open") { q.open = !!b.open; publish(); }
      else if (b.action === "clear") { q.list = []; q.current = null; publish(); }
      else if (b.action === "done") { q.current = null; publish(); }
      else if (b.action === "remove") { q.list = q.list.filter((x) => x.id !== b.id); publish(); }
      else if (b.action === "up") {
        const i = q.list.findIndex((x) => x.id === b.id);
        if (i > 0) { [q.list[i - 1], q.list[i]] = [q.list[i], q.list[i - 1]]; publish(); }
      } else return { status: 400, text: "Action inconnue" };
      return { json: q };
    });
    // Commandes connues des autres plugins (liste et doublons dans « Commandes »).
    const announce = () => {
      const s = S();
      hark.chat.commands([
        { name: s.joinCommand, description: "Rejoindre la file d'attente" },
        { name: s.leaveCommand, description: "Quitter la file d'attente" },
        { name: s.listCommand, description: "Sa place dans la file (modos : open, close, clear)" },
        { name: s.nextCommand, description: "Appeler le suivant", permission: "moderator" },
      ].filter((c) => c.name));
    };
    hark.on("settings", () => { publish(); announce(); });
    publish();
    announce();
  },
};
