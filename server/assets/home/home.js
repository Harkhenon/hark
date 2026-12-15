// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Accueil : menu latéral (onglets), page « Mes outils » (cartes, filtres, installation, désinstallation) et cartes
// d'infos des outils. Chargé avant les autres scripts de l'accueil, qui réagissent à l'événement « hark-tab ».

document.querySelectorAll(".copy").forEach(b => b.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "✓ Copié"; b.classList.add("done"); }
  catch { b.textContent = "Sélectionne l'adresse"; }
  setTimeout(() => { b.textContent = "Copier"; b.classList.remove("done"); }, 1600);
}));

// --- Sections du menu latéral : retenues dans l'adresse (#plugins), donc après un rechargement aussi ---
const TABS = {
  dashboard: ["Accueil", "Ton live en un coup d'œil, et ce qu'il reste à préparer"],
  sources: ["Dans OBS", "Ce que tes outils affichent dans OBS, et dans quelles scènes"],
  scene: ["Scène Hark!", "Tous tes overlays dans une seule source d'OBS, placés où tu veux"],
  plugins: ["Mes outils", "Active, règle et ajoute dans OBS tes outils de stream"],
  obs: ["Connexions · OBS", "Live, débit et images perdues sur le tableau de bord, et pilotage par les plugins si tu l'autorises"],
  bot: ["Connexions · Bot du chat", "Les réponses de Hark! dans le chat, avec un autre pseudo que le tien"],
  backup: ["Sauvegarde", "Tes réglages dans un fichier : avant une mise à jour, pour changer de PC ou revenir en arrière"],
  settings: ["Apparence", "Mode clair ou sombre, et thèmes"],
  connexions: ["Connexions", "Twitch, OBS et le bot du chat : leur état et leurs réglages"],
  about: ["À propos", "Ta version de Hark! et ses mises à jour, son auteur et celles et ceux qui le soutiennent"],
};
function showTab(name) {
  if (!TABS[name]) name = "dashboard";
  document.querySelectorAll(".nav-item[data-tab]").forEach((t) => {
    // « Connexions » reste en surbrillance sur ses sous-pages (OBS, bot).
    const on = t.dataset.tab === name || (t.dataset.also || "").split(" ").includes(name);
    t.classList.toggle("active", on);
    if (on) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
  });
  // Le rappel « Connecte Twitch » ne double pas la mise en route (accueil) ni la page Connexions.
  const warn = document.getElementById("twitch-warn");
  if (warn) warn.hidden = name === "dashboard" || name === "connexions";
  document.querySelectorAll(".home-pane").forEach((p) => { p.hidden = p.dataset.pane !== name; });
  document.getElementById("page-title").textContent = TABS[name][0];
  document.getElementById("page-sub").textContent = TABS[name][1];
  document.getElementById("refresh").hidden = name !== "dashboard";
  window.dispatchEvent(new Event("hark-tab"));
  // Chaque onglet s'ouvre en haut : sans ça, la page gardait le défilement de l'onglet d'avant, et le navigateur
  // descendait jusqu'à l'élément qui porte le même nom que l'onglet (#plugins, par exemple).
  window.scrollTo(0, 0);
  requestAnimationFrame(() => window.scrollTo(0, 0));
}
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
showTab(location.hash.slice(1));

// --- Plugins ---
// État au chargement, écrit dans la page par le serveur (core/pages.js), puis relu toutes les 10 s.
let { plugins, bundled } = JSON.parse(document.getElementById("home-data").textContent);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Licence d'un plugin ou d'un thème : lien vers son texte si l'auteur en donne un.
const licenseHtml = (x) => !x.license ? "" : " · " + (x.licenseUrl ? '<a href="' + esc(x.licenseUrl) + '" target="_blank" rel="noopener">' + esc(x.license) + "</a>" : esc(x.license));
const STATES = { active: "Actif", starting: "Démarrage…", disabled: "Désactivé", pending: "En attente de ton accord", error: "Arrêté (erreur)", invalid: "Invalide" };
const box = document.getElementById("plugin-list");

// Menu latéral : raccourcis vers les réglages des outils épinglés (ouverts dans le panel).
function renderSide() {
  const side = document.getElementById("side-plugin-tabs");
  if (!window.HarkShell) return; // shell.js pas encore chargé : refait à l'événement « load »
  const pinned = HarkShell.pins.get(plugins);
  const html = plugins.filter((p) => pinned.has(p.id))
    .flatMap((p) => p.panel.map((t) => '<a class="nav-item" href="/panel#' + esc(encodeURIComponent("plugin:" + p.id + ":" + t.id)) + '"><span class="nav-ico">' + esc(p.icon) +
      '</span><span class="nav-text">' + esc(t.label) + '</span></a>')).join("");
  side.innerHTML = html || '<a class="nav-item side-hint" href="#plugins"><span class="nav-ico">📌</span><span class="nav-text">Épingler un outil</span></a>';
}
window.addEventListener("load", renderSide);
window.addEventListener("hark-pins", () => render());

// --- Mes outils : une carte par outil (interrupteur, place dans OBS, action principale), filtres et recherche ---
const CATS = { ecran: "À l'écran", chat: "Chat et bot", interaction: "Interaction", musique: "Musique", dons: "Dons", autre: "Autres" };
const filters = document.getElementById("tools-filters");
const search = document.getElementById("tools-search");
let toolFilter = "all";
let obsInfo = null; // HarkSources.state() : où sont les sources de chaque outil dans OBS
async function loadObsInfo() {
  if (!window.HarkSources) return;
  try { obsInfo = await HarkSources.state(); render(); } catch {}
}
window.addEventListener("load", loadObsInfo);
window.addEventListener("hark-tab", () => { if (!document.querySelector('[data-pane="plugins"]').hidden) loadObsInfo(); });
const needsLook = (p) => ["pending", "error", "invalid"].includes(p.status);

function renderFilters() {
  const cats = new Set(plugins.map((p) => p.category || "autre"));
  const chips = [["all", "Tous"]];
  if (plugins.some(needsLook)) chips.push(["attention", "À vérifier"]);
  for (const c of Object.keys(CATS)) if (cats.has(c)) chips.push([c, CATS[c]]);
  if (!chips.some((c) => c[0] === toolFilter)) toolFilter = "all";
  filters.innerHTML = chips.map(([k, l]) => '<button type="button" class="chip-filter' + (k === toolFilter ? " on" : "") + '" data-filter="' + k +
    '" aria-pressed="' + (k === toolFilter) + '">' + esc(l) + "</button>").join("");
}
filters.addEventListener("click", (e) => {
  const b = e.target.closest("[data-filter]");
  if (!b) return;
  toolFilter = b.dataset.filter;
  render();
});
search.addEventListener("input", () => render());

function obsLine(p, on) {
  if (!p.sources.length) return '<span class="tool-obs none">Rien à afficher dans OBS</span>';
  if (!on) return '<span class="tool-obs none">En pause</span>';
  if (!obsInfo) return '<span class="tool-obs none">…</span>';
  const s = obsInfo.plugins.find((x) => x.id === p.id);
  if (s && s.used.length) {
    const scenes = [...new Set(s.used.flatMap((u) => u.scenes))];
    return '<span class="tool-obs ok">✓ ' + (scenes.length ? "Dans " + esc(scenes.slice(0, 2).join(", ")) + (scenes.length > 2 ? "…" : "") : "Dans OBS") + "</span>";
  }
  return obsInfo.obs.connected ? '<span class="tool-obs todo">Pas encore dans OBS</span>' : '<span class="tool-obs none">Lien prêt pour OBS</span>';
}

function toolCard(p, pinned) {
  const on = p.status === "active" || p.status === "starting";
  const s = obsInfo && obsInfo.plugins.find((x) => x.id === p.id);
  const panelLink = p.panel.length ? "/panel#" + encodeURIComponent("plugin:" + p.id + ":" + p.panel[0].id) : "";
  const settingsBtn = (cls) => panelLink ? '<a class="btn small' + cls + '" href="' + esc(panelLink) + '">⚙️ Régler</a>' : "";
  let main = "";
  if (p.status === "pending") main = '<button class="btn small primary" data-act="review">Examiner et activer</button>';
  else if (p.status === "error") main = '<button class="btn small primary" data-act="enable">↻ Relancer</button>';
  else if (p.status === "disabled") main = '<button class="btn small" data-act="enable">▶ Activer</button>';
  else if (on) {
    const toAdd = p.sources.length && obsInfo && obsInfo.obs.connected && !(s && s.used.length);
    main = toAdd ? '<button class="btn small primary" data-act="obs">＋ Ajouter dans OBS</button>' + settingsBtn("") : settingsBtn("");
  }
  const sw = p.status === "active" || p.status === "starting" || p.status === "disabled"
    ? '<button type="button" class="switch" role="switch" aria-checked="' + on + '" data-act="' + (on ? "disable" : "enable") + '" title="' + (on ? "Mettre en pause" : "Activer") + '" aria-label="' + esc(p.name) + " : " + (on ? "actif" : "en pause") + '"></button>'
    : '<span class="state ' + esc(p.status) + '">' + esc(STATES[p.status] || p.status) + "</span>";
  const pin = on && p.panel.length ? '<button type="button" class="tool-pin' + (pinned ? " on" : "") + '" data-act="pin" aria-pressed="' + pinned + '" title="' +
    (pinned ? "Retirer du menu" : "Épingler dans le menu") + '" aria-label="' + (pinned ? "Retirer " : "Épingler ") + esc(p.name) + (pinned ? " du menu" : " dans le menu") + '">📌</button>' : "";
  const msg = p.status === "pending" ? "Nouvel outil, ou ses autorisations ont changé : vérifie-les avant de l'activer." : p.error ? p.error : "";
  const mem = p.status === "active" && p.hasCode && p.memory ? Math.round(p.memory / 1048576) + " Mo de mémoire" : "";
  return '<div class="tool ' + (on ? "" : "off ") + esc(p.status) + '" data-id="' + esc(p.id) + '">' +
    '<div class="tool-head"><span class="tool-icon">' + esc(p.icon) + '</span><b class="tool-name">' + esc(p.name) + "</b>" + pin + sw + "</div>" +
    '<p class="tool-desc">' + esc(p.description || "") + "</p>" +
    (msg ? '<p class="plugin-msg">' + esc(msg) + "</p>" : "") +
    '<div class="tool-foot">' + obsLine(p, on) + '<span class="tool-actions">' + main + "</span></div>" +
    '<details class="tool-more" data-more="' + esc(p.id) + '"><summary>Détails</summary>' +
    '<p class="meta">v' + esc(p.version) + (p.author ? " · par " + esc(p.author) : "") + licenseHtml(p) + (mem ? " · " + esc(mem) : "") + "</p>" +
    "<b>Autorisations</b>" +
    '<ul class="perms">' + p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + esc(x.icon) + " " + esc(x.text) + "</li>").join("") + "</ul>" +
    '<div class="row"><button class="btn small danger" data-act="uninstall">🗑 Désinstaller</button></div></details>' +
    "</div>";
}

function render() {
  // Onglet Mes outils : nombre d'outils, et un point orange si l'un attend ton accord ou est en erreur.
  document.getElementById("plugins-count").textContent = plugins.length;
  document.getElementById("plugins-alert").hidden = !plugins.some(needsLook);
  renderSide();
  renderFilters();
  if (!plugins.length) {
    box.innerHTML = '<div class="empty">Aucun outil installé. Ajoute un .zip, ou réinstalle un outil fourni avec Hark! ci-dessous.</div>';
    return;
  }
  // Détails ouverts et focus : gardés d'un rafraîchissement à l'autre (toutes les 10 secondes).
  const open = new Set([...box.querySelectorAll("details.tool-more[open]")].map((d) => d.dataset.more));
  const focused = document.activeElement && box.contains(document.activeElement)
    ? [document.activeElement.closest(".tool")?.dataset.id, document.activeElement.dataset.act] : null;
  const pinned = window.HarkShell ? HarkShell.pins.get(plugins) : new Set();
  const q = search.value.trim().toLowerCase();
  const shown = plugins.filter((p) => (toolFilter === "all" || (toolFilter === "attention" ? needsLook(p) : (p.category || "autre") === toolFilter))
    && (!q || (p.name + " " + (p.description || "")).toLowerCase().includes(q)));
  box.innerHTML = shown.length ? shown.map((p) => toolCard(p, pinned.has(p.id))).join("") : '<div class="empty">Aucun outil ne correspond.</div>';
  for (const id of open) box.querySelector('details[data-more="' + CSS.escape(id) + '"]')?.setAttribute("open", "");
  if (focused && focused[0]) box.querySelector('.tool[data-id="' + CSS.escape(focused[0]) + '"] [data-act="' + CSS.escape(focused[1] || "") + '"]')?.focus();
}
render();

// Plugins officiels désinstallés : réinstallables en un clic (avec la même vérification qu'un .zip).
if (bundled.length) {
  document.getElementById("bundled").innerHTML = '<h2>Fournis avec Hark!, pas installés</h2><div class="tools">' +
    bundled.map((b) => '<div class="tool off"><div class="tool-head"><span class="tool-icon">' + esc(b.icon) + '</span><b class="tool-name">' + esc(b.name) + "</b></div>" +
      '<p class="tool-desc">' + esc(b.description || "") + '</p><div class="tool-foot"><span></span><span class="tool-actions"><button class="btn small" data-bundled="' + esc(b.id) + '">📦 Installer</button></span></div></div>').join("") + "</div>";
  document.getElementById("bundled").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-bundled]");
    if (!btn) return;
    try {
      const r = await action("bundled", { id: btn.dataset.bundled });
      pendingToken = r.token;
      pendingReviewId = null;
      showInstall(r.plugin, "Installer");
    } catch (err) { fail(err); }
  });
}

// Cartes de l'accueil fournies par les plugins (dernier follower…), mises à jour en direct.
function renderCards() {
  const grid = document.getElementById("home-cards");
  grid.querySelectorAll(".pcard").forEach((c) => c.remove());
  const html = plugins.flatMap((p) => p.home).sort((x, y) => y.highlight - x.highlight).map((c) =>
    '<div class="card pcard' + (c.highlight ? " highlight" : "") + '"><div class="big-icon">' + esc(c.icon) + '</div>' +
    '<div class="label">' + esc(c.label) + '</div><div class="value">' + esc(c.value || "—") +
    (c.tag ? '<span class="tag">' + esc(c.tag) + "</span>" : "") + '</div><div class="sub">' + (esc(c.sub) || "&nbsp;") + "</div></div>").join("");
  grid.insertAdjacentHTML("afterbegin", html);
  document.getElementById("home-cards-section").hidden = !html;
}

async function action(name, body, isFile) {
  const res = await fetch("/api/plugins/" + name, {
    method: "POST",
    headers: { "Content-Type": isFile ? "application/octet-stream" : "application/json" },
    body: isFile ? body : JSON.stringify(body || {}),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
const fail = (err) => alert("Hark! : " + err.message);
// Les listes de sources OBS changent : on recharge la page après une action.
const done = () => location.reload();
// Plugin qui vient d'être activé : après le rechargement, l'accueil propose une fois de l'ajouter dans OBS.
const enabled = (id) => () => {
  if (plugins.find((x) => x.id === id)?.sources.length) try { sessionStorage.setItem("hark-offer-obs", id); } catch {}
  done();
};

const instDialog = document.getElementById("install-dialog");
let pendingToken = null, pendingReviewId = null;
function showInstall(p, label) {
  document.getElementById("inst-icon").textContent = p.icon;
  document.getElementById("inst-title").textContent = p.name + " v" + p.version + (p.author ? " · par " + p.author : "");
  document.getElementById("inst-desc").textContent = p.description || "";
  document.getElementById("inst-perms").innerHTML = p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + esc(x.icon) + " " + esc(x.text) + "</li>").join("");
  document.getElementById("inst-ok").textContent = label;
  instDialog.showModal();
}
document.getElementById("inst-cancel").onclick = () => {
  instDialog.close();
  if (pendingToken) action("cancel", { token: pendingToken }).catch(() => {});
  pendingToken = pendingReviewId = null;
};
document.getElementById("inst-ok").onclick = () => {
  const p = pendingToken ? action("confirm", { token: pendingToken }) : action("enable", { id: pendingReviewId });
  p.then(pendingToken ? done : enabled(pendingReviewId), fail);
};

const zipInput = document.getElementById("zip-input");
document.getElementById("install-btn").onclick = () => zipInput.click();
zipInput.onchange = async () => {
  const file = zipInput.files[0];
  zipInput.value = "";
  if (!file) return;
  try {
    const r = await action("upload", file, true);
    pendingToken = r.token;
    pendingReviewId = null;
    showInstall(r.plugin, r.update ? "Mettre à jour" : "Installer");
  } catch (err) { fail(err); }
};
document.getElementById("scan-btn").onclick = () => action("scan").then(done, fail);

const unDialog = document.getElementById("uninstall-dialog");
let unId = null;
document.getElementById("un-cancel").onclick = () => unDialog.close();
document.getElementById("un-ok").onclick = () => action("uninstall", { id: unId, keepData: document.getElementById("un-keep").checked }).then(done, fail);

box.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = btn.closest(".tool").dataset.id;
  const p = plugins.find((x) => x.id === id);
  if (btn.dataset.act === "pin") { HarkShell.pins.toggle(id, plugins); return; }
  if (btn.dataset.act === "obs") { HarkSources.add({ plugin: id, onDone: loadObsInfo }); return; }
  if (btn.dataset.act === "enable") action("enable", { id }).then(enabled(id), fail);
  if (btn.dataset.act === "disable") action("disable", { id }).then(done, fail);
  if (btn.dataset.act === "review") { pendingToken = null; pendingReviewId = id; showInstall(p, "Accepter et activer"); }
  if (btn.dataset.act === "uninstall") {
    unId = id;
    document.getElementById("un-icon").textContent = p.icon;
    document.getElementById("un-name").textContent = p.name;
    document.getElementById("un-keep").checked = true;
    unDialog.showModal();
  }
});

// Mémoire et état en direct.
setInterval(async () => {
  try { plugins = await fetch("/api/plugins", { cache: "no-store" }).then((r) => r.json()); render(); renderCards(); } catch {}
}, 10000);
