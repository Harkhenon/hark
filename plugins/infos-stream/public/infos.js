// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Page « Infos de stream » (onglet du panel ; la boîte de l'accueil est dans accueil.js) : formulaire relié à /api/state, /api/search,
// /api/tags et /api/save du plugin. Rien n'est envoyé à Twitch avant « Enregistrer ».
(() => {
  const $ = (id) => document.getElementById(id);
  const CORE = location.protocol + "//localhost:" + location.port;
  const TAG_RE = /^[\p{L}\p{N}]{1,25}$/u;
  // Langues proposées par Twitch (codes ISO 639-1), noms en français.
  const LANGS = ["fr", "en", "es", "de", "it", "pt", "nl", "ar", "bg", "ca", "cs", "da", "el", "fi", "hi", "hu", "id", "ja", "ko",
    "ms", "no", "pl", "ro", "ru", "sk", "sv", "th", "tl", "tr", "uk", "vi", "zh", "zh-hk", "asl", "other"];
  const langName = (() => {
    let dn = null; try { dn = new Intl.DisplayNames(["fr"], { type: "language" }); } catch {}
    const fixed = { asl: "Langue des signes américaine", other: "Autre", "zh-hk": "Cantonais", no: "Norvégien", tl: "Tagalog" };
    return (c) => { const n = fixed[c] || (dn && dn.of(c)) || c; return n.charAt(0).toUpperCase() + n.slice(1); };
  })();
  const art = (url, w, h) => (url ? url.replace("{width}", w).replace("{height}", h) : "");
  const fmt = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
  // Spectateurs estimés (somme des 100 plus gros lives) : « plus de » quand la catégorie en a davantage.
  const viewersText = (g) => (g.viewers == null ? "" : !g.viewers ? "Personne en live" : (g.capped ? "plus de " : "") + fmt.format(g.viewers) + " spectateur" + (g.viewers > 1 ? "s" : ""));

  let base = null; // infos telles que sur Twitch
  let edit = null; // infos en cours de modification
  let labels = [];
  let login = "";
  let busy = false;
  let canEdit = false;

  // --- Affichage ----------------------------------------------------------------------------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const snapshot = (info) => ({
    title: info.title, game: info.game ? { ...info.game } : null, tags: [...info.tags], language: info.language,
    labels: [...info.labels].sort(), branded: info.branded,
  });
  const dirty = () => !!base && !same({ ...edit, game: edit.game?.id || null }, { ...base, game: base.game?.id || null });

  function notice(text, warn, action) {
    const n = $("notice");
    n.hidden = !text;
    n.className = "si-note" + (warn ? " warn" : "");
    n.replaceChildren(text || "");
    if (action) n.append(action);
  }

  function setStatus(text, kind) {
    const s = $("status");
    s.textContent = text || "";
    s.className = "hark-status" + (kind ? " " + kind : "");
  }

  function refreshButtons() {
    const d = dirty();
    $("save").disabled = busy || !d || !edit.title.trim();
    $("reset").disabled = busy || !d;
    if (d && !busy && $("status").className.indexOf("err") < 0) setStatus("Modifications pas encore envoyées à Twitch.");
    if (!d && !busy && $("status").textContent === "Modifications pas encore envoyées à Twitch.") setStatus("");
  }

  function renderTitle() {
    const n = edit.title.length;
    $("title-count").textContent = n + " / 140";
    $("title-count").classList.toggle("full", n >= 140);
  }

  function renderGame() {
    const g = edit.game;
    const img = $("game-art");
    img.hidden = !g || !g.boxArt;
    if (g && g.boxArt) img.src = art(g.boxArt, 104, 144);
    $("game-input").placeholder = g ? "Change de catégorie…" : "Cherche une catégorie…";
    $("game-sub").textContent = g ? "Catégorie : " + g.name : "Aucune catégorie";
  }

  function renderTags() {
    const box = $("tags");
    box.querySelectorAll(".si-tag").forEach((t) => t.remove());
    for (const t of edit.tags) {
      const x = document.createElement("button");
      x.type = "button";
      x.textContent = "×";
      x.setAttribute("aria-label", "Retirer le tag " + t);
      x.addEventListener("click", () => { edit.tags = edit.tags.filter((y) => y !== t); renderTags(); renderSuggest(); refreshButtons(); $("tag-input").focus(); });
      const chip = document.createElement("span");
      chip.className = "si-tag";
      chip.append(t, x);
      box.insertBefore(chip, $("tag-input"));
    }
    $("tags-count").textContent = edit.tags.length + " / 10";
    $("tags-count").classList.toggle("full", edit.tags.length >= 10);
    $("tag-input").disabled = edit.tags.length >= 10;
    $("tag-input").placeholder = edit.tags.length >= 10 ? "10 tags au maximum" : "Ajoute un tag, puis Entrée";
  }

  let suggestTags = [];
  function renderSuggest() {
    const list = suggestTags.filter((t) => !edit.tags.some((x) => x.toLowerCase() === t.toLowerCase())).slice(0, 8);
    $("tag-suggest").hidden = !list.length || edit.tags.length >= 10;
    $("tag-suggest-title").textContent = "Suggérés pour " + (edit.game?.name || "cette catégorie") + " :";
    $("tag-suggest-list").replaceChildren(...list.map((t) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "si-chip";
      b.textContent = "+ " + t;
      b.setAttribute("aria-label", "Ajouter le tag " + t);
      b.addEventListener("click", () => addTag(t));
      return b;
    }));
  }
  async function loadSuggest() {
    suggestTags = [];
    renderSuggest();
    if (!edit.game) return;
    const id = edit.game.id;
    try {
      const r = await Hark.api("tags?game=" + encodeURIComponent(id) + "&name=" + encodeURIComponent(edit.game.name || "") + "&lang=" + encodeURIComponent(edit.language || ""));
      if (edit.game && edit.game.id === id) { suggestTags = r.tags || []; renderSuggest(); }
    } catch {}
  }

  function renderLabels() {
    const box = $("ccl");
    box.replaceChildren(...labels.map((l) => {
      const locked = l.id === "MatureGame";
      const row = document.createElement("label");
      row.className = "si-check" + (locked ? " locked" : "");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = edit.labels.includes(l.id);
      cb.disabled = locked;
      cb.addEventListener("change", () => {
        edit.labels = cb.checked ? [...edit.labels, l.id].sort() : edit.labels.filter((x) => x !== l.id);
        renderLabelSum(); refreshButtons();
      });
      const txt = document.createElement("span");
      const b = document.createElement("b");
      b.textContent = l.name;
      const small = document.createElement("small");
      small.className = "si-sub";
      small.textContent = locked ? "Réglé par Twitch selon la catégorie (jeu réservé aux adultes)." : l.description;
      txt.append(b, small);
      row.append(cb, txt);
      return row;
    }));
    renderLabelSum();
  }
  function renderLabelSum() {
    const on = labels.filter((l) => edit.labels.includes(l.id)).map((l) => l.name);
    $("ccl-sum").textContent = on.length ? on.join(", ") : "aucune";
  }

  function renderAll() {
    $("title").value = edit.title;
    renderTitle();
    renderGame();
    renderTags();
    const sel = $("language");
    const langs = LANGS.includes(edit.language) ? LANGS : [edit.language, ...LANGS];
    sel.replaceChildren(...langs.map((c) => new Option(langName(c), c)));
    sel.value = edit.language;
    renderLabels();
    $("branded").checked = edit.branded;
    refreshButtons();
    loadSuggest();
  }

  // --- Chargement -----------------------------------------------------------------------------
  function apply(s, keepEdits) {
    document.getElementById("app").setAttribute("aria-busy", "false");
    if (!s || !s.connected) {
      $("form").hidden = true;
      const a = document.createElement("a");
      a.className = "btn primary small"; a.href = CORE + "/auth"; a.target = "_top"; a.textContent = "Connecter Twitch";
      notice("Connecte ton compte Twitch pour régler les infos de ton live.", true, a);
      return;
    }
    if (!s.info) { notice("Infos de la chaîne introuvables sur Twitch. Réessaie dans un instant.", true); return; }
    login = s.info.login;
    labels = s.labels || [];
    const fresh = snapshot(s.info);
    if (keepEdits && dirty() && !same(fresh, base)) {
      base = fresh;
      renderProfiles();
      setStatus("Tes infos ont changé sur Twitch pendant que tu les modifiais : tes changements sont gardés, « Annuler les changements » reprend celles de Twitch.", "err");
      refreshButtons();
      return;
    }
    base = fresh;
    edit = snapshot(s.info);
    canEdit = !!s.canEdit;
    $("form").hidden = false;
    renderProfiles();
    if (!s.canEdit) {
      const a = document.createElement("a");
      a.className = "btn primary small"; a.href = CORE + "/auth"; a.target = "_top"; a.textContent = "Reconnecter Twitch";
      notice("Pour modifier ces infos depuis Hark!, reconnecte ton compte Twitch : Twitch te demandera l'autorisation « gérer les infos de la chaîne ».", true, a);
    } else notice("");
    renderAll();
  }

  async function load() {
    try { apply(await Hark.api("state")); }
    catch (err) { notice("Infos indisponibles : " + (err.message || err), true); }
  }
  Hark.on("info", (s) => { apply(s, true); loadGame(); });
  Hark.on("game", () => loadGame());

  // --- Titre, langue, classification, contenu promotionnel ---------------------------------------
  $("title").addEventListener("input", () => { edit.title = $("title").value; renderTitle(); refreshButtons(); });
  $("language").addEventListener("change", () => { edit.language = $("language").value; refreshButtons(); loadSuggest(); });
  $("branded").addEventListener("change", () => { edit.branded = $("branded").checked; refreshButtons(); });

  // --- Tags -----------------------------------------------------------------------------------
  function addTag(raw) {
    const t = String(raw).trim().replace(/^#/, "");
    if (!t) return;
    if (!TAG_RE.test(t)) { setStatus(`« ${t.slice(0, 30)} » : 25 caractères au plus, lettres et chiffres seulement (pas d'espace ni de symbole).`, "err"); return; }
    if (edit.tags.some((x) => x.toLowerCase() === t.toLowerCase())) { $("tag-input").value = ""; return; }
    if (edit.tags.length >= 10) return;
    edit.tags.push(t);
    $("tag-input").value = "";
    clearTimeout(tagTimer); tagSeq++;
    closeTags();
    setStatus("");
    renderTags(); renderSuggest(); refreshButtons();
  }
  // Complétion pendant la frappe, comme sur Twitch : tags de la catégorie, de ta langue, de Twitch, et les tiens.
  const tagInput = $("tag-input");
  const tagList = $("tag-list");
  let tagResults = [];
  let tagActive = -1;
  let tagTimer = 0;
  let tagSeq = 0;
  function closeTags() {
    tagList.hidden = true; tagResults = []; tagActive = -1;
    tagInput.setAttribute("aria-expanded", "false"); tagInput.removeAttribute("aria-activedescendant");
  }
  function renderTagList() {
    const typed = tagInput.value.trim().replace(/^#/, "");
    // Aucun tag connu : rappeler qu'on peut l'ajouter tel quel (s'il est valide).
    if (!tagResults.length) {
      if (!typed || edit.tags.length >= 10) { closeTags(); return; }
      const li = document.createElement("li");
      li.className = "si-empty";
      li.textContent = TAG_RE.test(typed) ? `Aucun tag connu : Entrée pour ajouter « ${typed} »` : "Lettres et chiffres seulement, sans espace (25 au plus)";
      tagList.replaceChildren(li);
      tagList.hidden = false;
      tagInput.setAttribute("aria-expanded", "false");
      return;
    }
    tagList.replaceChildren(...tagResults.map((t, i) => {
      const li = document.createElement("li");
      li.id = "tag-opt-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === tagActive));
      // Partie tapée mise en évidence (quand elle apparaît telle quelle).
      const at = t.toLowerCase().indexOf(typed.toLowerCase());
      if (typed && at >= 0) {
        const m = document.createElement("mark");
        m.textContent = t.slice(at, at + typed.length);
        li.append(t.slice(0, at), m, t.slice(at + typed.length));
      } else li.textContent = t;
      li.addEventListener("mousedown", (e) => { e.preventDefault(); addTag(t); });
      return li;
    }));
    tagList.hidden = false;
    tagInput.setAttribute("aria-expanded", "true");
    if (tagActive >= 0) tagInput.setAttribute("aria-activedescendant", "tag-opt-" + tagActive); else tagInput.removeAttribute("aria-activedescendant");
  }
  tagInput.addEventListener("input", () => {
    clearTimeout(tagTimer);
    const q = tagInput.value.trim().replace(/^#/, "");
    if (!q) { closeTags(); return; }
    tagTimer = setTimeout(async () => {
      const my = ++tagSeq;
      try {
        const r = await Hark.api("tag-complete?q=" + encodeURIComponent(q) + "&game=" + encodeURIComponent(edit.game?.id || "") + "&lang=" + encodeURIComponent(edit.language || ""));
        if (my !== tagSeq || tagInput.value.trim().replace(/^#/, "") !== q) return;
        tagResults = (r.tags || []).filter((t) => !edit.tags.some((x) => x.toLowerCase() === t.toLowerCase()));
        tagActive = -1;
        renderTagList();
      } catch { if (my === tagSeq) closeTags(); }
    }, 150);
  });
  tagInput.addEventListener("keydown", (e) => {
    const open = !tagList.hidden && tagResults.length;
    if (open && e.key === "ArrowDown") { e.preventDefault(); tagActive = (tagActive + 1) % tagResults.length; renderTagList(); }
    else if (open && e.key === "ArrowUp") { e.preventDefault(); tagActive = (tagActive - 1 + tagResults.length) % tagResults.length; renderTagList(); }
    else if (!tagList.hidden && e.key === "Escape") { e.preventDefault(); closeTags(); }
    else if (e.key === "Enter" || e.key === "," || e.key === " ") {
      e.preventDefault();
      addTag(open && tagActive >= 0 ? tagResults[tagActive] : tagInput.value);
    } else if (e.key === "Backspace" && !tagInput.value && edit.tags.length) { edit.tags.pop(); renderTags(); renderSuggest(); refreshButtons(); }
  });
  tagInput.addEventListener("blur", () => {
    setTimeout(() => { if (document.activeElement !== tagInput) { closeTags(); if (tagInput.value.trim()) addTag(tagInput.value); } }, 120);
  });

  // --- Catégorie : recherche pendant la frappe, comme sur Twitch -------------------------------------
  const input = $("game-input");
  const list = $("game-list");
  let results = [];
  let active = -1;
  let timer = 0;
  let seq = 0;

  function closeList() {
    list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1;
  }
  function renderList(message) {
    list.replaceChildren();
    if (message) {
      const li = document.createElement("li"); li.className = "si-empty"; li.textContent = message; list.append(li);
    }
    results.forEach((g, i) => {
      const li = document.createElement("li");
      li.id = "game-opt-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === active));
      const img = document.createElement("img"); img.alt = ""; img.loading = "lazy"; if (g.boxArt) img.src = art(g.boxArt, 80, 106);
      const t = document.createElement("div");
      const b = document.createElement("b"); b.textContent = g.name;
      const s = document.createElement("small"); s.className = "si-sub"; s.textContent = viewersText(g) || "Personne en live dans cette catégorie";
      t.append(b, s);
      li.append(img, t);
      li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(g); });
      list.append(li);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    // Au clavier, le jeu choisi reste visible dans la liste.
    const row = active >= 0 && !message ? list.children[active] : null;
    if (row) {
      const box = list.getBoundingClientRect(), r = row.getBoundingClientRect();
      if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom + 4;
      else if (r.top < box.top) list.scrollTop -= box.top - r.top + 4;
    }
    if (active >= 0) input.setAttribute("aria-activedescendant", "game-opt-" + active); else input.removeAttribute("aria-activedescendant");
  }
  function pick(g) {
    if (choosing) return chooseFor(g);
    edit.game = { id: g.id, name: g.name, boxArt: g.boxArt };
    input.value = "";
    closeList();
    renderGame(); refreshButtons(); loadSuggest();
  }
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { results = []; closeList(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      renderList("Recherche…");
      try {
        const r = await Hark.api("search?q=" + encodeURIComponent(q));
        if (my !== seq) return;
        results = r.results || [];
        active = results.length ? 0 : -1;
        renderList(results.length ? "" : "Aucune catégorie trouvée");
      } catch (err) { if (my === seq) { results = []; renderList("Recherche impossible : " + (err.message || err)); } }
    }, 250);
  });
  input.addEventListener("keydown", (e) => {
    if (list.hidden || !results.length) { if (e.key === "Escape") closeList(); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); active = (active + 1) % results.length; renderList(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = (active - 1 + results.length) % results.length; renderList(); }
    else if (e.key === "Enter") { e.preventDefault(); if (active >= 0) pick(results[active]); }
    else if (e.key === "Escape") { e.preventDefault(); closeList(); }
  });
  input.addEventListener("blur", () => setTimeout(closeList, 120));

  // --- Jeu lancé : sa catégorie (ou le pré-réglage qui l'a), à confirmer d'un clic ------------------------------
  let playing = null;
  let choosing = false; // la prochaine catégorie choisie dans la recherche est celle du jeu lancé
  function renderGameNow() {
    InfosStream.gameCard($("game"), canEdit ? playing : null, {
      profile: (g) => { const p = profiles.find((x) => x.id === g.profile.id); if (p) applyProfile(p); },
      category: (g) => gameAct("game/apply", {}, `✓ Catégorie « ${g.category.name} » envoyée sur Twitch.`),
      other: (g) => {
        choosing = true;
        input.focus();
        setStatus(`Cherche la catégorie de « ${g.game} » : Hark! s'en souviendra pour ce jeu. Échap pour renoncer.`);
      },
      later: () => gameAct("game/later", {}, ""),
    }, busy);
  }
  async function loadGame() {
    try { playing = (await Hark.api("game")).proposal; } catch { playing = null; }
    if (!playing) choosing = false;
    renderGameNow();
  }
  async function gameAct(route, body, done) {
    if (busy) return;
    busy = true; refreshButtons(); renderGameNow();
    let r = null, failed = "";
    try { r = await Hark.api(route, body); } catch (err) { failed = String(err.message || err); }
    busy = false;
    if (r?.info) apply(r, true);
    refreshButtons();
    setStatus(failed || done, failed ? "err" : "ok");
    loadGame();
  }
  function chooseFor(g) {
    choosing = false;
    input.value = "";
    closeList();
    gameAct("game/choose", { id: g.id }, `✓ « ${g.name} » retenue pour ce jeu.`);
  }
  // Échap, ou un clic ailleurs : la recherche redevient celle du formulaire.
  const stopChoosing = () => { if (choosing) { choosing = false; setStatus(""); refreshButtons(); } };
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") stopChoosing(); });
  input.addEventListener("blur", stopChoosing);

  // --- Twitch, enregistrer, annuler -----------------------------------------------------------
  $("open-twitch").addEventListener("click", () => {
    const url = "https://dashboard.twitch.tv/popout/u/" + encodeURIComponent(login) + "/stream-manager/edit-stream-info";
    window.open(url, "hark-twitch-infos", "popup,width=520,height=860");
  });
  $("reset").addEventListener("click", () => { edit = JSON.parse(JSON.stringify(base)); setStatus(""); renderAll(); });
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("tag-input").value.trim()) addTag($("tag-input").value);
    if (!dirty() || busy) return;
    busy = true; refreshButtons();
    setStatus("Envoi à Twitch…");
    const body = { title: edit.title, gameId: edit.game ? edit.game.id : null, tags: edit.tags, language: edit.language, branded: edit.branded,
      labels: Object.fromEntries(labels.map((l) => [l.id, edit.labels.includes(l.id)])) };
    try {
      const r = await Hark.api("save", body);
      busy = false;
      apply(r);
      setStatus("✓ Enregistré sur Twitch.", "ok");
    } catch (err) {
      busy = false; refreshButtons();
      setStatus(String(err.message || err), "err");
    }
  });

  // --- Pré-réglages ------------------------------------------------------------------------------------
  let profiles = [];
  let obsInfo = { connected: false, scenes: [], current: null };
  const LIVE = { online: "▶ Au début du live", offline: "⏹ À la fin du live" };
  // Pré-réglage qui correspond aux infos de Twitch : pastille en surbrillance.
  const matches = (p) => InfosStream.matches(p, base);
  const fromEdit = (name, id, scene) => ({ id, name, title: edit.title.trim(), game: edit.game, tags: edit.tags, language: edit.language,
    labels: edit.labels.filter((l) => l !== "MatureGame"), branded: edit.branded, scene: scene || "", live: "" });
  const summary = (p) => [p.game ? p.game.name : "Sans catégorie", p.tags.length ? p.tags.length + " tag" + (p.tags.length > 1 ? "s" : "") : "", p.scene ? "🎬 " + p.scene : "", LIVE[p.live] || ""].filter(Boolean).join(" · ");

  function renderProfiles() {
    const box = $("profile-list");
    if (!profiles.length) {
      const e = document.createElement("span");
      e.className = "si-empty";
      e.textContent = "Aucun pré-réglage pour l'instant.";
      box.replaceChildren(e);
    } else box.replaceChildren(...profiles.map((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "si-profile" + (matches(p) ? " on" : "");
      b.disabled = busy || !canEdit;
      b.title = p.title + "\n" + summary(p) + "\n\nClic : envoyer ce pré-réglage sur Twitch";
      b.append(p.name);
      if (p.scene) { const s = document.createElement("small"); s.dataset.icon = "clapperboard"; s.setAttribute("aria-label", "lié à la scène " + p.scene); b.append(s); }
      if (p.live) { const s = document.createElement("small"); s.dataset.icon = p.live === "online" ? "play" : "square"; s.setAttribute("aria-label", LIVE[p.live].slice(2).toLowerCase()); b.append(s); }
      b.addEventListener("click", () => applyProfile(p));
      return b;
    }));
    $("profiles-help").hidden = !!profiles.length;
    renderRows();
  }

  function renderRows() {
    const rows = $("profile-rows");
    rows.replaceChildren(...profiles.map((p) => {
      const li = document.createElement("li");
      const info = document.createElement("div");
      const b = document.createElement("b"); b.textContent = p.name;
      const s = document.createElement("small"); s.className = "si-sub"; s.textContent = p.title + " — " + summary(p);
      info.append(b, s);
      // Envoi automatique : au début ou à la fin du live, ou au passage sur une scène d'OBS (la liste d'OBS, plus la
      // scène déjà choisie si OBS est fermé ou l'a renommée).
      const sel = document.createElement("select");
      sel.setAttribute("aria-label", "Envoi automatique du pré-réglage " + p.name);
      const names = [...new Set([...(obsInfo.scenes || []), ...(p.scene ? [p.scene] : [])])];
      sel.append(new Option("Pas d'envoi automatique", ""), new Option(LIVE.online, "live:online"), new Option(LIVE.offline, "live:offline"),
        ...names.map((n) => new Option("🎬 " + n + (obsInfo.connected && !obsInfo.scenes.includes(n) ? " (introuvable)" : ""), "scene:" + n)));
      sel.value = p.live ? "live:" + p.live : p.scene ? "scene:" + p.scene : "";
      sel.addEventListener("change", () => {
        const [kind, ...rest] = sel.value.split(":");
        const v = rest.join(":");
        const next = { ...p, scene: kind === "scene" ? v : "", live: kind === "live" ? v : "" };
        saveProfile(next, kind === "scene" ? `« ${p.name} » s'appliquera en passant sur la scène « ${v} ».`
          : kind === "live" ? `« ${p.name} » s'appliquera ${v === "online" ? "au début" : "à la fin"} du live.`
            : `« ${p.name} » ne s'appliquera plus tout seul.`);
      });
      const act = document.createElement("div");
      act.className = "si-row-actions";
      const btn = (label, title, fn, cls) => { const x = document.createElement("button"); x.type = "button"; x.className = "btn small" + (cls ? " " + cls : ""); x.textContent = label; x.title = title; x.addEventListener("click", fn); return x; };
      act.append(
        btn("Charger", "Mettre ce pré-réglage dans le formulaire, sans l'envoyer", () => loadProfile(p)),
        btn("Remplacer", "Remplacer ce pré-réglage par le contenu du formulaire", () => {
          if (!edit.title.trim()) { setStatus("Le titre ne peut pas être vide.", "err"); return; }
          saveProfile({ ...fromEdit(p.name, p.id, p.scene), live: p.live }, `Pré-réglage « ${p.name} » remplacé par le formulaire.`);
        }),
        btn("Supprimer", "Supprimer ce pré-réglage", async () => {
          if (!confirm(`Supprimer le pré-réglage « ${p.name} » ?`)) return;
          try { profiles = (await Hark.api("profiles/delete", { id: p.id })).profiles || []; renderProfiles(); setStatus(`Pré-réglage « ${p.name} » supprimé.`, "ok"); }
          catch (err) { setStatus(String(err.message || err), "err"); }
        }, "danger"),
      );
      li.append(info, sel, act);
      return li;
    }));
    $("profiles-obs").textContent = obsInfo.connected
      ? "Une scène liée envoie son pré-réglage sur Twitch quand tu passes dessus dans OBS (pas au démarrage)."
      : "Connecte OBS (Connexions → OBS) pour lier un pré-réglage à une scène.";
  }

  async function saveProfile(p, done) {
    try {
      const r = await Hark.api("profiles/save", p);
      profiles = r.profiles || [];
      renderProfiles();
      setStatus(done, "ok");
      return true;
    } catch (err) { setStatus(String(err.message || err), "err"); renderProfiles(); return false; }
  }

  function loadProfile(p) {
    edit = { title: p.title, game: p.game ? { ...p.game } : null, tags: [...p.tags], language: p.language || edit.language,
      labels: [...new Set([...p.labels, ...(base.labels.includes("MatureGame") ? ["MatureGame"] : [])])].sort(), branded: p.branded };
    setStatus("");
    renderAll();
    setStatus(`Pré-réglage « ${p.name} » chargé : vérifie, puis « Enregistrer sur Twitch ».`);
  }

  async function applyProfile(p) {
    if (busy) return;
    busy = true; refreshButtons(); renderProfiles();
    setStatus(`Envoi du pré-réglage « ${p.name} » à Twitch…`);
    try {
      const r = await Hark.api("profiles/apply", { id: p.id });
      busy = false;
      apply(r);
      setStatus(r.changed ? `✓ Pré-réglage « ${p.name} » envoyé sur Twitch.` : `Tes infos correspondent déjà au pré-réglage « ${p.name} ».`, "ok");
    } catch (err) {
      busy = false; refreshButtons();
      setStatus(String(err.message || err), "err");
    }
    renderProfiles();
    loadGame();
  }

  function showManage(open) {
    $("profiles-panel").hidden = !open;
    $("profiles-manage").setAttribute("aria-expanded", String(open));
    $("profiles-manage").textContent = open ? "Fermer" : "Gérer";
    if (open) loadProfiles();
  }
  $("profiles-manage").addEventListener("click", () => showManage($("profiles-panel").hidden));
  // Arrivée depuis l'accueil : « Ajouter un pré-réglage » ou le crayon d'une carte (accueil.js).
  function openAsked() {
    let what = null;
    try { what = localStorage.getItem("infos-stream:ouvrir"); localStorage.removeItem("infos-stream:ouvrir"); } catch {}
    if (!what || !base) return;
    showManage(true);
    const p = profiles.find((x) => x.id === what);
    if (p) { loadProfile(p); setStatus(`Pré-réglage « ${p.name} » chargé : modifie-le, puis « Remplacer » sur sa ligne.`); }
    else if (what === "nouveau") {
      $("profile-name").focus();
      setStatus("Règle le formulaire, donne un nom, puis « Enregistrer le formulaire comme pré-réglage ».");
    }
  }
  async function addProfile() {
    const name = $("profile-name").value.replace(/\s+/g, " ").trim();
    if (!name) { setStatus("Donne un nom au pré-réglage.", "err"); $("profile-name").focus(); return; }
    if (!edit.title.trim()) { setStatus("Le titre ne peut pas être vide.", "err"); return; }
    if (await saveProfile(fromEdit(name, "", ""), `Pré-réglage « ${name} » enregistré.`)) $("profile-name").value = "";
  }
  $("profile-add").addEventListener("click", addProfile);
  $("profile-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addProfile(); } });

  async function loadProfiles() {
    try {
      const r = await Hark.api("profiles");
      profiles = r.profiles || [];
      obsInfo = r.obs || obsInfo;
      renderProfiles();
    } catch {}
  }
  Hark.on("profiles", (list) => { profiles = list || []; renderProfiles(); loadGame(); });
  Hark.on("profile-applied", (e) => {
    if (!e) return;
    const where = e.when ? e.when[0].toUpperCase() + e.when.slice(1) : `Scène « ${e.scene} »`;
    if (!e.ok) setStatus(`${where} : le pré-réglage « ${e.name} » n'a pas pu être envoyé. ${e.error}`, "err");
    else if (e.changed) setStatus(`${e.when ? "" : "🎬 "}${where} : pré-réglage « ${e.name} » envoyé sur Twitch.`, "ok");
  });

  load().then(loadProfiles).then(() => { openAsked(); loadGame(); });
})();
