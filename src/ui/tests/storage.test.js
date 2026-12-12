// « Rien n'est conservé dans le navigateur » (issue #23) : le code de l'interface n'appelle
// aucune API de stockage, et le formulaire refuse la saisie automatique.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const UI = new URL('../', import.meta.url)
const STORAGE = /localStorage|sessionStorage|indexedDB|document\.cookie|cookieStore|caches\.open|serviceWorker/

function read(path) {
  return readFileSync(new URL(path, UI), 'utf8')
}

test('aucun stockage du navigateur : ni stockage local, ni cookie, ni cache, ni service worker', () => {
  const sources = readdirSync(new URL('src/', UI), { recursive: true })
    .map((path) => `src/${path.replaceAll('\\', '/')}`)
    .filter((path) => /\.(js|jsx|json|html)$/.test(path))
  assert.ok(sources.length > 5, 'les sources de src/ sont lues')
  for (const path of ['index.html', ...sources]) {
    assert.doesNotMatch(read(path), STORAGE, path)
  }
})

test('chaque formulaire refuse la saisie automatique du navigateur', () => {
  const sources = readdirSync(new URL('src/', UI), { recursive: true })
    .map((path) => `src/${path.replaceAll('\\', '/')}`)
    .filter((path) => path.endsWith('.jsx'))
  const forms = sources.flatMap((path) => (read(path).match(/<form\b[^>]*>/g) ?? []).map((form) => [path, form]))
  assert.ok(forms.length > 0, 'au moins un formulaire est trouvé')
  for (const [path, form] of forms) assert.match(form, /autoComplete="off"/, path)
})
