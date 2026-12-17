// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Accueil : « Mise en route » (la prochaine étape en une ligne, masquée une fois finie ou à la demande), actions rapides,
// et page « Connexions » (Twitch, OBS, bot du chat : état et lien vers leurs réglages).
(() => {
  const { $, el, get, post, toast } = HarkDom;
  // Volet de l'accueil affiché (le bloc lui-même peut être masqué : c'est le volet qui compte).
  const shown = (id) => { const p = $(id)?.closest(".home-pane"); return !!p && !p.hidden; };
  const BOX_KEY = (id) => "hark-box:" + id; // boîte de l'accueil ouverte (1) ou fermée (0)
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const OBS_STATES = {
    off: ["Désactivée", "La connexion à OBS est coupée dans ses réglages."],
    connecting: ["Connexion…", "Hark! cherche OBS sur cet ordinateur."],
    connected: ["Connecté", ""],
    unreachable: ["OBS injoignable", "OBS est fermé, ou son serveur WebSocket n'est pas activé."],
    password: ["Mot de passe requis", "Colle le mot de passe du serveur WebSocket d'OBS."],
    "auth-failed": ["Mot de passe refusé", "Recopie le mot de passe du serveur WebSocket d'OBS."],
    unsupported: ["OBS trop ancien", "Il faut OBS 28 ou plus récent."],
  };

  // Le premier passage sur « Mes outils » compte comme l'étape « Choisir tes outils ».
  window.addEventListener("hark-tab", () => {
    if (location.hash === "#plugins") store.set("hark-setup-tools", "1");
    if (shown("quick")) renderQuick(); // un outil a pu être activé ou mis en pause entre-temps
    if (shown("setup")) refreshSetup();
    if (shown("connexions-list")) refreshConnexions();
  });

  // --- Mise en route ---------------------------------------------------------------------
  async function refreshSetup() {
    const box = $("setup");
    if (!box) return;
    if (store.get("hark-setup-hidden") === "1") { box.hidden = true; return; }
    const [status, obs, sources] = await Promise.all([
      get("/api/status").catch(() => null),
      get("/api/obs").catch(() => null),
      window.HarkSources ? HarkSources.state().catch(() => null) : null,
    ]);
    const steps = [
      { done: !!status?.connected, title: "Connecter ton compte Twitch", help: "Pour recevoir les follows, subs, messages du chat…", action: ["Connecter Twitch", "/auth"] },
      { done: obs?.state === "connected", title: "Relier OBS", help: "Pour voir ton live ici et ajouter les outils dans tes scènes en un clic.", action: ["Relier OBS", "#obs"] },
      { done: store.get("hark-setup-tools") === "1", title: "Choisir tes outils", help: "Active ceux qui te servent, mets les autres en pause, épingle tes favoris.", action: ["Voir mes outils", "#plugins"] },
      { done: !!sources?.plugins?.some((p) => p.used.length), title: "Ajouter un outil dans ta scène", help: "Les alertes, le chat… s'affichent dans OBS comme une source Navigateur.", action: ["Ajouter dans OBS", "#sources"] },
    ];
    const done = steps.filter((s) => s.done).length;
    // Le bouton « Connecter Twitch » de la barre du haut ferait doublon avec la première étape.
    const heroAuth = document.getElementById("top-auth");
    if (heroAuth) heroAuth.hidden = done < steps.length && !steps[0].done;
    if (done === steps.length) { box.hidden = true; return; }
    const next = steps.find((s) => !s.done), left = steps.length - done;
    const hide = el("button", { type: "button", class: "btn small ghost", text: "Masquer" });
    hide.addEventListener("click", () => { store.set("hark-setup-hidden", "1"); box.hidden = true; if (heroAuth) heroAuth.hidden = false; });
    const key = next.title + left;
    if (box.dataset.step !== key) { // redessiné seulement si l'étape change (le focus reste en place)
      box.dataset.step = key;
      box.replaceChildren(
        el("p", {}, [el("b", { text: `Encore ${left} étape${left > 1 ? "s" : ""} : ` }), next.title.charAt(0).toLowerCase() + next.title.slice(1) + ". ", el("small", { text: next.help })]),
        el("a", { class: "btn small primary", href: next.action[1], text: next.action[0] }), hide,
      );
    }
    box.hidden = false;
  }

  // --- Actions rapides --------------------------------------------------------------------
  // --- Boîtes des plugins sur l'accueil (homePanel) : une par plugin actif qui en déclare une, ajoutées ou retirées
  // dès qu'un outil est activé ou mis en pause (sans recharger les pages déjà ouvertes).
  function syncPluginBoxes(list) {
    const host = $("plugin-boxes");
    if (!host) return;
    const wanted = list.filter((p) => p.status === "active" && p.homePanel);
    for (const d of [...host.children]) if (!wanted.some((p) => "plugin-" + p.id === d.dataset.box)) d.remove();
    wanted.forEach((p, i) => {
      const id = "plugin-" + p.id;
      let d = host.querySelector(`details[data-box="${CSS.escape(id)}"]`);
      if (!d) {
        d = el("details", { class: "home-box plugin-box", "data-box": id }, [
          el("summary", {}, [el("h2", { text: p.homePanel.title })]),
          el("iframe", { class: "home-frame", src: p.homePanel.url + "?home=1", title: p.homePanel.title, loading: "lazy", style: `height:${p.homePanel.height}px` }),
        ]);
        const saved = store.get(BOX_KEY(id));
        d.open = saved === null ? true : saved === "1";
      }
      if (host.children[i] !== d) host.insertBefore(d, host.children[i] || null);
    });
  }

  async function renderQuick() {
    const box = $("quick-row");
    if (!box) return;
    let list = [];
    try { list = await get("/api/plugins"); } catch {}
    syncPluginBoxes(list);
    const on = (id) => list.find((p) => p.id === id && p.status === "active");
    const acts = [];
    // Boutons proposés par les outils actifs (hark.home.actions), par exemple les profils d'Infos de stream.
    for (const p of list) for (const a of p.status === "active" ? p.quick || [] : []) {
      const b = el("button", { type: "button", class: "btn", title: a.title || `${p.name} : ${a.label}`, text: `${a.icon || p.icon} ${a.label}` });
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          await post("/api/plugins/quick", { plugin: p.id, action: a.id });
        } catch (err) { toast("triangle-exclamation-point", p.name, err.message); }
        finally { setTimeout(() => { b.disabled = false; }, 800); }
      });
      acts.push(b);
    }
    const alerts = on("alertes");
    if (alerts && window.HarkTest) {
      const b = el("button", { type: "button", class: "btn", "data-icon": "flask-conical", text: "Tester une alerte" });
      b.addEventListener("click", () => HarkTest.open({ plugin: "alertes", name: alerts.name, icon: alerts.icon }));
      acts.push(b);
    }
    if (alerts) acts.push(el("a", { class: "btn", href: "/panel#" + encodeURIComponent("plugin:alertes:" + alerts.panel[0].id), "data-icon": "party-popper", text: "Régler les alertes" }));
    acts.push(el("a", { class: "btn", href: "#sources", "data-icon": "clapperboard", text: "Ajouter dans OBS" }));
    acts.push(el("a", { class: "btn", href: "#plugins", "data-icon": "puzzle", text: "Mes outils" }));
    acts.push(el("a", { class: "btn", href: "#backup", "data-icon": "save", text: "Sauvegarder mes réglages" }));
    box.replaceChildren(...acts);
  }

  // Un outil change ses boutons (profil ajouté, renommé…) : le bloc se redessine.
  try { window.HarkShell?.events?.().addEventListener("quick", () => { if (shown("quick")) renderQuick(); }); } catch {}

  // --- Connexions -------------------------------------------------------------------------
  async function refreshConnexions() {
    const box = $("connexions-list");
    if (!box) return;
    const [status, obs] = await Promise.all([get("/api/status").catch(() => null), get("/api/obs").catch(() => null)]);
    const card = (icon, title, state, ok, help, actions) => el("div", { class: "conn-card panel-card" + (ok ? " ok" : "") }, [
      el("div", { class: "conn-head" }, [el("span", { class: "conn-icon", "aria-hidden": "true", "data-icon": icon }), el("b", { text: title }),
        el("span", { class: "conn-state " + (ok ? "ok" : "ko"), text: state })]),
      el("p", { class: "sub", text: help }),
      el("div", { class: "row" }, actions),
    ]);
    const tw = status?.connected;
    const missing = status?.missingScopes?.length;
    const twitch = card("video", "Twitch", tw ? (missing ? "Autorisations à compléter" : "Connecté") : "Non connecté", tw && !missing,
      tw ? `Compte ${status.login} · temps réel : ${status.eventSub}.` : "Sans Twitch, les outils ne reçoivent ni follows, ni subs, ni messages du chat.",
      [el("a", { class: "btn small" + (tw && !missing ? "" : " primary"), href: "/auth", text: tw ? (missing ? "Reconnecter pour les accorder" : "Reconnecter") : "Connecter Twitch" })]);
    const os = OBS_STATES[obs?.state] || [obs?.state || "Inconnu", ""];
    const obsCard = card("clapperboard", "OBS", os[0], obs?.state === "connected",
      obs?.state === "connected" ? `OBS ${obs.version?.obs || ""}${obs.scene ? " · scène « " + obs.scene + " »" : ""}.` : os[1] || "",
      [el("a", { class: "btn small" + (obs?.state === "connected" ? "" : " primary"), href: "#obs", text: obs?.state === "connected" ? "Réglages" : "Relier OBS" })]);
    const bot = status?.bot || {};
    const botCard = card("bot", "Bot du chat", bot.connected ? (bot.enabled ? "Actif : " + bot.login : "Connecté, pas utilisé") : "Facultatif", true,
      bot.connected ? "Hark! peut écrire dans le chat avec ce second compte." : "Sans bot, Hark! écrit dans le chat avec ton compte. Tu peux régler le style de ses messages.",
      [el("a", { class: "btn small", href: "#bot", text: "Réglages" })]);
    box.replaceChildren(twitch, obsCard, botCard);
  }

  // --- Message de bienvenue (« GG pseudo, tout est prêt ») : se ferme d'une croix, revient depuis Apparence ---
  // Celui de Hark! est masqué d'office (l'accueil va droit au live) ; celui d'un thème s'affiche, sauf choix contraire.
  const hero = document.querySelector('[data-pane="dashboard"] .hero');
  const heroBox = $("show-hero");
  const showHero = (on) => {
    store.set("hark-hero-hidden", on ? "0" : "1");
    if (hero) hero.hidden = !on;
    if (heroBox) heroBox.checked = on;
  };
  if (hero) {
    const close = el("button", { type: "button", class: "hero-close", title: "Masquer ce message (il revient depuis Apparence)", "aria-label": "Masquer le message de bienvenue", text: "×" });
    close.addEventListener("click", () => showHero(false));
    hero.append(close);
  }
  const heroChoice = store.get("hark-hero-hidden");
  if (hero) hero.hidden = heroChoice ? heroChoice === "1" : !hero.closest(".theme-slot");
  if (heroBox) heroBox.checked = hero ? !hero.hidden : heroChoice === "0";
  if (heroBox) heroBox.addEventListener("change", () => showHero(heroBox.checked));

  // --- Pages des plugins sur l'accueil (homePanel) : la page donne sa hauteur, pour éviter une barre de défilement ---
  window.addEventListener("message", (e) => {
    if (!e.data || e.data.type !== "hark:height") return;
    for (const f of document.querySelectorAll("iframe.home-frame")) {
      if (f.contentWindow !== e.source) continue;
      const h = Math.round(Number(e.data.height));
      if (h >= 40 && h <= 3000) f.style.height = h + "px";
    }
  });

  // --- Boîtes dépliables de l'accueil : chacune retient si elle est ouverte ou fermée ---
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (d instanceof HTMLDetailsElement && d.matches("details.home-box[data-box]")) store.set(BOX_KEY(d.dataset.box), d.open ? "1" : "0");
  }, true); // (« toggle » ne remonte pas : écouté à la descente)
  for (const d of document.querySelectorAll("details.home-box[data-box]")) {
    const saved = store.get(BOX_KEY(d.dataset.box));
    if (saved !== null) d.open = saved === "1";
  }

  window.addEventListener("load", () => {
    refreshSetup();
    renderQuick();
    if (shown("connexions-list")) refreshConnexions();
  });
  // OBS et Twitch peuvent changer pendant que l'accueil est ouvert.
  setInterval(() => {
    if (document.hidden) return;
    if (shown("setup")) refreshSetup();
    if (shown("connexions-list")) refreshConnexions();
  }, 10000);
})();
