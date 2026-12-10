module.exports = {
  async start(hark) {
    let count = hark.storage.read("count.json", 0);
    hark.log("démarré, réglages :", hark.settings.get());
    hark.on("settings", (s) => hark.log("nouveaux réglages :", s.texte));
    hark.on("twitch:channel.follow", (e) => hark.broadcast("follow", e.user_name));
    hark.http.get("/ping", () => ({ json: { pong: true, count, texte: hark.settings.get().texte, broadcaster: hark.twitch.broadcaster } }));
    hark.http.post("/incr", async (req) => {
      count += Number(req.json?.n || 1);
      hark.storage.write("count.json", count);
      await hark.output.write("exemple.txt", "Compteur : " + count);
      hark.broadcast("count", count);
      return { json: { count } };
    });
  },
  stop() {},
};
