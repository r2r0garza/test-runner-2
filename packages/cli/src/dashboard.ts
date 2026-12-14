import { randomUUID } from 'node:crypto'
import { chromium } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { resolveProgram } from '@tickettest/platform'
import { azureIdentity, IntakeError, tracker } from '@tickettest/trackers'

function workItem(link: string) {
  const url = URL.parse(link)
  const match = url?.pathname.match(/^\/([\w-]+)\/([^/]+)\/_workitems\/edit\/([1-9]\d*)\/?$/i)
  if (!url || url.origin !== 'https://dev.azure.com' || url.username || url.password ||
      !match || !Number.isSafeInteger(Number(match[3])))
    throw new IntakeError('Paste a dev.azure.com work item link including the organization and project.')
  const project = decodeURIComponent(match[2]!)
  if (!/^[\w-][\w .-]*$/.test(project)) throw new IntakeError('Unsupported Azure project name.')
  return { organization: match[1]!, project, number: Number(match[3]), link: url.origin + url.pathname }
}

export function dashboard(discover = azureIdentity, provider = tracker) {
  const token = randomUUID()
  const assets = new Map([
    ['/', ['index.html', 'text/html']],
    ['/style.css', ['style.css', 'text/css']],
    ['/app.js', ['app.js', 'text/javascript']],
  ] as const)
  const pending = new Map<string, ReturnType<typeof workItem> & Awaited<ReturnType<typeof discover>>>()
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const address = server.address()
    const host = typeof address === 'object' && address && '127.0.0.1:' + address.port
    if (req.headers.host !== host) return res.writeHead(403).end()
    const path = req.url
    const json = (body: unknown, status = 200) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    try {
      if (req.method === 'GET') {
        if (path === '/status') {
          let azure = false
          try { resolveProgram('az', process.cwd()); azure = true } catch { /* optional for sample */ }
          return json({ node: process.version, azure, browser: existsSync(chromium.executablePath()) })
        }
        if (path !== '/' && path !== '/style.css' && path !== '/app.js') return res.writeHead(404).end()
        const [file, mime] = assets.get(path)!
        const data = readFileSync(new URL('../dashboard/' + file, import.meta.url))
        return res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }).end(data)
      }
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
          req.headers['content-type'] !== 'application/json') return res.writeHead(403).end()
      if (req.headers.authorization !== 'Bearer ' + token)
        return json({ error: 'Open the full dashboard link printed in your terminal.' }, 403)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4096) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      const value = JSON.parse(Buffer.concat(chunks).toString())
      if (typeof value !== 'string') return res.writeHead(400).end()
      if (path === '/connect') {
        const item = workItem(value)
        const identity = await discover(item.organization, item.project)
        const key = randomUUID()
        if (pending.size >= 16) pending.delete(pending.keys().next().value!)
        pending.set(key, { ...item, ...identity })
        return json({ ...item, key, name: identity.name, tenant: identity.profile.tenant })
      }
      if (path !== '/ticket') return res.writeHead(404).end()
      const item = pending.get(value)
      if (!item) throw new IntakeError('Check your Azure connection again.')
      pending.delete(value)
      const source = provider(item.profile)
      const [ref] = await source.resolve(item.link)
      if (!ref) throw new IntakeError('Work item not found.')
      const { title, fields, gaps } = await source.capture(ref)
      return json({
        number: ref.number, title, project: item.project, description: fields.description || fields.repro,
        criteria: fields.acceptance || fields.expected, gaps: gaps.length,
      })
    } catch (error) {
      json({ error: error instanceof IntakeError ? error.message : 'Check the work item link, network and Azure access.' }, 400)
    }
  })
  return Object.assign(server, { token })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = dashboard()
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    if (address && typeof address !== 'string')
      console.log('Open http://127.0.0.1:' + address.port + '/#' + server.token)
  })
}
