// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Assistant de démarrage : Twitch, OBS, outils, premier overlay et essai, dans une seule fenêtre.
//   HarkAssistant.state()   -> { status, obs, sources, plugins, done: [vrai/faux par étape] }
//   HarkAssistant.open(i?)  -> ouvre l'étape i, sinon la première qui reste à faire
// S'ouvre tout seul une fois, sur un Hark! sans compte Twitch. La connexion à Twitch et l'installation d'un outil
// rechargent la page : l'étape ouverte est retenue le temps de l'onglet (sessionStorage).
(() => {
  const { el, get, post, toast } = HarkDom;
  const STEP = "hark-assistant-etape", SEEN = "hark-assistant-vu";
  const store = (area) => ({
    get: (k) => { try { return area().getItem(k); } catch { return null; } },
    set: (k, v) => { try { if (v === null) area().removeItem(k); else area().setItem(k, v); } catch {} },
  });
  const local = store(() => localStorage), tab = store(() => sessionStorage);
  const FIRST = ["alertes", "chat", "objectifs"]; // overlays proposés d'abord

  async function state() {
    const [status, obs, sources, plugins] = await Promise.all([
      get("/api/status").catch(() => null), get("/api/obs").catch(() => null),
      window.HarkSources ? HarkSources.state().catch(() => null) : null, get("/api/plugins").catch(() => null),
    ]);
    return { status, obs, sources, plugins, done: [
      !!status?.connected && !status.missingScopes?.length, obs?.state === "connected", local.get("hark-setup-tools") === "1",
      !!sources?.plugins?.some((p) => p.used.length), false] };
  }

  const line = (tone, icon, title, help) => el("div", { class: "obs-state tone-" + tone }, [
    el("span", { class: "ico", "data-icon": icon }), el("div", {}, [el("b", { text: title }), help ? el("p", { text: help }) : null])]);
  const button = (text, fn, cls = "") => { const b = el("button", { type: "button", class: "btn " + cls, text }); b.addEventListener("click", fn); return b; };

  // Chaque étape : build(corps) prépare son contenu et renvoie de quoi le tenir à jour (une saisie en cours reste en place).
  const STEPS = [
    { name: "Twitch", title: "Connecte ton compte Twitch", help: "Hark! reçoit alors les follows, les abonnements, les raids et le chat. Ta connexion reste sur ton ordinateur.",
      build(body) {
        const box = el("div");
        body.append(box);
        return ({ status }) => {
          const missing = status?.missingScopes?.length, refused = (status?.connected && status.refused) || [];
          // Refus de Twitch : signalés, sans bloquer l'étape (certains ne dépendent pas du streamer).
          const warn = missing ? "Des autorisations manquent : reconnecte-toi pour les accorder."
            : refused.length ? `Twitch n'envoie pas tout : ${refused.map((r) => r.label).join(", ")}. Le détail est dans Paramètres › Connexions.` : "";
          box.replaceChildren(...(!status ? [line("ko", "unplug", "Hark! ne répond pas", "Vérifie que sa fenêtre est toujours ouverte.")]
            : status.connected ? [line(warn ? "warn" : "ok", warn ? "triangle-exclamation-point" : "circle-check", `Connecté : ${status.login}`, warn || "Tout est bon, passe à la suite.")]
              : [el("p", { text: "Twitch s'ouvre dans ton navigateur et te demande de valider. Tu reviens ici ensuite." })]),
            ...(status && (!status.connected || missing) ? [el("a", { class: "btn primary", href: "/auth", text: missing ? "Reconnecter Twitch" : "Connecter Twitch" })] : []));
        };
      } },
    { name: "OBS", title: "Relie OBS", help: "Hark! peut alors placer tes overlays dans tes scènes et suivre ton live.",
      build(body) {
        const box = el("div");
        const pw = el("input", { type: "password", maxlength: "200", autocomplete: "new-password", "aria-label": "Mot de passe du serveur WebSocket d'OBS" });
        const go = el("button", { class: "btn primary", text: "Relier OBS" });
        const how = el("form", { class: "assistant-obs", autocomplete: "off" }, [
          el("input", { type: "text", name: "username", autocomplete: "username", value: "OBS WebSocket", hidden: true }),
          el("ol", {}, [
            el("li", { text: "Ouvre OBS, puis le menu Outils → Paramètres du serveur WebSocket." }),
            el("li", { text: "Coche « Activer le serveur WebSocket », puis « Appliquer »." }),
            el("li", { text: "Clique sur « Afficher les informations de connexion » et copie le mot de passe." }),
            el("li", { text: "Colle-le ici :" })]),
          el("div", { class: "hs-row" }, [pw, go]),
          el("p", { class: "sub" }, ["Un autre port que 4455 ? ", el("a", { href: "#obs", text: "Réglages complets" })]),
        ]);
        how.querySelector("a").addEventListener("click", close);
        how.addEventListener("submit", async (e) => {
          e.preventDefault();
          go.disabled = true;
          try {
            await post("/api/obs/settings", { enabled: true, ...(pw.value ? { password: pw.value } : {}) });
            pw.value = "";
            setTimeout(refresh, 1200); // le temps qu'OBS réponde
          } catch (err) { toast("triangle-exclamation-point", "OBS", err.message); } finally { go.disabled = false; }
        });
        body.append(box, how);
        return ({ obs }) => {
          const st = HarkObs.STATES[obs?.state] || HarkObs.STATES.unreachable, ok = obs?.state === "connected";
          box.replaceChildren(line(st.tone, st.icon, st.title, ok ? "Tout est bon, passe à la suite." : ""));
          how.hidden = ok;
        };
      } },
    { name: "Outils", title: "Choisis tes outils", help: "Garde ceux qui te servent. Tu pourras changer d'avis à tout moment dans « Mes outils ».",
      build(body) {
        const list = el("ul", { class: "assistant-list" });
        body.append(list);
        let sig = "";
        return ({ plugins: all }) => {
          if (!all) return;
          const next = JSON.stringify(all.map((p) => [p.id, p.status]));
          if (next === sig) return;
          sig = next;
          const row = (p, control) => el("li", {}, [el("span", { class: "tool-icon", "aria-hidden": "true", text: p.icon }),
            el("div", {}, [el("b", { text: p.name }), el("p", { text: p.description || "", title: p.description || "" })]), control]);
          const installed = all.map((p) => {
            if (!["active", "starting", "disabled"].includes(p.status)) return row(p, button("Voir", () => { close(); location.hash = "#plugins"; }, "small"));
            const sw = el("input", { type: "checkbox", role: "switch", "aria-label": p.name });
            sw.checked = p.enabled;
            sw.addEventListener("change", async () => {
              const uses = sw.checked ? "" : dependentsText(p);
              if (uses && !confirm(`Mettre ${p.name} en pause ?\n\nD'autres outils s'en servent : ${uses}.`)) { sw.checked = true; return; }
              sw.disabled = true;
              changed = true;
              try { await post("/api/plugins/" + (sw.checked ? "enable" : "disable"), { id: p.id }); } catch (err) { toast("triangle-exclamation-point", p.name, err.message); sig = ""; }
              sw.disabled = false;
              refresh();
            });
            return row(p, sw);
          });
          // Pas encore installés : la vérification des autorisations de « Mes outils », par-dessus l'assistant.
          const others = bundled.filter((b) => !all.some((p) => p.id === b.id))
            .map((b) => row(b, button("Installer", () => document.querySelector(`#bundled [data-bundled="${CSS.escape(b.id)}"]`)?.click(), "small outline")));
          list.replaceChildren(...installed, ...others);
        };
      } },
    { name: "Overlay", title: "Place ton premier overlay", help: "Un overlay est une page que ton public voit dans OBS : les alertes, le chat… Commence par un seul.",
      build(body) {
        const box = el("div");
        body.append(box);
        let sig = "";
        return ({ sources, obs }) => {
          const tools = (sources?.plugins || []).filter((p) => p.sources.length);
          const next = JSON.stringify([obs?.state, tools.map((p) => [p.id, p.used])]);
          if (next === sig) return;
          sig = next;
          const rank = (p) => (FIRST.indexOf(p.id) + 1 || 99);
          const shown = tools.sort((a, b) => rank(a) - rank(b)).slice(0, 4);
          box.replaceChildren(
            ...(obs?.state === "connected" ? [] : [line("warn", "unplug", "OBS n'est pas relié", "Tu peux copier l'adresse de l'overlay et créer toi-même une source « Navigateur », ou revenir à l'étape OBS.")]),
            shown.length ? el("ul", { class: "assistant-list" }, shown.map((p) => {
              const where = [...new Set(p.used.flatMap((u) => u.scenes))];
              return el("li", {}, [el("span", { class: "tool-icon", "aria-hidden": "true", text: p.icon }),
                el("div", {}, [el("b", { text: p.name }), where.length ? el("p", { class: "ok", text: "✓ Dans OBS : " + where.join(", ") }) : null]),
                button(where.length ? "Ajouter ailleurs" : "Ajouter", () => HarkSources.add({ plugin: p.id, onDone: refresh }), "small" + (where.length ? "" : " primary"))]);
            })) : el("p", { text: "Aucun outil actif ne s'affiche dans OBS. Reviens à l'étape « Outils » pour en activer un, par exemple Alertes." }));
        };
      } },
    { name: "Essai", title: "Fais un essai", help: "Vérifie que tout s'affiche, puis règle le reste à ton rythme.",
      build(body) {
        const box = el("div"), said = el("p", { class: "hark-status", role: "status" });
        const link = (href, title, help) => { const a = el("a", { href }, [el("b", { text: title }), el("span", { text: help })]); a.addEventListener("click", close); return el("li", {}, [a]); };
        const test = button("Envoyer une fausse alerte", async () => {
          test.disabled = true;
          try {
            await post("/api/test/event", { type: "channel.follow", plugin: "alertes" });
            said.textContent = "✓ Fausse alerte envoyée : regarde ta scène dans OBS.";
          } catch (err) { said.textContent = err.message; }
          setTimeout(() => { test.disabled = false; }, 2000);
        }, "primary");
        body.append(box, el("h4", { text: "Et ensuite" }), el("ul", { class: "assistant-next" }, [
          link("#dashboard", "Avant le live", "Sur l'accueil : ce qui manque avant de lancer ton live."),
          link("#dashboard", "Répétition générale", "Un faux live d'une minute pour voir réagir tous tes overlays."),
          link("#scene", "Scène Hark!", "Plusieurs overlays dans une seule source d'OBS."),
          link("#settings", "Apparence", "Les couleurs et le thème de Hark!."),
        ]));
        return ({ plugins: all, sources }) => {
          const on = all?.some((p) => p.id === "alertes" && p.status === "active"), placed = sources?.plugins?.find((p) => p.id === "alertes")?.used.length;
          if (box.dataset.sig === `${on}${!!placed}`) return;
          box.dataset.sig = `${on}${!!placed}`;
          box.replaceChildren(...(on ? [el("p", { text: placed ? "Un faux follow s'affiche dans ton overlay « Alertes ». Rien n'est envoyé sur Twitch." : "L'outil Alertes n'est pas encore dans OBS : ajoute-le à l'étape « Overlay » pour voir la fausse alerte." }), ...(placed ? [test, said] : [])]
            : [el("p", { text: "Active l'outil Alertes pour essayer une fausse alerte." })]));
        };
      } },
  ];

  // --- Fenêtre ------------------------------------------------------------------------------------
  let dialog = null, at = 0, update = null, timer = null, changed = false, asked = 0;
  const nav = el("ol", { class: "assistant-steps" }), body = el("div", { class: "assistant-body" });
  const back = button("Retour", () => go(at - 1)), next = button("Continuer", () => (at === STEPS.length - 1 ? finish() : go(at + 1)), "primary");

  async function refresh() {
    const my = ++asked, step = at, s = await state();
    if (my !== asked || !dialog?.open || step !== at) return;
    HarkDom.keepFocus(body, () => update(s));
    [...nav.children].forEach((li, i) => { li.classList.toggle("done", s.done[i]); });
    next.textContent = at === STEPS.length - 1 ? "Terminer" : s.done[at] || at === 2 ? "Continuer" : "Passer cette étape";
    next.classList.toggle("primary", at === STEPS.length - 1 || at === 2 || !!s.done[at]);
  }
  function go(i) {
    if (at === 2 && i > 2) local.set("hark-setup-tools", "1"); // outils vus et choisis
    at = Math.max(0, Math.min(STEPS.length - 1, i));
    tab.set(STEP, String(at));
    const step = STEPS[at];
    [...nav.children].forEach((li, n) => { const b = li.firstChild; if (n === at) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
    body.replaceChildren(el("h3", { tabindex: "-1", text: step.title }), el("p", { text: step.help }));
    update = step.build(body);
    back.hidden = at === 0;
    body.scrollTop = 0;
    if (dialog.open) body.firstChild.focus({ preventScroll: true });
    refresh();
  }
  // L'étape est oubliée tout de suite : l'événement « close » arrive après, un rechargement immédiat le manquerait.
  function close() { tab.set(STEP, null); dialog?.close(); }
  function finish() { local.set("hark-setup-tools", "1"); close(); }

  function open(i = null) {
    if (!dialog) {
      nav.append(...STEPS.map((s, n) => { const b = el("button", { type: "button", text: s.name }); b.addEventListener("click", () => go(n)); return el("li", {}, [b]); }));
      const x = button("Plus tard", close, "small ghost");
      dialog = el("dialog", { class: "assistant", "aria-label": "Assistant de démarrage" }, [
        el("div", { class: "assistant-head" }, [el("b", { text: "Bien démarrer avec Hark!" }), x]), nav, body, el("div", { class: "row" }, [back, next])]);
      dialog.addEventListener("close", (e) => {
        if (e.target !== dialog) return;
        clearInterval(timer);
        tab.set(STEP, null);
        window.dispatchEvent(new Event("hark-tab")); // le bandeau de l'accueil se met à jour
        if (changed) location.reload(); // outils activés ou mis en pause : les listes de la page changent
      });
      document.body.append(dialog);
    }
    if (dialog.open) return;
    local.set(SEEN, "1");
    changed = false;
    const start = (n) => {
      dialog.showModal();
      go(n);
      clearInterval(timer);
      timer = setInterval(() => { if (!document.hidden) refresh(); }, 3000);
    };
    if (i !== null) return start(i);
    state().then((s) => { const n = s.done.indexOf(false); if (!dialog.open) start(n < 0 ? 0 : n); });
  }

  window.HarkAssistant = Object.freeze({ state, open });
  document.getElementById("assistant-open")?.addEventListener("click", () => open(0));

  window.addEventListener("load", async () => {
    const step = tab.get(STEP);
    if (step !== null) return open(Number(step) || 0);
    if (local.get(SEEN) === "1" || local.get("hark-setup-hidden") === "1") return;
    const status = await get("/api/status").catch(() => null);
    if (status && !status.connected) open(0);
  });
})();
