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
  // Paramètres : une page, quatre onglets (OBS et le bot du chat s'ouvrent depuis Connexions).
  connexions: ["Paramètres", "Twitch, OBS et le bot du chat : leur état et leurs réglages"],
  obs: ["Paramètres", "Live, débit et images perdues sur le tableau de bord, et pilotage par les plugins si tu l'autorises"],
  bot: ["Paramètres", "Les réponses de Hark! dans le chat, avec un autre pseudo que le tien"],
  backup: ["Paramètres", "Tes réglages dans un fichier : avant une mise à jour, pour changer de PC ou revenir en arrière"],
  settings: ["Paramètres", "Mode clair ou sombre, et thèmes"],
  server: ["Paramètres", "Le cœur de Hark! : aucun plugin ne peut le modifier"],
  about: ["À propos", "Ta version de Hark! et ses mises à jour, son auteur et celles et ceux qui le soutiennent"],
};
function showTab(name) {
  if (!TABS[name]) name = "dashboard";
  document.querySelectorAll(".nav-item[data-tab], .param-tab").forEach((t) => {
    // « Paramètres » reste en surbrillance sur tous ses onglets, et l'onglet « Connexions » sur OBS et le bot.
    const on = t.dataset.tab === name || (t.dataset.also || "").split(" ").includes(name);
    t.classList.toggle("active", on);
    if (on) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
  });
  document.getElementById("param-tabs").hidden = TABS[name][0] !== "Paramètres";
  // Le rappel « Connecte Twitch » ne double pas la mise en route (accueil) ni la page Connexions.
  const warn = document.getElementById("twitch-warn");
  if (warn) warn.hidden = name === "dashboard" || name === "connexions";
  document.querySelectorAll(".home-pane").forEach((p) => { p.hidden = p.dataset.pane !== name; });
  document.getElementById("page-title").textContent = TABS[name][0];
  document.getElementById("page-sub").textContent = TABS[name][1];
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
const { esc, get, post } = HarkDom;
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
  side.innerHTML = html || '<a class="nav-item side-hint" href="#plugins"><span class="nav-ico" data-icon="pin"></span><span class="nav-text">Épingler un outil</span></a>';
}
window.addEventListener("load", renderSide);
window.addEventListener("hark-pins", () => render());

// --- Mes outils : une ligne par outil (place dans OBS, réglages, détails, interrupteur), rayons et recherche ---
const CATS = { ecran: "À l'écran", chat: "Chat et bot", interaction: "Interaction", musique: "Musique", dons: "Dons", autre: "Autres" };
const filter = document.getElementById("tools-filter");
const search = document.getElementById("tools-search");
let toolFilter = "all";
let obsInfo = null; // HarkSources.state() : où sont les sources de chaque outil dans OBS
async function loadObsInfo() {
  if (!window.HarkSources) return;
  try { obsInfo = await HarkSources.state(); render(); } catch {}
}
window.addEventListener("load", loadObsInfo);
window.addEventListener("hark-tab", () => { if (!document.querySelector('[data-pane="plugins"]').hidden) loadObsInfo(); });
// Plugins dont un outil activé se sert et qui manquent (pas installés, en pause) : il ne marche qu'en partie.
const missingDeps = (p) => (p.enabled ? (p.dependencies || []).filter((d) => !d.ok) : []);
const depNames = (list) => list.map((d) => d.name + (d.state === "paused" ? " (en pause)" : " (pas installé)")).join(", ");
const needsLook = (p) => ["pending", "error", "invalid"].includes(p.status) || missingDeps(p).some((d) => d.required);
// Outils activés qui se servent de p : ce qu'ils perdent si p s'arrête.
const dependentsText = (p) => (p.dependents || []).map((d) => d.name + (d.features ? " (" + d.features + ")" : "") + (d.required ? ", qui ne fonctionnera plus du tout" : "")).join(" ; ");

function renderFilters() {
  const cats = new Set(plugins.map((p) => p.category || "autre"));
  const chips = [["all", "Tous les outils"]];
  if (plugins.some(needsLook)) chips.push(["attention", "À vérifier"]);
  for (const c of Object.keys(CATS)) if (cats.has(c)) chips.push([c, CATS[c]]);
  if (!chips.some((c) => c[0] === toolFilter)) toolFilter = "all";
  filter.innerHTML = chips.map(([k, l]) => '<option value="' + k + '">' + esc(l) + "</option>").join("");
  filter.value = toolFilter;
}
filter.addEventListener("change", () => { toolFilter = filter.value; render(); });
search.addEventListener("input", () => render());

// À côté du nom : déjà dans OBS, ou bouton pour l'y ajouter. Rien si l'outil n'affiche rien ou est en pause.
function obsBadge(p, on) {
  if (!p.sources.length || !on || !obsInfo) return "";
  const s = obsInfo.plugins.find((x) => x.id === p.id);
  if (s && s.used.length) {
    const scenes = [...new Set(s.used.flatMap((u) => u.scenes))];
    return '<span class="tool-obs ok"' + (scenes.length ? ' title="Dans ' + esc(scenes.join(", ")) + '"' : "") + ">Dans OBS</span>";
  }
  return obsInfo.obs.connected ? '<button type="button" class="tool-obs todo" data-act="obs" aria-label="Ajouter ' + esc(p.name) + ' dans OBS" data-icon="plus">Ajouter dans OBS</button>' : "";
}

const openDetails = new Set(); // outils dont les détails sont ouverts (gardé d'un rafraîchissement à l'autre)
function toolCard(p, pinned) {
  const on = p.status === "active" || p.status === "starting";
  const panelLink = p.panel.length ? "/panel#" + encodeURIComponent("plugin:" + p.id + ":" + p.panel[0].id) : "";
  let main = "";
  if (p.status === "pending") main = '<button class="btn small primary" data-act="review">Examiner et activer</button>';
  else if (p.status === "error") main = '<button class="btn small primary" data-act="enable" data-icon="refresh-cw">Relancer</button>';
  else if (on && panelLink) main = '<a class="btn small outline" href="' + esc(panelLink) + '" aria-label="Régler ' + esc(p.name) + '">Régler</a>';
  const sw = p.status === "active" || p.status === "starting" || p.status === "disabled"
    ? '<button type="button" class="switch" role="switch" aria-checked="' + on + '" data-act="' + (on ? "disable" : "enable") + '" title="' + (on ? "Mettre en pause" : "Activer") + '" aria-label="' + esc(p.name) + " : " + (on ? "actif" : "en pause") + '"></button>'
    : "";
  const missing = missingDeps(p);
  const state = ["pending", "error", "invalid"].includes(p.status) ? '<span class="state ' + esc(p.status) + '">' + esc(STATES[p.status]) + "</span>"
    : missing.length ? '<span class="state limited">' + (missing.some((d) => d.required) ? "Plugin nécessaire" : "Fonctionnalités limitées") + "</span>" : "";
  const pin = on && p.panel.length ? '<button type="button" class="tool-pin' + (pinned ? " on" : "") + '" data-act="pin" aria-pressed="' + pinned + '" title="' +
    (pinned ? "Retirer du menu" : "Épingler dans le menu") + '" aria-label="' + (pinned ? "Retirer " : "Épingler ") + esc(p.name) + (pinned ? " du menu" : " dans le menu") + '" data-icon="pin"></button>' : "";
  const msg = p.status === "pending" ? "Nouvel outil, ou ses autorisations ont changé : vérifie-les avant de l'activer." : p.error ? p.error
    : missing.length ? (missing.some((d) => d.required) ? "Ne fonctionne pas sans un autre plugin. " : "Fonctionnalités limitées. ") + "Plugin" + (missing.length > 1 ? "s" : "") + " nécessaire" + (missing.length > 1 ? "s" : "") + " : " + depNames(missing) + "."
    : "";
  const mem = p.status === "active" && p.hasCode && p.memory ? Math.round(p.memory / 1048576) + " Mo de mémoire" : "";
  const open = openDetails.has(p.id);
  return '<div class="tool ' + (on ? "" : "off ") + esc(p.status) + '" data-id="' + esc(p.id) + '">' +
    '<span class="tool-icon" aria-hidden="true">' + esc(p.icon) + "</span>" +
    '<div class="tool-text"><div class="tool-head"><b class="tool-name">' + esc(p.name) + "</b>" + state + obsBadge(p, on) + pin + "</div>" +
    '<p class="tool-desc" title="' + esc(p.description || "") + '">' + esc(p.description || "") + "</p></div>" +
    '<span class="tool-actions">' + main + '<button type="button" class="btn small ghost tool-dots" data-act="more" aria-expanded="' + open + '" title="Version, autorisations, désinstaller" aria-label="Détails de ' + esc(p.name) + '" data-icon="ellipsis"></button></span>' +
    '<span class="tool-switch">' + sw + "</span>" +
    (msg ? '<p class="plugin-msg' + (missing.length && !p.error && p.status !== "pending" ? " dep" : "") + '">' + esc(msg) + "</p>" : "") +
    '<div class="tool-more"' + (open ? "" : " hidden") + '><p class="meta">v' + esc(p.version) + (p.author ? " · par " + esc(p.author) : "") + licenseHtml(p) + (mem ? " · " + esc(mem) : "") + "</p>" +
    ((p.dependencies || []).length ? "<b>Se sert de</b>" + '<ul class="perms deps">' + p.dependencies.map((d) => '<li class="' + (d.ok ? "" : "warn") + '">' + esc(d.name) +
      (d.ok ? "" : d.state === "paused" ? " (en pause)" : " (pas installé)") + (d.features ? " : " + esc(d.features) : d.required ? " : indispensable" : "") + "</li>").join("") + "</ul>" : "") +
    "<b>Autorisations</b>" +
    '<ul class="perms">' + p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + HarkDom.iconHtml(x.icon) + " " + esc(x.text) + "</li>").join("") + "</ul>" +
    '<button class="btn small danger" data-act="uninstall" data-icon="trash">Désinstaller</button></div>' +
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
  // Focus gardé d'un rafraîchissement à l'autre (toutes les 10 secondes).
  const focused = document.activeElement && box.contains(document.activeElement)
    ? [document.activeElement.closest(".tool")?.dataset.id, document.activeElement.dataset.act] : null;
  const pinned = window.HarkShell ? HarkShell.pins.get(plugins) : new Set();
  const q = search.value.trim().toLowerCase();
  const shown = plugins.filter((p) => (toolFilter === "all" || (toolFilter === "attention" ? needsLook(p) : (p.category || "autre") === toolFilter))
    && (!q || (p.name + " " + (p.description || "")).toLowerCase().includes(q)));
  box.innerHTML = shown.length ? shown.map((p) => toolCard(p, pinned.has(p.id))).join("") : '<div class="empty">Aucun outil ne correspond.</div>';
  if (focused && focused[0]) box.querySelector('.tool[data-id="' + CSS.escape(focused[0]) + '"] [data-act="' + CSS.escape(focused[1] || "") + '"]')?.focus();
}
render();
renderCards();

// Plugins officiels désinstallés : réinstallables en un clic (avec la même vérification qu'un .zip).
if (bundled.length) {
  document.getElementById("bundled").innerHTML = '<h2>Fournis avec Hark!, pas installés</h2><div class="tools">' +
    bundled.map((b) => '<div class="tool off"><span class="tool-icon" aria-hidden="true">' + esc(b.icon) + '</span><div class="tool-text"><div class="tool-head"><b class="tool-name">' + esc(b.name) + "</b></div>" +
      '<p class="tool-desc">' + esc(b.description || "") + '</p></div><span class="tool-actions"><button class="btn small outline" data-bundled="' + esc(b.id) + '">Installer</button></span></div>').join("") + "</div>";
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

// Infos des outils (hark.home.set), mises à jour en direct : une ligne par info, qui mène à la page de l'outil.
function renderCards() {
  const { el } = HarkDom;
  const rows = plugins.flatMap((p) => p.home.map((c) => ({ ...c, p }))).sort((x, y) => y.highlight - x.highlight).map(({ p, ...c }) => {
    const href = p.panel.length ? "/panel#" + encodeURIComponent("plugin:" + p.id + ":" + p.panel[0].id) : "#plugins";
    const buttons = c.buttons || [];
    // Avec des boutons (ex. + / − d'un compteur), la ligne n'est plus un lien : seul le nom mène à la page de l'outil.
    return el(buttons.length ? "div" : "a", { class: "info" + (c.highlight ? " highlight" : "") + (buttons.length ? " with-buttons" : ""), ...(buttons.length ? {} : { href, title: "Ouvrir " + p.name }) }, [
      el("span", { class: "info-icon", text: c.icon || p.icon }),
      buttons.length ? el("a", { class: "info-label", href, title: "Ouvrir " + p.name, text: c.label }) : el("span", { class: "info-label", text: c.label }),
      el("b", { class: "info-value" }, [c.value || "—", ...(c.tag ? [el("span", { class: "tag", text: c.tag })] : [])]),
      ...(buttons.length ? [el("span", { class: "info-buttons" }, buttons.map((b) => {
        const btn = el("button", { type: "button", class: "btn small", text: b.label, title: b.title || "" });
        // Le plugin met sa carte à jour juste après : on la relit tout de suite (sinon, toutes les 10 s).
        btn.addEventListener("click", () => {
          btn.disabled = true;
          action("home-action", { id: p.id, action: b.action })
            .then(() => new Promise((r) => setTimeout(r, 200)))
            .then(async () => { plugins = await get("/api/plugins"); renderCards(); })
            .catch(fail).finally(() => { btn.disabled = false; });
        });
        return btn;
      }))] : []),
      ...(c.sub ? [el("span", { class: "info-sub", text: c.sub })] : []),
      ...c.bars.map((b) => el("span", { class: "info-bar", style: `--part:${b.value}%` }, [el("span", { text: b.label }), el("b", { text: b.value + " %" })])),
    ]);
  });
  document.getElementById("home-cards").replaceChildren(...(rows.length ? rows
    : [el("p", { class: "info-none", text: "Le résultat d'un sondage, la file d'attente et tes compteurs s'affichent ici dès que tu t'en sers." })]));
}

const action = (name, body) => post("/api/plugins/" + name, body);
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
  document.getElementById("inst-perms").innerHTML = p.permissions.map((x) => '<li class="' + (x.warn ? "warn" : "") + '">' + HarkDom.iconHtml(x.icon) + " " + esc(x.text) + "</li>").join("");
  // Plugins dont il se sert et qui manquent ici : prévenu avant l'installation.
  const lacking = (p.dependencies || []).map((d) => ({ ...d, here: plugins.find((x) => x.id === d.id) }))
    .filter((d) => !d.here || !(d.here.status === "active" || d.here.status === "starting"));
  const instDeps = document.getElementById("inst-deps");
  instDeps.hidden = !lacking.length;
  instDeps.textContent = lacking.length ? (lacking.some((d) => d.required) ? "Ne fonctionnera pas sans : " : "Fonctionnalités limitées sans : ") +
    lacking.map((d) => (d.here ? d.here.name + " (en pause)" : d.name + " (pas installé)") + (d.features ? " — " + d.features : "")).join(" ; ") + "." : "";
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
    const r = await action("upload", file);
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
  if (btn.dataset.act === "more") {
    const open = btn.getAttribute("aria-expanded") !== "true";
    if (open) openDetails.add(id); else openDetails.delete(id);
    btn.setAttribute("aria-expanded", open);
    btn.closest(".tool").querySelector(".tool-more").hidden = !open;
    return;
  }
  if (btn.dataset.act === "obs") { HarkSources.add({ plugin: id, onDone: loadObsInfo }); return; }
  if (btn.dataset.act === "enable") action("enable", { id }).then(enabled(id), fail);
  if (btn.dataset.act === "disable") {
    const uses = dependentsText(p);
    if (uses && !confirm("Mettre " + p.name + " en pause ?\n\nD'autres outils s'en servent : " + uses + ".\nCes fonctionnalités seront coupées jusqu'à ce que tu le réactives.")) return;
    action("disable", { id }).then(done, fail);
  }
  if (btn.dataset.act === "review") { pendingToken = null; pendingReviewId = id; showInstall(p, "Accepter et activer"); }
  if (btn.dataset.act === "uninstall") {
    unId = id;
    document.getElementById("un-icon").textContent = p.icon;
    document.getElementById("un-name").textContent = p.name;
    document.getElementById("un-keep").checked = true;
    const uses = dependentsText(p), unDeps = document.getElementById("un-deps");
    unDeps.hidden = !uses;
    unDeps.textContent = uses ? "D'autres outils s'en servent : " + uses + ". Ces fonctionnalités seront coupées." : "";
    unDialog.showModal();
  }
});

// Mémoire et état en direct.
setInterval(async () => {
  try { plugins = await get("/api/plugins"); render(); renderCards(); } catch {}
}, 10000);
