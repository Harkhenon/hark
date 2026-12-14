// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Accueil : « Mise en route » (4 étapes, masquée une fois finie ou à la demande), actions rapides,
// et page « Connexions » (Twitch, OBS, bot du chat : état et lien vers leurs réglages).
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, children = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  };
  // Volet de l'accueil affiché (le bloc lui-même peut être masqué : c'est le volet qui compte).
  const shown = (id) => { const p = $(id)?.closest(".home-pane"); return !!p && !p.hidden; };
  const BOX_KEY = (id) => "hark-box:" + id; // boîte de l'accueil ouverte (1) ou fermée (0)
  const get = (url) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const OBS_STATES = {
    off: ["⚪", "Désactivée", "La connexion à OBS est coupée dans ses réglages."],
    connecting: ["🟡", "Connexion…", "Hark! cherche OBS sur cet ordinateur."],
    connected: ["🟢", "Connecté", ""],
    unreachable: ["🟠", "OBS injoignable", "OBS est fermé, ou son serveur WebSocket n'est pas activé."],
    password: ["🟠", "Mot de passe requis", "Colle le mot de passe du serveur WebSocket d'OBS."],
    "auth-failed": ["🔴", "Mot de passe refusé", "Recopie le mot de passe du serveur WebSocket d'OBS."],
    unsupported: ["🔴", "OBS trop ancien", "Il faut OBS 28 ou plus récent."],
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
    const next = steps.findIndex((s) => !s.done);
    const hide = el("button", { type: "button", class: "btn small ghost", text: "Masquer" });
    hide.addEventListener("click", (e) => { e.preventDefault(); store.set("hark-setup-hidden", "1"); box.hidden = true; if (heroAuth) heroAuth.hidden = false; });
    box.replaceChildren(
      el("summary", { class: "setup-head" }, [
        el("h2", { text: "Mise en route" }),
        el("span", { class: "setup-count", text: `${done} sur ${steps.length}` }),
        hide,
      ]),
      el("div", { class: "setup-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(steps.length), "aria-valuenow": String(done), "aria-label": "Mise en route" },
        [el("i", { style: `width:${(100 * done) / steps.length}%` })]),
      el("ol", { class: "setup-steps" }, steps.map((s, i) => el("li", { class: s.done ? "done" : i === next ? "next" : "" }, [
        el("span", { class: "setup-dot", "aria-hidden": "true", text: s.done ? "✓" : String(i + 1) }),
        el("div", { class: "setup-text" }, [el("b", { text: s.title }), s.done ? null : el("span", { text: s.help })]),
        s.done ? el("span", { class: "sr-only", text: "fait" }) : el("a", { class: "btn small" + (i === next ? " primary" : ""), href: s.action[1], text: s.action[0] }),
      ]))),
    );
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
          el("summary", {}, [el("h2", { text: p.homePanel.icon + " " + p.homePanel.title })]),
          el("div", { class: "panel-card home-frame-card" }, [
            el("iframe", { class: "home-frame", src: p.homePanel.url + "?home=1", title: p.homePanel.title, loading: "lazy", style: `height:${p.homePanel.height}px` }),
          ]),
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
          const r = await fetch("/api/plugins/quick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plugin: p.id, action: a.id }) });
          if (!r.ok) throw new Error(await r.text());
        } catch (err) { window.HarkShell?.toast?.("⚠️", p.name, err.message); }
        finally { setTimeout(() => { b.disabled = false; }, 800); }
      });
      acts.push(b);
    }
    const alerts = on("alertes");
    if (alerts && window.HarkTest) {
      const b = el("button", { type: "button", class: "btn", text: "🧪 Tester une alerte" });
      b.addEventListener("click", () => HarkTest.open({ plugin: "alertes", name: alerts.name, icon: alerts.icon }));
      acts.push(b);
    }
    if (alerts) acts.push(el("a", { class: "btn", href: "/panel#" + encodeURIComponent("plugin:alertes:" + alerts.panel[0].id), text: "🎉 Régler les alertes" }));
    acts.push(el("a", { class: "btn", href: "#sources", text: "🎬 Ajouter dans OBS" }));
    acts.push(el("a", { class: "btn", href: "#plugins", text: "🧩 Mes outils" }));
    acts.push(el("a", { class: "btn", href: "#backup", text: "💾 Sauvegarder mes réglages" }));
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
      el("div", { class: "conn-head" }, [el("span", { class: "conn-icon", "aria-hidden": "true", text: icon }), el("b", { text: title }),
        el("span", { class: "conn-state " + (ok ? "ok" : "ko"), text: state })]),
      el("p", { class: "sub", text: help }),
      el("div", { class: "row" }, actions),
    ]);
    const tw = status?.connected;
    const missing = status?.missingScopes?.length;
    const twitch = card("🟣", "Twitch", tw ? (missing ? "Autorisations à compléter" : "Connecté") : "Non connecté", tw && !missing,
      tw ? `Compte ${status.login} · temps réel : ${status.eventSub}.` : "Sans Twitch, les outils ne reçoivent ni follows, ni subs, ni messages du chat.",
      [el("a", { class: "btn small" + (tw && !missing ? "" : " primary"), href: "/auth", text: tw ? (missing ? "Reconnecter pour les accorder" : "Reconnecter") : "Connecter Twitch" })]);
    const os = OBS_STATES[obs?.state] || ["🟠", obs?.state || "Inconnu", ""];
    const obsCard = card("🎥", "OBS", os[1], obs?.state === "connected",
      obs?.state === "connected" ? `OBS ${obs.version?.obs || ""}${obs.scene ? " · scène « " + obs.scene + " »" : ""}.` : os[2] || "",
      [el("a", { class: "btn small" + (obs?.state === "connected" ? "" : " primary"), href: "#obs", text: obs?.state === "connected" ? "Réglages" : "Relier OBS" })]);
    const bot = status?.bot || {};
    const botCard = card("🤖", "Bot du chat", bot.connected ? (bot.enabled ? "Actif : " + bot.login : "Connecté, pas utilisé") : "Facultatif", true,
      bot.connected ? "Hark! peut écrire dans le chat avec ce second compte." : "Sans bot, Hark! écrit dans le chat avec ton compte. Tu peux régler le style de ses messages.",
      [el("a", { class: "btn small", href: "#bot", text: "Réglages" })]);
    box.replaceChildren(twitch, obsCard, botCard);
  }

  // --- Message de bienvenue (« GG pseudo, tout est prêt ») : se ferme d'une croix, revient depuis Apparence ---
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
  showHero(store.get("hark-hero-hidden") !== "1");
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
