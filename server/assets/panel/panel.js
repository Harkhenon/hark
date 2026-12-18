// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Panel de réglages : un onglet par plugin actif (sa page, ouverte sur l'origine du plugin, donc
// séparée du cœur par le navigateur). Les réglages de Hark! lui-même sont sur l'accueil, dans « Paramètres ».

const { el, get } = HarkDom;

const nav = document.querySelector("nav.tabs");
const pluginView = document.getElementById("plugin-view");
const pluginFrame = document.getElementById("plugin-frame");

nav.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  nav.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
  showPinned();
  try { localStorage.setItem("panel-tab", btn.dataset.tab); } catch {}
  // Adresse partageable (/panel#plugin:chat:reglages), utilisée par le menu de l'accueil.
  history.replaceState(null, "", "#" + encodeURIComponent(btn.dataset.tab));
  document.getElementById("page-title").textContent = btn.dataset.title || btn.textContent;
  document.getElementById("page-sub").textContent = btn.dataset.sub || "";
  pluginView.hidden = false;
  showDependencies();
  if (pluginFrame.getAttribute("src") !== btn.dataset.url) pluginFrame.setAttribute("src", btn.dataset.url);
});

// Onglets des plugins actifs : mis à jour en direct quand un plugin est activé ou désactivé.
// Dans le menu, seuls les outils épinglés sont visibles (et l'onglet ouvert, même s'il ne l'est pas).
let lastList = [];
function showPinned() {
  const pinned = window.HarkShell ? HarkShell.pins.get(lastList) : null;
  let visible = 0;
  nav.querySelectorAll(".tab.plugin").forEach((b) => {
    b.hidden = !!pinned && !pinned.has(b.dataset.plugin) && !b.classList.contains("active");
    if (!b.hidden) visible++;
  });
  document.getElementById("pin-hint").hidden = visible > 0;
}
window.addEventListener("hark-pins", showPinned);
function renderPluginTabs(list) {
  lastList = list;
  const sep = document.getElementById("plugin-tabs-sep");
  const active = nav.querySelector(".tab.active")?.dataset.tab;
  nav.querySelectorAll(".tab.plugin").forEach((b) => b.remove());
  const tabs = list.filter((p) => p.status === "active" || p.status === "starting")
    .flatMap((p) => p.panel.map((t) => ({ key: "plugin:" + p.id + ":" + t.id, id: p.id, icon: p.icon, label: t.label, name: p.name, url: t.url })));
  sep.hidden = !tabs.length;
  for (const t of tabs) {
    const b = el("button", { class: "tab plugin", "data-tab": t.key, "data-url": t.url, "data-title": t.label, "data-name": t.name, "data-emoji": t.icon, "data-plugin": t.id, "data-sub": "Réglages de l'outil " + t.name },
      [el("span", { class: "nav-ico", text: t.icon }), el("span", { class: "nav-text", text: t.label })]);
    nav.insertBefore(b, sep);
  }
  // L'onglet ouvert appartenait à un plugin désactivé : retour au premier onglet.
  const still = active && nav.querySelector('.tab[data-tab="' + CSS.escape(active) + '"]');
  if (still) still.classList.add("active");
  else if (active) openFirst();
  showPinned();
  showDependencies();
}

// Plugins dont l'outil ouvert se sert et qui manquent (pas installés, en pause) : « Fonctionnalités limitées ».
function showDependencies() {
  const box = document.getElementById("dep-warning");
  const id = nav.querySelector(".tab.active")?.dataset.plugin;
  const p = lastList.find((x) => x.id === id);
  const missing = (p?.dependencies || []).filter((d) => !d.ok);
  box.hidden = !missing.length;
  if (!missing.length) return;
  const required = missing.some((d) => d.required);
  box.replaceChildren(
    el("b", { text: required ? "Cet outil ne fonctionne pas sans un autre plugin. " : "Fonctionnalités limitées. " }),
    "Plugin" + (missing.length > 1 ? "s" : "") + " nécessaire" + (missing.length > 1 ? "s" : "") + " : ",
    ...missing.flatMap((d, i) => [i ? " ; " : "", el("b", { text: d.name }), d.state === "paused" ? " (en pause)" : " (pas installé)",
      d.features ? " — " + d.features : ""]),
    ". ", el("a", { href: "/#plugins" }, [missing.some((d) => d.state === "paused") ? "Activer dans Mes outils" : "Voir Mes outils"]),
  );
}

// Mode Simple / Avancé des réglages : le même pour tous les outils, retenu ici (origine du cœur).
// Le formulaire de l'outil (cadre, autre origine) demande le mode, et prévient quand on le change.
window.addEventListener("message", (e) => {
  if (e.source !== pluginFrame.contentWindow || !e.data) return;
  if (e.data.type === "hark:mode-set") {
    try { localStorage.setItem("hark-advanced", e.data.advanced ? "1" : "0"); } catch {}
  } else if (e.data.type !== "hark:mode-hello") return;
  let on = false;
  try { on = localStorage.getItem("hark-advanced") === "1"; } catch {}
  e.source.postMessage({ type: "hark:mode", advanced: on }, e.origin);
});

// Premier outil de la liste ; sans outil actif, le panel n'a rien à montrer : page « Mes outils ».
function openFirst() {
  const first = nav.querySelector(".tab");
  if (first) first.click(); else location.replace("/#plugins");
}

async function loadPluginTabs() {
  try { renderPluginTabs(await get("/api/plugins")); return true; } catch { return false; }
}
try {
  new EventSource("/api/events").addEventListener("plugins", (e) => renderPluginTabs(JSON.parse(e.data)));
} catch {}

// Prévient si le compte Twitch doit être reconnecté pour accorder de nouvelles autorisations.
async function checkScopes() {
  try {
    const status = await get("/api/status");
    const box = document.getElementById("scope-warning");
    if (!status.connected) {
      box.dataset.icon = "triangle-exclamation-point";
      box.replaceChildren("Compte Twitch non connecté : les plugins ne reçoivent ni follows, ni subs, ni messages du chat. ",
        el("a", { href: "/auth" }, ["Connecter mon compte"]));
    } else if (status.missingScopes.length) {
      box.dataset.icon = "triangle-exclamation-point";
      box.replaceChildren("Certaines fonctionnalités ont besoin de nouvelles autorisations Twitch (" + status.missingScopes.join(", ") + "). ",
        el("a", { href: "/auth" }, ["Reconnecter mon compte Twitch"]), " (une seule fois).");
    } else return;
    box.hidden = false;
  } catch {}
}

(async () => {
  // Ancienne adresse de la page « Serveur » : elle est sur l'accueil, dans « Paramètres ».
  if (location.hash === "#server") return location.replace("/#server");
  checkScopes();
  if (!await loadPluginTabs()) return;
  let tab = null;
  try { tab = decodeURIComponent(location.hash.slice(1)) || localStorage.getItem("panel-tab"); } catch {}
  // Ancien onglet intégré (chat, alertes…) : il s'appelle maintenant « plugin:<id>:… ».
  const legacy = { chat: "plugin:chat:reglages", alerts: "plugin:alertes:reglages", commands: "plugin:commandes:commandes", timers: "plugin:commandes:messages-auto" };
  if (legacy[tab]) tab = legacy[tab];
  const btn = tab && nav.querySelector('.tab[data-tab="' + CSS.escape(tab) + '"]');
  if (btn) btn.click(); else openFirst();
})();
