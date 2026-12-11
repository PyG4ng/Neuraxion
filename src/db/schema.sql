-- Table des inférences (§9 du cahier des charges, contrat C4).
-- Idempotent : create_schema() l'exécute à chaque démarrage du backend (tâche A2).
-- Une requête refusée par la validation (422) n'est pas enregistrée ; une inférence validée
-- qui échoue ensuite l'est, avec status = 'error'.
-- Les colonnes feedback (tâche F1) et feedback_comment sont ajoutées à la fin, par ALTER TABLE,
-- pour compléter aussi une table créée avant elles.

CREATE TABLE IF NOT EXISTS inferences (
    id                 uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at         timestamptz      NOT NULL DEFAULT now(),
    input_data         jsonb            NOT NULL,
    prediction         double precision,
    decision           text,
    decision_threshold double precision,
    model_name         text,
    model_version      text,
    status             text             NOT NULL,
    error_message      text,
    latency_ms         integer,

    CONSTRAINT inferences_input_is_object CHECK (jsonb_typeof(input_data) = 'object'),
    CONSTRAINT inferences_prediction_range CHECK (prediction BETWEEN 0 AND 1),
    CONSTRAINT inferences_decision_values CHECK (decision IN ('approve', 'reject')),
    CONSTRAINT inferences_threshold_range CHECK (decision_threshold BETWEEN 0 AND 1),
    CONSTRAINT inferences_status_values CHECK (status IN ('success', 'error')),
    CONSTRAINT inferences_latency_positive CHECK (latency_ms >= 0),
    CONSTRAINT inferences_success_is_complete CHECK (
        status <> 'success'
        OR (prediction IS NOT NULL AND decision IS NOT NULL AND decision_threshold IS NOT NULL
            AND model_name IS NOT NULL AND model_version IS NOT NULL)
    ),
    CONSTRAINT inferences_decision_matches_threshold CHECK (
        decision IS NULL OR prediction IS NULL OR decision_threshold IS NULL
        OR decision = CASE WHEN prediction >= decision_threshold THEN 'reject' ELSE 'approve' END
    ),
    CONSTRAINT inferences_error_message_only_on_error CHECK (
        (status = 'error' AND error_message IS NOT NULL AND length(btrim(error_message)) > 0)
        OR (status = 'success' AND error_message IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS inferences_created_at_idx ON inferences (created_at);
CREATE INDEX IF NOT EXISTS inferences_model_version_idx ON inferences (model_name, model_version);

-- Tâche F1 : accord (agree) ou désaccord (disagree) avec la décision, NULL tant que rien n'est dit,
-- et commentaire facultatif de 500 caractères au plus, jamais vide ni fait seulement de blancs
-- (espaces, tabulations, sauts de ligne ; l'API retire aussi les espaces Unicode).
-- IF NOT EXISTS rend chaque ajout idempotent : si la colonne existe, sa contrainte n'est pas
-- recréée non plus. Les deux ajouts forment une seule instruction, donc un seul verrou exclusif
-- bref à chaque passage, même si les colonnes existent : create_schema() borne son attente
-- (lock_timeout, src/db/init_db.py).
-- Le feedback n'est jamais utilisé pour l'entraînement (décision H14).
ALTER TABLE inferences
    ADD COLUMN IF NOT EXISTS feedback text
        CONSTRAINT inferences_feedback_values CHECK (feedback IN ('agree', 'disagree')),
    ADD COLUMN IF NOT EXISTS feedback_comment text
        CONSTRAINT inferences_feedback_comment_length
        CHECK (char_length(feedback_comment) <= 500 AND btrim(feedback_comment, E' \t\n\r') <> '');
