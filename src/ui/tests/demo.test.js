// Déroulé de la démonstration (src/ui/src/demo.js) : les étapes de docs/demo.md et leur avancement.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PSQL_COMMAND, demoProgress, demoStatus, demoSteps, newRun, nextStep } from '../src/demo.js'

const NBSP = ' '

function predictionEntry(id, profile, probability, threshold) {
  return {
    kind: 'prediction',
    id,
    prediction: {
      profile,
      response: {
        default_probability: probability,
        decision_threshold: threshold,
        decision: probability >= threshold ? 'reject' : 'approve',
        model_name: 'credit-default',
        model_version: '1',
      },
    },
  }
}

// Un déroulé où ces étapes ont été jouées (played) et montrées hors de l'interface (visited).
function runWith({ since = 0, played = [], visited = [] } = {}) {
  const run = newRun(since)
  for (const id of played) run.played.add(id)
  for (const id of visited) run.visited.add(id)
  return run
}

function trainingEntry(id, preset, status, metric, champion = null) {
  return {
    kind: 'training',
    id,
    preset,
    before: { name: 'credit-default', version: '1' },
    after: null,
    response: {
      status,
      metric_name: 'roc_auc',
      metric_value: metric,
      promotion_threshold: 0.6502,
      champion_metric_value: champion,
      model_version: status === 'promoted' ? '2' : null,
      decision_threshold: 0.38,
    },
  }
}

test('les étapes suivent docs/demo.md : état, Moyen, Risqué, base, MLflow, rapide, faible, historique', () => {
  const steps = demoSteps(['prudent', 'moyen', 'risque'])
  assert.deepEqual(
    steps.map((step) => step.id),
    [
      'etat',
      'demande-moyen',
      'demande-risque',
      'base',
      'mlflow',
      'entrainement-rapide',
      'entrainement-faible',
      'historique',
    ],
  )
  assert.equal(steps[1].title, 'Une demande\u00a0: dossier Moyen')
  assert.equal(steps[2].profile, 'risque')
  assert.equal(steps[5].preset, 'rapide')
  assert.equal(steps[5].title, 'Un entraînement\u00a0: «\u00a0Rapide\u00a0»')
})

test('en mode simulé, les étapes qui montrent la base et MLflow sont retirées', () => {
  const ids = (options) => demoSteps(['prudent', 'moyen', 'risque'], options).map((step) => step.id)
  assert.deepEqual(
    ids({ simulated: true }),
    ids().filter((id) => id !== 'base' && id !== 'mlflow'),
  )
})

test('avec un autre contrat, le premier et le dernier exemple servent de dossiers', () => {
  assert.deepEqual(
    demoSteps(['alpha', 'beta', 'gamma'])
      .filter((step) => step.kind === 'predict')
      .map((step) => step.profile),
    ['alpha', 'gamma'],
  )
  assert.equal(demoSteps(['seul']).filter((step) => step.kind === 'predict').length, 1)
  assert.equal(demoSteps([]).filter((step) => step.kind === 'predict').length, 0)
})

test('la commande psql est celle de docs/demo.md', () => {
  const guide = readFileSync(new URL('../../../docs/demo.md', import.meta.url), 'utf8')
  assert.ok(guide.includes(PSQL_COMMAND), 'docs/demo.md contient la commande')
})

test('rien n’est coché avant d’être joué', () => {
  const steps = demoSteps(['prudent', 'moyen', 'risque'])
  const run = newRun()
  const progress = demoProgress(steps, [], run)
  assert.ok(Object.values(progress).every((state) => !state.done && state.result === null))
  assert.equal(nextStep(steps, progress, run).id, 'etat')
})

test('une étape de prédiction n’est cochée que par sa réponse, et montre ce que l’API a répondu', () => {
  const steps = demoSteps(['prudent', 'moyen', 'risque'])
  const history = [predictionEntry(1, 'moyen', 0.091, 0.38)]
  const run = runWith({ played: ['etat', 'demande-moyen'], visited: ['etat'] })
  const progress = demoProgress(steps, history, run)
  assert.deepEqual(progress['demande-moyen'], {
    done: true,
    result: `Risque de défaut faible\u00a0: 9,10${NBSP}% pour un seuil de décision de 38${NBSP}%.`,
  })
  assert.equal(progress['demande-risque'].done, false)
  assert.equal(nextStep(steps, progress, run).id, 'demande-risque')
})

test('un dossier rejoué montre sa dernière réponse', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const history = [predictionEntry(1, 'risque', 0.2, 0.38), predictionEntry(2, 'risque', 0.606, 0.38)]
  assert.equal(
    demoProgress(steps, history, newRun())['demande-risque'].result,
    `Risque de défaut élevé\u00a0: 60,60${NBSP}% pour un seuil de décision de 38${NBSP}%.`,
  )
})

test('un entraînement est coché par son verdict, avec le seuil et le modèle en service à battre', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const history = [
    trainingEntry(1, 'rapide', 'rejected', 0.6598, 0.669),
    trainingEntry(2, 'faible', 'rejected', 0.587, 0.669),
  ]
  const progress = demoProgress(steps, history, newRun())
  assert.equal(
    progress['entrainement-rapide'].result,
    'Modèle refusé\u00a0: 0,6598 pour un seuil de promotion de 0,6502 et un modèle en service à 0,6690.',
  )
  assert.equal(
    progress['entrainement-faible'].result,
    'Modèle refusé\u00a0: 0,5870 pour un seuil de promotion de 0,6502 et un modèle en service à 0,6690.',
  )
  // Sans modèle à battre (premier entraînement), seul le seuil est cité.
  const first = demoProgress(steps, [trainingEntry(3, 'rapide', 'promoted', 0.6598)], newRun())
  assert.equal(first['entrainement-rapide'].result, 'Modèle promu\u00a0: 0,6598 pour un seuil de promotion de 0,6502.')
})

test('les étapes montrées hors de l’interface sont cochées quand elles ont été jouées', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const progress = demoProgress(steps, [], runWith({ visited: ['etat', 'base'] }))
  assert.equal(progress.etat.done, true)
  assert.equal(progress.base.done, true)
  assert.equal(progress.mlflow.done, false)
})

test('quand tout est fait, il n’y a plus d’étape suivante', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const history = [
    predictionEntry(1, 'moyen', 0.091, 0.38),
    predictionEntry(2, 'risque', 0.606, 0.38),
    trainingEntry(3, 'rapide', 'rejected', 0.6598, 0.669),
    trainingEntry(4, 'faible', 'rejected', 0.587),
  ]
  const run = runWith({ played: ['etat', 'historique'], visited: ['etat', 'base', 'mlflow', 'historique'] })
  const progress = demoProgress(steps, history, run)
  assert.equal(nextStep(steps, progress, run), null)
  assert.equal(demoStatus(run, null), 'finished')
})

test('la démonstration est à lancer, puis à reprendre, puis terminée', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const status = (run) => demoStatus(run, nextStep(steps, demoProgress(steps, [], run), run))
  assert.equal(status(newRun()), 'idle')
  assert.equal(status(runWith({ played: ['etat'], visited: ['etat'] })), 'started')
  assert.equal(status(runWith({ played: ['historique'], visited: ['historique'] })), 'finished')
})

test('une étape sautée reste à faire mais ne retient pas la suite', () => {
  const steps = demoSteps(['moyen', 'risque'])
  // Les deux entraînements sont sautés : la démonstration est quand même allée jusqu’au bout.
  const history = [predictionEntry(1, 'moyen', 0.091, 0.38), predictionEntry(2, 'risque', 0.606, 0.38)]
  const run = runWith({
    played: ['etat', 'demande-moyen', 'demande-risque', 'base', 'mlflow', 'historique'],
    visited: ['etat', 'base', 'mlflow', 'historique'],
  })
  const progress = demoProgress(steps, history, run)
  assert.equal(progress['entrainement-rapide'].done, false)
  assert.equal(nextStep(steps, progress, run), null)
  // Sans étape jouée plus loin, la première étape pas faite reste à jouer.
  assert.equal(nextStep(steps, progress, runWith({ played: ['etat'] })).id, 'entrainement-rapide')
})

test('un entraînement préparé mais pas lancé reste l’étape à jouer', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const run = runWith({ played: ['etat', 'entrainement-rapide'], visited: ['etat'] })
  assert.equal(nextStep(steps, demoProgress(steps, [], run), run).id, 'entrainement-rapide')
})

test('un déroulé relancé ne compte que les réponses arrivées après lui', () => {
  const steps = demoSteps(['moyen', 'risque'])
  const history = [predictionEntry(1, 'moyen', 0.091, 0.38), trainingEntry(2, 'rapide', 'rejected', 0.6598, 0.669)]
  const run = newRun(2)
  assert.ok(Object.values(demoProgress(steps, history, run)).every((state) => !state.done))
  const later = [...history, predictionEntry(3, 'moyen', 0.2, 0.38)]
  assert.equal(demoProgress(steps, later, run)['demande-moyen'].done, true)
  assert.equal(demoProgress(steps, later, run)['entrainement-rapide'].done, false)
})
