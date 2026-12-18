// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Nettoyage des gabarits HTML des thèmes : seule une liste fermée de balises et d'attributs est gardée.
// Tout le reste disparaît : <script>, <style>, <iframe>, <form>, attributs on*, liens javascript:…
// Le HTML est entièrement réécrit à partir de ce qui a été gardé (rien n'est recopié tel quel).
// Les pages du cœur ont en plus une politique de sécurité (CSP) qui bloque tout script non prévu.

// Balises gardées (le contenu des autres est gardé, sauf pour DROP_CONTENT).
const TAGS = new Set([
  "a", "abbr", "article", "aside", "b", "blockquote", "br", "code", "div", "em", "figcaption", "figure",
  "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "li", "mark", "nav", "ol", "p",
  "pre", "s", "section", "small", "span", "strong", "sub", "sup", "u", "ul",
  // SVG décoratif
  "svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "defs",
  "lineargradient", "radialgradient", "stop", "text", "tspan",
]);
const VOID = new Set(["br", "hr", "img"]);
// Balises supprimées avec tout leur contenu.
const DROP_CONTENT = new Set([
  "script", "style", "iframe", "object", "embed", "template", "noscript", "textarea", "title", "select",
  "option", "math", "frameset", "frame", "applet", "xmp", "noembed", "plaintext", "head", "foreignobject",
]);
// Nom des balises SVG avec leur casse d'origine (le HTML est lu en minuscules).
const SVG_CASE = { lineargradient: "linearGradient", radialgradient: "radialGradient" };

const GLOBAL_ATTRS = new Set(["id", "class", "title", "role", "style", "lang", "dir", "hidden"]);
const ID_PREFIX = "theme-";
const TAG_ATTRS = {
  a: ["href"],
  img: ["src", "alt", "width", "height", "loading", "decoding"],
  ol: ["start", "reversed"],
  svg: ["viewbox", "width", "height", "xmlns", "preserveaspectratio", "fill", "stroke"],
};
const SVG_ATTRS = new Set([
  "d", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
  "stroke-linejoin", "stroke-dasharray", "opacity", "transform", "cx", "cy", "r", "rx", "ry", "x", "y",
  "x1", "y1", "x2", "y2", "width", "height", "points", "offset", "stop-color", "stop-opacity",
  "gradientunits", "gradienttransform", "text-anchor", "font-size", "font-weight", "dx", "dy",
]);
const SVG_ATTR_CASE = {
  viewbox: "viewBox", preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits", gradienttransform: "gradientTransform",
};
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "defs",
  "lineargradient", "radialgradient", "stop", "text", "tspan"]);

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeText = (s) => s.replace(/&(?!(#x[0-9a-f]+|#\d+|[a-z]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Une image : fichier du thème (chemin relatif simple) ou image intégrée en base64.
const SAFE_SRC = /^(?:[a-z0-9_-][\w./-]*|data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+)$/i;
// Un lien : site web en https/http, ou ancre de la page.
const SAFE_HREF = /^(?:https?:\/\/[^\s"'<>]+|#[\w-]*)$/i;
// Style en ligne : pas d'adresse externe, d'import ni d'expression.
// image-set(/image(/cross-fade( acceptent une chaîne nue comme URL (CSS Images 4) sans « url( » :
// bloqués pour empêcher le beaconing. position:fixed/absolute + z-index élevés bloqués
// pour empêcher le redressement d'UI sur les pages du cœur.
const UNSAFE_STYLE = /url\s*\(|@import|expression\s*\(|javascript:|behavior\s*:|-moz-binding|\\|image-set\s*\(|image\s*\(|cross-fade\s*\(|element\s*\(|paint\s*\(|position\s*:\s*(fixed|absolute)|z-index\s*:\s*\d{3,}/i;

function cleanAttr(tag, name, rawValue, srcPrefix) {
  const value = decodeEntities(rawValue).trim();
  if (name.startsWith("on")) return null;
  if (name.startsWith("aria-") && /^aria-[a-z]+$/.test(name)) return value.slice(0, 200);
  if (name.startsWith("data-") && /^data-[a-z0-9-]{1,40}$/.test(name)) return value.slice(0, 200);
  // Les id sont préfixés (« theme-… ») pour ne jamais prendre la place d'un élément du cœur.
  if (name === "id") return /^[a-z][\w-]{0,40}$/i.test(value) ? ID_PREFIX + value : null;
  const allowed = GLOBAL_ATTRS.has(name) || (TAG_ATTRS[tag] || []).includes(name) || (SVG_TAGS.has(tag) && SVG_ATTRS.has(name));
  if (!allowed) return null;
  if (name === "style") return UNSAFE_STYLE.test(value) ? null : value.slice(0, 1000);
  if (name === "href") return SAFE_HREF.test(value) ? value.replace(/^#(?=.)/, "#" + ID_PREFIX) : null;
  if (name === "src") {
    if (!SAFE_SRC.test(value) || value.includes("..")) return null;
    return value.startsWith("data:") ? value.replace(/\s+/g, "") : srcPrefix + value.replace(/^\.\//, "");
  }
  if (name === "class") return value.replace(/[^\w\s-]/g, "").slice(0, 200);
  if (name === "fill" || name === "stroke" || name === "stop-color") {
    // Couleur, ou référence à un dégradé du gabarit : url(#nom).
    const ref = /^url\(\s*#([a-z][\w-]{0,40})\s*\)$/i.exec(value);
    if (ref) return "url(#" + ID_PREFIX + ref[1] + ")";
    return /^[#\w\s(),.%-]+$/.test(value) && !/url/i.test(value) ? value : null;
  }
  return value.slice(0, 500);
}

// html : gabarit du thème. srcPrefix : adresse ajoutée devant les images relatives (ex. "/theme/").
function sanitizeHtml(html, { srcPrefix = "" } = {}) {
  const out = [];
  const open = []; // balises ouvertes gardées
  let dropUntil = null; // balise dont on saute tout le contenu
  const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[^>]*>?|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|<|[^<]+/g;
  let m;
  while ((m = re.exec(String(html)))) {
    const token = m[0];
    if (m[2] === undefined) {
      // Texte, commentaire, doctype, « < » isolé.
      if (dropUntil || token.startsWith("<!") || token.startsWith("<?")) continue;
      out.push(token === "<" ? "&lt;" : escapeText(token));
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (dropUntil) {
      if (closing && tag === dropUntil) dropUntil = null;
      continue;
    }
    if (DROP_CONTENT.has(tag)) {
      if (!closing && !m[4]) dropUntil = tag;
      continue;
    }
    if (!TAGS.has(tag)) continue;
    const name = SVG_CASE[tag] || tag;
    if (closing) {
      const i = open.lastIndexOf(tag);
      if (i < 0) continue;
      while (open.length > i) closeTag(out, open.pop());
      continue;
    }
    const attrs = [];
    const attrRe = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a;
    const seen = new Set();
    while ((a = attrRe.exec(m[3]))) {
      const attrName = a[1].toLowerCase();
      if (seen.has(attrName)) continue;
      seen.add(attrName);
      const cleaned = cleanAttr(tag, attrName, a[2] ?? a[3] ?? a[4] ?? "", srcPrefix);
      if (cleaned === null) continue;
      attrs.push(" " + (SVG_ATTR_CASE[attrName] || attrName) + '="' + escapeAttr(cleaned) + '"');
    }
    if (tag === "a" && attrs.some((x) => x.startsWith(' href="http'))) attrs.push(' target="_blank" rel="noopener noreferrer"');
    const selfClosing = VOID.has(tag) || (m[4] === "/" && SVG_TAGS.has(tag));
    out.push("<" + name + attrs.join("") + (selfClosing && SVG_TAGS.has(tag) ? "/>" : ">"));
    if (!selfClosing) open.push(tag);
  }
  while (open.length) closeTag(out, open.pop());
  return out.join("");
}

function closeTag(out, tag) {
  out.push("</" + (SVG_CASE[tag] || tag) + ">");
}

module.exports = { sanitizeHtml };
