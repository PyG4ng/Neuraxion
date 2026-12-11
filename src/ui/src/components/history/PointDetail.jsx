// Détail du point choisi sous la frise (C2) : petit tampon d'une prédiction ou verdict d'un
// entraînement, les chiffres, l'identifiant à copier, et le retour à la décision.
import { useId } from 'react'
import { formatTime } from '../../format.js'
import { pointDetail } from '../../history.js'
import { exampleLabel } from '../../schema.js'
import CopyButton, { CopyStatus } from '../decision/CopyButton.jsx'
import useCopy from '../decision/useCopy.js'
import { SmallStamp } from '../Stamp.jsx'
import { VerdictIcon } from '../icons.jsx'

export default function PointDetail({ entry, feedback, onReopen }) {
  const detail = pointDetail(entry, formatTime(entry.at), feedback)
  const { copied, message, copy } = useCopy()
  const codeId = useId()
  const isPrediction = entry.kind === 'prediction'
  let verdict = detail.promoted ? 'promoted' : 'model-rejected'
  if (isPrediction) verdict = detail.approved ? 'approved' : 'rejected'

  return (
    <section className="card point-detail" aria-label="Détail du point choisi" data-verdict={verdict}>
      {isPrediction ? (
        <SmallStamp approved={detail.approved} fileName={stampFileName(entry.prediction.profile)} />
      ) : (
        <span className="point-detail-icon">
          <VerdictIcon kind={verdict} size={52} />
        </span>
      )}
      <div className="point-detail-text">
        <h2 className="point-detail-title">{detail.title}</h2>
        <p>{detail.text}</p>
        <p className="point-detail-code">
          {detail.codeLabel && <span className="point-detail-code-label">{detail.codeLabel}&nbsp;: </span>}
          <code id={codeId}>{detail.code}</code>
        </p>
        {detail.feedback && <p className="point-detail-feedback">{detail.feedback}</p>}
        <CopyStatus message={message} />
      </div>
      <div className="point-detail-actions">
        <CopyButton
          className="btn"
          label={isPrediction ? 'Copier l’identifiant' : 'Copier le run'}
          copied={copied === 'code'}
          onClick={() => copy('code', detail.code, codeId)}
        />
        {isPrediction && (
          <button type="button" className="btn btn-primary" onClick={() => onReopen(entry.prediction)}>
            Rouvrir la décision
          </button>
        )}
      </div>
    </section>
  )
}

function stampFileName(profile) {
  return profile === null ? 'le nouveau dossier' : `le dossier ${exampleLabel(profile)}`
}
