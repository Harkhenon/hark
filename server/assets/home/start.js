// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Accueil : « Mise en route » (la prochaine étape en une ligne, qui ouvre l'assistant ; masquée une fois finie ou à la demande), boîtes
// des outils, et page « Connexions » (Twitch, OBS, bot du chat, pseudos exclus : état et lien vers leurs réglages).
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
    if (shown("plugin-boxes")) refreshBoxes(); // un outil a pu être activé ou mis en pause entre-temps
    if (shown("setup")) refreshSetup();
    if (shown("connexions-list")) refreshConnexions();
  });

  // --- Mise en route ---------------------------------------------------------------------
  async function refreshSetup() {
    const box = $("setup");
    if (!box) return;
    if (store.get("hark-setup-hidden") === "1") { box.hidden = true; return; }
    const { done: all } = await HarkAssistant.state();
    const steps = [
      { title: "Connecter ton compte Twitch", help: "Pour recevoir les follows, subs, messages du chat…" },
      { title: "Relier OBS", help: "Pour voir ton live ici et ajouter les outils dans tes scènes en un clic." },
      { title: "Choisir tes outils", help: "Active ceux qui te servent, mets les autres en pause, épingle tes favoris." },
      { title: "Ajouter un outil dans ta scène", help: "Les alertes, le chat… s'affichent dans OBS comme une source Navigateur." },
    ].map((s, i) => ({ ...s, done: all[i] }));
    const done = steps.filter((s) => s.done).length;
    // Le bouton « Connecter Twitch » de la barre du haut ferait doublon avec la première étape.
    const heroAuth = document.getElementById("top-auth");
    if (heroAuth) heroAuth.hidden = done < steps.length && !steps[0].done;
    if (done === steps.length) { box.hidden = true; return; }
    const next = steps.find((s) => !s.done), left = steps.length - done;
    const hide = el("button", { type: "button", class: "btn small ghost", text: "Masquer" });
    hide.addEventListener("click", () => { store.set("hark-setup-hidden", "1"); box.hidden = true; if (heroAuth) heroAuth.hidden = false; });
    const go = el("button", { type: "button", class: "btn small primary", text: "Ouvrir l'assistant" });
    go.addEventListener("click", () => HarkAssistant.open(steps.indexOf(next)));
    const key = next.title + left;
    if (box.dataset.step !== key) { // redessiné seulement si l'étape change (le focus reste en place)
      box.dataset.step = key;
      box.replaceChildren(
        el("p", {}, [el("b", { text: `Encore ${left} étape${left > 1 ? "s" : ""} : ` }), next.title.charAt(0).toLowerCase() + next.title.slice(1) + ". ", el("small", { text: next.help })]),
        go, hide,
      );
    }
    box.hidden = false;
  }

  // --- Boîtes des plugins sur l'accueil (homePanel) : une par plugin actif qui en déclare une, ajoutées ou retirées
  // dès qu'un outil est activé ou mis en pause (sans recharger les pages déjà ouvertes).
  function syncPluginBoxes(list) {
    const host = $("plugin-boxes"); // en attente ; assets/home/layout.js les range dans la grille
    if (!host) return;
    const wanted = list.filter((p) => p.status === "active" && p.homePanel);
    for (const d of document.querySelectorAll("details.plugin-box")) if (!wanted.some((p) => "plugin-" + p.id === d.dataset.box)) d.remove();
    for (const p of wanted) {
      const id = "plugin-" + p.id;
      if (!document.querySelector(`details.plugin-box[data-box="${CSS.escape(id)}"]`)) {
        const d = el("details", { class: "home-box plugin-box", "data-box": id }, [
          el("summary", {}, [el("h2", { text: p.homePanel.title })]),
          el("iframe", { class: "home-frame", src: p.homePanel.url + "?home=1", title: p.homePanel.title, loading: "lazy", style: `height:${p.homePanel.height}px` }),
        ]);
        const saved = store.get(BOX_KEY(id));
        d.open = saved === null ? true : saved === "1";
        host.append(d);
      }
    }
    window.HarkLayout?.render();
  }

  async function refreshBoxes() {
    try { syncPluginBoxes(await get("/api/plugins")); } catch {}
  }

  // --- Connexions -------------------------------------------------------------------------
  async function refreshConnexions() {
    const box = $("connexions-list");
    if (!box) return;
    const [status, obs, excluded] = await Promise.all([get("/api/status").catch(() => null), get("/api/obs").catch(() => null), get("/api/excluded").catch(() => null)]);
    const card = (icon, title, state, ok, help, actions) => el("div", { class: "conn-card panel-card" + (ok ? " ok" : "") }, [
      el("div", { class: "conn-head" }, [el("span", { class: "conn-icon", "aria-hidden": "true", "data-icon": icon }), el("b", { text: title }),
        el("span", { class: "conn-state " + (ok ? "ok" : "ko"), text: state })]),
      el("p", { class: "sub", text: help }),
      el("div", { class: "row" }, actions),
    ]);
    const tw = status?.connected;
    const missing = status?.missingScopes?.length;
    const refused = tw ? status.refused || [] : [];
    const twitch = card("video", "Twitch", tw ? (missing ? "Autorisations à compléter" : refused.length ? "Événements non reçus" : "Connecté") : "Non connecté", tw && !missing && !refused.length,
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
    const n = excluded?.names.length || 0;
    const excludedCard = card("ban", "Bots et pseudos exclus", n ? `${n} pseudo${n > 1 ? "s" : ""}` : "Personne", true,
      "Ces comptes ne sont pas comptés ni cités par Hark! et ses outils : générique de fin, jeux, votes, résumé du live…",
      [el("a", { class: "btn small", href: "#excluded", text: "Modifier la liste" })]);
    // Événements qu'un outil attend mais que Twitch n'envoie pas : dits clairement, pas seulement dans le journal.
    if (refused.length) twitch.querySelector(".sub").after(el("ul", { class: "conn-refused" },
      refused.map((r) => el("li", {}, [el("b", { text: r.label[0].toUpperCase() + r.label.slice(1) }), " : " + r.reason + "."]))));
    HarkDom.keepFocus(box, () => box.replaceChildren(twitch, obsCard, botCard, excludedCard));
  }

  // --- Message de bienvenue (« GG pseudo, tout est prêt ») : se ferme d'une croix, revient depuis Apparence ---
  // Masqué d'office, celui d'un thème aussi (depuis la 0.7.8 : la place va aux conteneurs de l'accueil) ; il revient
  // depuis Paramètres › Apparence. Nouvelle clé : un ancien choix « affiché » ne le fait pas revenir.
  // Bandeau d'un thème : tout son emplacement (sa classe est libre).
  const hero = document.querySelector('[data-pane="dashboard"] .theme-slot[data-slot="home.hero"]') || document.querySelector('[data-pane="dashboard"] .hero');
  const heroBox = $("show-hero");
  const showHero = (on) => {
    store.set("hark-hero-shown", on ? "1" : "0");
    if (hero) hero.hidden = !on;
    if (heroBox) heroBox.checked = on;
  };
  if (hero?.matches(".hero")) {
    const close = el("button", { type: "button", class: "hero-close", title: "Masquer ce message (il revient depuis Apparence)", "aria-label": "Masquer le message de bienvenue", text: "×" });
    close.addEventListener("click", () => showHero(false));
    hero.append(close);
  }
  const heroShown = store.get("hark-hero-shown") === "1";
  if (hero) hero.hidden = !heroShown;
  if (heroBox) heroBox.checked = heroShown;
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
    refreshBoxes();
    if (shown("connexions-list")) refreshConnexions();
  });
  // OBS et Twitch peuvent changer pendant que l'accueil est ouvert.
  setInterval(() => {
    if (document.hidden) return;
    if (shown("setup")) refreshSetup();
    if (shown("connexions-list")) refreshConnexions();
  }, 10000);
})();
