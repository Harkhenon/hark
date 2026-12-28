// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Chat » : l'overlay (chat.html) lit le chat Twitch lui-même, en anonyme et en lecture seule.
// Ce code ne fait que trois choses pour lui :
//  - donner la chaîne du compte connecté (quand aucune chaîne n'est réglée dans le panel) ;
//  - récupérer les images des badges et des cheermotes via l'API Twitch (mises en cache 1 h) ;
//  - transmettre les bots et pseudos exclus dans Hark!, masqués si le streamer le demande.

const CACHE_MS = 3600 * 1000;

module.exports = {
  start(hark) {
    let assets = { badges: {}, cheermotes: [], loadedAt: 0, for: null };

    async function loadAssets() {
      const b = hark.twitch.broadcaster;
      if (!b) return { badges: {}, cheermotes: [] };
      if (assets.for === b.id && Date.now() - assets.loadedAt < CACHE_MS) return assets;

      const badges = {};
      const addBadges = (sets) => {
        for (const set of sets) {
          for (const v of set.versions) badges[`${set.set_id}/${v.id}`] = { url: v.image_url_4x || v.image_url_2x, title: v.title };
        }
      };
      // Les badges de la chaîne (abos personnalisés…) remplacent les badges globaux du même nom.
      addBadges((await hark.twitch.helix("GET", "/chat/badges/global")).data);
      addBadges((await hark.twitch.helix("GET", `/chat/badges?broadcaster_id=${b.id}`)).data);
      const cheermotes = (await hark.twitch.helix("GET", `/bits/cheermotes?broadcaster_id=${b.id}`)).data.map((c) => ({
        prefix: c.prefix.toLowerCase(),
        tiers: c.tiers
          .map((t) => ({ min: t.min_bits, color: t.color, url: t.images.dark.animated["4"] || t.images.dark.static["4"] || t.images.dark.animated["2"] || t.images.dark.static["2"] }))
          .sort((x, y) => x.min - y.min),
      }));
      assets = { badges, cheermotes, loadedAt: Date.now(), for: b.id };
      hark.log(`Images du chat chargées : ${Object.keys(badges).length} badges, ${cheermotes.length} cheermotes.`);
      return assets;
    }

    hark.http.get("/assets", async () => {
      try {
        const { badges, cheermotes } = await loadAssets();
        return { json: { badges, cheermotes } };
      } catch (err) {
        hark.log("Images du chat indisponibles :", err.message);
        return { json: { badges: {}, cheermotes: [] } };
      }
    });
    hark.http.get("/channel", () => ({ json: hark.twitch.broadcaster?.login || "" }));
    hark.http.get("/excluded", () => ({ json: hark.excluded?.list() || [] }));
    hark.on("excluded", (names) => hark.broadcast("excluded", names));
    hark.on("connected", (b) => hark.broadcast("channel", b?.login || ""));
  },
};
