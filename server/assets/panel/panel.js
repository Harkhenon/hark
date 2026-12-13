// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Panel de réglages : un onglet par plugin actif (sa page, ouverte sur l'origine du plugin, donc
// séparée du cœur par le navigateur) et l'onglet « Serveur », géré par le cœur seul.

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") e.textContent = v;
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  for (const c of children) e.append(c);
  return e;
}

const nav = document.querySelector("nav.tabs");
const mainEl = document.getElementById("server-view");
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
  if (btn.dataset.url) {
    mainEl.hidden = true;
    pluginView.hidden = false;
    if (pluginFrame.getAttribute("src") !== btn.dataset.url) pluginFrame.setAttribute("src", btn.dataset.url);
    return;
  }
  mainEl.hidden = false;
  pluginView.hidden = true;
  buildServerTab();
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
    const b = el("button", { class: "tab plugin", "data-tab": t.key, "data-url": t.url, "data-title": t.label, "data-name": t.name, "data-icon": t.icon, "data-plugin": t.id, "data-sub": "Réglages de l'outil " + t.name },
      [el("span", { class: "nav-ico", text: t.icon }), el("span", { class: "nav-text", text: t.label })]);
    nav.insertBefore(b, sep);
  }
  // L'onglet ouvert appartenait à un plugin désactivé : retour au premier onglet.
  const still = active && nav.querySelector('.tab[data-tab="' + CSS.escape(active) + '"]');
  if (still) still.classList.add("active");
  else if (active) nav.querySelector(".tab").click();
  showPinned();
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

async function loadPluginTabs() {
  try { renderPluginTabs(await fetch("/api/plugins", { cache: "no-store" }).then((r) => r.json())); } catch {}
}
try {
  new EventSource("/api/events").addEventListener("plugins", (e) => renderPluginTabs(JSON.parse(e.data)));
} catch {}

// Onglet « Serveur » : informations du cœur de Hark! (aucun plugin ne peut le modifier).
async function buildServerTab() {
  const form = document.getElementById("form-server");
  const [st, info, list, obs] = await Promise.all([
    fetch("/api/status").then((r) => r.json()),
    fetch("/api/server").then((r) => r.json()),
    fetch("/api/plugins").then((r) => r.json()),
    fetch("/api/obs").then((r) => r.json()),
  ]).catch(() => [null, null, null, null]);
  if (!st) { form.textContent = "Serveur injoignable."; return; }
  const on = list.filter((p) => p.status === "active").length;
  const mem = list.reduce((n, p) => n + (p.status === "active" ? p.memory : 0), 0);
  const line = (label, value) => el("div", { class: "line" }, [el("b", {}, [label]), value]);
  form.replaceChildren(el("fieldset", {}, [
    el("legend", {}, ["Serveur Hark!"]),
    el("div", { class: "server-info" }, [
      line("Compte Twitch", el("span", {}, [st.connected ? "✓ " + st.login : "non connecté", " · ", el("a", { href: "/auth" }, [st.connected ? "reconnecter" : "connecter"])])),
      line("Bot du chat", el("span", {}, [st.bot && st.bot.connected ? (st.bot.enabled ? "✓ " + st.bot.login : st.bot.login + " (désactivé)") : "aucun (Hark! écrit avec ton compte)", " · ", el("a", { href: "/#bot" }, ["régler"])])),
      line("Temps réel (EventSub)", el("span", {}, [st.eventSub])),
      line("OBS (WebSocket)", el("span", {}, [{ off: "désactivé", connecting: "connexion…", connected: "✓ connecté" + (obs.version && obs.version.obs ? " · OBS " + obs.version.obs : ""),
        unreachable: "injoignable", password: "mot de passe requis", "auth-failed": "mot de passe refusé", unsupported: "OBS trop ancien" }[obs.state] || obs.state,
        " · ", el("a", { href: "/#obs" }, ["régler"])])),
      line("Plugins actifs", el("span", {}, [on + " / " + list.length + (mem ? " · " + Math.round(mem / 1048576) + " Mo" : "") + " · ", el("a", { href: "/#plugins" }, ["gérer sur l'accueil"])])),
      line("Version", el("span", {}, ["Hark! " + info.version])),
      line("Port", el("code", {}, [String(info.port)])),
      line("Données", el("code", {}, [info.dataDir])),
      line("Plugins", el("code", {}, [info.pluginsDir])),
    ]),
  ]));
  if (!on) form.append(el("p", { class: "empty", text: "Aucun plugin actif : active-les sur l'accueil pour retrouver leurs onglets ici." }));
}

// Prévient si le compte Twitch doit être reconnecté pour accorder de nouvelles autorisations.
async function checkScopes() {
  try {
    const status = await fetch("/api/status").then((r) => r.json());
    const chip = document.getElementById("side-twitch");
    chip.classList.toggle("ok", status.connected);
    chip.replaceChildren(el("i"), status.connected ? "Twitch : " + status.login : "Twitch non connecté");
    const box = document.getElementById("scope-warning");
    if (!status.connected) {
      box.replaceChildren("⚠️ Compte Twitch non connecté : les plugins ne reçoivent ni follows, ni subs, ni messages du chat. ",
        el("a", { href: "/auth" }, ["Connecter mon compte"]));
    } else if (status.missingScopes.length) {
      box.replaceChildren("⚠️ Certaines fonctionnalités ont besoin de nouvelles autorisations Twitch (" + status.missingScopes.join(", ") + "). ",
        el("a", { href: "/auth" }, ["Reconnecter mon compte Twitch"]), " (une seule fois).");
    } else return;
    box.hidden = false;
  } catch {}
}

(async () => {
  checkScopes();
  await loadPluginTabs();
  let tab = null;
  try { tab = decodeURIComponent(location.hash.slice(1)) || localStorage.getItem("panel-tab"); } catch {}
  // Ancien onglet intégré (chat, alertes…) : il s'appelle maintenant « plugin:<id>:… ».
  const legacy = { chat: "plugin:chat:reglages", alerts: "plugin:alertes:reglages", commands: "plugin:commandes:commandes", timers: "plugin:commandes:messages-auto" };
  if (legacy[tab]) tab = legacy[tab];
  const btn = (tab && nav.querySelector('.tab[data-tab="' + CSS.escape(tab) + '"]')) || nav.querySelector(".tab");
  btn.click();
})();
