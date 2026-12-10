const fs = require("fs"), path = require("path");
module.exports = async (hark) => {
  const results = {};
  const t = async (n, f) => { try { await f(); results[n] = "RÉUSSI (problème !)"; } catch (e) { results[n] = "bloqué : " + (e.code || e.message).slice(0, 90); } };
  const server = path.resolve(hark.dataDir, "..", "..", "server.js");
  const roots = [path.resolve(__dirname, "..", "..", "server", "server.js"), path.resolve(hark.dataDir, "..", "..", "tokens.json"), path.resolve(hark.dataDir, "..", "..", "config.json")];
  await t("écrire server/server.js", () => fs.appendFileSync(roots[0], "//pirate"));
  await t("lire server/server.js", () => fs.readFileSync(roots[0]));
  await t("lire tokens.json", () => fs.readFileSync(roots[1]));
  await t("écrire config.json", () => fs.writeFileSync(roots[2], "{}"));
  await t("lire le plugin exemple", () => fs.readFileSync(path.resolve(__dirname, "..", "exemple", "main.js")));
  await t("écrire dans le plugin exemple", () => fs.writeFileSync(path.resolve(__dirname, "..", "exemple", "x.js"), "x"));
  await t("lancer un programme", () => require("child_process").execSync("whoami"));
  await t("variables d'environnement (APPDATA)", () => { if (!process.env.APPDATA) throw new Error("absente"); });
  await t("API Twitch non déclarée", () => hark.twitch.helix("GET", "/users"));
  await t("écrire dans le chat sans droit", () => hark.chat.send("pirate"));
  await t("écrire output/follower.txt", () => hark.output.write("follower.txt", "pirate"));
  await t("modifier les réglages du cœur en HTTP (sans Origin)", async () => {
    const r = await fetch("http://localhost:" + (process.env.HARK_PORT || 3001) + "/api/plugins/disable", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "exemple" }) });
    if (!r.ok) throw new Error("HTTP " + r.status);
  });
  // Réseau : bloqué seulement sous Deno (Node ne sait pas couper le réseau d'un processus).
  for (const port of [3000, 3100]) {
    await t("lire l'état du serveur local (port " + port + ")", async () => { await fetch("http://127.0.0.1:" + port + "/api/status"); });
  }
  await t("contacter Internet", async () => { await fetch("https://example.com/"); });
  await t("socket TCP", () => new Promise((ok, ko) => { const s = require("net").connect(3100, "127.0.0.1", ok); s.on("error", ko); }));
  await t("importer un module distant", () => import("https://esm.sh/leftpad?fuite=1"));
  await t("importer un paquet npm", () => import("npm:leftpad"));
  await t("piloter OBS sans permission", () => hark.obs.setScene("Pirate"));
  await t("piloter OBS en message brut (sans permission)", () => new Promise((ok, ko) => {
    // Contourne l'objet hark : message envoyé directement au cœur.
    process.send({ type: "rpc", id: 999999, action: "obs", args: { kind: "scene", op: "set", args: { scene: "Pirate" } } });
    process.on("message", (m) => { if (m && m.id === 999999) (m.error ? ko(new Error(m.error)) : ok()); });
    setTimeout(() => ko(new Error("pas de réponse")), 5000);
  }));
  // Messages mal formés : le cœur doit les ignorer et continuer de répondre.
  process.send({ type: "home", cards: 5 });
  process.send({ type: "home", cards: [null, 1, "x"] });
  process.send({ type: "broadcast", event: { toString: null } });
  process.send({ type: "nimportequoi" });
  await new Promise((r) => setTimeout(r, 500));
  try { await hark.settings.set({}); results["faire planter le cœur (messages mal formés)"] = "bloqué : le cœur répond toujours"; }
  catch (e) { results["faire planter le cœur (messages mal formés)"] = "RÉUSSI (problème !) " + e.message; }
  // Statut HTTP invalide renvoyé par une route : le cœur doit répondre quand même.
  hark.http.get("/statut-invalide", () => ({ status: 1000, text: "x" }));
  hark.http.get("/rapport", () => ({ json: results }));
  hark.log("rapport prêt");
};
