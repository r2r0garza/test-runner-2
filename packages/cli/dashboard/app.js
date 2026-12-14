const $ = id => document.getElementById(id)
const screens = ['connect', 'review', 'design', 'preview']
let step = 0
let key
let ticket

async function request(path, value) {
  const response = await fetch(path, value === undefined ? {} : {
    method: 'POST', body: JSON.stringify(value),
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

request('/status').then(({ node, azure, browser }) => {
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
  $('next').textContent = step === 2 ? 'Create spec' : 'Continue'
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

function review(item) {
  ticket = item
  resetConnection()
  status('access', item.sample ? 'Sample' : 'Verified', !item.sample)
  $('title').textContent = item.project + ' #' + item.number + ' · ' + item.title
  $('description').textContent = item.description || ''
  $('criteria').textContent = item.criteria || 'No criteria found. Enter the expected behavior below.'
  $('gaps').textContent = item.gaps ? 'Some evidence was unavailable. Confirm the requirement before continuing.' : ''
  $('goal').value = (item.criteria || item.title).split('\n')[0].slice(0, 500)
  $('target').value = item.sample ? 'http://127.0.0.1:43827/?q=Atlas' : ''
  $('actions').replaceChildren()
  if (item.sample) addAction('link', 'Clear')
  $('assertion').value = item.sample ? 'heading' : 'text'
  $('expected').value = item.sample ? 'All titles' : ''
  show(1)
}

$('sample').onclick = () => review({
  sample: true, project: 'Library', number: 42, title: 'Clear a catalog search',
  description: 'A reader has searched for Atlas and wants to return to the full catalog.',
  criteria: 'Selecting Clear restores the All titles heading.',
})

async function connect() {
  $('panel').disabled = true
  $('read').textContent = key ? 'Reading ticket…' : 'Checking account…'
  try {
    if (key) return review(await request('/ticket', key))
    const identity = await request('/connect', $('link').value.trim())
    key = identity.key
    $('user').textContent = identity.name + ' · ' + identity.organization + ' / ' + identity.project
    $('scope').textContent = 'Tenant ' + identity.tenant
    $('identity').hidden = false
    $('read').textContent = 'Read ticket #' + identity.number
  } catch (error) {
    resetConnection()
    $('error').textContent = error.message
  } finally {
    $('panel').disabled = false
  }
}

function addAction(type = 'button', name = '') {
  const row = document.createElement('div')
  row.className = 'action'
  row.innerHTML = `
    <select aria-label="Action">
      <option value="button">Click button</option>
      <option value="link">Click link</option>
      <option value="fill">Fill field</option>
    </select>
    <input required aria-label="Accessible name" placeholder="Button or link name">
    <button type="button" aria-label="Remove action">×</button>
    <input required aria-label="Field value" placeholder="Value to enter">`
  const [label, value] = row.querySelectorAll('input')
  const select = row.querySelector('select')
  row.querySelector('button').onclick = () => row.remove()
  select.onchange = () => {
    value.disabled = value.hidden = select.value !== 'fill'
    label.placeholder = value.hidden ? 'Button or link name' : 'Field label'
  }
  select.value = type
  select.onchange()
  label.value = name
  $('actions').append(row)
  if (!name) select.focus()
}

$('add').onclick = () => addAction()

function preview() {
  const url = new URL($('target').value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Use an HTTP or HTTPS test URL without embedded credentials.')
  const quote = JSON.stringify
  const lines = [
    "import { test, expect } from '@playwright/test'", '',
    'test(' + quote('ADO #' + ticket.number + ' · ' + $('goal').value.trim()) + ', async ({ page }) => {',
    '  await page.goto(' + quote(url.href) + ')',
  ]
  for (const row of $('actions').children) {
    const action = row.querySelector('select').value
    const [name, value] = row.querySelectorAll('input')
    const label = quote(name.value)
    lines.push(action === 'fill'
      ? `  await page.getByLabel(${label}, { exact: true }).fill(${quote(value.value)})`
      : `  await page.getByRole(${quote(action)}, { name: ${label}, exact: true }).click()`)
  }
  const text = quote($('expected').value)
  const checks = {
    text: `expect(page.getByText(${text}, { exact: true })).toBeVisible()`,
    heading: `expect(page.getByRole('heading', { name: ${text}, exact: true })).toBeVisible()`,
    title: `expect(page).toHaveTitle(${text})`,
  }
  lines.push('  await ' + checks[$('assertion').value], '})', '')
  const filename = 'ado-' + ticket.number + '.spec.ts'
  $('filename').textContent = filename
  $('code').textContent = lines.join('\n')
  $('instructions').textContent = ticket.sample
    ? 'Save in a new folder named .tickettest/quickstart under the repo. Start the library in a second terminal with node .plan/example/support/site.mjs. From the repo root run'
    : 'Save in the tests directory of your Playwright suite. From that suite’s root run'
  $('command').textContent = 'npx playwright test ' + (ticket.sample ? '--config .tickettest/quickstart ' : 'tests/') + filename
}

$('download').onclick = () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([$('code').textContent], { type: 'text/plain' }))
  link.download = $('filename').textContent
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

$('wizard').noValidate = true
$('wizard').onsubmit = async event => {
  event.preventDefault()
  if ($('panel').disabled || step === 3) return
  $('error').textContent = ''
  for (const input of $(screens[step]).querySelectorAll('input:enabled,textarea')) {
    if (!input.reportValidity()) return
    if (!input.value.trim()) {
      input.focus()
      $('error').textContent = 'Enter a value other than whitespace.'
      return
    }
  }
  try {
    if (step === 0) return await connect()
    if (step === 1) $('scenario').textContent = $('goal').value
    if (step === 2) preview()
    show(step + 1)
  } catch (error) {
    $('error').textContent = error.message
  }
}
