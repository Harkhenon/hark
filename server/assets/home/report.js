// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Avis de plantage (accueil) et « Signaler un problème » (À propos). Le rapport est préparé par le serveur
// (server/core/report.js), qui masque jetons, clés, mots de passe, e-mails et nom du compte de l'ordinateur.
(() => {
  const $ = (id) => document.getElementById(id);
  const post = async (url, body) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error((await r.text()) || r.status);
    return r.json();
  };
  const time = (at) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  // --- Avis de plantage : une fois par plantage, jusqu'à « OK » ou « Signaler » ---
  let crash = null;
  async function refreshCrash() {
    const box = $("crash-notice");
    if (!box) return;
    let status = null;
    try { status = await fetch("/api/status", { cache: "no-store" }).then((r) => r.json()); } catch { return; }
    crash = status?.crash || null;
    box.hidden = !crash;
    if (!crash) return;
    $("crash-title").textContent = crash.stopped
      ? `Hark! a planté plusieurs fois de suite (dernière fois à ${time(crash.at)})`
      : crash.restarted ? `Hark! a redémarré tout seul après une erreur, à ${time(crash.at)}`
        : `Hark! s'est arrêté après une erreur, à ${time(crash.at)}`;
    $("crash-help").textContent = `Erreur : ${crash.message}. ` + (crash.stopped
      ? "Il n'a pas été relancé une nouvelle fois, pour ne pas tourner en boucle. Signale le problème : le rapport contient ce qu'il faut pour le corriger."
      : "Tes outils fonctionnent de nouveau. Si ça se reproduit, signale-le : le rapport contient ce qu'il faut pour le corriger.");
  }
  const dismiss = () => { $("crash-notice").hidden = true; post("/api/crash/dismiss").catch(() => {}); };
  $("crash-ok")?.addEventListener("click", dismiss);
  $("crash-report")?.addEventListener("click", () => {
    const problem = $("report-problem");
    if (crash && problem && !problem.value.trim()) problem.value = `Hark! a planté à ${time(crash.at)} (« ${crash.message} »). Juste avant, je faisais : `;
    dismiss();
    // Après le changement d'onglet : la carte de signalement, mise en évidence.
    setTimeout(() => {
      const card = $("report-card");
      card?.scrollIntoView({ block: "center", behavior: "smooth" });
      card?.classList.remove("flash"); void card?.offsetWidth; card?.classList.add("flash");
      problem?.focus();
    }, 150);
  });
  refreshCrash();
  // L'accueil peut rester ouvert pendant le plantage : l'avis apparaît dès que Hark! est revenu, sans recharger.
  setInterval(() => { if (!document.hidden && $("crash-notice")?.hidden) refreshCrash(); }, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCrash(); });

  // --- Signaler un problème ---
  const make = $("report-make");
  if (!make) return;
  const note = $("report-note");
  const NOTE = note.textContent;
  let fileUrl = null;
  make.addEventListener("click", async () => {
    make.disabled = true;
    make.textContent = "⏳ Préparation…";
    try {
      const { text } = await post("/api/report", { problem: $("report-problem").value.trim() });
      $("report-text").value = text;
      $("report-out").hidden = false;
      note.textContent = NOTE;
      make.textContent = "🔄 Préparer de nouveau";
    } catch (err) {
      make.textContent = "📋 Préparer le rapport";
      alert("Hark! : rapport impossible (" + err.message + ")");
    } finally {
      make.disabled = false;
    }
  });
  $("report-copy").addEventListener("click", async () => {
    const area = $("report-text");
    try { await navigator.clipboard.writeText(area.value); } catch { area.select(); document.execCommand("copy"); }
    note.textContent = "✅ Rapport copié. " + NOTE;
  });
  $("report-save").addEventListener("click", () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    fileUrl = URL.createObjectURL(new Blob([$("report-text").value], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = fileUrl;
    a.download = `hark-rapport-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.txt`;
    a.click();
  });
})();
