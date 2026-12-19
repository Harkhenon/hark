// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Lecture d'un message du chat : est-il interdit, et pourquoi ? Aucun appel à Twitch ici.
// Les mots sont cherchés en entier, malgré les accents, les majuscules, les chiffres à la place des lettres (c0nn4rd),
// les lettres répétées (connnnard) ou séparées (c.o.n.n.a.r.d), et les lettres d'autres alphabets qui se ressemblent.

const ZERO_WIDTH = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\u{e0000}-\u{e0fff}]/gu;
const LOOKALIKES = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ј: "j", ѕ: "s", α: "a", β: "b", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", œ: "oe", æ: "ae", ø: "o", ł: "l", ß: "ss", ı: "i" };
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "€": "e", "!": "i" };

function normalize(text) {
  return String(text).replace(ZERO_WIDTH, "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\x00-\x7f]/g, (c) => LOOKALIKES[c] || c)
    .replace(/[\u2018\u2019\u02bc`´]/g, "'");
}
// « f.d.p », « c o n n a r d » : au moins trois lettres isolées qui se suivent sont recollées.
const join = (t) => t.replace(/(?<![a-z0-9])[a-z0-9](?:[\s._*\-|/]{1,3}[a-z0-9](?![a-z0-9])){2,}/g, (m) => m.replace(/[^a-z0-9]/g, ""));
// Chiffres et signes mis pour des lettres, dans les mots qui contiennent au moins une lettre.
const unleet = (t) => t.replace(/[a-z0-9@$€!]+/g, (w) => (/[a-z]/.test(w) ? w.replace(/[013457@$€]|!(?=[a-z])/g, (c) => LEET[c]) : w));
const variants = (text) => { const n = normalize(text); return [...new Set([n, join(n), unleet(n), join(unleet(n))])]; };

// Une lettre répétée : le nombre écrit dans le mot, ou trois et plus (insistance).
const letter = (c, n) => (n > 2 ? `${c}{3,}` : `(?:${c.repeat(n)}|${c}{3,})`);
// Expression d'une liste de mots ou de phrases. « * » remplace n'importe quelle suite de lettres.
function compile(entries) {
  const parts = [];
  for (const entry of entries) {
    const words = normalize(entry).match(/[a-z0-9*]+/g) || [];
    if (words.join("").replace(/\*/g, "").length < 2) continue; // une lettre seule bloquerait tout
    parts.push(words.map((w) => w.replace(/\*+/g, "*").replace(/\*|([a-z0-9])\1*/g, (run, c) => (run === "*" ? "[a-z0-9]*" : letter(c, run.length)))).join("[^a-z0-9]+") + (words.at(-1).endsWith("*") ? "" : "s?"));
  }
  return parts.length ? new RegExp(`(?<![a-z0-9])(?:${parts.join("|")})(?![a-z0-9])`, "g") : null;
}
// Une liste de mots : { find(texte) } → ce qui a été trouvé, ou null. allowed : mots et phrases retirés avant de chercher.
function matcher(entries, allowed = []) {
  const re = compile(entries), ok = compile(allowed);
  return { find(text) {
    if (!re) return null;
    for (const v of variants(text)) {
      re.lastIndex = 0;
      const m = re.exec(ok ? v.replace(ok, " · ") : v);
      if (m) return m[0];
    }
    return null;
  } };
}

// --- Liens --------------------------------------------------------------------------------------------------
// Fins de domaine qui ne sont pas des mots ; les autres (« oui.de rien », « salut.ca va ») comptent seulement avec une adresse derrière.
const TLD = "com|fr|net|org|gg|tv|io|ru|xyz|eu|info|app|dev|shop|store|online|site|live|club|link|ly|top|cc|pl|click|uk|cn|biz|pro|fun|icu|vip|gift|ws|su|page|space|website|stream";
const TLD_WORD = "ca|de|es|it|me|to|be|ch|co|la|us|in|at|sh|am|fm|im|is";
const LINK = new RegExp(`(?:https?:\\/\\/|www\\.)([^\\s/?#]+)|(?<![\\w@.-])((?:[a-z0-9-]+\\.)+(?:${TLD})(?![\\w-]|\\.[a-z]))|(?<![\\w@.-])((?:[a-z0-9-]+\\.)+(?:${TLD_WORD}))\\/\\w`, "gi");
function links(text) {
  const t = String(text).replace(ZERO_WIDTH, "").normalize("NFKC").replace(/\s*[([{]\s*(?:dot|point|\.)\s*[)\]}]\s*/gi, ".");
  return [...t.matchAll(LINK)].map((m) => (m[1] || m[2] || m[3]).toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+$/, "").replace(/^.*@/, "").replace(/:\d+$/, ""));
}
const allowedHost = (host, list) => list.some((d) => { d = d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""); return d && (host === d || host.endsWith("." + d)); });

// --- Coordonnées : téléphone français, e-mail, adresse IP ------------------------------------------------------
const CONTACTS = [/(?<!\d)(?:(?:\+|00)33[ .-]?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d)/, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/];
const contact = (text) => CONTACTS.some((re) => re.test(text));

// --- Forme du message --------------------------------------------------------------------------------------------
function shape(text, fragments) {
  const plain = fragments?.length ? fragments.filter((f) => f.type !== "emote" && f.type !== "mention").map((f) => f.text).join(" ") : text;
  const letters = plain.match(/\p{L}/gu) || [], upper = letters.filter((c) => c !== c.toLowerCase());
  return {
    caps: letters.length >= 12 ? Math.round((100 * upper.length) / letters.length) : 0,
    emotes: (fragments || []).filter((f) => f.type === "emote").length + (plain.match(/\p{Extended_Pictographic}/gu) || []).length,
    zalgo: /\p{M}{4,}/u.test(text),
  };
}

module.exports = { normalize, matcher, links, allowedHost, contact, shape };
