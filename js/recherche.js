// Recherche dans tout le site : bouton dans l'en-tête, fenêtre de résultats,
// et page recherche.html. L'index (data/recherche.json) est fabriqué par
// publication/recherche.py ; les actualités sont lues dans data/actualites.json.

const VIDES = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "un", "une", "et", "en", "dans", "a", "au", "aux",
  "pour", "sur", "par", "avec", "que", "qui", "quoi", "quel", "quelle", "quels", "quelles", "est", "c", "ce", "se", "s",
  "comment", "faut", "il", "on", "ou"]);

// Façons courantes de dire la même chose : ce que tape le visiteur → mots de l'index.
const EQUIVALENTS = {
  sdb: ["salle", "bain"], douche: ["douche", "bain"], baignoire: ["baignoire", "bain"],
  ddr: ["differentiel"], diff: ["differentiel"], inter: ["interrupteur"], disj: ["disjoncteur"],
  bp: ["bouton", "poussoir"], pc: ["prise"], pe: ["protection"], terre: ["terre"],
  vat: ["vat"], hc: ["heures", "creuses"], pv: ["photovoltaique"], solaire: ["photovoltaique"],
  irve: ["recharge"], borne: ["borne"], cable: ["cable"], fil: ["conducteur"], fils: ["conducteur"],
  gaine: ["gaine"], tableau: ["tableau"], norme: ["norme"],
};

const CATEGORIES = ["Tout", "Cours", "Lexique", "Schéma", "QCM corrigé", "Fiche mémo"];
const NOMS_FILTRES = { "Tout": "Tout", "Cours": "Cours", "Lexique": "Lexique", "Schéma": "Schémas", "QCM corrigé": "QCM", "Fiche mémo": "Fiches" };
const POIDS = { "Cours": 1.35, "Partie de cours": 1.25, "Lexique": 1.2, "Schéma": 1.15, "Fiche mémo": 0.8,
  "QCM corrigé": 0.7, "Outil": 1, "Atelier": 1, "Actualité": 0.75, "S'entraîner": 0.9, "Page": 0.8 };
const EXEMPLES = ["volumes salle de bain", "différentiel 30 mA", "va-et-vient", "section des conducteurs",
  "consignation", "GTL", "télérupteur", "prise de terre"];

export const normaliser = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/œ/g, "oe").replace(/[’']/g, " ");
const racine = (m) => (m.length > 3 && /[sx]$/.test(m) ? m.slice(0, -1) : m);
const mots = (s) => normaliser(s).split(/[^a-z0-9]+/).filter(Boolean);

export function decouper(requete) {
  const sortie = [];
  for (const m of mots(requete)) {
    if (VIDES.has(m) && !/^\d/.test(m)) continue;
    sortie.push(racine(m));
  }
  return sortie;
}

let promesseIndex = null;
export function chargerIndex() {
  if (promesseIndex) return promesseIndex;
  promesseIndex = (async () => {
    const [index, actus] = await Promise.all([
      fetch("data/recherche.json").then((r) => r.json()),
      fetch("data/actualites.json").then((r) => r.json()).catch(() => ({ actualites: [] })),
    ]);
    const entrees = index.entrees.slice();
    for (const a of actus.actualites || []) {
      entrees.push({ c: "Actualité", t: a.titre, u: "actualites.html", x: `${a.texte || ""} ${a.a_retenir || ""}`,
        r: `Actualité du ${String(a.date || "").split("-").reverse().join("/")}` });
    }
    for (const e of entrees) {
      e.nt = mots(`${e.t} ${e.k || ""}`).map(racine);
      e.nr = mots(e.r || "").map(racine);
      e.nx = normaliser(e.x);
      e.cat = e.c === "Partie de cours" ? "Cours" : e.c;
    }
    return entrees;
  })();
  return promesseIndex;
}

// Un mot de la requête est trouvé s'il commence un mot de l'entrée (« volum » trouve « volumes »).
function noteMot(e, m) {
  const variantes = [m, ...(EQUIVALENTS[m] || []).map(racine)];
  let note = 0;
  for (const v of variantes) {
    if (e.nt.some((t) => t === v)) note = Math.max(note, 12);
    else if (e.nt.some((t) => t.startsWith(v))) note = Math.max(note, 8);
    if (e.nr.some((t) => t.startsWith(v))) note = Math.max(note, 4 + (note > 0 ? 2 : 0), note);
    if (note < 4) {
      const i = e.nx.search(new RegExp(`(^|[^a-z0-9])${v.replace(/[^a-z0-9]/g, "")}`));
      if (i >= 0) note = Math.max(note, i < 300 ? 2 : 1.5);
    }
  }
  return note;
}

export function chercher(entrees, requete, categorie = "Tout") {
  const q = decouper(requete);
  if (!q.length) return [];
  const resultats = [];
  for (const e of entrees) {
    if (categorie !== "Tout" && e.cat !== categorie) continue;
    let total = 0, dansTitre = 0, ok = true;
    for (const m of q) {
      const n = noteMot(e, m);
      if (!n) { ok = false; break; }
      total += n;
      if (n >= 8) dansTitre += 1;
    }
    if (!ok) continue;
    if (dansTitre === q.length) total += 6;            // tous les mots dans le titre
    if (normaliser(e.t).includes(normaliser(requete).trim())) total += 5;  // l'expression exacte
    resultats.push({ e, note: total * (POIDS[e.c] || 1) });
  }
  resultats.sort((a, b) => b.note - a.note || a.e.u.localeCompare(b.e.u, "fr", { numeric: true }));
  return resultats.map((r) => r.e);
}

const echapper = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ACCENTS = { a: "aàâä", e: "eéèêë", i: "iîï", o: "oôö", u: "uùûü", c: "cç" };
function motif(q) {
  const parts = q.flatMap((m) => [m, ...(EQUIVALENTS[m] || []).map(racine)]).filter((m) => m.length > 1)
    .map((m) => [...m].map((l) => (ACCENTS[l] ? `[${ACCENTS[l]}]` : l.replace(/[^a-z0-9]/g, ""))).join(""));
  return parts.length ? new RegExp(`(^|[^\\p{L}\\p{N}])(${parts.join("|")})[\\p{L}\\p{N}]*`, "giu") : null;
}
function surligner(texte, re) {
  if (!re) return echapper(texte);
  let sortie = "", fin = 0;
  for (const m of texte.matchAll(re)) {
    const debut = m.index + m[1].length;
    sortie += echapper(texte.slice(fin, debut)) + `<mark>${echapper(m[0].slice(m[1].length))}</mark>`;
    fin = m.index + m[0].length;
  }
  return sortie + echapper(texte.slice(fin));
}
function extrait(texte, re) {
  if (!texte) return "";
  let debut = 0;
  if (re) { re.lastIndex = 0; const m = re.exec(texte); re.lastIndex = 0; if (m && m.index > 90) debut = texte.lastIndexOf(" ", m.index - 60) + 1; }
  const morceau = texte.slice(debut, debut + 170);
  return (debut ? "… " : "") + morceau + (debut + 170 < texte.length ? " …" : "");
}

function rendre(liste, requete, max) {
  const re = motif(decouper(requete));
  return liste.slice(0, max).map((e) => `
    <li><a class="rech-resultat" href="${echapper(e.u)}">
      <span class="rech-cat" data-cat="${echapper(e.cat)}">${echapper(e.c)}</span>
      <span class="rech-corps">
        <b>${surligner(e.t, re)}</b>
        ${e.r && e.r !== e.c ? `<small>${echapper(e.r)}</small>` : ""}
        <span class="rech-extrait">${surligner(extrait(e.x, re), re)}</span>
      </span>
    </a></li>`).join("");
}

// Monte le champ et la liste dans « hote ». Renvoie { chercher(q) }.
function monter(hote, { max = 30, surChoix } = {}) {
  hote.innerHTML = `
    <form class="rech-form" role="search" action="recherche.html">
      <label class="rech-label" for="rech-champ-${max}">Chercher dans le site</label>
      <div class="rech-ligne">
        <input id="rech-champ-${max}" class="rech-champ" type="search" name="q" autocomplete="off" spellcheck="false"
          placeholder="volumes salle de bain, différentiel, va-et-vient…" enterkeyhint="search">
        <button class="rech-ok" type="submit" aria-label="Lancer la recherche">🔍</button>
      </div>
    </form>
    <div class="rech-filtres" role="group" aria-label="Limiter à">${CATEGORIES.map((c, i) =>
      `<button type="button" class="rech-filtre${i ? "" : " actif"}" data-cat="${c}" aria-pressed="${i ? "false" : "true"}">${NOMS_FILTRES[c]}</button>`).join("")}</div>
    <p class="rech-etat" aria-live="polite"></p>
    <ul class="rech-liste"></ul>`;
  const champ = hote.querySelector(".rech-champ"), liste = hote.querySelector(".rech-liste"), etat = hote.querySelector(".rech-etat");
  let categorie = "Tout", choisi = -1;

  const montrerExemples = () => {
    etat.innerHTML = "Essaie par exemple :";
    liste.innerHTML = `<li class="rech-exemples">${EXEMPLES.map((x) => `<button type="button" class="rech-exemple">${x}</button>`).join("")}</li>`;
  };
  const lancer = async () => {
    const q = champ.value.trim();
    choisi = -1;
    if (decouper(q).length === 0) { montrerExemples(); return; }
    let entrees;
    try { entrees = await chargerIndex(); } catch (e) { etat.textContent = "La recherche n'a pas pu se charger. Vérifie ta connexion et réessaie."; liste.innerHTML = ""; return; }
    if (champ.value.trim() !== q) return;
    const trouves = chercher(entrees, q, categorie);
    if (!trouves.length) {
      const ailleurs = categorie !== "Tout" ? chercher(entrees, q, "Tout").length : 0;
      etat.textContent = ailleurs ? `Rien dans cette rubrique, mais ${ailleurs} résultat${ailleurs > 1 ? "s" : ""} dans « Tout ».`
        : `Aucun résultat pour « ${q} ». Essaie un seul mot, ou regarde dans le lexique.`;
      liste.innerHTML = ailleurs ? "" : `<li class="rech-exemples"><a class="rech-exemple" href="lexique.html">Ouvrir le lexique</a><a class="rech-exemple" href="cours.html">Voir tous les cours</a></li>`;
      return;
    }
    etat.textContent = `${trouves.length} résultat${trouves.length > 1 ? "s" : ""}${trouves.length > max ? `, les ${max} premiers affichés` : ""}`;
    liste.innerHTML = rendre(trouves, q, max);
  };
  let attente = 0;
  champ.addEventListener("input", () => { clearTimeout(attente); attente = setTimeout(lancer, 90); });
  hote.querySelector(".rech-form").addEventListener("submit", (ev) => {
    const premier = liste.querySelector(".rech-resultat.choisi") || (surChoix ? liste.querySelector(".rech-resultat") : null);
    if (premier) { ev.preventDefault(); premier.click(); } else if (!surChoix) { ev.preventDefault(); lancer(); }
  });
  hote.querySelector(".rech-filtres").addEventListener("click", (ev) => {
    const b = ev.target.closest(".rech-filtre");
    if (!b) return;
    categorie = b.dataset.cat;
    hote.querySelectorAll(".rech-filtre").forEach((f) => { f.classList.toggle("actif", f === b); f.setAttribute("aria-pressed", String(f === b)); });
    lancer();
  });
  liste.addEventListener("click", (ev) => {
    const ex = ev.target.closest("button.rech-exemple");
    if (ex) { champ.value = ex.textContent; champ.focus(); lancer(); return; }
    if (ev.target.closest(".rech-resultat")) surChoix?.();
  });
  champ.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    const liens = [...liste.querySelectorAll(".rech-resultat")];
    if (!liens.length) return;
    ev.preventDefault();
    choisi = Math.max(0, Math.min(liens.length - 1, choisi + (ev.key === "ArrowDown" ? 1 : -1)));
    liens.forEach((l, i) => l.classList.toggle("choisi", i === choisi));
    liens[choisi].scrollIntoView({ block: "nearest" });
  });
  montrerExemples();
  return { champ, chercher: (q) => { champ.value = q; return lancer(); } };
}

// Bouton dans l'en-tête + fenêtre de recherche. Appelé par menu.js sur toutes les pages.
export function brancherRecherche(entete) {
  if (!entete || entete.querySelector(".bouton-recherche") || document.querySelector(".page-recherche")) return;
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.className = "bouton-recherche";
  bouton.setAttribute("aria-label", "Rechercher dans le site");
  bouton.innerHTML = `<span aria-hidden="true">🔍</span><span class="bouton-recherche-txt">Rechercher</span>`;
  entete.appendChild(bouton);

  let fenetre = null, moteur = null, avant = null;
  const fermer = () => { if (!fenetre) return; fenetre.hidden = true; document.documentElement.classList.remove("rech-ouverte"); avant?.focus?.(); };
  const ouvrir = () => {
    if (!fenetre) {
      fenetre = document.createElement("div");
      fenetre.className = "rech-fenetre";
      fenetre.innerHTML = `<div class="rech-fond"></div>
        <div class="rech-boite" role="dialog" aria-modal="true" aria-label="Rechercher dans le site">
          <button type="button" class="rech-fermer" aria-label="Fermer la recherche">✕</button>
          <div class="rech-hote"></div>
        </div>`;
      document.body.appendChild(fenetre);
      moteur = monter(fenetre.querySelector(".rech-hote"), { max: 30, surChoix: fermer });
      fenetre.querySelector(".rech-fond").addEventListener("click", fermer);
      fenetre.querySelector(".rech-fermer").addEventListener("click", fermer);
    }
    avant = document.activeElement;
    fenetre.hidden = false;
    document.documentElement.classList.add("rech-ouverte");
    moteur.champ.focus();
    moteur.champ.select();
    chargerIndex().catch(() => {});
  };
  bouton.addEventListener("click", ouvrir);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && fenetre && !fenetre.hidden) { fermer(); return; }
    const saisie = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((ev.key === "/" && !saisie && !ev.ctrlKey && !ev.metaKey) || (ev.key.toLowerCase() === "k" && (ev.ctrlKey || ev.metaKey))) { ev.preventDefault(); ouvrir(); }
  });
}

// Page recherche.html : la même recherche, en pleine page, avec ?q= dans l'adresse.
export function brancherPageRecherche() {
  const hote = document.querySelector(".page-recherche .rech-hote");
  if (!hote) return;
  const moteur = monter(hote, { max: 60 });
  const q = new URLSearchParams(location.search).get("q") || "";
  if (q) moteur.chercher(q);
  moteur.champ.focus();
  moteur.champ.addEventListener("input", () => {
    const v = moteur.champ.value.trim();
    history.replaceState(null, "", v ? `recherche.html?q=${encodeURIComponent(v)}` : "recherche.html");
  });
}

// Page « Tous les cours » : sous chaque cours, la liste de ses parties (repliée).
export async function detaillerCours() {
  const liens = [...document.querySelectorAll(".liste-modules a[href^='cours/']")];
  if (!liens.length) return;
  let entrees;
  try { entrees = await chargerIndex(); } catch (e) { return; }
  for (const lien of liens) {
    const page = lien.getAttribute("href");
    const parties = entrees.filter((e) => e.c === "Partie de cours" && e.u.startsWith(page + "#"));
    const li = lien.closest("li");
    if (!parties.length || !li || li.querySelector(".parties")) continue;
    const d = document.createElement("details");
    d.className = "parties";
    d.innerHTML = `<summary>${parties.length} parties</summary><ol>${parties.map((p) =>
      `<li><a href="${echapper(p.u)}">${echapper(p.t.replace(/^\d+\.\s*/, ""))}</a></li>`).join("")}</ol>`;
    li.appendChild(d);
  }
}

// Page d'un cours : le sommaire des parties, juste avant le cours.
export function sommaireDuCours() {
  const cours = document.querySelector(".page-cours:not(.page-schema) article.cours");
  if (!cours || document.querySelector(".cours-sommaire")) return;
  const sections = [...cours.querySelectorAll("section.cours-section[id]")].filter((s) => s.querySelector("h2"));
  if (sections.length < 2) return;
  const nav = document.createElement("nav");
  nav.className = "cours-sommaire";
  nav.setAttribute("aria-label", "Sommaire du cours");
  const page = location.pathname.replace(/^\//, "").split("/").slice(-2).join("/");
  nav.innerHTML = `<b>Dans ce cours</b><ol>${sections.map((s) =>
    `<li><a href="${page}#${s.id}">${echapper(s.querySelector("h2").textContent.trim().replace(/^\d+\.\s*/, ""))}</a></li>`).join("")}</ol>`;
  cours.parentNode.insertBefore(nav, cours);
}
