import type { CandidateBundle, ProofPlan, RunReport } from '@tickettest/contracts'
import type { ProofHost } from '@tickettest/verification'

export function planFor(c: CandidateBundle): ProofPlan {
  const deployment = {
    app: 'library',
    environment: 'DEV',
    build: 'b1',
    services: { api: 's1' },
    tenant: 'books',
    role: 'reader',
    flags: {},
    fixture: 'three books',
  }
  return {
    candidate: c.digest,
    source: c.source!,
    deployment,
    control: 'catalog opens',
    contrast: { kind: 'historical', deployment: { ...deployment, build: 'bad' } },
    anchor: c.proposal.bindings[0]!,
    checks: c.proposal.bindings.map((b) => ({
      ...b,
      ac: 'AC1',
      source: 'Catalog',
      expected: 'All titles',
      channel: 'browser',
      prerequisites: ['catalog opens'],
    })),
  }
}

export function fake(red: (build: string) => boolean = (build: string) => build === 'bad'): ProofHost {
  return {
    async permit() {
      return true
    },
    async probe({ deployment }) {
      return { deployment, passed: true }
    },
    async execute({ data, deployment: { build, url }, matrix }, c) {
      const failed = red(build)
      const expected = c.expected.filter((t) => t.project === matrix.projects[0])
      const status = failed ? 'failed' : 'passed'
      const report: RunReport = {
        version: 1,
        digest: c.bundle.digest,
        target: { build, url },
        matrix,
        verdict: status,
        errors: [],
        expected: expected.map(({ title, ...t }) => t),
        attempts: expected.map((t) => {
          const location = { file: t.path, line: 5, column: 10 }
          return {
            ...t,
            status,
            expectedStatus: 'passed',
            started: new Date().toISOString(),
            durationMs: 100,
            retry: 0,
            errors: failed ? ['red'] : [],
            location,
            attachments: [],
            assertion: failed ? 'catalog heading' : undefined,
            steps: [{ location, failed, startMs: 5, endMs: 10 }],
          }
        }),
      }
      return {
        report,
        data,
        cleanup: data,
        observations: expected.map((t) => ({
          id: t.id,
          retry: 0,
          assertion: c.proposal.bindings[0]!.assertion,
          actual: failed ? 'Results' : 'All titles',
          status,
          strength: 'direct' as const,
          coverage: 'complete' as const,
          video: [],
        })),
      }
    },
  }
}
