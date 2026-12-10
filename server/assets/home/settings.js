// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Réglages » de l'accueil : mode clair / sombre et thèmes (installer, activer, désinstaller).
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MODE_LABELS = { light: "clair", dark: "sombre" };
  let data = null;

  async function api(name, body, isFile) {
    const res = await fetch("/api/themes/" + name, {
      method: "POST",
      headers: { "Content-Type": isFile ? "application/octet-stream" : "application/json" },
      body: isFile ? body : JSON.stringify(body || {}),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }
  const fail = (err) => alert("Hark! : " + err.message);
  // Un autre thème change les styles et les gabarits de la page : on la recharge (l'onglet est gardé).
  const reload = () => location.reload();

  // --- Mode clair / sombre ----------------------------------------------------------------

  function renderMode() {
    const modes = data.themes.find((t) => t.active)?.modes || ["dark", "light"];
    for (const b of $("mode-switch").querySelectorAll("button")) {
      const m = b.dataset.mode;
      b.classList.toggle("active", m === data.mode);
      b.setAttribute("aria-checked", m === data.mode);
      b.disabled = m !== "auto" && !modes.includes(m);
      b.title = b.disabled ? "Le thème actif ne propose pas ce mode" : "";
    }
    const current = window.HarkAppearance ? window.HarkAppearance.mode() : "dark";
    const system = matchMedia("(prefers-color-scheme: dark)").matches || matchMedia("(prefers-color-scheme: light)").matches;
    let note = "Affichage actuel : " + MODE_LABELS[current];
    if (data.mode === "auto") note += system ? ", d'après le réglage de ton ordinateur." : ", d'après l'heure (clair de 7 h à 19 h).";
    else note += ".";
    if (modes.length === 1) note += " Le thème actif n'existe qu'en mode " + MODE_LABELS[modes[0]] + ".";
    $("mode-note").textContent = note;
  }

  $("mode-switch").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-mode]");
    if (!b || b.disabled) return;
    try {
      data = await api("mode", { mode: b.dataset.mode });
      if (window.HarkAppearance) window.HarkAppearance.apply({ ...window.HarkAppearance.get(), mode: data.mode });
      renderMode();
    } catch (err) { fail(err); }
  });
  window.addEventListener("hark-appearance", () => data && renderMode());

  // --- Liste des thèmes -------------------------------------------------------------------

  function license(t) {
    if (!t.license && !t.licenseFile) return "";
    const name = esc(t.license || "voir le fichier");
    const href = t.licenseUrl || (t.licenseFile ? "/api/themes/license?id=" + encodeURIComponent(t.id) : "");
    return " · licence " + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + name + "</a>" : name);
  }

  function card(t) {
    if (t.invalid) {
      return '<div class="theme invalid" data-id="' + esc(t.id) + '"><div class="theme-preview">⚠️</div><div class="theme-body">' +
        "<b>" + esc(t.name) + '</b><p class="plugin-msg">' + esc(t.error) + "</p>" +
        '<div class="theme-actions"><button class="btn small danger" data-act="uninstall">🗑 Supprimer</button></div></div></div>';
    }
    const preview = t.preview ? '<img src="' + esc(t.preview) + '" alt="">' : esc(t.icon);
    return '<div class="theme' + (t.active ? " active" : "") + '" data-id="' + esc(t.id) + '">' +
      '<div class="theme-preview">' + preview + "</div>" +
      '<div class="theme-body"><b>' + esc(t.icon) + " " + esc(t.name) + "</b>" +
      '<span class="theme-meta">v' + esc(t.version) + (t.author ? " · par " + esc(t.author) : "") + license(t) + "</span>" +
      (t.description ? "<p>" + esc(t.description) + "</p>" : "") +
      "<details><summary>Contenu du thème</summary><ul class=\"perms\">" +
      t.contents.map((c) => "<li>" + esc(c.icon) + " " + esc(c.text) + "</li>").join("") + "</ul></details>" +
      '<div class="theme-actions">' +
      (t.active ? '<span class="badge-active">✓ Thème actif</span>' : '<button class="btn small primary" data-act="activate">Activer</button>') +
      '<button class="btn small danger" data-act="uninstall">🗑 Désinstaller</button></div></div></div>';
  }

  function render() {
    const defaultCard = '<div class="theme' + (data.active ? "" : " active") + '" data-id="">' +
      '<div class="theme-preview">💜</div><div class="theme-body"><b>Hark! (par défaut)</b>' +
      '<span class="theme-meta">fourni avec Hark! · par Harkhenon</span><p>L\'aspect d\'origine, en clair et en sombre.</p>' +
      '<div class="theme-actions">' + (data.active ? '<button class="btn small primary" data-act="activate">Activer</button>' : '<span class="badge-active">✓ Thème actif</span>') +
      "</div></div></div>";
    $("themes").innerHTML = defaultCard + data.themes.map(card).join("");
    $("themes-bundled").innerHTML = data.bundled.length
      ? '<div class="bundled">Fournis avec Hark!, pas installés : ' + data.bundled.map((b) =>
        '<button class="btn small" data-bundled="' + esc(b.id) + '" title="' + esc(b.description) + '">' + esc(b.icon) + " " + esc(b.name) + "</button>").join("") + "</div>"
      : "";
    renderMode();
  }

  $("themes").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const id = b.closest(".theme").dataset.id;
    const t = data.themes.find((x) => x.id === id);
    if (b.dataset.act === "activate") api("activate", { id: id || null }).then(reload, fail);
    if (b.dataset.act === "uninstall" && confirm("Désinstaller le thème « " + (t ? t.name : id) + " » ? Son dossier sera supprimé.")) {
      api("uninstall", { id }).then(reload, fail);
    }
  });

  // --- Installation (.zip, dossier, thème officiel) ---------------------------------------

  const dialog = $("theme-dialog");
  let pendingToken = null;

  function showInstall(r) {
    const t = r.theme;
    pendingToken = r.token;
    $("th-icon").textContent = t.icon;
    $("th-title").textContent = t.name + " v" + t.version;
    $("th-meta").innerHTML = (t.author ? "Par " + esc(t.author) : "Auteur non indiqué") + license(t);
    $("th-desc").textContent = t.description || "";
    $("th-contents").innerHTML = t.contents.map((c) => "<li>" + esc(c.icon) + " " + esc(c.text) + "</li>").join("");
    $("th-activate").checked = true;
    $("th-ok").textContent = r.update ? "Mettre à jour" : "Installer";
    dialog.showModal();
  }

  $("th-cancel").onclick = () => {
    dialog.close();
    if (pendingToken) api("cancel", { token: pendingToken }).catch(() => {});
    pendingToken = null;
  };
  $("th-ok").onclick = () => api("confirm", { token: pendingToken, activate: $("th-activate").checked }).then(reload, fail);

  const zipInput = $("theme-zip-input");
  $("theme-install-btn").onclick = () => zipInput.click();
  zipInput.onchange = async () => {
    const file = zipInput.files[0];
    zipInput.value = "";
    if (!file) return;
    try { showInstall(await api("upload", file, true)); } catch (err) { fail(err); }
  };
  $("theme-scan-btn").onclick = () => api("scan").then((d) => {
    if (d.active !== data.active) return reload(); // le thème actif a disparu ou est devenu invalide
    data = d;
    render();
  }, fail);
  $("themes-bundled").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bundled]");
    if (!b) return;
    try { showInstall(await api("bundled", { id: b.dataset.bundled })); } catch (err) { fail(err); }
  });

  fetch("/api/themes", { cache: "no-store" }).then((r) => r.json()).then((d) => { data = d; render(); }).catch(fail);
})();
