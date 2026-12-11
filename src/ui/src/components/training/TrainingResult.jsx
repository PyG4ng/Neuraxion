// Temps 3 de l'entraînement (B3, B4) : modèle promu ou refusé. Un refus n'est pas une erreur :
// c'est une réponse 200 avec status rejected. Le dessin et l'icône ne ressemblent pas au tampon
// des prêts : seuil de promotion et seuil de décision ne se confondent pas.
import promotedSvg from '../../drawings/saut-modele-promu.svg?raw'
import rejectedSvg from '../../drawings/saut-modele-refuse.svg?raw'
import { SIMULATED } from '../../api.js'
import { trainingVerdict } from '../../training.js'
import Drawing from '../Drawing.jsx'
import CopyButton, { CopyStatus } from '../decision/CopyButton.jsx'
import useCopy from '../decision/useCopy.js'
import { VerdictIcon } from '../icons.jsx'
import ScreenTitle from '../loan/ScreenTitle.jsx'
import { SimulatedPill } from '../status/Simulated.jsx'

/**
 * @param {object} props
 * @param {object} props.response  réponse 200 de POST /train
 * @param {object|null} props.before  modèle en service au lancement
 * @param {object|null|undefined} props.after  modèle en service lu après la réponse, undefined si
 *   GET /health n'a pas répondu
 * @param {() => void} props.onAgain
 * @param {boolean} props.focus
 */
export default function TrainingResult({ response, before, after, onAgain, focus }) {
  const verdict = trainingVerdict(response, before, after)
  const { copied, message, copy } = useCopy()
  return (
    <section className="card training-result" aria-label="Verdict de l’entraînement" data-promoted={verdict.promoted}>
      <Drawing svg={verdict.promoted ? promotedSvg : rejectedSvg} className="training-result-art" />
      <div className="training-result-text">
        <div className="verdict-line">
          <ScreenTitle className="verdict training-verdict" focus={focus}>
            <VerdictIcon kind={verdict.promoted ? 'promoted' : 'model-rejected'} size={50} />
            {verdict.title}
          </ScreenTitle>
          {SIMULATED && <SimulatedPill />}
        </div>
        <p className="training-sentence">{verdict.sentence}</p>
        {verdict.warning && (
          <p className="error-message training-warning" data-tone="warning" role="alert">
            {verdict.warning}
          </p>
        )}
        <div className="training-figures">
          <dl className="figures">
            <div>
              <dt>{verdict.metricLabel}</dt>
              <dd>{verdict.metric}</dd>
            </div>
          </dl>
          <span className="reach-pill" data-reached={verdict.reached}>
            {verdict.reached ? 'atteint' : 'n’atteint pas'}
          </span>
          <dl className="figures">
            <div>
              <dt>Seuil de promotion</dt>
              <dd>{verdict.promotionThreshold}</dd>
            </div>
          </dl>
        </div>
        {verdict.decisionThreshold && (
          <p className="training-threshold">
            Nouveau seuil de décision&nbsp;: <b>{verdict.decisionThreshold}</b>
          </p>
        )}
        <div className="training-run">
          <span className="training-run-label">Run MLflow</span>
          <code id="run-mlflow">{response.run_id}</code>
          <CopyButton
            label="Copier"
            copied={copied === 'run'}
            onClick={() => copy('run', response.run_id, 'run-mlflow')}
          />
        </div>
        <CopyStatus message={message} />
        <div>
          <button type="button" className="btn" onClick={onAgain}>
            Nouvel entraînement
          </button>
        </div>
        <p className="training-help">
          La ROC-AUC mesure, de 0,5 (hasard) à 1 (parfait), la capacité du modèle à classer les prêts risqués avant les
          autres.
        </p>
      </div>
    </section>
  )
}
