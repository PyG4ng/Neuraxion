"""Tests directs de config.py, déjà réel depuis C2 : lecture du protocole et des préréglages."""

import pytest
import yaml

from src.training import load_config, resolve_preset, run_pipeline


def ecrire(tmp_path, contenu):
    """Écrit un protocole modifié dans un fichier temporaire et renvoie son chemin."""
    chemin = tmp_path / "training.yaml"
    chemin.write_text(yaml.safe_dump(contenu, allow_unicode=True), encoding="utf-8")
    return chemin


@pytest.mark.parametrize("cle", ["seed", "target", "split", "promotion", "presets"])
def test_load_config_refuse_une_cle_manquante(tmp_path, cfg, cle):
    incomplet = {k: v for k, v in cfg.items() if k != cle}
    with pytest.raises(ValueError, match=cle):
        load_config(ecrire(tmp_path, incomplet))


def test_load_config_refuse_un_decoupage_incomplet(tmp_path, cfg):
    sans_test = {**cfg, "split": {k: v for k, v in cfg["split"].items() if k != "test"}}
    with pytest.raises(ValueError, match="split.test"):
        load_config(ecrire(tmp_path, sans_test))


def test_load_config_refuse_un_prereglage_manquant(tmp_path, cfg):
    sans_faible = {**cfg, "presets": {k: v for k, v in cfg["presets"].items() if k != "faible"}}
    with pytest.raises(ValueError, match="presets.faible"):
        load_config(ecrire(tmp_path, sans_faible))


@pytest.mark.parametrize("metrique", ["accuracy", "acceptance_rate"])
def test_load_config_refuse_une_metrique_de_promotion_autre_que_roc_auc(tmp_path, cfg, metrique):
    mauvaise = {**cfg, "promotion": {**cfg["promotion"], "metric": metrique}}
    with pytest.raises(ValueError, match=metrique):
        load_config(ecrire(tmp_path, mauvaise))


@pytest.mark.parametrize("metrique", ["accuracy", "acceptance_rate"])
def test_run_pipeline_refuse_un_protocole_passe_avec_une_autre_metrique(
    cfg, petits_prets, petit_contrat, metrique
):
    # Un notebook peut passer son propre protocole, sans passer par load_config().
    mauvais = {**cfg, "promotion": {**cfg["promotion"], "metric": metrique}}
    with pytest.raises(ValueError, match=f"promotion.metric = '{metrique}'"):
        run_pipeline(petits_prets, "default", cfg=mauvais, contract=petit_contrat)


def test_load_config_refuse_un_fichier_qui_n_est_pas_un_dictionnaire(tmp_path):
    chemin = tmp_path / "training.yaml"
    chemin.write_text("- une\n- liste\n", encoding="utf-8")
    with pytest.raises(ValueError):
        load_config(chemin)


@pytest.mark.parametrize("nom", ["default", "rapide", "faible"])
def test_resolve_preset_reprend_le_prereglage_du_protocole(cfg, nom):
    attendu = {"name": nom, "model_params": {}, "features": None, **cfg["presets"][nom]}
    assert resolve_preset(nom, cfg) == attendu


@pytest.mark.parametrize("nom", ["default", "rapide", "faible"])
def test_resolve_preset_accepte_un_prereglage_deja_resolu(cfg, nom):
    spec = resolve_preset(nom, cfg)
    assert resolve_preset(spec, cfg) == spec


def test_resolve_preset_applique_un_dictionnaire_par_dessus_la_reference(cfg):
    spec = resolve_preset({"transformation": "T2", "sample_size": 1000}, cfg)
    assert spec == {
        **cfg["reference"],
        "name": "custom",
        "transformation": "T2",
        "sample_size": 1000,
        "model_params": {},
        "features": None,
    }


@pytest.mark.parametrize(
    "preset",
    [
        "custom",
        {"transfromation": "T2"},
        {"modele": "hist_gradient_boosting"},
        {"name": "faible"},
        {"name": "default", "model": "random_forest"},
        {"name": "rapide", "sample_size": 10},
        {"features": "loan_amnt"},
        {"sample_size": True},
        {"sample_size": 1.5},
        {"sample_size": -5},
    ],
)
def test_resolve_preset_refuse_les_cles_et_les_noms_non_permis(cfg, preset):
    with pytest.raises(ValueError):
        resolve_preset(preset, cfg)


def test_resolve_preset_refuse_une_liste_features_vide(cfg):
    # null garde toutes les variables du contrat. Une liste vide vient plutôt d'un filtrage
    # qui n'a rien gardé : elle ne doit pas être prise pour null.
    assert resolve_preset({"features": None}, cfg)["features"] is None
    with pytest.raises(ValueError, match="liste vide"):
        resolve_preset({"features": []}, cfg)
    faible = {**cfg["presets"]["faible"], "features": []}
    with pytest.raises(ValueError, match="liste vide"):
        resolve_preset("faible", {**cfg, "presets": {**cfg["presets"], "faible": faible}})


def test_resolve_preset_refuse_une_faute_de_frappe_dans_le_protocole(cfg):
    rapide = {**cfg["presets"]["rapide"], "sample_sise": 10}
    with pytest.raises(ValueError, match="sample_sise"):
        resolve_preset("rapide", {**cfg, "presets": {**cfg["presets"], "rapide": rapide}})
