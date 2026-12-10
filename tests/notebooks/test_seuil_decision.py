"""Tests de notebooks/seuil_decision.py (tâche U3, notebook 06).

Le module n'est pas dans le paquet src : on le charge par son chemin.
Aucun test ne lit de vraies données, ni MLflow, ni PostgreSQL.
"""

import importlib.util
import sys
from pathlib import Path

import numpy as np
import pytest

from src.training import choose_decision_threshold, evaluate, load_config
from src.training.validation import _threshold_grid

_PATH = Path(__file__).resolve().parents[2] / "notebooks" / "seuil_decision.py"
_SPEC = importlib.util.spec_from_file_location("seuil_decision", _PATH)
sd = importlib.util.module_from_spec(_SPEC)
sys.modules["seuil_decision"] = sd
_SPEC.loader.exec_module(sd)

CFG = load_config()
GRILLE = _threshold_grid(CFG)


@pytest.fixture
def prets():
    """2 000 prêts factices : le profit baisse avec le risque, avec du bruit."""
    rng = np.random.default_rng(7)
    n = 2_000
    proba = rng.beta(2, 8, size=n)
    y = (rng.random(n) < proba).astype(int)
    profit = np.where(y == 1, -rng.uniform(1_000, 9_000, n), rng.uniform(200, 3_000, n))
    return proba, y, profit


def test_courbe_redonne_le_seuil_et_le_profit_de_src_training(prets):
    proba, y, profit = prets
    courbe = sd.courbe_profit(proba, profit, GRILLE)
    seuil = sd.seuil_max_profit(courbe)
    assert seuil == choose_decision_threshold(y, proba, profit, cfg=CFG)
    metriques = evaluate(y, proba, seuil, profit)
    assert courbe.loc[seuil, "profit_realise"] == pytest.approx(metriques["realized_profit"])
    assert courbe.loc[seuil, "taux_acceptation"] == pytest.approx(metriques["acceptance_rate"])


def test_un_pret_a_la_valeur_du_seuil_est_refuse():
    courbe = sd.courbe_profit([0.2, 0.5, 0.8], [10.0, 20.0, 40.0], [0.5])
    assert courbe.loc[0.5, "prets_acceptes"] == 1
    assert courbe.loc[0.5, "profit_realise"] == 10.0


def test_egalite_de_profit_garde_le_plus_petit_seuil():
    # Aucun prêt entre 0,3 et 0,6 : les seuils 0,4, 0,5 et 0,6 donnent le même profit.
    courbe = sd.courbe_profit([0.1, 0.2, 0.7], [5.0, 5.0, -1.0], [0.1, 0.4, 0.5, 0.6, 0.8])
    assert sd.seuil_max_profit(courbe) == 0.4


def test_refus_par_grade():
    refus = sd.refus_par_grade(["A", "e", " F ", "G", "D"])
    assert refus.tolist() == [False, True, True, True, False]
    assert sd.refus_par_grade(["A", "B"], refuses=["B"]).tolist() == [False, True]


@pytest.mark.parametrize("grades", [["A", None], ["A", "H"], ["A", ""]])
def test_grade_manquant_ou_inconnu_refuse(grades):
    with pytest.raises(ValueError, match="grade"):
        sd.refus_par_grade(grades)


def test_grades_refuses_invalides():
    with pytest.raises(ValueError):
        sd.refus_par_grade(["A"], refuses=["Z"])
    with pytest.raises(ValueError):
        sd.refus_par_grade(["A"], refuses=[])


def test_meme_volume_refuse_les_plus_risques_et_tranche_les_egalites():
    refus = sd.refus_meme_volume([0.1, 0.9, 0.5, 0.9, 0.2], 2)
    assert refus.tolist() == [False, True, False, True, False]
    # Deux prêts à 0,9 pour un seul refus : le dernier du tableau est refusé.
    assert sd.refus_meme_volume([0.1, 0.9, 0.5, 0.9, 0.2], 1).tolist() == [False, False, False, True, False]
    assert not sd.refus_meme_volume([0.3, 0.4], 0).any()
    assert sd.refus_meme_volume([0.3, 0.4], 2).all()


@pytest.mark.parametrize("n_refus", [-1, 4, 1.5, True])
def test_meme_volume_refuse_un_nombre_impossible(n_refus):
    with pytest.raises(ValueError):
        sd.refus_meme_volume([0.1, 0.2, 0.3], n_refus)


def test_bilan_politique():
    bilan = sd.bilan_politique(
        refus=[True, False, False, True],
        y=[1, 0, 1, 0],
        profit=[-500.0, 100.0, -300.0, 50.0],
    )
    assert bilan == {
        "prets_acceptes": 2.0,
        "taux_acceptation": 0.5,
        "profit_realise": -200.0,
        "profit_refuse": -450.0,
        "taux_defaut_acceptes": 0.5,
        "precision": 0.5,
        "recall": 0.5,
    }


def test_bilan_rejoint_evaluate(prets):
    proba, y, profit = prets
    seuil = 0.3
    bilan = sd.bilan_politique(proba >= seuil, y, profit)
    metriques = evaluate(y, proba, seuil, profit)
    for cle in ("taux_acceptation", "profit_realise", "precision", "recall"):
        cle_src = {"taux_acceptation": "acceptance_rate", "profit_realise": "realized_profit"}.get(cle, cle)
        assert bilan[cle] == pytest.approx(metriques[cle_src])


def test_bilan_refuse_des_entrees_incoherentes():
    with pytest.raises(ValueError):
        sd.bilan_politique([True], [1, 0], [1.0, 2.0])
    with pytest.raises(ValueError):
        sd.bilan_politique([True, False], [1, 2], [1.0, 2.0])
    with pytest.raises(ValueError):
        sd.bilan_politique([True, False], [1, 0], [1.0, np.nan])


def test_frontiere_rejoint_refus_meme_volume(prets):
    proba, y, profit = prets
    front = sd.frontiere(proba, profit)
    assert len(front) == len(proba) + 1
    assert front["profit_realise"].iloc[0] == pytest.approx(profit.sum())
    assert front["profit_realise"].iloc[-1] == 0.0
    for n_refus in (0, 1, 137, 1_999):
        bilan = sd.bilan_politique(sd.refus_meme_volume(proba, n_refus), y, profit)
        assert front["profit_realise"].iloc[n_refus] == pytest.approx(bilan["profit_realise"])


def test_profit_par_tranche(prets):
    proba, y, profit = prets
    tranches = sd.profit_par_tranche(proba, profit, y, n_tranches=10)
    assert tranches["prets"].tolist() == [200] * 10
    assert tranches["profit_total"].sum() == pytest.approx(profit.sum())
    assert (tranches["proba_min"].iloc[1:].to_numpy() >= tranches["proba_max"].iloc[:-1].to_numpy()).all()
    with pytest.raises(ValueError):
        sd.profit_par_tranche(proba, profit, y, n_tranches=0)


def test_bootstrap_sans_tirage_redonne_le_seuil(prets, monkeypatch):
    proba, y, profit = prets

    class SansTirage:
        def __init__(self, seed):
            pass

        def integers(self, low, high, size):
            return np.arange(size)

    monkeypatch.setattr(sd.np.random, "default_rng", SansTirage)
    seuils = sd.seuils_bootstrap(proba, profit, GRILLE, n_tirages=2, seed=0)
    assert seuils.tolist() == [choose_decision_threshold(y, proba, profit, cfg=CFG)] * 2


class TiragesImposes:
    """Remplace le générateur aléatoire : chaque appel à integers renvoie le tirage suivant."""

    tirages = []

    def __init__(self, seed):
        self.suite = iter(self.tirages)

    def integers(self, low, high, size):
        return np.asarray(next(self.suite))


def test_bootstrap_rejoue_la_regle_sur_chaque_tirage(monkeypatch):
    # Profits entiers : aucune égalité ne dépend de l'arrondi des additions.
    proba = np.array([0.05, 0.15, 0.25, 0.35, 0.45, 0.55])
    profit = np.array([300.0, -200.0, 100.0, -50.0, 400.0, -900.0])
    seuils = np.round(np.arange(0.1, 0.7, 0.1), 10)
    cfg = {"decision_threshold": {"grid": {"start": 0.1, "stop": 0.6, "step": 0.1}}}
    TiragesImposes.tirages = [
        [0, 1, 2, 3, 4, 5],  # sans tirage : 0,6, tout accepter sauf le dernier prêt
        [0, 0, 1, 1, 1, 5],  # le prêt 1, répété, fait perdre : 0,1 gagne
        [4, 4, 0, 2, 3, 3],  # le prêt 4 répété, le prêt 5 absent : 0,5
        [2, 2, 2, 5, 5, 0],  # doublons des deux côtés
    ]
    monkeypatch.setattr(sd.np.random, "default_rng", TiragesImposes)
    choisis = sd.seuils_bootstrap(proba, profit, seuils, n_tirages=4, seed=0)
    attendus = [
        choose_decision_threshold(np.zeros(6), proba[idx], profit[idx], cfg=cfg) for idx in TiragesImposes.tirages
    ]
    assert len(set(attendus)) > 1, "l'exemple doit faire changer le seuil d'un tirage à l'autre"
    assert choisis.tolist() == attendus


def test_bootstrap_refuse_un_pret_a_la_valeur_du_seuil(monkeypatch):
    # Un prêt de probabilité 0,2 est refusé au seuil 0,2 : seul le seuil 0,4 l'accepte et gagne.
    TiragesImposes.tirages = [[0]]
    monkeypatch.setattr(sd.np.random, "default_rng", TiragesImposes)
    assert sd.seuils_bootstrap([0.2], [1.0], [0.2, 0.4], n_tirages=1, seed=0).tolist() == [0.4]


def test_bootstrap_rejouable_et_dans_la_grille(prets):
    proba, _, profit = prets
    a = sd.seuils_bootstrap(proba, profit, GRILLE, n_tirages=20, seed=42)
    b = sd.seuils_bootstrap(proba, profit, GRILLE, n_tirages=20, seed=42)
    assert np.array_equal(a, b)
    assert np.isin(a, GRILLE).all()
    with pytest.raises(ValueError):
        sd.seuils_bootstrap(proba, profit, GRILLE[::-1], n_tirages=2, seed=0)
    autre = sd.seuils_bootstrap(proba, profit, GRILLE, n_tirages=20, seed=43)
    assert not np.array_equal(a, autre), "deux graines différentes doivent donner d'autres tirages"


def test_grille_decroissante_refusee():
    # Avec [0,6 ; 0,4], les deux profits sont égaux et le plus petit seuil serait mal choisi.
    with pytest.raises(ValueError, match="croissant"):
        sd.courbe_profit([0.1], [1.0], [0.6, 0.4])


def test_taux_moyen_par_tranche():
    tranches = sd.profit_par_tranche(
        [0.1, 0.2, 0.3, 0.4], [10.0, 20.0, 30.0, 40.0], [0, 0, 1, 1], n_tranches=2, taux=[5.0, 7.0, 11.0, 13.0]
    )
    assert tranches["taux_moyen"].tolist() == [6.0, 12.0]
    with pytest.raises(ValueError):
        sd.profit_par_tranche([0.1, 0.2], [1.0, 2.0], [0, 1], n_tranches=1, taux=[1.0])


def test_ex_aequo_au_point_de_coupure():
    # Deux prêts à 0,9 pour un refus : le classement n'en refuse qu'un, la règle >= 0,9 en refuserait deux.
    refus = sd.refus_meme_volume([0.9, 0.1, 0.9], 1)
    assert refus.tolist() == [False, False, True]
    # Trois prêts à 0,9 pour deux tranches de deux : les ex æquo sont coupés, tailles égales gardées.
    tranches = sd.profit_par_tranche([0.9, 0.1, 0.9, 0.9], [1.0, 2.0, 3.0, 4.0], [0, 0, 1, 1], n_tranches=2)
    assert tranches["prets"].tolist() == [2, 2]
    assert tranches["proba_max"].iloc[0] == tranches["proba_min"].iloc[1] == 0.9
    assert tranches["profit_total"].tolist() == [3.0, 7.0]


@pytest.mark.parametrize(
    ("proba", "profit"),
    [([], []), ([0.1, np.nan], [1.0, 2.0]), ([0.1, 0.2], [1.0]), ([0.1, 0.2], [1.0, np.nan])],
)
def test_entrees_invalides(proba, profit):
    with pytest.raises(ValueError):
        sd.courbe_profit(proba, profit, [0.5])


def test_bilan_taux_de_defaut_des_seuls_acceptes():
    # Les deux prêts acceptés sont remboursés, alors que 1 prêt sur 4 est en défaut en tout.
    bilan = sd.bilan_politique(refus=[True, False, False, True], y=[1, 0, 0, 0], profit=[-500.0, 100.0, -300.0, 50.0])
    assert bilan["taux_defaut_acceptes"] == 0.0
    assert bilan["precision"] == 0.5
    assert bilan["recall"] == 1.0


def test_frontiere_et_meme_volume_avec_beaucoup_d_ex_aequo():
    # 40 prêts sur deux probabilités : le tri stable décide quels ex æquo sont refusés en premier.
    proba = np.tile([0.2, 0.5], 20)
    profit = np.arange(40.0)
    y = np.zeros(40, dtype=int)
    front = sd.frontiere(proba, profit)
    for n_refus in range(41):
        bilan = sd.bilan_politique(sd.refus_meme_volume(proba, n_refus), y, profit)
        assert front["profit_realise"].iloc[n_refus] == bilan["profit_realise"]


@pytest.mark.parametrize("y", [[0, 2], [0], [0, np.nan]])
def test_tranche_refuse_une_cible_invalide(y):
    with pytest.raises(ValueError, match="y doit"):
        sd.profit_par_tranche([0.1, 0.2], [1.0, 2.0], y, n_tranches=1)


def test_tranche_refuse_un_taux_manquant():
    with pytest.raises(ValueError, match="taux doit"):
        sd.profit_par_tranche([0.1, 0.2], [1.0, 2.0], [0, 1], n_tranches=1, taux=[5.0, np.nan])


@pytest.mark.parametrize("seuils", [[0.5, 1.5], [-0.1, 0.5], [0.5, np.nan]])
def test_seuils_hors_de_0_a_1_refuses(seuils):
    with pytest.raises(ValueError, match="entre 0 et 1"):
        sd.courbe_profit([0.1], [1.0], seuils)


APPELS_PROBA = {
    "courbe_profit": lambda proba: sd.courbe_profit(proba, [1.0, 2.0], [0.5]),
    "refus_meme_volume": lambda proba: sd.refus_meme_volume(proba, 1),
    "frontiere": lambda proba: sd.frontiere(proba, [1.0, 2.0]),
    "profit_par_tranche": lambda proba: sd.profit_par_tranche(proba, [1.0, 2.0], [0, 1], n_tranches=1),
    "seuils_bootstrap": lambda proba: sd.seuils_bootstrap(proba, [1.0, 2.0], [0.5], n_tirages=1, seed=0),
}


@pytest.mark.parametrize("appel", APPELS_PROBA)
@pytest.mark.parametrize("proba", [[0.1, 1.5], [-0.2, 0.1], [0.1, np.inf]])
def test_probabilite_hors_de_0_a_1_refusee(appel, proba):
    with pytest.raises(ValueError, match="entre 0 et 1"):
        APPELS_PROBA[appel](proba)


def test_probabilites_0_et_1_acceptees():
    # 1 est refusé à n'importe quel seuil, 0 est accepté dès que le seuil dépasse 0.
    assert sd.refus_meme_volume([0.3, 1.0, 0.0], 1).tolist() == [False, True, False]
    assert sd.courbe_profit([0.3, 1.0, 0.0], [1.0, 2.0, 4.0], [0.5])["profit_realise"].tolist() == [5.0]


@pytest.mark.parametrize("n_tirages", [0, -1, True, 2.7, None, float("nan"), "3"])
def test_nombre_de_tirages_invalide(n_tirages):
    with pytest.raises(ValueError, match="n_tirages"):
        sd.seuils_bootstrap([0.2, 0.4], [1.0, 2.0], [0.3, 0.5], n_tirages=n_tirages, seed=0)


@pytest.mark.parametrize("seed", [None, float("nan"), 2.7, True, -1, "3"])
def test_graine_invalide(seed):
    with pytest.raises(ValueError, match="seed"):
        sd.seuils_bootstrap([0.2, 0.4], [1.0, 2.0], [0.3, 0.5], n_tirages=3, seed=seed)


@pytest.mark.parametrize("n_refus", [None, float("nan"), 2.0])
def test_n_refus_sans_valeur_entiere(n_refus):
    with pytest.raises(ValueError, match="n_refus"):
        sd.refus_meme_volume([0.1, 0.2, 0.3], n_refus)


@pytest.mark.parametrize("n_tranches", [None, float("nan"), 1.5, True])
def test_n_tranches_sans_valeur_entiere(n_tranches):
    with pytest.raises(ValueError, match="n_tranches"):
        sd.profit_par_tranche([0.1, 0.2], [1.0, 2.0], [0, 1], n_tranches=n_tranches)


def test_n_tranches_au_plus_le_nombre_de_prets():
    proba, profit, y = [0.1, 0.2, 0.3], [1.0, 2.0, 3.0], [0, 1, 0]
    assert sd.profit_par_tranche(proba, profit, y, n_tranches=3)["prets"].tolist() == [1, 1, 1]
    with pytest.raises(ValueError, match="n_tranches"):
        sd.profit_par_tranche(proba, profit, y, n_tranches=4)


def test_bilan_vide_refuse():
    with pytest.raises(ValueError, match="non vides"):
        sd.bilan_politique([], [], [])


@pytest.mark.parametrize("refus", [[np.nan, 0.0], [1, 0]])
def test_bilan_refus_non_booleen(refus):
    with pytest.raises(ValueError, match="booléens"):
        sd.bilan_politique(refus, [1, 0], [1.0, 2.0])
