// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Demandes d'un plugin au cœur (API Twitch, chat, OBS, fichiers output/, réglages). Chacune est refusée si elle n'est
// pas déclarée dans son plugin.json et acceptée par l'utilisateur : c'est ici que les autorisations sont vérifiées.

const fs = require("fs");
const path = require("path");

function createRpc({ dataDir, outputDir, log, helix, sendChat, obs, saveSettings, pageOnAir, currentGame = () => null }) {
  async function handle(p, action, args) {
    const perms = p.manifest.permissions;
    switch (action) {
      case "settings.set":
        return saveSettings(p, args.partial);
      case "helix": {
        const method = String(args.method || "GET").toUpperCase();
        const endpoint = String(args.endpoint || "");
        const route = method + " " + endpoint.split("?")[0];
        if (!perms.helix.includes(route)) throw new Error("Route non autorisée pour cet outil : " + route);
        return helix(method, endpoint, args.body);
      }
      // Essai de la relance automatique (tools/test-plugins/plantage-hark) : fait planter le cœur de Hark!. Fermé
      // par défaut : il faut créer à la main un fichier « autoriser-test-plantage » dans le dossier de données.
      case "test.crash": {
        if (!fs.existsSync(path.join(dataDir, "autoriser-test-plantage"))) {
          throw new Error("Essai refusé : crée un fichier vide « autoriser-test-plantage » dans le dossier de données de Hark!.");
        }
        log(`Outil ${p.manifest.name} : plantage d'essai de Hark! demandé.`);
        setTimeout(() => { throw new Error("Plantage d'essai demandé par l'outil " + p.manifest.id); }, 300);
        return { ok: true };
      }
      case "chat.send":
        if (!perms.chat.includes("send")) throw new Error("Cet outil n'a pas le droit d'écrire dans le chat");
        return sendChat(String(args.message || "").slice(0, 500), args.replyTo ? String(args.replyTo) : null);
      case "obs.status":
        if (!perms.obs) throw new Error("Cet outil n'a pas accès à OBS");
        return obs.status();
      case "obs.game":
        if (!perms.obs?.includes("game")) throw new Error("Cet outil n'a pas le droit de savoir quel jeu est lancé");
        return currentGame();
      case "obs.onair":
        if (!perms.obs) throw new Error("Cet outil n'a pas accès à OBS");
        return pageOnAir(p.id, String(args.page || ""));
      case "obs": {
        const kind = String(args.kind || "");
        // « watch » permet de lister les scènes (pas d'en changer).
        const watchList = kind === "scene" && args.op !== "set" && perms.obs?.includes("watch");
        if (!perms.obs || (!perms.obs.includes(kind) && !watchList)) throw new Error("Cet outil n'a pas le droit de piloter OBS (" + kind + ")");
        const r = await obs.control(kind, args.op === "set" ? "set" : "list", args.args && typeof args.args === "object" ? args.args : {});
        if (args.op === "set") log(`Outil ${p.manifest.name} → OBS : ${kind} ${JSON.stringify(r)}`);
        return r;
      }
      case "output.write": {
        const name = String(args.name || "");
        if (!perms.output.includes(name)) throw new Error("Fichier output non autorisé : " + name);
        fs.mkdirSync(outputDir, { recursive: true });
        fs.writeFileSync(path.join(outputDir, name), String(args.text).slice(0, 10000));
        return true;
      }
      default:
        throw new Error("Action inconnue : " + action);
    }
  }

  return handle;
}

module.exports = { createRpc };
