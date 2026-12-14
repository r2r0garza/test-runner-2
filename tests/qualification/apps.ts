import { createServer } from 'node:http'

export function apps() {
  let note = '',
    draft = ''
  return createServer(async (req, res) => {
    const role = req.headers.cookie
    const reply = (code: number, body = '') => res.writeHead(code).end(body)
    if (req.url === '/cart') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return reply(
        200,
        `<h1>Total ${(1000 + 250.5).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}</h1>`,
      )
    }
    if (req.url === '/notes') {
      if (role !== 'session=editor') return reply(401, 'Unauthorized')
      if (req.method === 'GET') return reply(200, note || 'Empty')
      if (req.method === 'DELETE') note = ''
      else {
        note = ''
        for await (const data of req) note += data
      }
      return reply(req.method === 'POST' ? 201 : 200)
    }
    if (req.url === '/draft') {
      if (req.method === 'GET') return reply(200, draft)
      if (role === 'session=requester' && req.method === 'POST') {
        draft = 'Pending'
        return reply(201)
      }
      if (role === 'session=reviewer' && req.method === 'PUT' && draft === 'Pending') {
        draft = 'Approved'
        return reply(200)
      }
      return reply(403)
    }
    reply(404)
  })
}
