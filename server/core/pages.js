// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Pages de l'accueil et du panel : le HTML est dans assets/home/home.html et assets/panel/panel.html, avec des repères
// {{…}} remplis ici (menus, connexion Twitch, emplacements du thème, « À propos »…). Un repère inconnu reste vide.

const fs = require("fs");
const path = require("path");
const { readJson } = require("./files");
const { TIPEEE_PAGE } = require("./supporters");

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Icônes du menu latéral (accueil et panel), dessinées au trait.
const ICONS = Object.fromEntries(Object.entries({
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  sources: '<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="M15.5 10.5 21 7v10l-5.5-3.5"/>',
  scene: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><rect x="5.5" y="7.5" width="7" height="5" rx="1"/><rect x="14" y="12" width="5" height="4.5" rx="1"/>',
  plugins: '<path d="M9 3h6v3.5a1.5 1.5 0 0 0 3 0V6h3v6h-1.5a1.5 1.5 0 0 0 0 3H21v6H3v-6h1.5a1.5 1.5 0 0 0 0-3H3V6h6"/>',
  appearance: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r="1.2" fill="currentColor"/>',
  server: '<path d="M12 3 20 6v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  obs: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 3v5.5M4.2 16.5l4.8-2.8M19.8 16.5 15 13.7"/>',
  backup: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  test: '<path d="M9 3h6M10 3v6.5L4.8 18.2A1.9 1.9 0 0 0 6.4 21h11.2a1.9 1.9 0 0 0 1.6-2.8L14 9.5V3"/><path d="M7.5 15h9"/>',
  bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1.2" fill="currentColor"/><circle cx="9" cy="13.5" r="1.4" fill="currentColor"/><circle cx="15" cy="13.5" r="1.4" fill="currentColor"/><path d="M2 12.5v3M22 12.5v3"/>',
}).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));

// Bouton discret de la barre du haut (accueil et panel).
const TIPEEE_BUTTON = `<a class="tipeee-btn" href="${TIPEEE_PAGE}" target="_blank" rel="noopener" title="Soutenir Harkhenon sur Tipeee">`
  + `<span>Soutenez mon travail</span><img src="/assets/shell/tipeee.svg" alt="Tipeee" width="54" height="20"></a>`;

const CREDITS = 'Hark! par Harkhenon · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> · gratuit, même pour vos lives monétisés';

// Gabarits du cœur pour les emplacements de l'accueil (un thème peut les remplacer).
const HOME_HERO = `<header class="hero">
  <div>
    {{greeting}}
    {{tagline}}
  </div>
  {{actions}}
</header>`;
const HOME_FOOTER = "<footer>{{credits}}{{theme}}<br>{{port}}</footer>";

// session() : { login (null si Twitch n'est pas connecté), missing (autorisations manquantes), eventSub (état) }.
function createPages({ assetsDir, rootDir, port, version, session, pluginManager, themeManager, supporters }) {
  const HOME_FILE = path.join(assetsDir, "home", "home.html");
  const PANEL_FILE = path.join(assetsDir, "panel", "panel.html");

  // Remplit les repères d'une page, en une seule passe : un texte inséré (nom d'un plugin, thème…) n'est jamais relu.
  const fill = (file, fills) => fs.readFileSync(file, "utf8").replace(/\{\{([a-z]+(?::[\w.-]+)?)\}\}/g, (m, key) =>
    (key.startsWith("icon:") ? ICONS[key.slice(5)] : fills[key]) ?? "");

  // Version des fichiers installés : relue à chaque fois, elle change dès qu'une mise à jour est posée.
  function installedVersion() {
    return readJson(path.join(rootDir, "package.json"), {}).version || "?";
  }

  const backgroundSlot = () => themeManager.slot("background", {}, "").replace(/^<div class="theme-slot"/, '<div class="theme-slot theme-background" aria-hidden="true"');

  // Bouton « Redémarrer » de la barre du haut (accueil et panel) : seulement quand un lanceur (script OBS,
  // Lancer Hark.bat, lancer-hark.sh) relance Hark! ; sans lanceur, Hark! resterait arrêté. Voir /api/restart.
  const restartButton = () => (process.env.HARK_LAUNCHER
    ? `<button type="button" class="btn small icon" id="hark-restart" title="Redémarrer Hark! (les overlays se coupent quelques secondes)" aria-label="Redémarrer Hark!" data-icon="refresh-cw"></button>`
    : "");

  // Crédit du thème actif, affiché avec ceux de Hark!.
  function themeCredit() {
    const t = themeManager.list().themes.find((x) => x.active);
    if (!t) return "";
    return " · thème « " + escapeHtml(t.name) + " »" + (t.author ? " par " + escapeHtml(t.author) : "") +
      (t.license ? " (" + (t.licenseUrl ? `<a href="${escapeHtml(t.licenseUrl)}" target="_blank" rel="noopener">${escapeHtml(t.license)}</a>` : escapeHtml(t.license)) + ")" : "");
  }

  // Liens « Pilotage » du menu de gauche, les mêmes sur l'accueil et sur le panel (sur le panel, ils mènent à l'accueil).
  function pilotageNav(home) {
    const list = pluginManager.list();
    const sources = list.filter((p) => p.status === "active" && p.sources.length).length; // widgets (plugins avec sources)
    const item = (tab, icon, label, extra = "") => `<a class="nav-item" href="${home ? "" : "/"}#${tab}"${home ? ` data-tab="${tab}"` : ""}>`
      + `<span class="nav-ico">${ICONS[icon]}</span><span class="nav-text">${label}</span>${extra}</a>`;
    const dot = (id) => (home ? `<span class="alert-dot" id="${id}" hidden></span>` : "");
    return [
      item("dashboard", "dashboard", "Accueil"),
      item("plugins", "plugins", "Mes outils", dot("plugins-alert") + `<span class="count"${home ? ' id="plugins-count"' : ""}>${list.length}</span>`),
      item("sources", "sources", "Dans OBS", `<span class="count">${sources}</span>`),
      item("scene", "scene", "Scène Hark!"),
    ].join("\n    ");
  }

  // Liens « Réglages » de Hark! lui-même (connexions, sauvegarde, apparence…), sous les raccourcis des outils.
  function reglagesNav(home) {
    const item = (tab, icon, label, extra = "", also = "") => `<a class="nav-item" href="${home ? "" : "/"}#${tab}"${home ? ` data-tab="${tab}"` : ""}${home && also ? ` data-also="${also}"` : ""}>`
      + `<span class="nav-ico">${ICONS[icon]}</span><span class="nav-text">${label}</span>${extra}</a>`;
    const dot = (id) => (home ? `<span class="alert-dot" id="${id}" hidden></span>` : "");
    return [
      item("connexions", "obs", "Connexions", dot("obs-alert") + dot("bot-alert"), "obs bot"),
      item("backup", "backup", "Sauvegarde"),
      item("settings", "appearance", "Apparence"),
      item("about", "about", "À propos", dot("update-alert")),
    ].join("\n    ");
  }

  // Volet « À propos » : auteur, liens publics, tipeurs (pseudos séparés par un tiret).
  function aboutPane() {
    const { names, updatedAt } = supporters.list();
    const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
    const when = updatedAt ? new Date(updatedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : null;
    return `<div class="about">
  <div class="about-card">
    <h2>Hark! <span class="sub">v${escapeHtml(version)}</span></h2>
    <p>Outil gratuit pour streamer sur Twitch avec OBS, créé par <b>Harkhenon</b>.</p>
    <ul class="about-links">
      <li data-icon="gamepad-2">Twitch : ${link("https://twitch.tv/harkhenon", "twitch.tv/harkhenon")}</li>
      <li data-icon="code">Code, suggestions et bugs : ${link("https://github.com/Harkhenon/hark", "github.com/Harkhenon/hark")} (${link("https://github.com/Harkhenon/hark/issues", "signaler un problème")})</li>
      <li data-icon="heart">Soutenir le projet : ${link(TIPEEE_PAGE, "tipeee.com/harkhenon")}</li>
    </ul>
    <p class="sub">Licence CC BY-NC-SA 4.0, avec autorisation pour les lives monétisés (fichiers LICENSE et NOTICE).</p>
  </div>
  <div class="about-card">
    <h3 data-icon="heart">Merci aux tipeurs</h3>
    ${names.length
      ? `<p class="about-tippers">${names.map(escapeHtml).join(" - ")}</p>`
      : `<p class="sub">Pas encore de tipeur : ${link(TIPEEE_PAGE, "sois le premier ou la première")} !</p>`}
    <p class="sub">${when ? "Liste de Tipeee mise à jour le " + when + "." : "Liste lue sur Tipeee au lancement de Hark! (si le site répond)."} Les tipeurs anonymes n'apparaissent pas.</p>
  </div>
</div>`;
  }

  function home() {
    const look = themeManager.appearance();
    const { login, missing, eventSub } = session();
    const connected = !!login;
    const chip = (ok, label) => `<span class="chip ${ok ? "ok" : "ko"}"><i></i>${label}</span>`;
    const pluginList = pluginManager.list();
    const homeCard = (c) => `
  <div class="card pcard${c.highlight ? " highlight" : ""}">
    <div class="big-icon">${escapeHtml(c.icon)}</div>
    <div class="label">${escapeHtml(c.label)}</div>
    <div class="value">${escapeHtml(c.value || "—")}${c.tag ? '<span class="tag">' + escapeHtml(c.tag) + "</span>" : ""}</div>
    <div class="sub">${escapeHtml(c.sub) || "&nbsp;"}</div>
  </div>`;

    // Blocs du cœur qu'un thème peut placer dans ses gabarits ({{logo}}, {{actions}}…).
    const heroParts = {
      logo: '<h1 class="logo">Hark<span>!</span></h1>',
      greeting: `<p class="hello">${connected ? `GG <b>${escapeHtml(login)}</b>, tout est prêt.` : "Bienvenue sur <b>Hark!</b>"}</p>`,
      tagline: `<p class="tagline">Les outils de stream${connected ? ` de <b>${escapeHtml(login)}</b>` : ""}, à la carte grâce aux plugins.</p>`,
      chips: `<div class="chips">${chip(connected, connected ? "Twitch : " + escapeHtml(login) : "Twitch non connecté")}${chip(eventSub === "connecté", "Temps réel : " + escapeHtml(eventSub))}</div>`,
      // La version et le bouton Twitch sont maintenant dans la barre du haut (topActions) : {{actions}} reste vide.
      actions: "",
    };
    // Barre du haut, à gauche du relevé : la version installée, lien vers « À propos » (où se font les mises à jour et où
    // l'on lit les nouveautés) ; une nouvelle version s'annonce dans la même bulle (texte rempli par assets/home/backup.js).
    // « Connecter / Reconnecter Twitch » seulement s'il le faut (pas connecté, ou autorisations manquantes).
    const needAuth = !connected || missing.length > 0;
    const topActions = `<div class="actions top-actions"><a class="chip" id="hero-version" href="#about" title="À propos de Hark! et mises à jour"><i></i>Hark! v${escapeHtml(version)}</a>`
      + (needAuth ? `<a class="btn small${connected ? "" : " primary"}" id="top-auth" href="/auth" data-icon="key-round">${connected ? "Reconnecter" : "Connecter"} Twitch</a>` : "")
      + "</div>";
    const footerParts = {
      credits: CREDITS,
      theme: themeCredit(),
      port: `serveur local sur le port ${port}`,
    };

    return fill(HOME_FILE, {
      appearance: escapeHtml(JSON.stringify(look)),
      stamp: String(look.stamp),
      "slot:background": backgroundSlot(),
      logo: heroParts.logo,
      actions: topActions,
      restart: restartButton(),
      tipeee: TIPEEE_BUTTON,
      "nav:pilotage": pilotageNav(true),
      "nav:reglages": reglagesNav(true),
      version: escapeHtml(installedVersion()),
      "version:url": encodeURIComponent(version),
      port: String(port),
      "warn:twitch": !connected ? `<div class="warn" id="twitch-warn" data-icon="triangle-exclamation-point">Connecte ton compte Twitch pour que les plugins reçoivent les follows, subs, messages du chat… <a href="/auth">Connecter mon compte</a></div>` : "",
      "warn:scopes": missing.length ? `<div class="warn" data-icon="triangle-exclamation-point">Des autorisations manquent (${escapeHtml(missing.join(", "))}). <a href="/auth">Reconnecte ton compte Twitch</a> une fois pour les accorder.</div>` : "",
      "slot:home.hero": themeManager.slot("home.hero", heroParts, HOME_HERO),
      "slot:home.before-tabs": themeManager.slot("home.before-tabs", {}, ""),
      "slot:home.footer": themeManager.slot("home.footer", footerParts, HOME_FOOTER),
      "cards:hidden": pluginList.some((p) => p.home.length) ? "" : " hidden",
      cards: pluginList.flatMap((p) => p.home).sort((x, y) => y.highlight - x.highlight).map(homeCard).join(""),
      "dir:plugins": escapeHtml(pluginManager.PLUGINS_DIR),
      "dir:themes": escapeHtml(themeManager.THEMES_DIR),
      about: aboutPane(),
      // Lu par assets/home/home.js. « < » est échappé : le texte d'un plugin ne peut pas fermer la balise.
      data: JSON.stringify({ plugins: pluginList, bundled: pluginManager.bundled() }).replace(/</g, "\\u003c"),
    });
  }

  // Panel : page statique du cœur, complétée par les réglages d'apparence et les emplacements du thème.
  function panel() {
    const look = themeManager.appearance();
    return fill(PANEL_FILE, {
      appearance: escapeHtml(JSON.stringify(look)),
      stamp: String(look.stamp),
      "slot:background": backgroundSlot(),
      "slot:panel.brand": themeManager.slot("panel.brand", { brand: '<h1 class="brand">Hark<span>!</span> <small>panel</small></h1>' }, "{{brand}}"),
      version: escapeHtml(installedVersion()),
      port: String(port),
      "slot:panel.footer": themeManager.slot("panel.footer", { credits: CREDITS, theme: themeCredit() }, '<p class="credits">{{credits}}{{theme}}</p>'),
      "nav:pilotage": pilotageNav(false),
      "nav:reglages": reglagesNav(false),
      tipeee: TIPEEE_BUTTON,
      restart: restartButton(),
    });
  }

  return { home, panel };
}

// Connexion par code (compte principal ou bot) : le code à valider sur Twitch, et l'attente de la réponse.
// opts (compte bot) : { title, intro, statusUrl, retryUrl, back }
function devicePage(auth, nonce, opts = {}) {
  const code = escapeHtml(auth.userCode);
  const link = escapeHtml(auth.verificationUri);
  const statusUrl = opts.statusUrl || "/api/auth/status";
  const retryUrl = opts.retryUrl || "/auth";
  const back = opts.back || "/";
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hark! — ${escapeHtml(opts.title || "Connexion Twitch")}</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; font-family:"Segoe UI",Inter,Roboto,Arial,sans-serif;
         color:#efeff1; background: radial-gradient(900px 450px at 20% -10%, #9147ff33, transparent 60%), #0e0e10; }
  .box { background:#18181b; border:1px solid #2f2f35; border-radius:16px; padding:32px 36px; max-width:460px; text-align:center; }
  h1 { margin:0 0 6px; font-size:26px; } h1 span { color:#bf94ff; }
  p { color:#adadb8; line-height:1.5; }
  .code { font: 800 40px Consolas, monospace; letter-spacing: 6px; color:#fff; background:#0e0e10; border:1px dashed #9147ff;
          border-radius:12px; padding:14px 10px; margin:18px 0; user-select:all; }
  a.btn { display:inline-block; padding:12px 20px; border-radius:10px; font-weight:700; color:#fff; text-decoration:none;
          background:linear-gradient(135deg,#9147ff,#772ce8); box-shadow:0 6px 20px #9147ff55; }
  #state { margin-top:18px; font-size:14px; }
  .err { color:#ff6b6b; } a { color:#bf94ff; }
  .tip { text-align:left; background:#2a1d3f; border:1px solid #9147ff66; border-radius:10px; padding:10px 14px; font-size:14px; color:#e5dcff; }
  .copy { margin-left:8px; padding:12px 16px; border-radius:10px; border:1px solid #3d3d45; background:#1f1f23; color:#efeff1; font-weight:700; cursor:pointer; }
</style></head><body><div class="box">
<h1>Hark<span>!</span> — ${escapeHtml(opts.title || "Connexion Twitch")}</h1>
${opts.intro || "<p>Clique sur le bouton, connecte-toi à Twitch si besoin, puis vérifie que ce code s'affiche et valide :</p>"}
<div class="code">${code}</div>
<a class="btn" href="${link}" target="_blank" rel="noopener">Ouvrir Twitch pour valider</a>${opts.copyLink ? `<button class="copy" id="copy-link" data-link="${link}">Copier le lien</button>` : ""}
<p id="state">En attente de ta validation sur Twitch…</p>
</div>
<script nonce="${nonce}">
const state = document.getElementById("state");
const copyBtn = document.getElementById("copy-link");
if (copyBtn) copyBtn.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(copyBtn.dataset.link); copyBtn.textContent = "✓ Copié"; } catch { copyBtn.textContent = "Copie impossible"; }
});
const timer = setInterval(async () => {
  try {
    const s = await fetch(${JSON.stringify(statusUrl)}).then(r => r.json());
    if (s.status === "done") { clearInterval(timer); state.textContent = "✓ Compte connecté ! Retour à l'accueil…"; setTimeout(() => location.href = ${JSON.stringify(back)}, 1200); }
    else if (s.status === "error") { clearInterval(timer); state.innerHTML = '<span class="err">' + s.error.replace(/[<>&]/g, "") + '</span> <a href=${JSON.stringify(retryUrl)}>Recommencer</a>'; }
  } catch {}
}, 2000);
</script></body></html>`;
}

// Page plein écran d'une mise en page (source navigateur d'OBS, 1920×1080, fond transparent).
function scenePage(id) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Scène Hark!</title>
<link rel="stylesheet" href="/assets/scene/scene.css"></head>
<body data-scene="${escapeHtml(id)}"><div id="stage"></div>
<script src="/assets/scene/scene.js"></script></body></html>`;
}

module.exports = { createPages, devicePage, scenePage, escapeHtml };
