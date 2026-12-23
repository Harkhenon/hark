// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Annonce Discord » : un message dans un salon Discord quand le live commence.
//
// - Une annonce par live : le live est retenu AVANT l'envoi. Une coupure au mauvais moment peut faire manquer une annonce
//   (bouton « Annoncer maintenant »), jamais en envoyer deux.
// - Les événements de test n'envoient rien. L'essai du panneau est un vrai message, sans mention, envoyé au clic.
// - L'adresse du webhook est un secret (elle suffit pour écrire dans le salon) : « webhook.secret.json », hors des
//   sauvegardes, jamais renvoyée aux pages, ni écrite dans le journal. Aucun message d'erreur de fetch n'est repris : il
//   peut contenir l'adresse.

const SECRET_FILE = "webhook.secret.json"; // { id, token, name }
const STATE_FILE = "annonces.json";        // { sent: [{ id, startedAt, at, state, error }], endedAt }
const URL_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d{1,2}\/)?webhooks\/(\d{15,22})\/([\w-]{40,120})\/?(?:\?.*)?$/;
const T = { timeout: 10000, retryMax: 10000 };
const KEPT = 50;

const cut = (s, max) => { const c = [...String(s ?? "")]; return c.length > max ? c.slice(0, max - 1).join("") + "…" : c.join(""); };

module.exports = {
  T,
  start(hark) {
    const S = () => hark.settings.get() || {};
    let secret = hark.storage.read(SECRET_FILE, {}) || {};
    const saved = hark.storage.read(STATE_FILE, {}) || {};
    let sent = Array.isArray(saved.sent) ? saved.sent.filter((a) => a && typeof a === "object") : [];
    let endedAt = typeof saved.endedAt === "string" ? saved.endedAt : "";
    let busy = false;
    const configured = () => !!(secret.id && secret.token);
    const save = () => hark.storage.write(STATE_FILE, { sent, endedAt });

    // --- Discord ----------------------------------------------------------------------------------------------
    // Réponse { ok } ou { error } lisible, sans jamais l'adresse.
    async function discord(target, body) {
      const address = `https://discord.com/api/v10/webhooks/${target.id}/${target.token}`;
      const ask = () => fetch(address + (body ? "?wait=true" : ""), {
        redirect: "error", signal: AbortSignal.timeout(T.timeout),
        ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      let r;
      try {
        r = await ask();
        if (r.status === 429) { // refusé pour cause d'affluence, donc pas envoyé : un seul nouvel essai, si l'attente est courte
          const wait = Number((await r.json().catch(() => null))?.retry_after) * 1000;
          if (wait >= 0 && wait <= T.retryMax) { await new Promise((ok) => setTimeout(ok, wait + 100)); r = await ask(); }
        }
      } catch { return { error: body ? "Discord ne répond pas. Regarde dans le salon si le message est arrivé avant de recommencer." : "Discord ne répond pas. Réessaie dans un instant.", unsure: true }; }
      if (r.ok) return { ok: true, data: body ? null : await r.json().catch(() => null) };
      if (r.status === 401 || r.status === 403 || r.status === 404) return { error: "Discord ne reconnaît plus cette adresse : crée un nouveau webhook et colle son adresse." };
      if (r.status === 429) return { error: "Discord demande d'attendre un peu avant d'écrire à nouveau." };
      if (r.status === 400) return { error: "Discord a refusé le message : vérifie le texte et le rôle à mentionner." };
      return { error: `Discord a un problème (erreur ${r.status}).`, unsure: r.status >= 500 };
    }

    // --- Message ----------------------------------------------------------------------------------------------
    async function channelInfo() {
      const b = hark.twitch.broadcaster;
      if (!b) return { chaine: "", titre: "", jeu: "", lien: "" };
      let c = null;
      try { c = (await hark.twitch.helix("GET", "/channels?broadcaster_id=" + b.id)).data?.[0]; } catch {} // sans titre plutôt que pas d'annonce
      return { chaine: c?.broadcaster_name || b.login, titre: c?.title || "", jeu: c?.game_name || "", lien: "https://www.twitch.tv/" + b.login };
    }
    function compose(info, { test = false } = {}) {
      const s = S();
      const role = /^\d{15,22}$/.test(String(s.role).trim()) ? String(s.role).trim() : "";
      const mention = test ? "" : s.mention === "everyone" ? "@everyone" : s.mention === "here" ? "@here" : s.mention === "role" && role ? `<@&${role}>` : "";
      let text = hark.template.fill(String(s.text || ""), info).trim();
      if (!s.card && !text.includes(info.lien)) text = (text + "\n" + info.lien).trim(); // sans carte, le lien est dans le texte
      const body = {
        content: cut([test ? "Essai de Hark! :" : "", mention, text].filter(Boolean).join(" "), 2000),
        // Seule la mention choisie prévient du monde : un « @everyone » dans un titre reste du texte.
        allowed_mentions: { parse: mention.startsWith("@") ? ["everyone"] : [], ...(mention.startsWith("<") ? { roles: [role] } : {}) },
      };
      if (s.card) body.embeds = [{ title: cut(info.titre || `${info.chaine} est en live`, 256), url: info.lien, color: 0x9146ff,
        ...(info.jeu ? { description: cut(info.jeu, 200) } : {}), footer: { text: "twitch.tv" } }];
      return body;
    }

    let flying = null; // live dont l'annonce est en train de partir
    async function announce(live) {
      flying = live.id;
      try { return await deliver(live); } finally { flying = null; }
    }
    async function deliver(live) {
      const entry = { id: live.id, startedAt: live.startedAt, at: new Date().toISOString(), state: "sending", error: "" };
      sent = [...sent.filter((a) => a.id !== live.id), entry].slice(-KEPT);
      save(); // avant l'envoi : voir plus haut
      changed();
      const r = await discord(secret, compose(await channelInfo()));
      Object.assign(entry, r.ok ? { state: "ok" } : { state: r.unsure ? "unsure" : "failed", error: r.error });
      save();
      changed();
      hark.log(r.ok ? "Début du live annoncé sur Discord." : "Annonce Discord : " + r.error);
      return r;
    }

    hark.on("twitch:stream.online", async (e) => {
      if (e._test) return hark.log("Début de live (test) : rien n'est envoyé sur Discord.");
      if (!S().enabled || !configured() || !e.id) return;
      const id = String(e.id), started = Date.parse(e.started_at) || Date.now();
      if (sent.some((a) => a.id === id)) return;
      const last = sent.at(-1), pause = Math.max(0, Number(S().pause) || 0) * 60000;
      // Coupure courte (OBS relancé…) : Twitch compte un nouveau live, pas ta communauté.
      if (last && ["ok", "unsure"].includes(last.state) && endedAt && Date.parse(endedAt) >= Date.parse(last.startedAt) && started - Date.parse(endedAt) < pause) {
        sent = [...sent, { ...last, id }].slice(-KEPT);
        save();
        return hark.log("Reprise du live après une coupure : pas de nouvelle annonce sur Discord.");
      }
      await announce({ id, startedAt: new Date(started).toISOString() });
    });
    hark.on("twitch:stream.offline", (e) => {
      if (e._test) return;
      endedAt = new Date().toISOString();
      save();
    });

    // --- État, panneau et accueil -------------------------------------------------------------------------------
    const state = () => {
      const last = sent.at(-1);
      return { configured: configured(), name: secret.name || "", enabled: !!S().enabled, last: last ? { at: last.at, state: last.state, error: last.error } : null };
    };
    const hour = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    function changed() {
      const s = state();
      const value = !s.configured ? "À relier" : !s.enabled ? "En pause" : "Prête";
      const sub = !s.last ? "" : { ok: "Envoyée le ", sending: "Envoi non confirmé, le ", unsure: "Envoi incertain, le ", failed: "Échec le " }[s.last.state] + hour(s.last.at);
      hark.home?.set([{ icon: "📣", label: "Annonce Discord", value, sub }]);
      hark.broadcast("etat", s);
    }
    hark.on("settings", changed);

    const refuse = (text, status = 400) => ({ status, text });
    // Une action à la fois : un double clic n'envoie pas deux messages.
    const alone = (fn) => async (req) => {
      if (busy) return refuse("Un envoi est déjà en cours.", 409);
      busy = true;
      try { return await fn(req); } finally { busy = false; }
    };
    hark.http.get("/etat", () => ({ json: state() }));
    hark.http.get("/apercu", async () => {
      const b = compose(await channelInfo());
      return { json: { content: b.content, embed: b.embeds?.[0] || null } };
    });
    hark.http.post("/webhook", alone(async ({ json }) => {
      if (json?.clear === true) {
        secret = {};
        hark.storage.write(SECRET_FILE, secret);
        hark.log("Adresse Discord effacée.");
        changed();
        return { json: state() };
      }
      const m = URL_RE.exec(String(json?.url ?? "").trim());
      if (!m) return refuse("Ce n'est pas l'adresse d'un webhook Discord (https://discord.com/api/webhooks/…).");
      const next = { id: m[1], token: m[2] };
      const r = await discord(next);
      if (!r.ok) return refuse(r.error);
      secret = { ...next, name: cut(r.data?.name || "", 80) };
      hark.storage.write(SECRET_FILE, secret);
      hark.log("Salon Discord relié.");
      changed();
      return { json: state() };
    }));
    hark.http.post("/essai", alone(async () => {
      if (!configured()) return refuse("Colle d'abord l'adresse du webhook.");
      const r = await discord(secret, compose(await channelInfo(), { test: true }));
      return r.ok ? { json: state() } : refuse(r.error, 502);
    }));
    // Répétition générale de l'accueil : le salon répond-il, et que dirait l'annonce ? Simple lecture, aucun message.
    hark.http.post("/verifier", async () => {
      if (!configured()) return { json: { ok: false, text: "Aucun salon relié : rien ne sera annoncé." } };
      if (!S().enabled) return { json: { ok: false, text: "Annonces en pause : rien ne sera annoncé." } };
      const r = await discord(secret);
      if (!r.ok) return { json: { ok: false, text: r.error } };
      return { json: { ok: true, text: "Salon joignable, rien n'a été envoyé. Message prévu : " + compose(await channelInfo()).content } };
    });
    // Annonce manquée (Hark! lancé après le début du live, panne…) : à la demande, seulement si la chaîne est en live.
    hark.http.post("/annoncer", alone(async ({ json }) => {
      if (!configured()) return refuse("Colle d'abord l'adresse du webhook.");
      const b = hark.twitch.broadcaster;
      let live = null;
      try { live = b && (await hark.twitch.helix("GET", "/streams?user_id=" + b.id)).data?.[0]; } catch { return refuse("Twitch ne répond pas. Réessaie dans un instant.", 502); }
      if (!live) return refuse("Tu n'es pas en live. Twitch met parfois une minute ou deux à l'indiquer.", 409);
      // Déjà partie, ou en train de partir : pas de doublon. Issue inconnue : seulement si on le confirme.
      const id = String(live.id), known = sent.find((a) => a.id === id);
      if (flying) return refuse("Un envoi est déjà en cours.", 409);
      if (known?.state === "ok") return refuse("Ce live est déjà annoncé sur Discord.", 409);
      if (known && known.state !== "failed" && json?.confirm !== true) return refuse("L'annonce est peut-être déjà arrivée : regarde dans ton salon avant de recommencer.", 409);
      const r = await announce({ id, startedAt: live.started_at });
      return r.ok ? { json: state() } : refuse(r.error, 502);
    }));
    changed();
  },
};
