"""Forme du contrat C3 : ce que l'API attend des types de src/registry.

Les corps factices de src/registry ont disparu avec R2. Leurs tests sont devenus
test_train_and_promote.py, test_tracking.py et test_bootstrap.py.
"""

import typing

from src.api.schemas import TrainResponse
from src.registry import InvalidChampionError, TrainResult


def test_train_result_a_les_champs_et_les_types_de_la_reponse_de_post_train():
    # POST /train (A3) renvoie le TrainResult tel quel : même ordre, mêmes noms, mêmes types.
    reponse = [(nom, champ.annotation) for nom, champ in TrainResponse.model_fields.items()]
    assert list(typing.get_type_hints(TrainResult).items()) == reponse


def test_un_champion_inservable_est_une_value_error():
    # L'API (A2) la traite à part : POST /predict répond 503.
    assert issubclass(InvalidChampionError, ValueError)
