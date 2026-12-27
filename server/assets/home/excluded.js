// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Paramètres › Connexions › Bots et pseudos exclus : la liste commune à Hark! et à ses outils (core/excluded.js).
(() => {
  const pane = document.getElementById("excluded-pane");
  if (!pane) return;
  const { $, get, post } = HarkDom;
  const box = $("excluded-names"), note = $("excluded-note");
  let saved = "", common = [];

  const show = (s) => { saved = s.names.join("\n"); common = s.common; box.value = saved; };
  async function load() {
    if (box.value !== saved) return; // modification pas encore enregistrée
    try { show(await get("/api/excluded")); } catch (err) { note.textContent = "Liste illisible : " + err.message; }
  }

  $("excluded-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const s = await post("/api/excluded", { names: box.value });
      show(s);
      note.textContent = s.names.length ? `✓ Enregistré : ${s.names.length} pseudo${s.names.length > 1 ? "s" : ""} exclu${s.names.length > 1 ? "s" : ""}.` : "✓ Enregistré : personne n'est exclu.";
    } catch (err) { note.textContent = "Pas enregistré : " + err.message; }
  });
  box.addEventListener("input", () => { note.textContent = box.value === saved ? "" : "Modifications pas encore enregistrées."; });
  // Remet les bots courants effacés, sans toucher aux autres.
  $("excluded-common").addEventListener("click", () => {
    const have = new Set(box.value.toLowerCase().split(/[\s,;]+/).map((n) => n.replace(/^@/, "")));
    const missing = common.filter((n) => !have.has(n.toLowerCase()));
    if (!missing.length) { note.textContent = "Les bots courants y sont déjà."; return; }
    box.value = [box.value.trim(), ...missing].filter(Boolean).join("\n");
    box.dispatchEvent(new Event("input"));
  });

  load();
  window.addEventListener("hark-tab", () => { if (!pane.hidden) load(); });
})();
