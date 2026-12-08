"""Règle de promotion du §6 du cahier des charges : should_promote(), réelle dès C3.

R3 complète ce fichier avec les tests de train_and_promote().
"""

import math

import numpy as np
import pytest

from src.registry import should_promote
from src.training import load_config


@pytest.mark.parametrize(("metric_value", "attendu"), [(0.71, True), (0.65, True), (0.6499, False)])
def test_un_modele_est_promu_si_sa_metrique_atteint_le_seuil(metric_value, attendu):
    assert should_promote(metric_value, 0.65) is attendu


@pytest.mark.parametrize(("metric_value", "attendu"), [(0.10, True), (0.20, True), (0.30, False)])
def test_si_une_valeur_basse_est_meilleure_la_comparaison_s_inverse(metric_value, attendu):
    assert should_promote(metric_value, 0.20, greater_is_better=False) is attendu


def test_les_nombres_numpy_sont_acceptes_et_la_reponse_est_un_booleen_python():
    assert should_promote(np.float64(0.70), np.float64(0.65)) is True
    assert should_promote(np.float32(0.60), 0.65) is False


def test_le_protocole_du_depot_donne_des_valeurs_acceptees():
    promotion = load_config()["promotion"]
    seuil = promotion["threshold"]
    assert should_promote(seuil, seuil, promotion["greater_is_better"]) is True


@pytest.mark.parametrize("valeur", [math.nan, math.inf, -math.inf])
def test_une_valeur_non_finie_est_refusee(valeur):
    with pytest.raises(ValueError):
        should_promote(valeur, 0.65)
    with pytest.raises(ValueError):
        should_promote(0.70, valeur)


@pytest.mark.parametrize("valeur", [1.2, -0.01, 1.0001])
def test_une_valeur_hors_de_0_1_est_refusee(valeur):
    # Une ROC-AUC est entre 0 et 1 : une autre valeur vient d'un fichier mal écrit.
    with pytest.raises(ValueError, match="entre 0 et 1"):
        should_promote(valeur, 0.65)
    with pytest.raises(ValueError, match="entre 0 et 1"):
        should_promote(0.70, valeur)


def test_les_bornes_0_et_1_sont_acceptees():
    assert should_promote(1.0, 1.0) is True
    assert should_promote(0.0, 0.0) is True


@pytest.mark.parametrize("valeur", ["0.70", None, True])
def test_une_valeur_qui_n_est_pas_un_nombre_reel_est_refusee(valeur):
    with pytest.raises(TypeError):
        should_promote(valeur, 0.65)
    with pytest.raises(TypeError):
        should_promote(0.70, valeur)


@pytest.mark.parametrize("sens", ["true", 1, None])
def test_un_sens_qui_n_est_pas_un_booleen_est_refuse(sens):
    with pytest.raises(TypeError):
        should_promote(0.70, 0.65, greater_is_better=sens)
