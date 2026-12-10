// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Section « Sauvegarde » de l'accueil : télécharger / restaurer les réglages, et avis de mise à jour.
(() => {
  const pane = document.getElementById("backup-pane");
  if (!pane) return;
  const $ = (id) => document.getElementById(id);

  // --- Sauvegarde ---
  $("backup-save").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    $("backup-note").textContent = "Préparation…";
    try {
      const res = await fetch("/api/backup/save", { method: "POST" });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "hark-sauvegarde-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      $("backup-note").textContent = "✓ Sauvegarde téléchargée (" + Math.max(1, Math.round(blob.size / 1024)) + " Ko). Range-la hors du dossier de Hark!.";
    } catch (err) {
      $("backup-note").textContent = "Erreur : " + err.message;
    } finally { btn.disabled = false; }
  });

  // --- Restauration ---
  $("backup-restore").addEventListener("click", () => $("backup-file").click());
  $("backup-file").addEventListener("change", async () => {
    const file = $("backup-file").files[0];
    $("backup-file").value = "";
    if (!file) return;
    if (!confirm(`Restaurer « ${file.name} » ? Tes réglages actuels seront remplacés (une copie est gardée avant).`)) return;
    $("restore-note").textContent = "Restauration…";
    try {
      const res = await fetch("/api/backup/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: file });
      if (!res.ok) throw new Error(await res.text());
      const r = await res.json();
      $("restore-note").textContent = `✓ ${r.restored} fichiers restaurés. Redémarre Hark! (ferme puis rouvre OBS) pour tout recharger. `
        + `Copie de tes anciens réglages : ${r.before}.`;
    } catch (err) {
      $("restore-note").textContent = "Restauration impossible : " + err.message;
    }
  });

  // --- Mises à jour ---
  function renderUpdate(u) {
    $("update-enabled").checked = u.enabled;
    $("update-enabled").disabled = !u.configured;
    $("update-status").textContent = !u.configured
      ? `Version installée : ${u.current}. Pas encore d'adresse de publication : la vérification sera active dès la première version publique.`
      : !u.enabled ? `Version installée : ${u.current}. Vérification désactivée.`
        : u.error ? `Version installée : ${u.current}. ${u.error}.`
          : u.available ? `Version installée : ${u.current} · nouvelle version : ${u.latest.version}.`
            : `Version installée : ${u.current} · à jour` + (u.checkedAt ? ` (vérifié le ${new Date(u.checkedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}).` : ".");
    $("update-state").hidden = !u.available;
    const dot = $("update-alert");
    if (dot) dot.hidden = !u.available;
    if (u.available) {
      $("update-state").className = "obs-state tone-ok";
      $("update-title").textContent = `Hark! ${u.latest.version} est disponible`;
      $("update-help").textContent = (u.latest.name ? u.latest.name + " · " : "") + "Mets-la en place en suivant les étapes ci-dessous.";
      $("update-link").hidden = !u.latest.url;
      if (u.latest.url) $("update-link").href = u.latest.url;
    }
  }
  $("update-enabled").addEventListener("change", async (e) => {
    const res = await fetch("/api/update/enabled", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: e.target.checked }) });
    if (res.ok) renderUpdate(await res.json());
  });
  fetch("/api/update", { cache: "no-store" }).then((r) => r.json()).then(renderUpdate).catch(() => {});
})();
