#!/usr/bin/env python3
"""Fabrique data/recherche.json : l'index du moteur de recherche du site.

L'index est construit en lisant les pages publiées (celles du sitemap), pas les
données : ce que le visiteur trouve est donc exactement ce qui est en ligne.

    python3 publication/recherche.py            # réécrit data/recherche.json
    python3 publication/recherche.py --verifier # contrôle sans rien écrire

À relancer après toute modification d'un cours, du lexique, d'une fiche,
d'un QCM ou d'une page schéma. Les actualités ne sont pas dans l'index :
le moteur les lit directement dans data/actualites.json.
"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup

RACINE = Path(__file__).resolve().parent.parent
SORTIE = RACINE / "data" / "recherche.json"
SITE = "https://apprendre-electricite.fr/"

# Pages du sitemap qu'on ne propose pas dans la recherche.
EXCLUES = {"mentions-legales.html"}
TAILLE_TEXTE = 1600  # caractères gardés par entrée (assez pour retrouver un mot)


def propre(texte):
    return re.sub(r"\s+", " ", texte or "").strip()


def texte_de(noeud, limite=TAILLE_TEXTE):
    if noeud is None:
        return ""
    for inutile in noeud.find_all(["script", "style", "svg", "figure", "nav", "button"]):
        inutile.decompose()
    for inutile in noeud.select(".lecon-kicker, .maj, .source, .module-liens"):
        inutile.decompose()
    return propre(noeud.get_text(" "))[:limite]


def pages_du_sitemap():
    xml = (RACINE / "sitemap.xml").read_text(encoding="utf-8")
    vues = []
    for loc in re.findall(r"<loc>([^<]+)</loc>", xml):
        if not loc.startswith(SITE):
            continue
        chemin = loc[len(SITE):]
        if chemin == "":
            chemin = "index.html"
        if chemin in EXCLUES or chemin.startswith("actualites/") or chemin in vues:
            continue
        if (RACINE / chemin).is_file():
            vues.append(chemin)
    return vues


def lire(chemin):
    soupe = BeautifulSoup((RACINE / chemin).read_text(encoding="utf-8"), "html.parser")
    main = soupe.find("main")
    h1 = propre(main.find("h1").get_text(" ")) if main and main.find("h1") else propre(soupe.title.get_text())
    meta = soupe.find("meta", attrs={"name": "description"})
    return soupe, main, h1, propre(meta["content"]) if meta else ""


def entree(categorie, titre, url, texte, rubrique="", mots=""):
    e = {"c": categorie, "t": titre, "u": url, "x": texte}
    if rubrique:
        e["r"] = rubrique
    if mots:
        e["k"] = mots
    return e


def cours(chemin):
    soupe, main, h1, desc = lire(chemin)
    numero = int(main.get("data-module") or re.match(r"cours/(\d+)", chemin).group(1))
    intro = main.find(class_="cours-intro")
    sortie = [entree("Cours", h1, chemin, propre(desc + " " + texte_de(intro, 600)), f"Cours {numero}")]
    for section in main.select("section.cours-section[id]"):
        h2 = section.find("h2")
        if not h2:
            continue
        titre = propre(h2.get_text(" "))
        h2.decompose()
        sortie.append(entree("Partie de cours", titre, f"{chemin}#{section['id']}", texte_de(section),
                             f"Cours {numero} · {h1}"))
    return sortie


def schema(chemin):
    soupe, main, h1, desc = lire(chemin)
    court = h1.split(":")[0].strip()
    sortie = [entree("Schéma", h1, chemin, desc)]
    for section in main.select("section.cours-section[id]"):
        h2 = section.find("h2")
        if not h2:
            continue
        titre = propre(h2.get_text(" "))
        h2.decompose()
        sortie.append(entree("Schéma", titre, f"{chemin}#{section['id']}", texte_de(section), court))
    return sortie


def terme(chemin):
    soupe, main, h1, desc = lire(chemin)
    ariane = main.find(attrs={"aria-current": "page"})
    court = propre(ariane.get_text()) if ariane else ""
    for h2 in main.find_all("h2"):
        if propre(h2.get_text()) in ("Termes voisins", "Dans les cours"):
            for suite in list(h2.find_next_siblings()):
                if suite.name == "h2":
                    break
                suite.decompose()
            h2.decompose()
    h = main.find("h1")
    if h:
        h.decompose()
    return [entree("Lexique", h1, chemin, texte_de(main), "Lexique", court if court.lower() not in h1.lower() else "")]


def fiche(chemin):
    soupe, main, h1, desc = lire(chemin)
    points = " · ".join(propre(re.sub(r"^\d+", "", propre(h.get_text(" ")))) for h in main.find_all("h2"))
    return [entree("Fiche mémo", h1, chemin, propre(desc + " " + points), "À imprimer")]


def qcm(chemin):
    soupe, main, h1, desc = lire(chemin)
    questions = []
    for q in main.select("section.qcm-question"):
        p = q.find("p")
        if p:
            questions.append(propre(p.get_text(" ")))
    return [entree("QCM corrigé", h1, chemin, propre(desc + " " + " ".join(questions))[:TAILLE_TEXTE], "S'entraîner")]


CATEGORIES_RACINE = {
    "index.html": "Page", "cours.html": "Cours", "lexique.html": "Lexique", "qcm.html": "QCM corrigé",
    "schemas.html": "Schéma", "fiche.html": "Fiche mémo", "examen.html": "S'entraîner",
    "erreurs.html": "S'entraîner", "calculateurs.html": "Outil", "configurateur.html": "Outil",
    "materiel.html": "Outil", "atelier-depannage.html": "Atelier", "atelier-schemas.html": "Atelier",
    "actualites.html": "Actualité", "a-propos.html": "Page",
}


def page_simple(chemin):
    soupe, main, h1, desc = lire(chemin)
    categorie = CATEGORIES_RACINE.get(chemin, "Atelier" if chemin.startswith("atelier") else "Page")
    url = "./" if chemin == "index.html" else chemin
    if chemin == "index.html":
        h1 = "Accueil et parcours"
    titres = " · ".join(propre(h.get_text(" ")) for h in (main.find_all("h2") if main else []))
    sortie = [entree(categorie, h1, url, propre(desc + " " + titres)[:TAILLE_TEXTE])]
    if chemin == "calculateurs.html":
        for section in main.select("section.calc[id]"):
            h2 = section.find("h2")
            titre = propre(h2.get_text(" "))
            h2.decompose()
            sortie.append(entree("Outil", titre, f"{chemin}#{section['id']}", texte_de(section, 500), "Calculateurs"))
    return sortie


def construire():
    entrees = []
    for chemin in pages_du_sitemap():
        if chemin.startswith("cours/"):
            entrees += cours(chemin)
        elif chemin.startswith("schemas/"):
            entrees += schema(chemin)
        elif chemin.startswith("lexique/"):
            entrees += terme(chemin)
        elif chemin.startswith("fiches/"):
            entrees += fiche(chemin)
        elif chemin.startswith("qcm/"):
            entrees += qcm(chemin)
        elif "/" not in chemin:
            entrees += page_simple(chemin)
    return entrees


def verifier(entrees):
    defauts = []
    for e in entrees:
        fichier = e["u"].split("#")[0]
        fichier = "index.html" if fichier == "./" else fichier
        if not (RACINE / fichier).is_file():
            defauts.append(f"page absente : {e['u']}")
        elif "#" in e["u"]:
            ancre = e["u"].split("#")[1]
            if f'id="{ancre}"' not in (RACINE / fichier).read_text(encoding="utf-8"):
                defauts.append(f"ancre absente : {e['u']}")
        if not e["t"]:
            defauts.append(f"titre vide : {e['u']}")
    return defauts


def main():
    entrees = construire()
    defauts = verifier(entrees)
    par_categorie = {}
    for e in entrees:
        par_categorie[e["c"]] = par_categorie.get(e["c"], 0) + 1
    resume = ", ".join(f"{n} {c}" for c, n in sorted(par_categorie.items(), key=lambda x: -x[1]))
    if defauts:
        print("\n".join(defauts))
        print(f"{len(defauts)} défaut(s) : index non écrit.")
        sys.exit(1)
    texte = json.dumps({"version": 1, "entrees": entrees}, ensure_ascii=False, separators=(",", ":"))
    if "--verifier" in sys.argv:
        actuel = SORTIE.read_text(encoding="utf-8") if SORTIE.exists() else ""
        etat = "à jour" if actuel == texte else "PAS à jour : relance sans --verifier"
        print(f"{len(entrees)} entrées ({resume}). Index {etat}.")
        sys.exit(0 if actuel == texte else 1)
    SORTIE.write_text(texte, encoding="utf-8")
    print(f"{len(entrees)} entrées ({resume}). {len(texte.encode('utf-8')) // 1024} Ko écrits dans data/recherche.json.")


if __name__ == "__main__":
    main()
