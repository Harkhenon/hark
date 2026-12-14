// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Avis de mise à jour : au démarrage, toutes les heures, et à l'ouverture de l'accueil si la dernière vérification a
// plus de 15 minutes (une version publiée pendant que Hark! tourne s'annonce sans le redémarrer), Hark! demande la dernière version publiée
// (adresse « harkUpdateUrl » de package.json, au format de l'API des Releases de GitHub). Rien n'est installé ici :
// l'accueil propose ensuite le bouton « Mettre à jour » (core/updater.js) ou le téléchargement manuel.
// Requête anonyme : aucun identifiant, aucune donnée de l'utilisateur. Désactivable depuis l'accueil.

const fs = require("fs");

const EVERY = 60 * 60 * 1000;
const STALE = 15 * 60 * 1000;

// "v1.2.3" -> [1, 2, 3] ; comparaison numérique (les suffixes « -beta » comptent comme plus anciens).
function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(String(v || "").trim());
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: !!m[4] } : null;
}
function newer(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i];
  return !x.pre && y.pre;
}

function createUpdateChecker({ file, url, current, log, onChange = () => {} }) {
  const read = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };
  let settings = { enabled: read().enabled !== false };
  let latest = null; // { version, name, url, publishedAt, notes, assets: [{ name, url, size }] }
  let checkedAt = null;
  let error = null;
  let timer = null;

  async function check() {
    if (!url || !settings.enabled) return state();
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Hark", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error("réponse " + res.status);
      // Liste des versions (/releases, bêtas comprises) ou une seule (/releases/latest) : la plus récente publiée.
      const body = await res.json();
      const r = (Array.isArray(body) ? body.find((x) => x && !x.draft) : body) || {};
      const version = String(r.tag_name || "").replace(/^v/, "");
      const page = /^https:\/\/github\.com\//.test(r.html_url || "") ? r.html_url : null;
      const assets = (Array.isArray(r.assets) ? r.assets : [])
        .filter((a) => a && typeof a.name === "string" && typeof a.browser_download_url === "string")
        .map((a) => ({ name: a.name, url: a.browser_download_url, size: Number(a.size) || 0 }));
      latest = parse(version) ? {
        version, name: String(r.name || "").slice(0, 120), url: page, publishedAt: r.published_at || null,
        notes: String(r.body || "").slice(0, 5000), assets,
      } : null;
      error = null;
      if (latest && newer(latest.version, current)) log(`Mise à jour disponible : Hark! ${latest.version} (tu as ${current}).`);
    } catch (err) {
      error = "Vérification impossible (" + err.message + ")";
    }
    checkedAt = new Date().toISOString();
    onChange(state());
    return state();
  }

  // Vérification si la dernière date de plus de 15 min (sans attendre la réponse) : l'accueil ouvert la déclenche,
  // et reçoit le résultat par l'événement « update ».
  let running = null;
  function refreshIfStale() {
    if (!url || !settings.enabled || running) return;
    if (checkedAt && Date.now() - Date.parse(checkedAt) < STALE) return;
    running = check().finally(() => { running = null; });
  }

  function state() {
    return {
      configured: !!url, enabled: settings.enabled, current, latest, checkedAt, error,
      available: !!(latest && newer(latest.version, current)),
    };
  }

  function setEnabled(on) {
    settings.enabled = on === true;
    fs.writeFileSync(file, JSON.stringify(settings, null, 2));
    if (settings.enabled) check(); else onChange(state());
    return state();
  }

  function start() {
    clearInterval(timer);
    if (!url) return;
    setTimeout(check, 15000).unref?.(); // après le démarrage, sans le ralentir
    timer = setInterval(check, EVERY);
    timer.unref?.();
  }

  return { check, state, setEnabled, start, refreshIfStale };
}

module.exports = { createUpdateChecker, newer };
