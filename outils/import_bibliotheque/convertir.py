#!/usr/bin/env python3
"""Convert the companion UTF-8 semicolon CSV files into an app v3 library JSON."""

import argparse
import csv
import json
import re
import sys
import unicodedata
import uuid
from datetime import datetime, timezone
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT_NAMES = {
    "echauffement": "Échauffement",
    "technique": "Technique",
    "repertoire": "Répertoire",
}
NODE_FIELDS = [
    "cle", "niveau", "parent_cle", "nom", "reglage", "ordre",
    "description", "couleur", "archive",
]
EXERCISE_FIELDS = [
    "cle", "nom", "famille_cle", "duree", "actif", "force", "consigne",
    "tempo_cible", "tempo_depart", "unite_tempo", "tags", "lien_ressource",
    "ordre", "duree_min", "duree_max", "exercice_source_cle",
]
PIECE_FIELDS = [
    "cle", "titre", "compositeur", "statut", "sous_statut", "priorite",
    "tonalite", "duree_estimee", "tempo_cible", "date_debut", "echeance",
    "lien_partition", "lien_enregistrement", "notes", "facilite",
    "intervalle", "prochaine_revision", "derniere_revision", "nb_revisions",
]
KEY_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
UUID4_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def fail(message):
    raise ValueError(message)


def read_csv(folder, filename, expected_fields):
    path = folder / filename
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        if reader.fieldnames != expected_fields:
            fail(
                f"{filename} : les colonnes ne correspondent pas au modèle.\n"
                f"Attendu : {';'.join(expected_fields)}"
            )
        rows = []
        seen = set()
        for line_number, row in enumerate(reader, start=2):
            if None in row:
                fail(f"{filename}, ligne {line_number} : la ligne contient trop de colonnes.")
            if not row or all(not (value or "").strip() for value in row.values()):
                continue
            key = (row.get("cle") or "").strip()
            if not KEY_PATTERN.fullmatch(key):
                fail(f"{filename}, ligne {line_number} : « cle » doit être une clé simple sans espace.")
            if key in seen:
                fail(f"{filename}, ligne {line_number} : clé en double « {key} ».")
            seen.add(key)
            rows.append((line_number, {name: (value or "").strip() for name, value in row.items()}))
    return rows


def optional_text(value):
    return value if value else ""


def integer(value, label, *, minimum=None, maximum=None, blank_none=False):
    if not value and blank_none:
        return None
    if not re.fullmatch(r"-?\d+", value or ""):
        fail(f"{label} : entrez un nombre entier" + (" ou laissez vide." if blank_none else "."))
    result = int(value)
    if minimum is not None and result < minimum:
        fail(f"{label} : la valeur minimale est {minimum}.")
    if maximum is not None and result > maximum:
        fail(f"{label} : la valeur maximale est {maximum}.")
    return result


def number(value, label, *, blank_none=False):
    if not value and blank_none:
        return None
    try:
        result = float((value or "").replace(",", "."))
    except ValueError:
        fail(f"{label} : entrez un nombre décimal" + (" ou laissez vide." if blank_none else "."))
    if result != result or result in (float("inf"), float("-inf")):
        fail(f"{label} : le nombre doit être fini.")
    return result


def boolean(value, label, default=None):
    if not value and default is not None:
        return default
    normalized = (value or "").casefold()
    if normalized in ("oui", "true", "1", "yes"):
        return True
    if normalized in ("non", "false", "0", "no"):
        return False
    fail(f"{label} : utilisez oui/non ou true/false.")


def optional_date(value, label, *, timestamp=False):
    if not value:
        return None if timestamp else ""
    if timestamp:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            fail(f"{label} : entrez une date/heure ISO UTC, par exemple 2026-03-01T10:00:00Z.")
        if parsed.tzinfo is None or parsed.utcoffset().total_seconds() != 0:
            fail(f"{label} : la date/heure doit être en UTC (suffixe Z).")
        return parsed.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    if not DATE_PATTERN.fullmatch(value):
        fail(f"{label} : entrez une date au format AAAA-MM-JJ ou laissez vide.")
    try:
        datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        fail(f"{label} : la date n’existe pas.")
    return value


def ensure_id(mapping, entity, key):
    table = mapping.setdefault(entity, {})
    if key not in table:
        table[key] = str(uuid.uuid4())
    value = table[key]
    if not UUID4_PATTERN.fullmatch(value):
        fail(f"identifiants.json : identifiant invalide pour {entity}.{key}.")
    return value


def normalize_name(value):
    normalized = unicodedata.normalize("NFD", value.casefold())
    return "".join(character for character in normalized if unicodedata.category(character) != "Mn").strip()


def find_unique_match(records, predicate, label):
    matches = [record for record in records if predicate(record)]
    if len(matches) > 1:
        fail(f"{label} correspond à plusieurs éléments de la sauvegarde. Précisez la bibliothèque avant import.")
    return matches[0] if matches else None


def read_id_map(path):
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8-sig") as stream:
        data = json.load(stream)
    if not isinstance(data, dict):
        fail("identifiants.json doit contenir un objet JSON.")
    for entity, entries in data.items():
        if not isinstance(entries, dict):
            fail(f"identifiants.json : la section « {entity} » doit être un objet.")
        values = list(entries.values())
        if any(
            not isinstance(value, str) or not UUID4_PATTERN.fullmatch(value)
            for value in values
        ):
            fail(f"identifiants.json : identifiant invalide dans « {entity} ».")
        if len(values) != len(set(values)):
            fail(f"identifiants.json : identifiant en double dans « {entity} ».")
    return data


def write_json_atomic(path, data):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def replace_if_changed(records, incoming, label, timestamp):
    by_id = {record["id"]: record for record in records}
    old = by_id.get(incoming["id"])
    if old and old.get("supprime"):
        fail(
            f"« {label} » est supprimé dans la sauvegarde de base. "
            "Ne le réactivez pas par le tableur ; corrigez la bibliothèque dans l’application."
        )
    if old:
        comparable_old = {key: value for key, value in old.items()
                          if key not in ("dateModif", "supprime")}
        comparable_new = {key: value for key, value in incoming.items()
                          if key not in ("dateModif", "supprime")}
        if comparable_old == comparable_new:
            return
        incoming["dateModif"] = timestamp
        by_id[incoming["id"]] = incoming
    else:
        by_id[incoming["id"]] = incoming
    records[:] = list(by_id.values())


def main():
    parser = argparse.ArgumentParser(
        description="Convertit les modèles CSV en sauvegarde JSON importable dans la Bibliothèque."
    )
    parser.add_argument("--base", required=True, help="Chemin d’une sauvegarde complète récente de l’application.")
    parser.add_argument("--sortie", default="bibliotheque-import.json", help="Nom du JSON à produire.")
    parser.add_argument(
        "--dossier",
        default=str(HERE),
        help="Dossier contenant les trois CSV et identifiants.json (par défaut : dossier du convertisseur).",
    )
    args = parser.parse_args()

    folder = Path(args.dossier).expanduser().resolve()
    id_map_path = folder / "identifiants.json"
    base_path = Path(args.base).expanduser().resolve()
    with base_path.open("r", encoding="utf-8-sig") as stream:
        data = json.load(stream)
    if not isinstance(data, dict) or data.get("versionSchema") != 3:
        fail("La base doit être un export JSON complet au format v3 de l’application.")
    for store in ("noeuds", "exercices", "morceaux", "objectifs", "sessions", "sequences"):
        if not isinstance(data.get(store), list):
            fail(f"La base est incomplète : liste « {store} » absente.")
    configuration = data.get("configuration")
    if not isinstance(configuration, dict):
        fail("La configuration est absente de la sauvegarde de base.")

    ids = read_id_map(id_map_path)
    timestamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    root_ids = {}
    nodes_by_id = {node["id"]: node for node in data["noeuds"]}
    configured_roots = configuration.get("categoriesParPartie") or {}
    for part, expected_name in ROOT_NAMES.items():
        root_id = configured_roots.get(
            {"echauffement": "echauffement", "technique": "exercices", "repertoire": "repertoire"}[part]
        )
        root = nodes_by_id.get(root_id)
        if not root or root.get("niveau") != 1 or root.get("parentId") is not None or root.get("supprime"):
            fail(
                f"La sauvegarde doit contenir la catégorie principale « {expected_name} ». "
                "Ouvrez l’onglet Bibliothèque dans l’application puis exportez une nouvelle sauvegarde."
            )
        root_ids[part] = root_id

    node_rows = read_csv(folder, "noeuds.csv", NODE_FIELDS)
    node_ids = dict(ids.get("noeuds", {}))
    node_records = []
    levels = {
        key: nodes_by_id[identifier]["niveau"]
        for key, identifier in node_ids.items()
        if identifier in nodes_by_id and not nodes_by_id[identifier].get("supprime")
    }
    for line, row in node_rows:
        label = f"noeuds.csv, ligne {line}"
        node_type = row["niveau"].casefold()
        if node_type not in ("sous_categorie", "famille"):
            fail(f"{label} : niveau doit être sous_categorie ou famille.")
        level = 2 if node_type == "sous_categorie" else 3
        parent_key = row["parent_cle"]
        if level == 2:
            if parent_key not in root_ids:
                fail(f"{label} : parent_cle doit être echauffement, technique ou repertoire.")
            parent_id = root_ids[parent_key]
        else:
            if parent_key not in node_ids or levels.get(parent_key) != 2:
                fail(f"{label} : parent_cle doit désigner une sous-catégorie déjà importée ou déclarée plus haut.")
            parent_id = node_ids[parent_key]
        setting = row["reglage"] or "herite"
        if setting not in ("desactive", "rare", "base", "frequent", "herite"):
            fail(f"{label} : reglage doit être herite, desactive, rare, base ou frequent.")
        node_id = node_ids.get(row["cle"])
        existing_node = nodes_by_id.get(node_id)
        if existing_node and existing_node.get("niveau") != level:
            fail(f"{label} : le niveau de cette clé ne peut pas être modifié après son premier import.")
        if not node_id:
            match = find_unique_match(
                data["noeuds"],
                lambda current: not current.get("supprime")
                and current.get("niveau") == level
                and current.get("parentId") == parent_id
                and normalize_name(current.get("nom", "")) == normalize_name(row["nom"]),
                f"{label} « {row['nom']} »",
            )
            node_id = match["id"] if match else ensure_id(ids, "noeuds", row["cle"])
            node_ids[row["cle"]] = node_id
            ids.setdefault("noeuds", {})[row["cle"]] = node_id
        node = {
            "id": node_id,
            "nom": row["nom"],
            "parentId": parent_id,
            "niveau": level,
            "reglage": setting,
            "ordre": integer(row["ordre"] or "0", f"{label} ordre", minimum=0),
            "description": optional_text(row["description"]),
            "couleur": row["couleur"] or None,
            "archive": boolean(row["archive"], f"{label} archive", default=False),
            "dateModif": timestamp,
            "supprime": False,
        }
        if not node["nom"]:
            fail(f"{label} : nom est obligatoire.")
        levels[row["cle"]] = level
        node_records.append(node)

    exercise_rows = read_csv(folder, "exercices.csv", EXERCISE_FIELDS)
    exercise_keys = {row["cle"] for _, row in exercise_rows} | set(ids.get("exercices", {}))
    for line, row in exercise_rows:
        label = f"exercices.csv, ligne {line}"
        family_key = row["famille_cle"]
        if family_key not in node_ids or levels.get(family_key) != 3:
            fail(f"{label} : famille_cle doit désigner une famille déjà importée ou déclarée dans noeuds.csv.")
        source_key = row["exercice_source_cle"]
        if source_key and source_key not in exercise_keys:
            fail(f"{label} : exercice_source_cle ne désigne aucune clé d’exercice de ce fichier.")

    exercise_keys |= set(ids.get("exercices", {}))
    exercise_ids = dict(ids.get("exercices", {}))
    exercises_by_id = {exercise["id"]: exercise for exercise in data["exercices"]}
    for _, row in exercise_rows:
        if row["cle"] in exercise_ids:
            continue
        family_id = node_ids[row["famille_cle"]]
        match = find_unique_match(
            data["exercices"],
            lambda current: not current.get("supprime")
            and current.get("familleId") == family_id
            and normalize_name(current.get("nom", "")) == normalize_name(row["nom"]),
            f"exercices.csv « {row['nom']} »",
        )
        exercise_ids[row["cle"]] = (
            match["id"] if match else ensure_id(ids, "exercices", row["cle"])
        )
        ids.setdefault("exercices", {})[row["cle"]] = exercise_ids[row["cle"]]
    exercise_records = []
    for line, row in exercise_rows:
        label = f"exercices.csv, ligne {line}"
        duration = integer(row["duree"], f"{label} duree", minimum=1, maximum=10)
        tags = [tag.strip() for tag in row["tags"].split("|") if tag.strip()]
        source_key = row["exercice_source_cle"]
        if source_key and source_key not in exercise_ids:
            fail(f"{label} : exercice_source_cle ne désigne aucune clé d’exercice de ce fichier.")
        instruction = row["consigne"]
        old_exercise = exercises_by_id.get(exercise_ids[row["cle"]])
        active = boolean(
            row["actif"],
            f"{label} actif",
            default=old_exercise.get("actif", True) if old_exercise else True,
        )
        forced = boolean(
            row["force"],
            f"{label} force",
            default=old_exercise.get("force", False) if old_exercise else False,
        )
        exercise = {
            "id": exercise_ids[row["cle"]],
            "nom": row["nom"],
            "familleId": node_ids[row["famille_cle"]],
            "duree": duration,
            "actif": active,
            "force": forced,
            "forceDepuis": (
                old_exercise.get("forceDepuis", "") if forced and old_exercise and old_exercise.get("force")
                else timestamp if forced else ""
            ),
            "tempoCible": integer(row["tempo_cible"], f"{label} tempo_cible", minimum=0, blank_none=True),
            "description": instruction,
            "consigne": instruction,
            "tempoDepart": integer(row["tempo_depart"], f"{label} tempo_depart", minimum=0, blank_none=True),
            "uniteTempo": row["unite_tempo"],
            "tags": tags,
            "lienRessource": row["lien_ressource"],
            "ordre": integer(row["ordre"] or "0", f"{label} ordre", minimum=0),
            "origine": "import",
            "dureeMin": integer(row["duree_min"], f"{label} duree_min", minimum=0, blank_none=True),
            "dureeMax": integer(row["duree_max"], f"{label} duree_max", minimum=0, blank_none=True),
            "exerciceSourceId": exercise_ids.get(source_key) if source_key else None,
            "dateModif": timestamp,
            "supprime": False,
        }
        if not exercise["nom"]:
            fail(f"{label} : nom est obligatoire.")
        if exercise["dureeMin"] is not None and exercise["dureeMax"] is not None \
                and exercise["dureeMin"] > exercise["dureeMax"]:
            fail(f"{label} : duree_min ne peut pas dépasser duree_max.")
        exercise_records.append(exercise)

    piece_records = []
    piece_rows = read_csv(folder, "morceaux.csv", PIECE_FIELDS)
    pieces_by_id = {piece["id"]: piece for piece in data["morceaux"]}
    for line, row in piece_rows:
        label = f"morceaux.csv, ligne {line}"
        status = row["statut"] or "backlog"
        if status not in ("backlog", "en_cours", "entretien"):
            fail(f"{label} : statut doit être backlog, en_cours ou entretien.")
        piece_id = ids.get("morceaux", {}).get(row["cle"])
        if not piece_id:
            match = find_unique_match(
                data["morceaux"],
                lambda current: not current.get("supprime")
                and normalize_name(current.get("titre", "")) == normalize_name(row["titre"])
                and normalize_name(current.get("compositeur") or "") == normalize_name(row["compositeur"]),
                f"morceaux.csv « {row['titre']} »",
            )
            piece_id = match["id"] if match else ensure_id(ids, "morceaux", row["cle"])
            ids.setdefault("morceaux", {})[row["cle"]] = piece_id
        old_piece = pieces_by_id.get(piece_id)
        preserve_if_blank = lambda field, value: (
            old_piece.get(field) if old_piece and not value else None
        )
        last_revision = preserve_if_blank("derniereRevision", row["derniere_revision"])
        next_revision = preserve_if_blank("prochaineRevision", row["prochaine_revision"])
        interval = preserve_if_blank("intervalle", row["intervalle"])
        ease = preserve_if_blank("facilite", row["facilite"])
        revision_count = preserve_if_blank("nbRevisions", row["nb_revisions"])
        piece = {
            "id": piece_id,
            "titre": row["titre"],
            "compositeur": row["compositeur"],
            "statut": status,
            "sousStatut": row["sous_statut"],
            "priorite": integer(row["priorite"] or "0", f"{label} priorite", minimum=0),
            "force": old_piece.get("force", False) if old_piece else False,
            "forceDepuis": old_piece.get("forceDepuis", "") if old_piece else "",
            "derniereRevision": last_revision if last_revision is not None else optional_date(row["derniere_revision"], f"{label} derniere_revision", timestamp=True),
            "intervalle": interval if interval is not None else integer(row["intervalle"], f"{label} intervalle", minimum=0, blank_none=True),
            "facilite": ease if ease is not None else number(row["facilite"], f"{label} facilite", blank_none=True),
            "tonalite": row["tonalite"],
            "dureeEstimee": integer(row["duree_estimee"], f"{label} duree_estimee", minimum=0, blank_none=True),
            "tempoCible": integer(row["tempo_cible"], f"{label} tempo_cible", minimum=0, blank_none=True),
            "dateDebut": optional_date(row["date_debut"], f"{label} date_debut"),
            "echeance": optional_date(row["echeance"], f"{label} echeance"),
            "objectifId": None,
            "lienPartition": row["lien_partition"],
            "lienEnregistrement": row["lien_enregistrement"],
            "notes": row["notes"],
            "prochaineRevision": next_revision if next_revision is not None else optional_date(row["prochaine_revision"], f"{label} prochaine_revision", timestamp=True),
            "nbRevisions": revision_count if revision_count is not None else (integer(row["nb_revisions"], f"{label} nb_revisions", minimum=0, blank_none=True) or 0),
            "dateModif": timestamp,
            "supprime": False,
        }
        if not piece["titre"]:
            fail(f"{label} : titre est obligatoire.")
        piece_records.append(piece)

    for target, incoming, entity in (
        (data["noeuds"], node_records, "nœud"),
        (data["exercices"], exercise_records, "exercice"),
        (data["morceaux"], piece_records, "morceau"),
    ):
        for record in incoming:
            replace_if_changed(target, record, record.get("nom") or record.get("titre") or entity, timestamp)

    data["dateExport"] = timestamp
    output_path = Path(args.sortie).expanduser().resolve()
    write_json_atomic(id_map_path, ids)
    write_json_atomic(output_path, data)
    print(f"JSON prêt : {output_path}")
    print(f"Clés mémorisées : {id_map_path}")
    print("Ouvrez Bibliothèque > Importer une bibliothèque JSON, vérifiez l’aperçu, puis confirmez.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, json.JSONDecodeError, ValueError, TypeError) as error:
        print(f"Erreur : {error}", file=sys.stderr)
        sys.exit(1)
