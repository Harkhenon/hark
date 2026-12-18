// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Moteur des messages de Hark! : variables et conditions, pour tous les plugins.
//  - côté plugin : hark.template (plugin-host.js charge ce fichier) ;
//  - côté pages : <script src="/core/template.js"></script> → HarkTemplate (contrôle en direct des champs).
//
// {variable} ou {variable:argument} (ex. {random:1-100}, {compteur:morts}) ;
// {si condition}…{sinon si condition}…{sinon}…{fin} (imbricables). Une condition :
//   « count »  (vraie si la valeur n'est ni vide ni 0)      « non musique »
//   « count > 10 », « role = modo », « mot1 != pile »       opérateurs = != > < >= <= et « contient »
//   plusieurs conditions avec « et » / « ou » (« et » d'abord).
// De chaque côté : un nom de variable (sans accolades ; mot1 à mot9 pour les mots après une commande), sinon le texte
// tel quel (guillemets facultatifs : "en pause"). Les nombres se comparent comme des nombres, le texte sans tenir
// compte des majuscules. Une variable inconnue est laissée telle quelle ({inconnue}).
(function (root) {
  // {variable} ou {variable:argument} (ex. {random:1-100}, {compteur:morts}) ;
  // {si condition}…{sinon si condition}…{sinon}…{fin} (imbricables). Une condition :
  //   « count »  (vraie si la valeur n'est ni vide ni 0)      « non musique »
  //   « count > 10 », « role = modo », « mot1 != pile »       opérateurs = != > < >= <= et « contient »
  //   plusieurs conditions avec « et » / « ou » (« et » d'abord).
  // De chaque côté : un nom de variable (sans accolades ; mot1 à mot9 pour les mots après la commande), sinon le texte
  // tel quel (guillemets facultatifs : "en pause"). Les nombres se comparent comme des nombres, le texte sans tenir
  // compte des majuscules.
  const CONTROL = /^(si|sinon si|sinon|fin)(?:\s+(.*))?$/i;
  const VAR_TAG = /^([a-zà-ÿ]\w*|[1-9])(?::(.*))?$/i;

  function parseTemplate(text) {
    const root = { nodes: [] };
    const stack = [];
    let cur = root.nodes;
    const errors = [];
    const re = /\{([^{}\n]{1,200})\}/g;
    let last = 0, m;
    const push = (s) => { if (s) cur.push(s); };
    while ((m = re.exec(text))) {
      push(text.slice(last, m.index));
      last = re.lastIndex;
      const tag = m[1].trim();
      const ctl = CONTROL.exec(tag);
      if (ctl) {
        const kw = ctl[1].toLowerCase().replace(/\s+/, " "), arg = (ctl[2] || "").trim();
        const top = stack[stack.length - 1];
        if (kw === "si") {
          if (!arg) { errors.push("{si} sans condition"); push(m[0]); continue; }
          const node = { branches: [{ cond: parseCondition(arg), nodes: [] }], otherwise: null };
          cur.push(node);
          stack.push(node);
          cur = node.branches[0].nodes;
        } else if (!top) {
          errors.push("{" + kw + "} sans {si} avant");
          push(m[0]);
        } else if (kw === "sinon si") {
          if (top.otherwise) errors.push("{sinon si} après {sinon}");
          const b = { cond: parseCondition(arg), nodes: [] };
          top.branches.push(b);
          cur = b.nodes;
        } else if (kw === "sinon") {
          top.otherwise = [];
          cur = top.otherwise;
        } else { // fin
          stack.pop();
          const up = stack[stack.length - 1];
          cur = !up ? root.nodes : up.otherwise || up.branches[up.branches.length - 1].nodes;
        }
        continue;
      }
      const v = VAR_TAG.exec(tag);
      if (v) cur.push({ name: v[1].toLowerCase(), arg: v[2] === undefined ? null : v[2].trim() });
      else push(m[0]); // texte entre accolades qui n'est pas une variable : gardé tel quel
    }
    push(text.slice(last));
    if (stack.length) errors.push(stack.length > 1 ? stack.length + " {si} sans {fin}" : "{si} sans {fin}");
    return { nodes: root.nodes, errors };
  }

  const OPS = ["!=", ">=", "<=", "=", ">", "<"];
  function parseOperand(s) {
    s = s.trim();
    const q = /^"(.*)"$|^'(.*)'$|^«\s*(.*?)\s*»$/.exec(s);
    if (q) return { text: q[1] ?? q[2] ?? q[3] };
    const v = /^(mot)([1-9])$/i.exec(s);
    if (v) return { name: v[2], arg: null };
    const n = VAR_TAG.exec(s);
    if (n && !/^\d+$/.test(s)) return { name: n[1].toLowerCase(), arg: n[2] === undefined ? null : n[2].trim(), raw: s };
    return { text: s };
  }
  function parseCondition(s) {
    return s.split(/\s+ou\s+/i).map((part) => part.split(/\s+et\s+/i).map((atom) => {
      atom = atom.trim();
      let not = false;
      if (/^non\s+/i.test(atom)) { not = true; atom = atom.replace(/^non\s+/i, ""); }
      const c = /^(.*?)\s+contient\s+(.*)$/i.exec(atom);
      if (c) return { not, op: "contient", a: parseOperand(c[1]), b: parseOperand(c[2]) };
      for (const op of OPS) {
        const i = atom.indexOf(op);
        if (i > 0) return { not, op, a: parseOperand(atom.slice(0, i)), b: parseOperand(atom.slice(i + op.length)) };
      }
      return { not, op: null, a: parseOperand(atom) };
    }));
  }

  // Variables citées dans un modèle (réponses et conditions), pour ne lire que ce qui sert : [{ name, arg }].
  function templateVars(nodes, out = []) {
    const operand = (o) => { if (o && o.name) out.push({ name: o.name, arg: o.arg }); };
    for (const n of nodes) {
      if (typeof n === "string") continue;
      if (n.name) out.push(n);
      else {
        for (const b of n.branches) { b.cond.forEach((and) => and.forEach((x) => { operand(x.a); operand(x.b); })); templateVars(b.nodes, out); }
        if (n.otherwise) templateVars(n.otherwise, out);
      }
    }
    return out;
  }

  // value(name, arg) → texte de la variable, ou undefined si elle n'existe pas.
  function renderTemplate(nodes, value) {
    const operandValue = (o) => {
      if (!o) return "";
      if (o.text !== undefined) return o.text;
      const v = value(o.name, o.arg);
      return v === undefined ? o.raw ?? o.name : String(v ?? "");
    };
    const truthy = (v) => { v = String(v).trim(); return v !== "" && v !== "0"; };
    const num = (v) => (/^[-+]?\d+(?:[.,]\d+)?$/.test(String(v).trim()) ? Number(String(v).trim().replace(",", ".")) : null);
    const test = (x) => {
      const a = operandValue(x.a);
      let r;
      if (!x.op) r = truthy(a);
      else {
        const b = operandValue(x.b);
        const na = num(a), nb = num(b);
        const la = String(a).trim().toLowerCase(), lb = String(b).trim().toLowerCase();
        if (x.op === "contient") r = la.includes(lb);
        else if (x.op === "=" || x.op === "!=") r = (na !== null && nb !== null ? na === nb : la === lb) === (x.op === "=");
        else {
          const [p, q] = na !== null && nb !== null ? [na, nb] : [la, lb];
          r = x.op === ">" ? p > q : x.op === "<" ? p < q : x.op === ">=" ? p >= q : p <= q;
        }
      }
      return x.not ? !r : r;
    };
    let out = "";
    for (const n of nodes) {
      if (typeof n === "string") out += n;
      else if (n.name) {
        const v = value(n.name, n.arg);
        out += v === undefined ? "{" + n.name + (n.arg !== null ? ":" + n.arg : "") + "}" : String(v ?? "");
      } else {
        const b = n.branches.find((br) => br.cond.some((and) => and.every(test)));
        out += renderTemplate(b ? b.nodes : n.otherwise || [], value);
      }
    }
    return out;
  }

  // {random:1-100} (nombre entre deux bornes) ou {random:pile|face} (un des choix).
  function random(arg) {
    const r = /^\s*(-?\d+)\s*-\s*(-?\d+)\s*$/.exec(arg || "");
    if (r) {
      const [lo, hi] = [Number(r[1]), Number(r[2])].sort((x, y) => x - y);
      return String(lo + Math.floor(Math.random() * (hi - lo + 1)));
    }
    const choices = String(arg || "").split("|").map((x) => x.trim()).filter(Boolean);
    return choices.length ? choices[Math.floor(Math.random() * choices.length)] : undefined;
  }

  // Le plus simple : fill("💀 Mort n°{value}{si value >= 10} (aïe){fin}", { value: 12 }).
  // values : objet (noms en minuscules) ou fonction (nom, argument) → texte, ou undefined si inconnue.
  // {random:…} marche partout. Renvoie le texte, espaces doublés resserrés.
  function fill(text, values = {}) {
    const get = typeof values === "function" ? values : (name, arg) => {
      if (arg === null && Object.prototype.hasOwnProperty.call(values, name)) return values[name] == null ? "" : String(values[name]);
      return undefined;
    };
    const value = (name, arg) => {
      const v = get(name, arg);
      if (v !== undefined) return v;
      return name === "random" ? random(arg) : undefined;
    };
    return renderTemplate(parseTemplate(String(text || "")).nodes, value).replace(/[ \t]{2,}/g, " ").trim();
  }

  // Contrôle pour un champ : erreurs de structure et variables qui ne sont pas dans « known » (noms en minuscules).
  function check(text, known) {
    const { nodes, errors } = parseTemplate(String(text || ""));
    const unknown = known
      ? [...new Set(templateVars(nodes).filter((v) => !/^[1-9]$/.test(v.name) && v.name !== "random" && !known.includes(v.name))
        .map((v) => "{" + v.name + (v.arg !== null && v.arg !== undefined ? ":" + v.arg : "") + "}"))]
      : [];
    return { errors, unknown };
  }

  const api = { parse: parseTemplate, render: renderTemplate, vars: templateVars, fill, check, random };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HarkTemplate = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
