const $ = id => document.getElementById(id)
const screens = ['connect', 'review', 'design', 'preview']
let step = 0
let key
let ticket

async function request(path, value) {
  const response = await fetch(path, {
    method: value === undefined ? 'GET' : 'POST', body: JSON.stringify(value),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + location.hash.slice(1) },
  })
  if (response.status === 413) throw new Error('Remove extra query parameters from the work item URL.')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Could not complete the request.')
  return result
}

function status(id, text, ready) {
  $(id).textContent = text
  $(id).classList.toggle('ready', ready)
}

request('/status').then(({ node, azure, browser, apps: choices, suite }) => {
  apps = choices
  linkedSuite = suite
  options('app', apps.length ? apps.map(a => a.id) : ['Standalone draft'])
  selectApp()
  status('node', node, true)
  status('browser', browser ? 'Installed' : 'Not found', browser)
  $('install').hidden = browser
  status('azure', azure ? 'Installed' : 'Not found', azure)
}).catch(() => { $('error').textContent = 'Restart the dashboard to check your workspace.' })

function show(index) {
  step = index
  $('step').textContent = 'Step ' + (step + 1) + ' of 4'
  $('controls').hidden = !step
  $('next').hidden = step === 3
  $('restart').hidden = step !== 3
  $('next').disabled = false
  $('next').textContent = step === 2 ? 'Generate tests' : 'Analyze ticket'
  $('error').textContent = ''
  document.querySelectorAll('li').forEach((item, i) => {
    $(screens[i]).hidden = i !== step
    if (i === step) item.setAttribute('aria-current', 'step')
    else item.removeAttribute('aria-current')
    item.classList.toggle('done', i < step)
  })
  $(screens[step]).querySelector('h2').focus()
}

function resetConnection() {
  key = undefined
  $('identity').hidden = true
  $('read').textContent = 'Check connection'
  status('access', 'Pending', false)
  $('error').textContent = ''
}

$('link').oninput = resetConnection
$('back').onclick = () => show(step - 1)
$('restart').onclick = () => location.reload()

function element(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function review(item) {
  ticket = item
  resetConnection()
  status('access', item.sample ? 'Sample' : 'Verified', !item.sample)
  $('title').textContent = item.project + ' #' + item.number + ' · ' + item.title
  $('description').textContent = item.description || ''
  $('criteria').textContent = item.criteria || 'No separate criteria field. Check the available evidence.'
  $('gaps').textContent = item.gaps ? item.gaps + ' evidence gaps. Review before proceeding.' : ''
  $('count').textContent = 'Inspect evidence (' + item.evidence.length + ')'
  $('evidence').replaceChildren()
  for (const entry of item.evidence) {
    const detail = document.createElement('details')
    detail.append(element('summary', entry.kind + ' · ' + entry.id), element('p', entry.text))
    $('evidence').append(detail)
  }
  $('settings').hidden = $('destination').hidden = item.sample
  $('offline').hidden = !item.sample
  show(1)
}

function options(id, choices) {
  $(id).replaceChildren(...choices.map(choice => new Option(choice, choice)))
}

let apps = []
let linkedSuite = false
let analysis
const selected = () => apps.find(app => app.id === $('app').value)
function selectApp() {
  const app = selected()
  $('workspace').textContent = app
    ? 'Projects · ' + app.projects.join(', ') + '. Helpers from tests/support.'
    : linkedSuite ? 'Linked Playwright suite · helpers from tests/support.'
    : 'Ticket evidence only. To include repositories and existing helpers, start with npm run dashboard -- /path/to/team'
  $('configured').hidden = !app
  $('custom').hidden = !!app
  options('environment', app?.targets || [])
}

async function busy(message, action) {
  $('panel').disabled = true
  $('error').textContent = ''
  $('progress').textContent = message
  const start = performance.now()
  const tick = () => {
    const seconds = Math.floor((performance.now() - start) / 1000)
    $('elapsed').textContent = Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's'
  }
  tick()
  const timer = setInterval(tick, 1000)
  try {
    await action()
  } catch (error) {
    $('error').textContent = error.message
  } finally {
    clearInterval(timer)
    $('elapsed').textContent = ''
    $('progress').textContent = ''
    $('panel').disabled = false
  }
}

$('app').onchange = selectApp
$('sample').onclick = () => busy('Loading sample…', async () => review(await request('/sample', {})))

async function connect() {
  if (key) return review(await request('/ticket', key))
  const identity = await request('/connect', $('link').value.trim())
  key = identity.key
  $('user').textContent = identity.name + ' · ' + identity.organization + ' / ' + identity.project
  $('scope').textContent = 'Tenant ' + identity.tenant
  $('identity').hidden = false
  $('read').textContent = 'Read ticket #' + identity.number
}

function card(title, text, note) {
  const node = document.createElement('div')
  node.className = 'claim'
  node.append(element('b', title), element('p', text), element('p', note))
  return node
}

function sharing() {
  $('requireHelper').hidden = !analysis.helpers.length || $('policy').value === 'inline' || $('policy').disabled
  $('sharing').textContent = ticket.sample ? 'The sample uses recorded responses.'
    : 'Send the proposed outcomes and target URL' + ($('policy').value === 'inline' ? '' : ' and available helper signatures') +
      ' to ' + $('provider').selectedOptions[0].text + ' for drafting. No tests will run.'
}
$('policy').onchange = sharing

async function analyze() {
  analysis = await request('/analyze', { key: ticket.key, provider: $('provider').value, app: $('app').value })
  const required = analysis.claims.filter(c => c.coverage === 'required')
  const ready = required.filter(c => c.draftable)
  $('summary').textContent = ready.length + ' of ' + required.length + ' required outcomes ready to draft. ' +
    (analysis.limitations ? analysis.limitations + ' evidence gaps.' : '')
  $('claims').replaceChildren()
  for (const c of analysis.claims) {
    const row = card((c.key.startsWith('unmapped-') ? 'Unmapped criterion' : c.key) + ' · ' + c.action, c.assertion || 'Expected result unresolved',
      (c.draftable ? 'Proposed' : c.coverage === 'exploration' ? 'Exploratory' : 'Blocked') + ' · ' + c.actor + ' · ' + c.sources.join(', '))
    const notes = [...c.conflicts, ...c.notes || []].filter(Boolean)
    if (notes.length) {
      const detail = document.createElement('details')
      detail.append(element('summary', 'Evidence notes'), element('p', notes.join(' · ')))
      row.append(detail)
    }
    $('claims').append(row)
  }
  $('questions').textContent = analysis.questions.join(' · ')
  $('policy').disabled = new Set(ready.map(c => c.actor)).size > 1
  if ($('policy').disabled) $('policy').value = 'inline'
  $('helper').replaceChildren(new Option('Let the AI choose', ''), ...analysis.helpers.map(h =>
    new Option(h.name + h.signature + ' · ' + h.path, h.path + '#' + h.name)))
  $('catalog').textContent = $('policy').disabled
    ? 'Multiple roles detected. Actions will stay inline to avoid crossing role boundaries.'
    : analysis.helpers.length ? analysis.helpers.length + ' helper exports available.' : 'No existing helper exports found.'
  sharing()
  show(2)
  $('next').disabled = !ready.length
  if (!ready.length) $('error').textContent = 'No supported outcomes yet. Resolve missing or conflicting evidence and reload the ticket.'
}

async function generate() {
  const result = await request('/draft', {
    key: ticket.key, digest: analysis.digest, policy: $('policy').value,
    helper: $('requireHelper').hidden ? '' : $('helper').value, target: $('environment').value, url: $('target').value, app: $('app').value,
  })
  if (result.questions) throw new Error(result.questions.join(' · '))
  const required = analysis.claims.filter(c => c.coverage === 'required')
  const bound = new Set(result.bindings.map(b => b.claim))
  $('totals').textContent = bound.size + ' of ' + required.length + ' required outcomes mapped to assertions. ' +
    (bound.size < required.length ? 'Partial draft. Blocked outcomes remain open.' : 'Pending review and verification.')
  $('bindings').replaceChildren(...result.bindings.map(b => card(
    required.find(c => c.id === b.claim).key + ' · ' + b.title, b.assertion, b.path)))
  $('changes').textContent = result.helpers.map(h => h.decision + ' · ' + h.path).join('\n') || 'All actions are inline.'
  $('files').replaceChildren()
  for (const file of result.files) {
    const button = element('button', 'Download ' + file.path.split('/').pop())
    button.type = 'button'
    button.className = 'primary'
    button.onclick = () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([file.contents], { type: 'text/plain' }))
      link.download = file.path.split('/').pop()
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
    $('files').append(element('h3', file.path), element('pre', file.contents), button)
  }
  $('instructions').textContent = ticket.sample
    ? 'Recreate the shown paths under .tickettest/quickstart. Start node .plan/example/support/site.mjs in another terminal. From the repo root run'
    : 'These files have not passed suite review. Use the team’s isolated verification workflow before accepting them. See docs/quickstart.md.'
  $('command').textContent = ticket.sample ? 'npx playwright test --config .tickettest/quickstart' : ''
  $('command').hidden = !ticket.sample
  show(3)
}

$('wizard').noValidate = true
$('wizard').onsubmit = event => {
  event.preventDefault()
  if ($('panel').disabled || step === 3) return
  if (!step && !$('link').reportValidity()) return
  if (step === 2 && !ticket.sample && !selected() && !$('target').reportValidity()) return
  const messages = [key ? 'Reading ticket and linked evidence…' : 'Checking account…', 'Analyzing ticket evidence…', 'Drafting and checking coverage…']
  busy(messages[step], [connect, analyze, generate][step])
}
