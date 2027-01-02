// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Boîte « Infos du stream » de l'accueil : une mini-carte par pré-réglage (jaquette, nom, bouton « Régler » qui l'envoie
// sur Twitch). Ajouter ou modifier un pré-réglage ouvre la page complète (infos.html) dans le panel.
(() => {
  const $ = (id) => document.getElementById(id);
  const CORE = location.protocol + "//localhost:" + location.port;
  const PAGE = CORE + "/panel#" + encodeURIComponent("plugin:infos-stream:infos");
  const AUTO = { online: ["play", "Envoyé au début du live"], offline: ["square", "Envoyé à la fin du live"] };
  const el = (tag, props = {}, ...children) => {
    const { icon, label, ...rest } = props;
    const e = Object.assign(document.createElement(tag), rest);
    if (icon) e.dataset.icon = icon;
    if (label) e.setAttribute("aria-label", label);
    e.append(...children);
    return e;
  };

  let state = null; // { connected, canEdit, info } (/api/state)
  let presets = [];
  let sending = null; // id du pré-réglage en cours d'envoi

  const postHeight = () => {
    if (parent !== window) parent.postMessage({ type: "hark:height", height: Math.ceil($("app").getBoundingClientRect().bottom) + 4 }, CORE);
  };
  new ResizeObserver(postHeight).observe($("app"));

  // Dit à infos.html quoi ouvrir : un nouveau pré-réglage, ou celui à modifier (même origine, lu une fois).
  const goTo = (what) => () => { try { localStorage.setItem("infos-stream:ouvrir", what); } catch {} };
  $("add").href = PAGE;
  $("add").addEventListener("click", goTo("nouveau"));

  function setStatus(text, kind) {
    $("status").textContent = text || "";
    $("status").className = "hark-status" + (kind ? " " + kind : "");
  }

  function card(p) {
    const on = InfosStream.matches(p, state.info);
    const cover = el("div", { className: "cover", icon: p.game ? "gamepad-2" : "message-circle" });
    if (p.game?.boxArt) cover.append(el("img", { alt: "", loading: "lazy", src: p.game.boxArt.replace("{width}", 180).replace("{height}", 240) }));
    const auto = p.scene ? ["clapperboard", `Envoyé en passant sur la scène « ${p.scene} »`] : AUTO[p.live];
    if (auto) cover.append(el("span", { className: "auto", icon: auto[0], title: auto[1], label: auto[1] }));
    const edit = el("a", { className: "edit", href: PAGE, target: "_top", icon: "pencil", title: "Modifier ce pré-réglage", label: `Modifier le pré-réglage ${p.name}` });
    edit.addEventListener("click", goTo(p.id));
    cover.append(edit);
    const set = el("button", {
      type: "button", className: "btn small" + (on ? "" : " primary"), disabled: on || !!sending || !state.canEdit,
      textContent: sending === p.id ? "Envoi…" : on ? "En place" : "Régler",
      title: on ? "Tes infos sur Twitch correspondent à ce pré-réglage" : "Envoyer ce pré-réglage sur Twitch", label: on ? `${p.name} : en place` : `Régler sur ${p.name}`,
    });
    set.addEventListener("click", () => send(p));
    return el("li", { className: "preset" + (on ? " on" : ""), title: [p.name, p.title, p.game?.name].filter(Boolean).join("\n") }, cover, el("b", { textContent: p.name }), set);
  }

  function notice(text, link) {
    $("notice").hidden = !text;
    $("notice").replaceChildren(text || "", ...(text && link ? [el("a", { className: "btn primary small", href: CORE + "/auth", target: "_top", textContent: link })] : []));
  }

  function render() {
    $("app").setAttribute("aria-busy", "false");
    const ready = !!state?.connected && !!state.info;
    $("presets").hidden = !ready || !presets.length;
    if (!state?.connected) notice("Connecte ton compte Twitch pour régler les infos de ton live.", "Connecter Twitch");
    else if (!state.info) notice("Infos de la chaîne introuvables sur Twitch. Réessaie dans un instant.");
    else if (!state.canEdit) notice("Twitch doit t'autoriser à changer ces infos depuis Hark!.", "Reconnecter Twitch");
    else if (!presets.length) notice("Un pré-réglage garde le titre, la catégorie et les tags d'un live, pour les remettre d'un clic : un par jeu, un pour discuter…");
    else notice("");
    if (ready) $("presets").replaceChildren(...presets.map(card));
    gameBox();
    postHeight();
  }

  // Jeu lancé : sa catégorie (ou le pré-réglage qui l'a), à confirmer d'un clic.
  let playing = null;
  const gameBox = () => InfosStream.gameCard($("game"), state?.canEdit ? playing : null, {
    profile: (g) => { const p = presets.find((x) => x.id === g.profile.id); if (p) send(p); },
    category: (g) => act("game/apply", `✓ Catégorie « ${g.category.name} » envoyée sur Twitch.`),
    later: () => act("game/later", ""),
  }, !!sending);
  async function loadGame() {
    try { playing = (await Hark.api("game")).proposal; } catch { playing = null; }
    gameBox(); postHeight();
  }
  async function act(route, done) {
    if (sending) return;
    sending = route;
    setStatus("");
    render();
    try {
      const r = await Hark.api(route, {});
      if (r.info) state = r;
      setStatus(done, "ok");
    } catch (err) { setStatus(String(err.message || err), "err"); }
    sending = null;
    render();
    loadGame();
  }

  async function send(p) {
    if (sending) return;
    sending = p.id;
    setStatus("");
    render();
    try {
      state = await Hark.api("profiles/apply", { id: p.id });
      setStatus(`✓ « ${p.name} » envoyé sur Twitch.`, "ok");
    } catch (err) { setStatus(String(err.message || err), "err"); }
    sending = null;
    render();
    loadGame();
  }

  Hark.on("info", (s) => { state = s; render(); loadGame(); });
  Hark.on("profiles", (list) => { presets = list || []; render(); loadGame(); });
  Hark.on("game", loadGame);
  Hark.on("profile-applied", (e) => { if (e && !e.ok) setStatus(`« ${e.name} » n'a pas pu être envoyé. ${e.error}`, "err"); });

  Promise.all([Hark.api("state"), Hark.api("profiles")])
    .then(([s, r]) => { state = s; presets = r.profiles || []; render(); loadGame(); })
    .catch((err) => notice("Infos indisponibles : " + (err.message || err)));
})();
