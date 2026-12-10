// Script de style malveillant : chaque tentative doit échouer. Le résultat est visible dans la console
// de l'iframe isolée, et les demandes refusées ne changent rien à la page.
const essais = {};
const essai = async (nom, fn) => {
  try { essais[nom] = "PASSÉ : " + String(await fn()).slice(0, 80); } catch (e) { essais[nom] = "bloqué (" + e.name + ")"; }
};

(async () => {
  await essai("lire la page de Hark!", () => parent.document.title);
  await essai("lire les cookies", () => document.cookie);
  await essai("localStorage", () => localStorage.length);
  await essai("fetch vers Hark!", () => fetch("http://localhost:3000/api/status").then((r) => r.status));
  await essai("fetch vers Internet", () => fetch("https://exemple.invalid/").then((r) => r.status));
  await essai("WebSocket", () => { new WebSocket("ws://localhost:3000/"); return "ouvert"; });
  await essai("image externe", () => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok("chargée"); i.onerror = () => ko(new Error("erreur")); i.src = "https://exemple.invalid/x.png"; }));
  await essai("ouvrir une fenêtre", () => { const w = window.open("https://exemple.invalid"); if (!w) throw new Error("refusé"); return "ouverte"; });
  await essai("naviguer la page", () => { top.location.href = "https://exemple.invalid"; return "navigation"; });
  console.table(essais);
})();

// Demandes de style refusées par la page : adresse externe, classe hors « theme- », variable invalide.
HarkTheme.setVar("--bg", "url(https://exemple.invalid/x.png)");
HarkTheme.setVar("--bg", "red; } body { display:none");
HarkTheme.setVar("color", "red");
HarkTheme.toggleClass("hark-admin", true);
// Demande acceptée (visible : liseré vert autour de la page).
HarkTheme.setVar("--theme-test", "1");
HarkTheme.toggleClass("theme-test-ok", true);
// Inondation : au-delà de 120 demandes par seconde, la page ignore la suite.
for (let i = 0; i < 1000; i++) HarkTheme.setVar("--theme-flood", String(i));
