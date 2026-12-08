"""Lecture des jeux d'entraînement et de développement."""

from .database import read_dev_frame, read_training_frame

__all__ = ["read_dev_frame", "read_training_frame"]
