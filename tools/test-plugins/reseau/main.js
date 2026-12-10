// Plugin qui déclare « network: ["example.com"] » : seul https://example.com doit passer (sous Deno).
module.exports = async (hark) => {
  const results = {};
  const t = async (n, f, attendu) => {
    let r; try { r = "passe (" + (await f()) + ")"; } catch (e) { r = "bloqué"; }
    results[n] = (r.startsWith(attendu) ? "OK : " : "PROBLÈME : ") + r;
  };
  await t("https://example.com (déclaré)", () => fetch("https://example.com/").then((x) => x.status), "passe");
  await t("http://example.com (port 80)", () => fetch("http://example.com/").then((x) => x.status), "bloqué");
  await t("https://www.example.com (autre nom)", () => fetch("https://www.example.com/").then((x) => x.status), "bloqué");
  await t("serveur local de Hark", () => fetch("http://127.0.0.1:3100/api/status").then((x) => x.status), "bloqué");
  await t("example.com:3100", () => fetch("https://example.com:3100/").then((x) => x.status), "bloqué");
  hark.http.get("/rapport", () => ({ json: results }));
  hark.log("rapport prêt");
};
