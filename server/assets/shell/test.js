// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Fenêtre « Tester » du panel : de faux événements Twitch envoyés à un seul plugin, pour vérifier ses overlays
// sans attendre un vrai follow ou un vrai raid. Le serveur fabrique l'événement (marqué « _test ») ; rien ne part
// vers Twitch et les plugins n'écrivent jamais dans le chat pour un test.
// Les pages de réglages des plugins (dans le panel) :
//   postMessage { type: "hark:test-hello" }  -> réponse { type: "hark:test-caps", test: true|false } (bouton affiché ou non)
//   postMessage { type: "hark:test" }        -> le cœur ouvre la fenêtre pour ce plugin
(() => {
  const ICONS = {
    "channel.follow": "💜", "channel.subscribe": "⭐", "channel.subscription.message": "🔁", "channel.subscription.gift": "🎁",
    "channel.cheer": "💎", "channel.raid": "🚀", "channel.channel_points_custom_reward_redemption.add": "🏆",
    "channel.chat.message": "💬", "stream.online": "🔴", "stream.offline": "⏹️",
  };
  // Champs utiles selon les événements proposés.
  const NEEDS = {
    amount: ["channel.subscription.message", "channel.subscription.gift", "channel.cheer", "channel.raid", "channel.channel_points_custom_reward_redemption.add"],
    message: ["channel.subscription.message", "channel.cheer", "channel.chat.message", "channel.channel_points_custom_reward_redemption.add"],
    reward: ["channel.channel_points_custom_reward_redemption.add"],
  };
  const el = (tag, attrs = {}, children = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  };

  async function types(plugin) {
    const r = await fetch("/api/test/types?plugin=" + encodeURIComponent(plugin), { cache: "no-store" });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  let dialog = null;

  async function open({ plugin, name = plugin, icon = "🧪" }) {
    let list;
    try { list = await types(plugin); } catch (err) { return window.HarkShell?.toast?.("⚠️", "Tester", err.message); }
    const keys = Object.keys(list);
    dialog?.remove();
    dialog = el("dialog", { class: "hark-add hark-test" });

    const pseudo = el("input", { type: "text", maxlength: "25", value: "Testeur" });
    const amount = el("input", { type: "number", min: "1", max: "100000", placeholder: "auto" });
    const message = el("input", { type: "text", maxlength: "300", placeholder: "facultatif" });
    const reward = el("input", { type: "text", maxlength: "45", placeholder: "Récompense de test" });
    const has = (k) => keys.some((t) => NEEDS[k].includes(t));
    const field = (label, control, hidden = false) => el("label", { class: "hark-add-field", hidden }, [el("span", { text: label }), control]);
    const status = el("p", { class: "hark-add-status", "aria-live": "polite" });
    const buttons = el("div", { class: "hark-test-buttons" });

    for (const t of keys) {
      const b = el("button", { type: "button", class: "btn", text: (ICONS[t] || "🧪") + " " + list[t] });
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          const r = await fetch("/api/test/event", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: t, plugin, name: pseudo.value, message: message.value, reward: reward.value,
              ...(amount.value ? { amount: Number(amount.value) } : {}),
            }),
          });
          if (!r.ok) throw new Error(await r.text());
          const res = await r.json();
          status.textContent = res.plugins.length ? "✓ " + list[t] + " envoyé à " + res.plugins.join(", ") + "." : "Le plugin n'a pas reçu l'événement (arrêté ?).";
        } catch (err) {
          status.textContent = "Erreur : " + err.message;
        } finally {
          b.disabled = false;
        }
      });
      buttons.append(b);
    }

    const close = el("button", { type: "button", class: "btn", text: "Fermer" });
    close.addEventListener("click", () => dialog.close());
    dialog.append(...[
      el("h3", {}, [el("span", { text: icon }), el("span", { text: "Tester " + name })]),
      keys.length
        ? el("p", { class: "hark-add-where", text: "Un faux événement, envoyé seulement à ce plugin : ses overlays réagissent (aperçu et OBS). Rien n'est envoyé sur Twitch." })
        : el("p", { class: "hark-add-off", text: "Ce plugin ne réagit à aucun événement Twitch." }),
      field("Pseudo", pseudo, !keys.length),
      field("Nombre", amount, !has("amount")),
      field("Message", message, !has("message")),
      field("Récompense", reward, !has("reward")),
      has("message") && keys.includes("channel.chat.message")
        ? el("p", { class: "hark-add-where", text: "Un message qui commence par ! essaie la commande comme si tu l'avais tapée : elle agit vraiment dans Hark!, mais sa réponse n'est pas écrite dans le chat." })
        : null,
      buttons,
      status,
      el("div", { class: "row" }, [close]),
    ].filter(Boolean));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  window.addEventListener("message", async (e) => {
    const m = e.data;
    if (!m || (m.type !== "hark:test" && m.type !== "hark:test-hello")) return;
    const id = (/^http:\/\/([a-z0-9][a-z0-9-]{1,39})\.localhost(:\d+)?$/.exec(e.origin) || [])[1];
    if (!id) return;
    if (m.type === "hark:test-hello") {
      let test = false;
      try { test = Object.keys(await types(id)).length > 0; } catch {}
      e.source?.postMessage({ type: "hark:test-caps", test }, e.origin);
      return;
    }
    const nav = document.querySelector(`[data-tab^="plugin:${id}:"]`);
    open({ plugin: id, name: nav?.dataset.name || id, icon: nav?.dataset.icon || "🧪" });
  });

  window.HarkTest = Object.freeze({ open });
})();
