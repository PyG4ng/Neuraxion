"""Outils du notebook 06 (tâche U3) : profit et taux d'acceptation selon le seuil de décision.

La règle de décision est celle de src.training.validation et de /predict : un prêt est refusé
quand sa probabilité de défaut est supérieure ou égale au seuil, accepté sinon. Le profit
réalisé d'un prêt accepté vaut total_pymnt - funded_amnt ; un prêt refusé ne rapporte rien.

Le module ne lit aucune donnée : le notebook lui passe les prêts de la validation 2014.
"""

import numbers
from collections.abc import Iterable

import numpy as np
import pandas as pd
from numpy.typing import ArrayLike

GRADES = tuple("ABCDEFG")
GRADES_REFUSES = ("E", "F", "G")


def courbe_profit(proba: ArrayLike, profit: ArrayLike, seuils: ArrayLike) -> pd.DataFrame:
    """Prêts acceptés, taux d'acceptation et profit réalisé pour chaque seuil.

    Le profit de chaque seuil est la somme de profit sur les prêts dont la probabilité est
    strictement inférieure au seuil, calculée comme dans choose_decision_threshold(). Les seuils
    doivent être rangés dans l'ordre croissant, comme la grille du protocole.

    Renvoie un tableau indexé par le seuil, avec les colonnes prets_acceptes,
    taux_acceptation et profit_realise.
    """
    proba, profit = _controle(proba, profit)
    seuils = _seuils(seuils)
    acceptes = [proba < seuil for seuil in seuils]
    return pd.DataFrame(
        {
            "prets_acceptes": [int(a.sum()) for a in acceptes],
            "taux_acceptation": [float(a.mean()) for a in acceptes],
            "profit_realise": [float(profit[a].sum()) for a in acceptes],
        },
        index=pd.Index(seuils, name="seuil"),
    )


def seuil_max_profit(courbe: pd.DataFrame) -> float:
    """Seuil qui donne le plus grand profit réalisé, le plus petit en cas d'égalité."""
    return float(courbe.index[int(np.argmax(courbe["profit_realise"].to_numpy()))])


def refus_par_grade(grade: ArrayLike, refuses: Iterable[str] = GRADES_REFUSES) -> np.ndarray:
    """Prêts refusés par la politique par grade (True = refusé).

    Lève ValueError si un grade manque ou n'est pas l'une des lettres A à G.
    """
    grade = pd.Series(np.asarray(grade, dtype=object)).astype("string").str.strip().str.upper()
    refuses = {str(g).strip().upper() for g in refuses}
    if not refuses or not refuses <= set(GRADES):
        raise ValueError(f"Les grades refusés doivent être des lettres de A à G, pas {sorted(refuses)}.")
    inconnus = grade.isna() | ~grade.isin(GRADES)
    if inconnus.any():
        raise ValueError(f"{int(inconnus.sum())} prêts ont un grade manquant ou inconnu.")
    return grade.isin(refuses).to_numpy(dtype=bool)


def refus_meme_volume(proba: ArrayLike, n_refus: int) -> np.ndarray:
    """Refuse les n_refus prêts aux probabilités de défaut les plus élevées (True = refusé).

    Sert à comparer le modèle à une autre politique qui refuse autant de prêts. À probabilité
    égale, le prêt qui vient le plus tard dans le tableau est refusé le premier, pour que le
    résultat ne dépende pas du hasard. Si plusieurs prêts ont la probabilité du point de
    coupure, une partie seulement d'entre eux peut être refusée : ce n'est alors pas tout à fait
    la règle « refus si probabilité >= seuil ».
    """
    proba = _probas(proba)
    n_refus = _entier(n_refus, "n_refus", 0, len(proba))
    refus = np.zeros(len(proba), dtype=bool)
    if n_refus:
        ordre = np.argsort(proba, kind="stable")
        refus[ordre[len(proba) - n_refus:]] = True
    return refus


def bilan_politique(refus: ArrayLike, y: ArrayLike, profit: ArrayLike) -> dict[str, float]:
    """Ce que donne une politique d'octroi sur des prêts dont on connaît l'issue.

    Paramètres
        refus : True pour chaque prêt refusé.
        y : 1 si le prêt n'a pas été remboursé, 0 sinon.
        profit : profit réalisé de chaque prêt s'il est accepté.

    Renvoie
        prets_acceptes, taux_acceptation, profit_realise (des acceptés), profit_refuse (ce
        que les prêts refusés auraient rapporté, négatif s'ils faisaient perdre de l'argent),
        taux_defaut_acceptes, precision (part de défauts parmi les refusés, 0 sans refus) et
        recall (part des défauts qui sont refusés, 0 sans défaut).
    """
    refus = np.asarray(refus)
    y = np.asarray(y, dtype=float)
    profit = np.asarray(profit, dtype=float)
    if not (refus.ndim == 1 and len(refus) > 0 and refus.shape == y.shape == profit.shape):
        raise ValueError("refus, y et profit doivent être trois tableaux non vides de même longueur.")
    if refus.dtype != bool:
        raise ValueError("refus doit être un tableau de booléens (True = refusé).")
    if not np.isin(y, (0.0, 1.0)).all():
        raise ValueError("y ne doit contenir que 0 et 1, sans valeur manquante.")
    if np.isnan(profit).any():
        raise ValueError("profit contient des valeurs manquantes.")
    accepte = ~refus
    defauts = y == 1
    return {
        "prets_acceptes": float(accepte.sum()),
        "taux_acceptation": float(accepte.mean()),
        "profit_realise": float(profit[accepte].sum()),
        "profit_refuse": float(profit[refus].sum()),
        "taux_defaut_acceptes": float(y[accepte].mean()) if accepte.any() else 0.0,
        "precision": float(y[refus].mean()) if refus.any() else 0.0,
        "recall": float((refus & defauts).sum() / defauts.sum()) if defauts.any() else 0.0,
    }


def frontiere(proba: ArrayLike, profit: ArrayLike) -> pd.DataFrame:
    """Profit réalisé quand on refuse les k prêts les plus risqués, pour k de 0 à n.

    Une ligne par nombre de prêts acceptés (de n à 0), avec taux_acceptation et
    profit_realise. Les prêts sont refusés dans le même ordre que refus_meme_volume().
    """
    proba, profit = _controle(proba, profit)
    ordre = np.argsort(proba, kind="stable")
    cumul = np.concatenate(([0.0], np.cumsum(profit[ordre])))
    n = len(proba)
    acceptes = np.arange(n, -1, -1)
    return pd.DataFrame(
        {"prets_acceptes": acceptes, "taux_acceptation": acceptes / n, "profit_realise": cumul[acceptes]}
    )


def profit_par_tranche(
    proba: ArrayLike,
    profit: ArrayLike,
    y: ArrayLike,
    n_tranches: int = 10,
    taux: ArrayLike | None = None,
) -> pd.DataFrame:
    """Prêts rangés du moins risqué au plus risqué selon le modèle, en tranches de même taille.

    Pour chaque tranche : bornes de la probabilité, nombre de prêts, taux de défaut observé,
    profit moyen par prêt et profit total, et taux d'intérêt moyen (taux_moyen) si taux est
    donné. À probabilité égale, l'ordre suit celui de refus_meme_volume() : des ex æquo peuvent
    donc tomber dans deux tranches voisines.
    """
    proba, profit = _controle(proba, profit)
    y = np.asarray(y, dtype=float)
    if y.shape != proba.shape or not np.isin(y, (0.0, 1.0)).all():
        raise ValueError("y doit avoir une valeur 0 ou 1 par prêt.")
    n_tranches = _entier(n_tranches, "n_tranches", 1, len(proba))
    rang = np.empty(len(proba), dtype=int)
    rang[np.argsort(proba, kind="stable")] = np.arange(len(proba))
    tranche = rang * int(n_tranches) // len(proba) + 1
    tableau = pd.DataFrame({"tranche": tranche, "proba": proba, "defaut": y, "profit": profit})
    colonnes = {
        "proba_min": ("proba", "min"),
        "proba_max": ("proba", "max"),
        "prets": ("proba", "size"),
        "taux_defaut": ("defaut", "mean"),
        "profit_moyen": ("profit", "mean"),
        "profit_total": ("profit", "sum"),
    }
    if taux is not None:
        taux = np.asarray(taux, dtype=float)
        if taux.shape != proba.shape or np.isnan(taux).any():
            raise ValueError("taux doit avoir une valeur par prêt, sans valeur manquante.")
        tableau["taux"] = taux
        colonnes["taux_moyen"] = ("taux", "mean")
    return tableau.groupby("tranche").agg(**colonnes)


def seuils_bootstrap(
    proba: ArrayLike, profit: ArrayLike, seuils: ArrayLike, n_tirages: int, seed: int
) -> np.ndarray:
    """Seuil qui maximise le profit sur chaque tirage avec remise des prêts.

    Chaque tirage reprend autant de prêts qu'il y en a, avec remise, et applique la règle de
    choose_decision_threshold() (le plus petit seuil en cas d'égalité). Renvoie un tableau de
    n_tirages seuils. Les sommes sont faites dans un autre ordre que dans
    choose_decision_threshold() : si deux seuils donnent exactement le même profit, l'arrondi
    des additions peut les départager autrement. Avec des profits au cent près, ce cas
    demande une égalité exacte entre deux sommes de dizaines de milliers de prêts.
    """
    proba, profit = _controle(proba, profit)
    seuils = _seuils(seuils)
    n_tirages = _entier(n_tirages, "n_tirages", 1)
    seed = _entier(seed, "seed", 0)
    # Un prêt est accepté par le seuil d'indice j quand proba < seuils[j], donc pour tous les
    # j >= k, où k est le nombre de seuils inférieurs ou égaux à sa probabilité.
    premier = np.searchsorted(seuils, proba, side="right")
    rng = np.random.default_rng(seed)
    n = len(proba)
    choisis = np.empty(int(n_tirages))
    for i in range(int(n_tirages)):
        poids = np.bincount(rng.integers(0, n, size=n), minlength=n)
        par_premier = np.bincount(premier, weights=profit * poids, minlength=len(seuils) + 1)
        totaux = np.cumsum(par_premier[: len(seuils)])
        choisis[i] = seuils[int(np.argmax(totaux))]
    return choisis


def _probas(proba: ArrayLike) -> np.ndarray:
    proba = np.asarray(proba, dtype=float)
    if proba.ndim != 1 or len(proba) == 0:
        raise ValueError("proba doit être un tableau non vide à une dimension.")
    if np.isnan(proba).any():
        raise ValueError("proba contient des valeurs manquantes.")
    if not np.all((proba >= 0) & (proba <= 1)):
        raise ValueError("proba doit contenir des probabilités entre 0 et 1.")
    return proba


def _controle(proba: ArrayLike, profit: ArrayLike) -> tuple[np.ndarray, np.ndarray]:
    proba = _probas(proba)
    profit = np.asarray(profit, dtype=float)
    if profit.shape != proba.shape:
        raise ValueError(f"profit doit avoir une valeur par prêt ({len(proba)}), pas la forme {profit.shape}.")
    if np.isnan(profit).any():
        raise ValueError("profit contient des valeurs manquantes.")
    return proba, profit


def _seuils(seuils: ArrayLike) -> np.ndarray:
    seuils = np.asarray(seuils, dtype=float)
    if seuils.ndim != 1 or len(seuils) == 0 or not np.all((seuils >= 0) & (seuils <= 1)):
        raise ValueError("Les seuils doivent former un tableau non vide de nombres entre 0 et 1.")
    if not np.all(np.diff(seuils) > 0):
        raise ValueError("Les seuils doivent être rangés dans l'ordre croissant, sans doublon.")
    return seuils


def _entier(valeur, nom: str, minimum: int, maximum: int | None = None) -> int:
    """Entier entre minimum et maximum ; un booléen, un décimal, NaN, None ou un texte sont refusés."""
    if (
        isinstance(valeur, bool)
        or not isinstance(valeur, numbers.Integral)
        or valeur < minimum
        or (maximum is not None and valeur > maximum)
    ):
        bornes = f"entre {minimum} et {maximum}" if maximum is not None else f"au moins égal à {minimum}"
        raise ValueError(f"{nom} doit être un entier {bornes}, pas {valeur!r}.")
    return int(valeur)
