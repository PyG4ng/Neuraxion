// Déroulé de la démonstration (page « Visite guidée ») : les étapes de docs/demo.md, ce que
// chacune déclenche dans l'interface, et ce qui prouve qu'elle est faite. Rien n'est joué
// d'avance : une étape de prédiction ou d'entraînement n'est cochée que si la séance contient sa
// réponse, et son résultat affiché est celui que l'API a renvoyé.
//
// Ce module ne dépend ni de React ni de Vite : les tests l'importent tel quel.
import { explainDecision } from './explain.js'
import { exampleLabel } from './schema.js'
import { presetLabel, trainingVerdict } from './training.js'

/** Commande de docs/demo.md (section 3) : les dernières lignes de la table inferences. */
export const PSQL_COMMAND =
  'docker compose exec -T postgres psql -U neuraxion -d neuraxion -c ' +
  '"SELECT id, created_at, prediction, decision, model_version FROM inferences ORDER BY created_at DESC LIMIT 3;"'

// Préréglages de docs/demo.md : un refus face au modèle en service, puis un refus sous le seuil.
// L'entraînement accepté est celui du démarrage, montré dans MLflow.
const DEMO_PRESETS = ['rapide', 'faible']

/**
 * @typedef {object} DemoStep
 * @property {string} id
 * @property {'health'|'predict'|'database'|'mlflow'|'train'|'history'} kind
 * @property {string} title
 * @property {string} say     ce que l'étape montre, à dire pendant qu'elle se joue
 * @property {string} action  libellé du bouton
 * @property {string} [profile]  exemple à envoyer (kind predict)
 * @property {string} [preset]   préréglage à préparer (kind train)
 */

/**
 * Étapes de la démonstration, dans l'ordre de docs/demo.md. En mode simulé, il n'y a ni base ni
 * MLflow : les deux étapes qui les montrent sont retirées.
 * @param {string[]} profiles  exemples de GET /schema, dans l'ordre du contrat
 * @param {{simulated?: boolean}} [options]
 * @returns {DemoStep[]}
 */
export function demoSteps(profiles, { simulated = false } = {}) {
  const steps = [
    {
      id: 'etat',
      kind: 'health',
      title: 'L’application est prête',
      say: 'GET /health dit si l’API répond, si la base est disponible et quel modèle est en service.',
      action: 'Vérifier',
    },
  ]
  for (const profile of demoProfiles(profiles)) {
    const name = exampleLabel(profile)
    steps.push({
      id: `demande-${profile}`,
      kind: 'predict',
      profile,
      title: `Une demande\u00a0: dossier ${name}`,
      say: 'Le dossier s’ouvre déjà rempli, part à POST /predict, et le risque estimé s’affiche.',
      action: 'Jouer',
    })
  }
  if (!simulated) {
    steps.push(
      {
        id: 'base',
        kind: 'database',
        title: 'La ligne créée dans PostgreSQL',
        say: 'Chaque prédiction ajoute une ligne à la table inferences. Cette commande, à coller dans un terminal à la racine du dépôt, montre les trois dernières, la plus récente en haut.',
        action: 'Copier la commande',
      },
      {
        id: 'mlflow',
        kind: 'mlflow',
        title: 'La version du modèle dans MLflow',
        say: 'Dans le Model Registry, la version en service porte l’alias @champion. Son run, l’entraînement du démarrage, a été promu\u00a0: c’est l’entraînement accepté.',
        action: 'Ouvrir MLflow',
      },
    )
  }
  for (const preset of DEMO_PRESETS) {
    steps.push({
      id: `entrainement-${preset}`,
      kind: 'train',
      preset,
      title: `Un entraînement\u00a0: «\u00a0${presetLabel(preset)}\u00a0»`,
      say:
        preset === 'faible'
          ? 'Deux variables seulement\u00a0: ce candidat reste sous le seuil de promotion. Le modèle en service ne doit pas changer.'
          : 'Ce candidat atteint le seuil de promotion, mais il doit aussi faire mieux que le modèle en service. Entraîné sur moins de prêts, il ne le bat pas\u00a0: le modèle en service ne doit pas changer.',
      action: 'Préparer',
    })
  }
  steps.push({
    id: 'historique',
    kind: 'history',
    title: 'La séance en un coup d’œil',
    say: 'Le suivi reprend chaque demande et chaque entraînement, avec la version du modèle en service à ce moment.',
    action: 'Ouvrir',
  })
  return steps
}

// Les deux dossiers de docs/demo.md (Moyen, puis Risqué) ; avec un autre contrat, le premier et
// le dernier exemple.
function demoProfiles(profiles) {
  if (profiles.includes('moyen') && profiles.includes('risque')) return ['moyen', 'risque']
  return [...new Set([profiles[0], profiles.at(-1)])].filter((profile) => profile !== undefined)
}

/**
 * Un déroulé de la démonstration, du lancement à la fin. Relancer la démonstration en commence
 * un nouveau sans toucher au suivi de la séance : seules les réponses arrivées après `since`
 * comptent pour lui.
 * @typedef {object} DemoRun
 * @property {number} since  identifiant de la dernière entrée de la séance avant le déroulé
 * @property {Set<string>} played   étapes jouées pendant le déroulé
 * @property {Set<string>} visited  étapes sans réponse d'API montrées (état, base, MLflow, suivi)
 */

/**
 * Un déroulé neuf, qui commence après l'entrée `since` de la séance.
 * @param {number} [since]
 * @returns {DemoRun}
 */
export function newRun(since = 0) {
  return { since, played: new Set(), visited: new Set() }
}

/**
 * Où en est chaque étape du déroulé, d'après la séance.
 * @param {DemoStep[]} steps
 * @param {object[]} history  points de la séance (history.js)
 * @param {DemoRun} run
 * @returns {Object<string, {done: boolean, result: string|null}>}
 */
export function demoProgress(steps, history, run) {
  const answers = history.filter((entry) => entry.id > run.since)
  const progress = {}
  for (const step of steps) {
    if (step.kind === 'predict') {
      const entry = answers.findLast((item) => item.kind === 'prediction' && item.prediction.profile === step.profile)
      progress[step.id] = { done: Boolean(entry), result: entry ? predictionResult(entry) : null }
    } else if (step.kind === 'train') {
      const entry = answers.findLast((item) => item.kind === 'training' && item.preset === step.preset)
      progress[step.id] = { done: Boolean(entry), result: entry ? trainingResult(entry) : null }
    } else {
      progress[step.id] = { done: run.visited.has(step.id), result: null }
    }
  }
  return progress
}

/**
 * Étape à jouer. La démonstration avance comme une présentation : à partir de l'étape jouée la
 * plus loin, la première pas encore faite. Une étape sautée reste à faire, mais ne retient pas la
 * suite. Null quand il ne reste plus rien à jouer.
 * @param {DemoStep[]} steps
 * @param {Object<string, {done: boolean}>} progress
 * @param {DemoRun} [run]
 * @returns {DemoStep|null}
 */
export function nextStep(steps, progress, run = newRun()) {
  const reached = steps.findLastIndex((step) => run.played.has(step.id))
  return steps.find((step, index) => index >= reached && !progress[step.id]?.done) ?? null
}

/**
 * Pas commencé (aucune étape jouée), en cours, ou terminé (plus rien à jouer).
 * @param {DemoRun} run
 * @param {DemoStep|null} next  étape à jouer (nextStep)
 * @returns {'idle'|'started'|'finished'}
 */
export function demoStatus(run, next) {
  if (next === null) return 'finished'
  return run.played.size > 0 ? 'started' : 'idle'
}

function predictionResult(entry) {
  const decision = explainDecision(entry.prediction.response)
  return `${decision.title}\u00a0: ${decision.probability} pour un seuil de décision de ${decision.threshold}.`
}

function trainingResult(entry) {
  const verdict = trainingVerdict(entry.response, entry.before, entry.after)
  const champion = verdict.championMetric ? ` et un modèle en service à ${verdict.championMetric}` : ''
  return `${verdict.title}\u00a0: ${verdict.metric} pour un seuil de promotion de ${verdict.promotionThreshold}${champion}.`
}
