// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Accueil : page « Sauvegarde » (télécharger / restaurer les réglages) et mises à jour (page « À propos »).
(() => {
  // Nouveautés d'une version (partie du CHANGELOG.md, en Markdown simple) : titres « ## », puces « - », **gras** et
  // `code`. Construit en éléments DOM, jamais en HTML : le texte vient de GitHub. Après « --- » : rappel de téléchargement, ignoré.
  function renderNotes(md) {
    const inline = (text) => {
      const out = [];
      for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
        if (!part) continue;
        if (part.startsWith("**") && part.endsWith("**")) { const b = document.createElement("b"); b.textContent = part.slice(2, -2); out.push(b); }
        else if (part.startsWith("`") && part.endsWith("`")) { const c = document.createElement("code"); c.textContent = part.slice(1, -1); out.push(c); }
        else out.push(document.createTextNode(part));
      }
      return out;
    };
    const blocks = [];
    let list = null;
    let last = null; // paragraphe ou puce en cours : les lignes coupées s'y ajoutent
    for (const raw of String(md).split(/\r?\n/)) {
      const line = raw.trim();
      if (line === "---") break;
      if (!line) { last = null; list = null; continue; }
      if (/^#{1,6}\s/.test(line)) {
        const h = document.createElement("h4");
        h.append(...inline(line.replace(/^#+\s*/, "")));
        blocks.push(h); last = null; list = null;
      } else if (/^[-*]\s/.test(line)) {
        if (!list) { list = document.createElement("ul"); blocks.push(list); }
        last = document.createElement("li");
        last.append(...inline(line.replace(/^[-*]\s+/, "")));
        list.append(last);
      } else if (last) {
        last.append(" ", ...inline(line));
      } else {
        last = document.createElement("p");
        last.append(...inline(line));
        blocks.push(last); list = null;
      }
    }
    return blocks;
  }

  const pane = document.getElementById("backup-pane");
  if (!pane) return;
  const { $ } = HarkDom;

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

  // --- Sauvegardes automatiques ---
  const size = (n) => n >= 1048576 ? (n / 1048576).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " Mo" : Math.max(1, Math.round(n / 1024)) + " Ko";
  const dayLabel = (date) => new Date(date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  function renderAuto(a) {
    $("auto-backup-on").checked = a.enabled;
    $("auto-backup-list").replaceChildren(...a.list.map((b) => {
      const btn = HarkDom.el("button", { type: "button", class: "btn small", text: "Restaurer", "aria-label": "Restaurer la sauvegarde du " + dayLabel(b.date) });
      btn.addEventListener("click", () => {
        if (!confirm(`Restaurer la sauvegarde du ${dayLabel(b.date)} ? Tes réglages actuels seront remplacés (une copie est gardée avant).`)) return;
        restore("/api/backup/auto-restore", JSON.stringify({ name: b.name }));
      });
      return HarkDom.el("li", {}, [HarkDom.el("span", {}, [dayLabel(b.date) + " ", HarkDom.el("small", { text: size(b.size) })]), btn]);
    }));
    $("auto-backup-note").textContent = a.error ? "Dernière sauvegarde impossible : " + a.error
      : !a.enabled ? "Désactivées. Les copies déjà faites restent là."
        : a.list.length ? "Rien n'est ajouté les jours où aucun réglage n'a changé." : "La première se fait dans la minute qui suit le démarrage de Hark!.";
  }
  const loadAuto = () => HarkDom.get("/api/auto-backup").then(renderAuto).catch(() => {});
  $("auto-backup-on").addEventListener("change", (e) => {
    HarkDom.post("/api/backup/auto", { enabled: e.target.checked }).then(renderAuto).catch((err) => { loadAuto(); $("auto-backup-note").textContent = "Erreur : " + err.message; });
  });
  window.addEventListener("hark-tab", () => { if (!pane.hidden) loadAuto(); });
  loadAuto();

  // --- Restauration ---
  async function restore(url, body) {
    $("restore-note").textContent = "Restauration…";
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      if (!res.ok) throw new Error(await res.text());
      const r = await res.json();
      $("restore-note").textContent = `✓ ${r.restored} fichiers restaurés. Redémarre Hark! (ferme puis rouvre OBS) pour tout recharger. `
        + `Copie de tes anciens réglages : ${r.before}.` + (r.warning ? " ⚠️ " + r.warning : "");
    } catch (err) {
      $("restore-note").textContent = "Restauration impossible : " + err.message;
    }
  }
  $("backup-restore").addEventListener("click", () => $("backup-file").click());
  $("backup-file").addEventListener("change", async () => {
    const file = $("backup-file").files[0];
    $("backup-file").value = "";
    if (!file) return;
    if (!confirm(`Restaurer « ${file.name} » ? Tes réglages actuels seront remplacés (une copie est gardée avant).`)) return;
    restore("/api/backup/restore", file);
  });

  // --- Mises à jour ---
  let polling = null;
  let restarting = false;
  // Un refus est aussi une réponse ici : { error, message }, affiché par l'appelant.
  const post = async (url, body) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => null);
    if (!data) throw new Error("Réponse inattendue du serveur.");
    return data;
  };

  function renderUpdate(u) {
    const up = u.updater || {};
    $("update-enabled").checked = u.enabled;
    $("update-enabled").disabled = !u.configured;
    $("update-status").textContent = !u.configured
      ? `Version installée : ${u.current}. Pas d'adresse de publication configurée.`
      : !u.enabled ? `Version installée : ${u.current}. Vérification désactivée.`
        : u.error ? `Version installée : ${u.current}. ${u.error}.`
          : u.available ? `Version installée : ${u.current} · nouvelle version : ${u.latest.version}.`
            : `Version installée : ${u.current} · à jour` + (u.checkedAt ? ` (vérifié le ${new Date(u.checkedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}).` : ".");

    // Retour arrière fait (à la demande, ou parce que la nouvelle version ne démarrait pas).
    const n = up.notice;
    $("update-notice").hidden = !n;
    if (n) {
      $("update-notice").className = "obs-state tone-warn";
      $("update-notice-title").textContent = `Hark! est revenu à la version ${n.to}`;
      $("update-notice-help").textContent = (n.reason ? `Version ${n.from} retirée : ${n.reason}.` : `Version ${n.from} retirée.`)
        + (n.errors ? ` ${n.errors} fichiers n'ont pas pu être remis : si quelque chose ne marche plus, réinstalle Hark! à la main.` : "");
    }

    const working = ["download", "verify", "install", "restart"].includes(up.phase);
    renderHero(u, up, working);
    const shown = u.available || working || up.phase === "manual" || up.phase === "error";
    $("update-state").hidden = !shown;
    const dot = $("update-alert");
    if (dot) dot.hidden = !u.available;
    $("update-revert-row").hidden = !up.canRollback || working;
    if (!shown) return;

    const version = (u.latest && u.latest.version) || up.version || "";
    $("update-state").className = "obs-state " + (up.phase === "error" ? "tone-ko" : "tone-ok");
    $("update-title").textContent = up.kind === "revert" && (working || up.phase === "manual") ? `Retour à Hark! ${up.version}`
      : working ? `Mise à jour vers Hark! ${up.version || version}`
      : up.phase === "manual" ? `Hark! ${up.version || version} est installé` : `Hark! ${version} est disponible`;
    $("update-help").textContent = working || up.phase === "manual" ? up.message
      : up.phase === "error" ? "Mise à jour impossible : " + up.error
        : up.canInstall ? "Hark! télécharge la nouvelle version, vérifie qu'elle vient bien de Harkhenon, l'installe en gardant tes réglages, puis redémarre."
          : (up.reason || "") + " Suis les étapes « à la main » ci-dessous.";
    $("update-progress").hidden = !working;
    $("update-bar").style.width = Math.round((up.progress || 0) * 100) + "%";
    $("update-install").hidden = !(up.canInstall && !working && up.phase !== "manual");
    $("update-install").textContent = up.phase === "error" ? "Réessayer" : "Mettre à jour";
    $("update-install").dataset.icon = up.phase === "error" ? "refresh-cw" : "download";
    $("update-link").hidden = !(u.latest && u.latest.url) || working;
    if (u.latest && u.latest.url) $("update-link").href = u.latest.url;
    const notes = u.latest && u.latest.notes && !working ? u.latest.notes : "";
    $("update-notes").hidden = !notes;
    if ($("update-notes-text").dataset.src !== notes) {
      $("update-notes-text").dataset.src = notes;
      $("update-notes-text").replaceChildren(...renderNotes(notes));
    }

    if (up.phase === "restart") waitForRestart(up.version);
  }

  // Barre du haut : bulle de version (lien vers « À propos »), qui annonce une nouvelle version sans bouton : la mise à
  // jour se lance depuis « À propos », où l'on voit les nouveautés.
  function renderHero(u, up, working) {
    const chip = $("hero-version");
    if (!chip) return; // thème sans le bloc {{actions}}
    const label = (text) => { chip.replaceChildren(document.createElement("i"), document.createTextNode(text)); };
    chip.className = "chip";
    if (working) {
      label((up.kind === "revert" ? "Retour à " : "Mise à jour vers ") + "Hark! " + (up.version || "") + " · "
        + (up.phase === "download" && up.progress ? Math.round(up.progress * 100) + " %" : up.message || "…"));
    } else if (up.phase === "manual") {
      label(up.message);
    } else if (up.phase === "error") {
      chip.className = "chip ko";
      label("Mise à jour impossible");
    } else if (u.available) {
      chip.className = "chip new";
      label(`Hark! v${u.current} · ${u.latest.version} disponible`);
    } else {
      // « à jour » seulement après une vérification réussie.
      const upToDate = u.enabled && u.configured && !u.error && u.checkedAt;
      if (upToDate) chip.className = "chip ok";
      chip.title = upToDate ? "Hark! est à jour. À propos et nouveautés" : "À propos de Hark! et mises à jour";
      label(`Hark! v${u.current}`);
    }
  }

  const refresh = () => HarkDom.get("/api/update").then(renderUpdate);
  const startPolling = () => { stopPolling(); polling = setInterval(() => refresh().catch(() => {}), 700); };
  const stopPolling = () => { clearInterval(polling); polling = null; };

  // Le serveur s'arrête puis redémarre : on attend qu'il réponde à nouveau, puis on recharge l'accueil.
  function waitForRestart(version) {
    if (restarting) return;
    restarting = true;
    stopPolling();
    const started = Date.now();
    let wentDown = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/update", { cache: "no-store" });
        const u = await r.json();
        if (wentDown || (version && u.current === version)) return location.reload();
      } catch { wentDown = true; }
      if (Date.now() - started > 90000) {
        $("update-help").textContent = "Hark! ne répond pas encore. Si rien ne bouge, redémarre OBS (ou relance Hark!).";
        restarting = false;
        return;
      }
      setTimeout(tick, 1500);
    };
    setTimeout(tick, 1500);
  }

  // Retour visuel immédiat : vérifier et décompresser l'archive occupe le serveur quelques secondes.
  function showBusy(title) {
    $("update-state").hidden = false;
    $("update-title").textContent = title;
    $("update-help").textContent = "Préparation…";
    $("update-progress").hidden = false;
    $("update-bar").style.width = "0%";
    $("update-install").hidden = true;
    $("update-notes").hidden = true;
  }

  async function install(confirmLive) {
    $("update-install").disabled = true;
    showBusy("Mise à jour de Hark!");
    startPolling();
    try {
      const r = await post("/api/update/install", { confirmLive });
      if (r.live && !confirmLive) {
        stopPolling();
        renderUpdate(r);
        if (confirm(r.failed + " Mettre à jour quand même ?")) return install(true);
        return;
      }
      renderUpdate(r);
    } catch (err) {
      $("update-help").textContent = "Mise à jour impossible : " + err.message;
    } finally {
      $("update-install").disabled = false;
      if (!restarting) { stopPolling(); refresh().catch(() => {}); }
    }
  }

  const askInstall = () => {
    if (!confirm("Mettre Hark! à jour maintenant ?\n\nTes réglages, tes connexions et tes plugins sont gardés, ainsi qu'une copie de la version actuelle. "
      + "Hark! redémarre ensuite : les overlays sont coupés quelques secondes.")) return;
    install(false);
  };
  $("update-install").addEventListener("click", askInstall);
  $("update-revert").addEventListener("click", async () => {
    if (!confirm("Revenir à la version précédente de Hark! ? Tes réglages sont gardés. Hark! redémarre ensuite.")) return;
    $("update-revert").disabled = true;
    showBusy("Retour à la version précédente");
    try {
      const r = await post("/api/update/revert");
      $("update-revert-note").textContent = r.failed ? "Impossible : " + r.failed : r.updater.message;
      renderUpdate(r);
    } catch (err) {
      $("update-revert-note").textContent = "Impossible : " + err.message;
    } finally { $("update-revert").disabled = false; }
  });
  $("update-notice-ok").addEventListener("click", () => post("/api/update/dismiss").then(renderUpdate).catch(() => {}));
  $("update-enabled").addEventListener("change", (e) => {
    HarkDom.post("/api/update/enabled", { enabled: e.target.checked }).then(renderUpdate).catch(() => {});
  });
  refresh().catch(() => {});
  // Une version publiée pendant que Hark! tourne : le serveur la trouve (toutes les heures, ou quand l'accueil revient
  // au premier plan) et l'annonce en direct, sans recharger ni redémarrer.
  try { (window.HarkShell ? HarkShell.events() : new EventSource("/api/events")).addEventListener("update", (e) => { try { renderUpdate(JSON.parse(e.data)); } catch {} }); } catch {}
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !restarting) refresh().catch(() => {}); });
})();
