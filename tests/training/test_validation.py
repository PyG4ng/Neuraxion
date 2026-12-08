"""Tests de validation.py (M2) : métriques et seuil de décision, sur des valeurs calculées à la main."""

import numpy as np
import pytest

from src.training import METRIC_KEYS, choose_decision_threshold, evaluate

# Six prêts de validation. Les deux défauts (1) ont les probabilités les plus hautes.
Y = np.array([0, 1, 0, 1, 0, 0])
PROBA = np.array([0.1, 0.8, 0.3, 0.6, 0.2, 0.4])
PROFIT = np.array([500.0, -3000.0, 400.0, -2000.0, 300.0, 200.0])


def test_evaluate_au_seuil_de_0_5():
    m = evaluate(Y, PROBA, 0.5, PROFIT)

    assert list(m) == list(METRIC_KEYS)
    assert m["roc_auc"] == pytest.approx(1.0)  # chaque défaut est au-dessus de chaque remboursé
    assert m["pr_auc"] == pytest.approx(1.0)
    assert m["brier"] == pytest.approx((0.01 + 0.04 + 0.09 + 0.16 + 0.04 + 0.16) / 6)
    # Refusés : 0,8 et 0,6, les deux défauts.
    assert m["precision"] == pytest.approx(1.0)
    assert m["recall"] == pytest.approx(1.0)
    assert m["acceptance_rate"] == pytest.approx(4 / 6)
    assert m["realized_profit"] == pytest.approx(500 + 400 + 300 + 200)


def test_un_pret_a_la_probabilite_du_seuil_est_refuse():
    m = evaluate(Y, PROBA, 0.4, PROFIT)

    # Refusés : 0,8, 0,6 et 0,4 (égale au seuil), dont deux défauts.
    assert m["precision"] == pytest.approx(2 / 3)
    assert m["recall"] == pytest.approx(1.0)
    assert m["acceptance_rate"] == pytest.approx(0.5)
    assert m["realized_profit"] == pytest.approx(500 + 400 + 300)


def test_sans_pret_refuse_la_precision_vaut_zero():
    m = evaluate(Y, PROBA, 0.99, PROFIT)

    assert m["precision"] == 0.0
    assert m["recall"] == 0.0
    assert m["acceptance_rate"] == 1.0
    assert m["realized_profit"] == pytest.approx(-3600.0)


def test_un_defaut_mal_classe_baisse_la_roc_auc():
    # Le défaut à 0,6 passe sous un remboursé à 0,7 : 7 paires bien classées sur 8.
    proba = np.array([0.1, 0.8, 0.3, 0.6, 0.7, 0.4])
    assert evaluate(Y, proba, 0.5)["roc_auc"] == pytest.approx(7 / 8)


@pytest.mark.parametrize("y", [np.zeros(6), np.ones(6)])
def test_evaluate_refuse_une_seule_classe(y):
    with pytest.raises(ValueError, match="qu'une classe"):
        evaluate(y, PROBA, 0.5, PROFIT)


@pytest.mark.parametrize("seuil", [float("nan"), float("inf"), -0.01, 1.01, None])
def test_evaluate_refuse_un_seuil_qui_n_est_pas_entre_0_et_1(seuil):
    # Avec NaN, aucun prêt ne serait refusé : 100 % d'acceptation sans erreur.
    with pytest.raises(ValueError, match="decision_threshold"):
        evaluate(Y, PROBA, seuil, PROFIT)


def test_evaluate_accepte_les_seuils_0_et_1():
    assert evaluate(Y, PROBA, 0.0, PROFIT)["acceptance_rate"] == 0.0
    assert evaluate(Y, PROBA, 1.0, PROFIT)["acceptance_rate"] == 1.0


def test_evaluate_refuse_des_tableaux_incoherents():
    with pytest.raises(ValueError, match="même longueur"):
        evaluate(Y, PROBA[:5], 0.5)
    with pytest.raises(ValueError, match="une valeur par prêt"):
        evaluate(Y, PROBA, 0.5, PROFIT[:5])
    with pytest.raises(ValueError, match="que 0"):
        evaluate(np.array([0, 2, 0, 1, 0, 0]), PROBA, 0.5)


def test_le_seuil_maximise_le_profit_realise(cfg):
    # Profit des prêts acceptés (probabilité < seuil) : 0 jusqu'à 0,10, puis 500, 800, 1 200,
    # puis 1 400 de 0,41 à 0,60, puis -600 et -3 600. Le maximum commence à 0,41.
    assert choose_decision_threshold(Y, PROBA, PROFIT, cfg=cfg) == pytest.approx(0.41)


def test_en_cas_d_egalite_le_plus_petit_seuil_est_garde(cfg):
    # Tous les profits sont nuls : chaque seuil donne 0, on garde le premier de la grille.
    assert choose_decision_threshold(Y, PROBA, np.zeros(6), cfg=cfg) == pytest.approx(0.01)


def test_la_grille_vient_du_protocole(cfg):
    grille = {"start": 0.2, "stop": 0.5, "step": 0.1}
    autre = {**cfg, "decision_threshold": {**cfg["decision_threshold"], "grid": grille}}
    # Seuils essayés : 0,2, 0,3, 0,4 et 0,5. Le dernier accepte 0,1 à 0,4 : 1 400.
    assert choose_decision_threshold(Y, PROBA, PROFIT, cfg=autre) == pytest.approx(0.5)


@pytest.mark.parametrize(
    "grille",
    [
        {"start": 0.0, "stop": 0.99, "step": 0.01},
        {"start": 0.5, "stop": 0.4, "step": 0.01},
        {"start": 0.01, "stop": 0.99, "step": 0},
    ],
)
def test_une_grille_invalide_est_refusee(cfg, grille):
    autre = {**cfg, "decision_threshold": {**cfg["decision_threshold"], "grid": grille}}
    with pytest.raises(ValueError, match="grid invalide"):
        choose_decision_threshold(Y, PROBA, PROFIT, cfg=autre)


def test_le_seuil_refuse_un_profit_absent_ou_incomplet(cfg):
    with pytest.raises(ValueError, match="total_pymnt"):
        choose_decision_threshold(Y, PROBA, None, cfg=cfg)
    with pytest.raises(ValueError, match="une valeur par prêt"):
        choose_decision_threshold(Y, PROBA, PROFIT[:5], cfg=cfg)
    with pytest.raises(ValueError, match="valeurs manquantes"):
        choose_decision_threshold(Y, PROBA, np.array([500.0, np.nan, 400.0, -2000.0, 300.0, 200.0]), cfg=cfg)


def test_le_seuil_ne_depend_pas_de_la_cible(cfg):
    # Le profit contient déjà l'issue des prêts : une cible à une seule classe donne le même seuil.
    assert choose_decision_threshold(np.zeros(6), PROBA, PROFIT, cfg=cfg) == pytest.approx(0.41)


@pytest.mark.parametrize("y", [np.array([0, 2, 0, 1, 0, 0]), np.array([0, np.nan, 0, 1, 0, 0])])
def test_le_seuil_refuse_une_cible_autre_que_0_ou_1(cfg, y):
    with pytest.raises(ValueError, match="que 0"):
        choose_decision_threshold(y, PROBA, PROFIT, cfg=cfg)
