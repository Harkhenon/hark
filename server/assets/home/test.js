// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Section « Tester les overlays » de l'accueil : un bouton par type d'événement Twitch. Le serveur fabrique
// un faux événement (marqué « _test ») et l'envoie aux plugins qui l'écoutent. Rien ne part vers Twitch.
(() => {
  const pane = document.getElementById("test-pane");
  if (!pane) return;
  const $ = (id) => document.getElementById(id);
  const ICONS = {
    "channel.follow": "💜", "channel.subscribe": "⭐", "channel.subscription.message": "🔁", "channel.subscription.gift": "🎁",
    "channel.cheer": "💎", "channel.raid": "🚀", "channel.channel_points_custom_reward_redemption.add": "🏆",
    "channel.chat.message": "💬", "stream.online": "🔴", "stream.offline": "⏹️",
  };

  async function fire(type, btn) {
    const amount = $("test-amount").value;
    btn.disabled = true;
    try {
      const res = await fetch("/api/test/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type, name: $("test-name").value, message: $("test-message").value, reward: $("test-reward").value,
          ...(amount ? { amount: Number(amount) } : {}),
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const r = await res.json();
      $("test-result").textContent = r.plugins.length
        ? "✓ " + btn.dataset.label + " envoyé à : " + r.plugins.join(", ") + "."
        : "Aucun plugin actif n'écoute « " + btn.dataset.label + " ».";
    } catch (err) {
      $("test-result").textContent = "Erreur : " + err.message;
    } finally {
      btn.disabled = false;
    }
  }

  fetch("/api/test/types", { cache: "no-store" }).then((r) => r.json()).then((types) => {
    for (const [type, label] of Object.entries(types)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.dataset.label = label;
      b.textContent = (ICONS[type] || "🧪") + " " + label;
      b.addEventListener("click", () => fire(type, b));
      $("test-buttons").append(b);
    }
  }).catch(() => { $("test-result").textContent = "Impossible de charger les événements de test."; });
})();
