import { readFileSync } from 'node:fs'
import { AnalystFinding, type Snapshot } from '@tickettest/contracts'
import { digest } from '@tickettest/core'
import type { Broker, Request } from '@tickettest/sessions'
import { clean, exportFile } from '@tickettest/trackers'

const instructions = readFileSync(new URL('../prompts/analyst.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

export function analystRequest(snapshot: Snapshot): Request {
  exportFile([snapshot])
  const ticket = snapshot.ref.canonical
  const sources = new Map([
    ['analyst-v1', instructions],
    [
      'ticket',
      JSON.stringify({
        kind: snapshot.kind,
        title: snapshot.title,
        gaps: snapshot.gaps,
      }),
    ],
  ])
  for (const { id, kind, text, parent, thread, created, updated, author, head } of snapshot.evidence) {
    sources.set(
      digest(JSON.stringify([ticket, id])),
      JSON.stringify({
        id,
        kind,
        text,
        ...((thread || parent) && { parent, thread, created, updated, author, head }),
      }),
    )
  }
  return { ticket, role: 'analyst', sources, allowedInputs: [...sources.keys()] }
}

export async function analyze(
  broker: Broker,
  snapshot: Snapshot,
  signal?: AbortSignal,
  beforeDispatch?: () => void,
) {
  const request = analystRequest(snapshot)
  if (beforeDispatch) request.beforeDispatch = beforeDispatch
  const revision = snapshot.revision
  const draft = await broker.propose(request, signal)
  const findings = draft.findings.map(({ text, citations }) => {
    const sources = citations.map((id) => {
      if (id === 'analyst-v1' || id === 'ticket' || !request.sources.has(id))
        throw new Error('Invalid evidence citation')
      return JSON.parse(request.sources.get(id)!).id as string
    })
    const finding = AnalystFinding.parse(JSON.parse(text, (_, v) => (typeof v === 'string' ? clean(v) : v)))
    return { ...finding, sources }
  })
  return { ticket: request.ticket, revision, findings, questions: draft.questions.map(clean) }
}
