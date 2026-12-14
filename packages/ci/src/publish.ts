import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { EvidencePacket, WorkspaceId, type ArtifactRef } from '@tickettest/contracts'
import { Artifacts } from '@tickettest/core'
import { atomicWrite, workspacePath } from '@tickettest/platform'
import { hash } from './manifest.js'

const Destination = z.strictObject({
  enabled: z.boolean(), team: WorkspaceId, app: WorkspaceId, instance: WorkspaceId,
  artifactOrigin: z.string().refine(s => /^https:\/\//.test(s) && new URL(s).origin === s),
})
type Destination = z.infer<typeof Destination>
export interface Comments {
  instance: string
  find(ticket: string, marker: string): Promise<number | undefined>
  addComment(ticket: string, text: string): Promise<number>
}
export function preview(root: string, destination: Destination, packet: ArtifactRef,
  authorized: ReadonlySet<string>) {
  const d = Destination.parse(destination)
  if (!d.enabled) throw new Error('Publication disabled')
  const store = new Artifacts(root)
  const proof = EvidencePacket.parse(JSON.parse(store.read(packet).toString()))
  const ticket = proof.ticket.split('/').at(-1)!
  if (!/^[1-9]\d*$/.test(ticket) || proof.ticket !== 'ado/dev.azure.com/' + d.instance + '/' + ticket ||
      proof.plan.deployment.app !== d.app) throw new Error('Destination mismatch')
  const key = hash([d.team, d.app, d.instance, proof.ticket, packet.digest])
  const marker = 'tickettest-' + key
  const lines = ['Ticket verdict — ' + proof.verdict, '', 'Recommended next actions']
  for (const f of proof.findings.filter(f => f.kind === 'incidental')) {
    if (f.ticket !== proof.ticket || !WorkspaceId.safeParse(f.run).success)
      throw new Error('Invalid finding identity')
    let evidence = 'Evidence unavailable'
    if (f.evidence) {
      store.read(f.evidence)
      if (!authorized.has(f.evidence.digest)) throw new Error('Artifact access required')
      evidence = d.artifactOrigin + '/artifacts/' + f.evidence.digest
    }
    const action = f.result === 'failed' && f.evidence ? 'Recommend a separate bug' : 'Review observation'
    lines.push('Incidental check ' + f.result + ' (run ' + f.run + '). ' + action + '. ' + evidence)
  }
  if (lines.length === 3) lines.push('No incidental findings.')
  const text = [...lines, '', marker].join('\n')
  return { ticket, key, marker, text, approval: hash([key, text]) }
}

export async function publish(root: string, destination: Destination, packet: ArtifactRef,
  authorized: ReadonlySet<string>, approval: string, comments: Comments) {
  const { ticket, key, marker, text, approval: expected } = preview(root, destination, packet, authorized)
  if (approval !== expected || comments.instance !== destination.instance) throw new Error('Unauthorized delivery')
  const path = workspacePath(root, key + '.delivery')
  const Receipt = z.strictObject({ key: z.literal(key), comment: z.int().positive() })
  let comment
  if (existsSync(path)) {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    if (saved.comment !== undefined) return Receipt.parse(saved)
    if (saved.key !== key || saved.approval !== approval) throw new Error('Check delivery intent')
    comment = await comments.find(ticket, marker)
    if (!comment) throw new Error('Delivery uncertain. Review before resending')
  } else {
    writeFileSync(path, JSON.stringify({ key, approval }), { flag: 'wx', mode: 0o600, flush: true })
    comment = await comments.addComment(ticket, text)
  }
  const receipt = Receipt.parse({ key, comment })
  atomicWrite(path, JSON.stringify(receipt))
  return receipt
}
