// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Raids » : à chaque raid reçu (à partir d'un nombre de viewers choisi) :
//  - message de bienvenue dans le chat ;
//  - shoutout officiel de Twitch (/shoutout) après un délai, sinon un message « Allez voir … » ;
//  - carte du raideur sur l'overlay (avatar, pseudo, dernier jeu).
// Raid de test (bouton « 🧪 Tester » des réglages) : seulement la carte, rien dans le chat ni sur Twitch.

const fill = (text, v) => String(text || "").replace(/\{(raider|login|viewers|game)\}/g, (m, k) => String(v[k] ?? ""));

module.exports = {
  start(hark) {
    const S = () => hark.settings.get();
    const history = hark.storage.read("history.json", []);
    let soAllowed = true; // passe à false si le compte n'a pas l'autorisation de shoutout

    async function raiderInfo(e) {
      const info = { raider: e.from_broadcaster_user_name, login: e.from_broadcaster_user_login, viewers: e.viewers, game: "un jeu mystère", avatar: "" };
      if (e._test) return { ...info, game: "Jeu de test" };
      try {
        const [u, c] = await Promise.all([
          hark.twitch.helix("GET", "/users?id=" + encodeURIComponent(e.from_broadcaster_user_id)),
          hark.twitch.helix("GET", "/channels?broadcaster_id=" + encodeURIComponent(e.from_broadcaster_user_id)),
        ]);
        info.avatar = u.data?.[0]?.profile_image_url || "";
        info.game = c.data?.[0]?.game_name || info.game;
      } catch (err) {
        hark.log("Infos du raideur indisponibles :", err.message);
      }
      return info;
    }

    async function shoutout(e, info) {
      const s = S();
      const b = hark.twitch.broadcaster;
      if (soAllowed) {
        try {
          await hark.twitch.helix("POST", `/chat/shoutouts?from_broadcaster_id=${b.id}&to_broadcaster_id=${e.from_broadcaster_user_id}&moderator_id=${b.id}`);
          hark.log("Shoutout officiel envoyé à", info.raider);
          return;
        } catch (err) {
          if (/401|scope|missing/i.test(err.message)) {
            soAllowed = false;
            hark.log("Shoutout officiel impossible (reconnecte ton compte Twitch sur l'accueil pour l'autoriser) : message à la place.");
          } else hark.log("Shoutout officiel refusé :", err.message, "→ message à la place.");
        }
      }
      if (s.soText) await hark.chat.send(fill(s.soText, info).slice(0, 500)).catch((err) => hark.log("Message de shoutout impossible :", err.message));
    }

    hark.on("twitch:channel.raid", async (e) => {
      const s = S();
      if ((Number(e.viewers) || 0) < (Number(s.minViewers) || 0)) return;
      const info = await raiderInfo(e);
      if (s.cardEnabled) hark.broadcast("raid", info);
      if (!e._test) {
        history.unshift({ raider: info.raider, login: info.login, viewers: info.viewers, at: new Date().toISOString() });
        history.splice(20);
        hark.storage.write("history.json", history);
      }
      homeCard();
      if (e._test) { hark.log("Raid de test : carte seulement (rien dans le chat ni sur Twitch)."); return; }
      if (s.welcomeEnabled && s.welcomeText) await hark.chat.send(fill(s.welcomeText, info).slice(0, 500)).catch((err) => hark.log("Bienvenue impossible :", err.message));
      if (s.shoutoutEnabled) setTimeout(() => shoutout(e, info), Math.max(0, Number(s.shoutoutDelay) || 0) * 1000);
    });

    function homeCard() {
      const last = history[0];
      hark.home.set([{ icon: "🚀", label: "Dernier raid", value: last ? last.raider : "—",
        sub: last ? `${last.viewers} viewers · ${new Date(last.at).toLocaleDateString("fr-FR")}` : "pas encore de raid" }]);
    }

    hark.http.get("/history", () => ({ json: history }));
    hark.on("settings", () => { soAllowed = true; });
    homeCard();
  },
};
