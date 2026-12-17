// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Réglages des plugins et du cœur : nettoyage selon les valeurs par défaut.

// Ne garde que les clés connues, converties dans le type de la valeur par défaut.
function sanitizeSettings(input, defaults) {
  const out = {};
  for (const [key, def] of Object.entries(defaults)) {
    const val = input && typeof input === "object" ? input[key] : undefined;
    // Listes (réglages de plugins) : gardées telles quelles si elles restent raisonnables.
    if (Array.isArray(def)) out[key] = Array.isArray(val) && JSON.stringify(val).length <= 200000 ? JSON.parse(JSON.stringify(val)) : def;
    else if (def && typeof def === "object") out[key] = sanitizeSettings(val, def);
    else if (val === undefined || val === null) out[key] = def;
    else if (typeof def === "number") out[key] = Number.isFinite(Number(val)) ? Number(val) : def;
    else if (typeof def === "boolean") out[key] = val === true || val === "true";
    else out[key] = String(val).slice(0, 20000);
  }
  // Toute couleur peut passer en dégradé (formulaires : gradient: true) : <clé>Mode, <clé>2 et <clé>Angle,
  // gardés seulement s'ils ont été réglés et s'ils ne sont pas déjà des réglages du plugin.
  if (input && typeof input === "object") {
    for (const [key, def] of Object.entries(defaults)) {
      if (typeof def !== "string" || !/^#[0-9a-f]{6}$/i.test(def)) continue;
      const mode = input[key + "Mode"], second = input[key + "2"], angle = Number(input[key + "Angle"]);
      if (!(key + "Mode" in defaults) && (mode === "solid" || mode === "gradient")) out[key + "Mode"] = mode;
      if (!(key + "2" in defaults) && /^#[0-9a-f]{6}$/i.test(String(second))) out[key + "2"] = String(second);
      if (!(key + "Angle" in defaults) && input[key + "Angle"] !== undefined && Number.isFinite(angle)) out[key + "Angle"] = Math.min(360, Math.max(0, angle));
    }
  }
  // Animation d'un dégradé (fenêtre du dégradé) : <base>Anim et <base>Speed, base = la clé de la couleur, ou celle
  // du mode sans « Mode » (bgMode -> bgAnim). Gardés s'ils sont valables et pas déjà des réglages du plugin.
  if (input && typeof input === "object") {
    const bases = Object.entries(defaults).flatMap(([key, def]) =>
      typeof def === "string" && /^#[0-9a-f]{6}$/i.test(def) ? [key] : /Mode$/.test(key) && (def === "solid" || def === "gradient") ? [key.slice(0, -4)] : []);
    for (const base of bases) {
      const anim = input[base + "Anim"], speed = Number(input[base + "Speed"]);
      if (!(base + "Anim" in defaults) && ["none", "flow", "shine", "spin"].includes(anim)) out[base + "Anim"] = anim;
      if (!(base + "Speed" in defaults) && input[base + "Speed"] !== undefined && input[base + "Speed"] !== null && Number.isFinite(speed)) out[base + "Speed"] = Math.min(20, Math.max(1, speed));
    }
  }
  // Arrondi réglable coin par coin (formulaires : corners: true) : <clé>Corners et <clé>TL, TR, BR, BL.
  if (input && typeof input === "object") {
    for (const [key, def] of Object.entries(defaults)) {
      if (typeof def !== "number" || !/radius$/i.test(key)) continue;
      if (!(key + "Corners" in defaults) && typeof input[key + "Corners"] === "boolean") out[key + "Corners"] = input[key + "Corners"];
      for (const c of ["TL", "TR", "BR", "BL"]) {
        const v = Number(input[key + c]);
        if (!(key + c in defaults) && input[key + c] !== undefined && input[key + c] !== null && Number.isFinite(v)) out[key + c] = Math.min(1000, Math.max(0, v));
      }
    }
  }
  return out;
}

module.exports = { sanitizeSettings };
