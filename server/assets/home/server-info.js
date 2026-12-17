// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Paramètres, onglet « Serveur » : état et dossiers du cœur de Hark! (aucun plugin ne peut le modifier).
(() => {
  const { $, el, get } = HarkDom;
  const OBS = { off: "désactivé", connecting: "connexion…", connected: "✓ connecté", unreachable: "injoignable", password: "mot de passe requis", "auth-failed": "mot de passe refusé", unsupported: "OBS trop ancien" };

  async function load() {
    const box = $("server-info");
    let st, info, list, obs;
    try { [st, info, list, obs] = await Promise.all([get("/api/status"), get("/api/server"), get("/api/plugins"), get("/api/obs")]); }
    catch { return box.replaceChildren(el("p", { class: "sub", text: "Serveur injoignable." })); }
    const active = list.filter((p) => p.status === "active");
    const mem = active.reduce((n, p) => n + (p.memory || 0), 0);
    const line = (label, value, href, action) => el("div", { class: "line" }, [el("b", { text: label }), el("span", {}, [value]), ...(href ? [el("a", { href, text: action })] : [])]);
    const code = (v) => el("code", { text: String(v) });
    const bot = st.bot && st.bot.connected ? (st.bot.enabled ? "✓ " + st.bot.login : st.bot.login + " (désactivé)") : "aucun (Hark! écrit avec ton compte)";
    box.replaceChildren(
      line("Version", "Hark! " + info.version, "#about", "Mises à jour"),
      line("Compte Twitch", st.connected ? "✓ " + st.login : "non connecté", "/auth", st.connected ? "Reconnecter" : "Connecter"),
      line("Temps réel (EventSub)", st.eventSub),
      line("Bot du chat", bot, "#bot", "Régler"),
      line("OBS (WebSocket)", (OBS[obs.state] || obs.state) + (obs.state === "connected" && obs.version?.obs ? " · OBS " + obs.version.obs : ""), "#obs", "Régler"),
      line("Outils actifs", `${active.length} / ${list.length}` + (mem ? ` · ${Math.round(mem / 1048576)} Mo` : ""), "#plugins", "Gérer"),
      line("Port", code(info.port)),
      line("Données", code(info.dataDir)),
      line("Outils", code(info.pluginsDir)),
    );
  }
  const show = () => { if (!$("server-pane").hidden) load(); };
  window.addEventListener("hark-tab", show);
  show();
})();
