// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Points de chaîne » : quand un viewer utilise une récompense, les actions choisies pour elle :
//  - message dans le chat ({user}, {reward}, {input}, {cost}) ;
//  - action OBS (scène, source, son), avec retour en arrière après une durée si on veut ;
//  - son et / ou image joués par la source OBS du plugin (overlay.html).
// Les récompenses sont reconnues par leur titre (sans tenir compte des majuscules).
// Récompense de test (bouton « 🧪 Tester » des réglages) : tout se fait, sauf le message dans le chat.

const OBS_ACTIONS = ["", "scene", "show", "hide", "toggle", "mute", "unmute", "togglemute"];
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const key = (title) => clean(title, 45).toLowerCase();

function sanitize(input) {
  const list = (Array.isArray(input?.list) ? input.list : []).slice(0, 100).map((r, i) => {
    r = r && typeof r === "object" ? r : {};
    const num = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
    return {
      id: String(r.id || "").replace(/[^\w-]/g, "").slice(0, 40) || "rw" + Date.now().toString(36) + i,
      reward: clean(r.reward, 45),
      enabled: r.enabled !== false,
      chat: clean(r.chat, 500),
      obs: {
        action: OBS_ACTIONS.includes(r.obs?.action) ? r.obs.action : "",
        target: clean(r.obs?.target, 200),
        scene: clean(r.obs?.scene, 200),
        duration: num(r.obs?.duration, 3600),
      },
      sound: clean(r.sound, 500),
      image: clean(r.image, 500),
      text: clean(r.text, 200),
      showSeconds: Math.max(1, num(r.showSeconds, 60) || 5),
    };
  });
  return { list };
}

module.exports = {
  start(hark) {
    let rewards = sanitize(hark.storage.read("rewards.json", { list: [] }));
    const save = () => { hark.storage.write("rewards.json", rewards); homeCard(); };
    const reverts = new Map(); // action OBS en cours de retour arrière -> minuterie
    let lastUse = null;

    const fill = (text, e) => text
      .replace(/\{user\}/g, e.user_name || "")
      .replace(/\{reward\}/g, e.reward?.title || "")
      .replace(/\{input\}/g, e.user_input || "")
      .replace(/\{cost\}/g, String(e.reward?.cost ?? ""));

    async function runObs(r) {
      const o = r.obs;
      if (!o.action || !o.target) return;
      const id = r.id;
      clearTimeout(reverts.get(id));
      let undo = null;
      if (o.action === "scene") {
        const before = (await hark.obs.status()).scene;
        await hark.obs.setScene(o.target);
        if (before && before !== o.target) undo = () => hark.obs.setScene(before);
      } else if (["show", "hide", "toggle"].includes(o.action)) {
        const res = await hark.obs.setSourceVisible(o.target, o.action === "toggle" ? "toggle" : o.action === "show", o.scene || undefined);
        undo = () => hark.obs.setSourceVisible(o.target, !res.visible, res.scene);
      } else {
        const res = await hark.obs.setMute(o.target, o.action === "togglemute" ? "toggle" : o.action === "mute");
        undo = () => hark.obs.setMute(o.target, !res.muted);
      }
      if (undo && o.duration > 0) {
        reverts.set(id, setTimeout(() => {
          reverts.delete(id);
          undo().catch((err) => hark.log("Retour arrière OBS impossible :", err.message));
        }, o.duration * 1000));
      }
    }

    async function run(r, e) {
      const tasks = [];
      if (r.obs.action) tasks.push(runObs(r).catch((err) => hark.log(`« ${r.reward} » : action OBS impossible :`, err.message)));
      if (r.sound || r.image || r.text) {
        hark.broadcast("play", { sound: r.sound, image: r.image, text: fill(r.text, e), seconds: r.showSeconds, volume: hark.settings.get().volume });
      }
      if (r.chat) {
        const message = fill(r.chat, e);
        if (e._test) hark.log(`Test de « ${r.reward} » : message non envoyé : ${message}`);
        else tasks.push(hark.chat.send(message).catch((err) => hark.log(`« ${r.reward} » : message impossible :`, err.message)));
      }
      await Promise.all(tasks);
    }

    hark.on("twitch:channel.channel_points_custom_reward_redemption.add", async (e) => {
      if (!hark.settings.get().enabled) return;
      const title = key(e.reward?.title);
      // Test sans récompense configurée sous ce nom : on prend la première active, pour voir quelque chose.
      const r = rewards.list.find((x) => x.enabled && key(x.reward) === title)
        || (e._test && e.reward?.id === "test-reward" ? rewards.list.find((x) => x.enabled) : null);
      if (!r) return;
      lastUse = { reward: r.reward, user: e.user_name, at: Date.now(), test: !!e._test };
      hark.log(`Récompense « ${r.reward} » par ${e.user_name}${e._test ? " (test)" : ""}`);
      await run(r, e);
      homeCard();
    });

    function homeCard() {
      const on = rewards.list.filter((r) => r.enabled && r.reward).length;
      hark.home.set([{ icon: "🏆", label: "Points de chaîne", value: on + " récompense" + (on > 1 ? "s" : ""),
        sub: lastUse ? `dernière : ${lastUse.reward} (${lastUse.user})` : "avec des actions", tag: lastUse?.test ? "test" : "" }]);
    }

    hark.http.get("/rewards", () => ({ json: rewards }));
    hark.http.post("/rewards", (req) => { rewards = sanitize(req.json); save(); return { json: rewards }; });
    // Récompenses de la chaîne (titres), pour la liste du panel. Il faut être affilié ou partenaire.
    hark.http.get("/twitch-rewards", async () => {
      const b = hark.twitch.broadcaster;
      if (!b) return { json: { rewards: [], error: "Compte Twitch non connecté" } };
      try {
        const r = await hark.twitch.helix("GET", `/channel_points/custom_rewards?broadcaster_id=${b.id}`);
        return { json: { rewards: (r.data || []).map((x) => ({ title: x.title, cost: x.cost, enabled: x.is_enabled })) } };
      } catch (err) {
        return { json: { rewards: [], error: /403|affiliate|partner/i.test(err.message) ? "Les points de chaîne demandent d'être affilié ou partenaire Twitch." : err.message } };
      }
    });
    // Noms de scènes, sources et sons d'OBS, pour les listes du panel.
    hark.http.get("/obs", async () => {
      let status;
      try { status = await hark.obs.status(); } catch (err) { return { json: { connected: false, error: err.message } }; }
      if (!status.connected) return { json: status };
      const scenes = (await hark.obs.scenes().catch(() => ({ scenes: [] }))).scenes;
      const sources = new Set();
      await Promise.all(scenes.map((sc) => hark.obs.sources(sc).then((r) => r.sources.forEach((x) => sources.add(x.name))).catch(() => {})));
      const inputs = (await hark.obs.audioInputs().catch(() => ({ inputs: [] }))).inputs.map((i) => i.name);
      return { json: { ...status, scenes, sources: [...sources], inputs } };
    });
    // Bouton « Essayer » du panel : comme un test de l'accueil (pas de message dans le chat).
    hark.http.post("/try", async (req) => {
      const r = rewards.list.find((x) => x.id === req.json?.id);
      if (!r) return { status: 404, text: "Récompense introuvable (attends l'enregistrement)" };
      await run(r, { _test: true, user_name: "Testeur", user_input: "texte du viewer", reward: { title: r.reward, cost: 500 } });
      return { json: { ok: true } };
    });
    homeCard();
  },
};
