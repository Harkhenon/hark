// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Ajouter une source de Hark! dans OBS, depuis l'accueil ou le panel (pages du cœur) :
//   HarkSources.add({ plugin, page?, version?, title? })  -> fenêtre « Ajouter dans OBS »
//   HarkSources.scenes({ plugin, version? })                -> fenêtre « Changer de version selon la scène »
//   HarkSources.state()                                     -> GET /api/sources (plugins, versions, sources d'OBS)
// Les pages de réglages des plugins (dans le panel) demandent l'ajout par postMessage
// { type: "hark:add-source", version } : c'est le cœur qui affiche la fenêtre et crée la source.
(() => {
  const el = (tag, attrs = {}, children = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  };
  const toast = (icon, title, text) => (window.HarkShell?.toast ? window.HarkShell.toast(icon, title, text) : null);

  async function state() {
    const r = await fetch("/api/sources", { cache: "no-store" });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  async function post(body, action = "add") {
    const r = await fetch("/api/sources/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  const linkOf = (s, vid) => (vid ? s.url + (s.url.includes("?") ? "&" : "?") + "v=" + vid : s.url);

  let dialog = null;

  // Fenêtre : widget (si le plugin en a plusieurs), version, scène ; « Ajouter dans OBS » ou « Copier le lien ».
  async function add({ plugin, page = null, version = null, title = null, onDone = null } = {}) {
    let data;
    try { data = await state(); } catch (err) { return toast("⚠️", "Sources OBS", err.message); }
    const p = data.plugins.find((x) => x.id === plugin);
    if (!p) return toast("⚠️", "Sources OBS", "Plugin introuvable ou désactivé.");

    dialog?.remove();
    dialog = el("dialog", { class: "hark-add" });
    const sourceSel = el("select", {}, p.sources.map((s) => el("option", { value: s.page, text: `${s.icon} ${s.label}` })));
    sourceSel.value = p.sources.some((s) => s.page === page) ? page : p.sources[0].page;
    const versionSel = el("select", {}, [el("option", { value: "", text: "Principale" }), ...p.versions.map((v) => el("option", { value: v.id, text: v.name }))]);
    versionSel.value = p.versions.some((v) => v.id === version) ? version : "";
    const sceneSel = el("select", {}, data.obs.scenes.map((s) => el("option", { value: s, text: s + (s === data.obs.current ? " (en cours)" : "") })));
    if (data.obs.current) sceneSel.value = data.obs.current;
    const where = el("p", { class: "hark-add-where" });
    const status = el("p", { class: "hark-add-status" });
    const ok = el("button", { type: "button", class: "btn primary", text: "Ajouter dans OBS" });
    const copy = el("button", { type: "button", class: "btn", text: "🔗 Copier le lien" });
    const cancel = el("button", { type: "button", class: "btn", text: title ? "Plus tard" : "Fermer" });

    const current = () => ({ s: p.sources.find((x) => x.page === sourceSel.value), v: versionSel.value || null });
    function refresh() {
      const { s, v } = current();
      const used = p.used.filter((u) => u.page === s.page && u.version === v);
      const scenes = [...new Set(used.flatMap((u) => u.scenes))];
      where.textContent = !data.obs.connected ? ""
        : scenes.length ? "Déjà dans OBS : " + scenes.join(", ") + "."
        : used.length ? "Déjà dans OBS, mais dans aucune scène." : "Pas encore dans OBS.";
      const already = scenes.includes(sceneSel.value);
      ok.disabled = !data.obs.connected || !sceneSel.value || already;
      ok.textContent = already ? "Déjà dans cette scène" : "Ajouter dans OBS";
      copy.title = linkOf(s, v);
    }
    for (const sel of [sourceSel, versionSel, sceneSel]) sel.addEventListener("change", refresh);

    const field = (label, control, hidden = false) => el("label", { class: "hark-add-field", hidden }, [el("span", { text: label }), control]);
    dialog.append(
      el("h3", {}, [el("span", { text: p.icon }), el("span", { text: title || `Ajouter ${p.name} dans OBS` })]),
      field("Widget", sourceSel, p.sources.length < 2),
      field("Version", versionSel, !p.versions.length),
      data.obs.connected
        ? field("Scène", sceneSel)
        : el("p", { class: "hark-add-off" }, [
          "OBS n'est pas connecté à Hark! : ",
          el("a", { href: "/#obs", target: "_top", text: "Connexion OBS" }),
          ". Tu peux aussi copier le lien et créer une source « Navigateur » dans OBS.",
        ]),
      where,
      status,
      el("div", { class: "row" }, [cancel, copy, ok]),
    );

    ok.addEventListener("click", async () => {
      const { s, v } = current();
      ok.disabled = true;
      status.textContent = "Ajout dans OBS…";
      try {
        const r = await post({ plugin: p.id, page: s.page, version: v, scene: sceneSel.value });
        dialog.close();
        toast("🎬", "Ajouté dans OBS", r.created ? `« ${r.source} » créée dans « ${r.scene} ».` : `« ${r.source} » ajoutée à « ${r.scene} ».`);
        if (onDone) onDone(r);
      } catch (err) {
        status.textContent = "⚠️ " + err.message;
        ok.disabled = false;
      }
    });
    copy.addEventListener("click", async () => {
      const { s, v } = current();
      const url = linkOf(s, v);
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = `✓ Lien copié (${s.width} × ${s.height}) : ${url}`;
      } catch {
        status.textContent = `Lien (${s.width} × ${s.height}) : ${url}`;
      }
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());

    refresh();
    document.body.append(dialog);
    dialog.showModal();
  }

  // Fenêtre « Changer de version selon la scène » : interrupteur du plugin, et scènes de chaque version.
  async function scenes({ plugin, version = null, onDone = null } = {}) {
    let data;
    try { data = await state(); } catch (err) { return toast("⚠️", "Sources OBS", err.message); }
    const p = data.plugins.find((x) => x.id === plugin);
    if (!p) return toast("⚠️", "Sources OBS", "Plugin introuvable ou désactivé.");

    dialog?.remove();
    dialog = el("dialog", { class: "hark-add" });
    const status = el("p", { class: "hark-add-status" });
    const close = el("button", { type: "button", class: "btn", text: "Fermer" });
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); if (onDone) onDone(); });
    const title = el("h3", {}, [el("span", { text: p.icon }), el("span", { text: "Version selon la scène · " + p.name })]);

    if (!p.versions.length) {
      dialog.append(title, el("p", { class: "hark-add-off", text: "Crée d'abord une version (menu « Version » de la page de réglages), puis choisis ses scènes ici." }), el("div", { class: "row" }, [close]));
      document.body.append(dialog);
      return dialog.showModal();
    }

    const follow = el("input", { type: "checkbox" });
    follow.checked = !!p.follow;
    const versionSel = el("select", {}, p.versions.map((v) => el("option", { value: v.id, text: v.name })));
    versionSel.value = p.versions.some((v) => v.id === version) ? version : p.versions[0].id;
    const box = el("div", { class: "hark-scenes" });
    const owner = (scene) => p.versions.find((v) => v.scenes.includes(scene));
    // Scènes d'OBS, et celles déjà choisies (OBS fermé ou scène renommée : gardées pour ne rien perdre).
    const allScenes = () => [...new Set([...data.obs.scenes, ...p.versions.flatMap((v) => v.scenes)])];

    function drawScenes() {
      const v = p.versions.find((x) => x.id === versionSel.value);
      box.replaceChildren(...allScenes().map((scene) => {
        const c = el("input", { type: "checkbox", value: scene });
        c.checked = v.scenes.includes(scene);
        const o = owner(scene);
        c.addEventListener("change", save);
        return el("label", { class: "hark-scene" }, [c, el("span", { text: scene }),
          o && o !== v ? el("small", { text: "(" + o.name + ")" }) : null,
          !data.obs.scenes.includes(scene) ? el("small", { text: "(pas dans OBS)" }) : null]);
      }));
      if (!allScenes().length) box.append(el("p", { class: "hark-add-off", text: "OBS n'est pas connecté : connecte-le pour voir tes scènes." }));
      box.classList.toggle("off", !follow.checked);
    }

    async function save(e) {
      const body = { plugin: p.id, follow: follow.checked };
      if (e && e.target !== follow) {
        body.version = versionSel.value;
        body.scenes = [...box.querySelectorAll("input:checked")].map((c) => c.value);
      }
      try {
        const r = await post(body, "scenes");
        p.follow = r.follow;
        for (const v of p.versions) v.scenes = r.versions.find((x) => x.id === v.id)?.scenes || [];
        status.textContent = "✓ Enregistré";
      } catch (err) {
        status.textContent = "⚠️ " + err.message;
      }
      drawScenes();
    }
    follow.addEventListener("change", save);
    versionSel.addEventListener("change", drawScenes);

    dialog.append(
      title,
      el("label", { class: "hark-add-check" }, [follow, el("span", { text: "Changer de version selon la scène d'OBS" })]),
      el("p", { class: "hark-add-off", text: "Les sources sans version choisie (la Principale) prennent la version de la scène en cours, et la Principale dans les autres scènes. Les sources d'une version précise ne changent pas." }),
      el("label", { class: "hark-add-field" }, [el("span", { text: "Version" }), versionSel]),
      el("p", { class: "hark-add-where", text: "Scènes où elle s'affiche :" }),
      box,
      status,
      el("div", { class: "row" }, [close]),
    );
    drawScenes();
    document.body.append(dialog);
    dialog.showModal();
  }

  // Demandes des pages de réglages des plugins (iframe du panel) : la page ne peut parler que de son plugin.
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || (m.type !== "hark:add-source" && m.type !== "hark:version-scenes")) return;
    const id = (/^http:\/\/([a-z0-9][a-z0-9-]{1,39})\.localhost(:\d+)?$/.exec(e.origin) || [])[1];
    if (!id) return;
    const version = typeof m.version === "string" ? m.version : null;
    if (m.type === "hark:version-scenes") return scenes({ plugin: id, version });
    add({ plugin: id, version, page: typeof m.page === "string" ? m.page : null });
  });

  window.HarkSources = Object.freeze({ add, scenes, state, linkOf });
})();
