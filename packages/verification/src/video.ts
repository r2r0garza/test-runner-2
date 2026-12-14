import { chromium } from '@playwright/test'
import type { Attempt, ArtifactRef, EvidencePacket, Recording } from '@tickettest/contracts'
import type { Artifacts } from '@tickettest/core'

// Sequential checks share the page recording. Include the preceding action and one result frame.
export function timeline(attempt: Attempt, index: number, session: string, caption: string): Recording[] {
  const step = attempt.steps?.[index]
  const files = attempt.attachments.filter((a) => a.contentType === 'video/webm')
  if (!step || !attempt.pages || files.length !== attempt.pages.length) return []
  const previous = attempt.steps?.[index - 1]
  return attempt.pages.flatMap((start, i) => {
    if (start > step.endMs) return []
    const { digest, bytes } = files[i]!
    return [
      {
        video: { version: 1, digest, bytes },
        page: String(i + 1),
        session,
        caption,
        startMs: Math.max(0, (previous?.endMs ?? start) - start),
        endMs: step.endMs - start + 40,
      },
    ]
  })
}

// Decode in an offline browser. A WebM header alone is insufficient.
export async function playback(store: Artifacts, ranges: Recording[]) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true })
    for (const clips of Map.groupBy(ranges, (r) => r.video.digest).values()) {
      const bytes = store.read(clips[0]!.video)
      const duration = await page.evaluate(async (data) => {
        const video = document.createElement('video')
        video.muted = true
        video.src = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'video/webm' }),
        )
        try {
          await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => reject(Error('Playback timeout')), 15000)
            video.onerror = () => reject(Error('Invalid video'))
            video.onloadeddata = () => {
              if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration)) return reject()
              video.currentTime = Math.max(0, video.duration - 0.04)
            }
            video.onseeked = () => {
              clearTimeout(timeout)
              resolve()
            }
          })
          return Math.ceil(video.duration * 1000)
        } finally {
          URL.revokeObjectURL(video.src)
        }
      }, bytes.toString('base64'))
      if (clips.some((c) => c.endMs > duration || c.video.bytes !== bytes.length))
        throw new Error('Invalid timeline')
    }
  } finally {
    await browser.close()
  }
}

// Standalone private player. Captions occupy a separate band outside the recorded viewport.
export function recordingIndex(packet: EvidencePacket, store: Artifacts) {
  const media = new Map<string, string>()
  function source(ref: ArtifactRef) {
    if (!media.has(ref.digest)) media.set(ref.digest, store.read(ref).toString('base64'))
    return ref.digest
  }
  const clips = packet.runs.flatMap((run) =>
    run.observations.flatMap((o) => {
      const test = run.report?.attempts.find((a) => a.id === o.id)
      const checks = packet.plan.checks.filter(
        (c) => c.path === test?.path && c.title === test.title && c.assertion === o.assertion,
      )
      return o.video === 'inapplicable'
        ? []
        : o.video.flatMap((v) =>
            checks.map((c) => ({
              file: source(v.video),
              start: v.startMs / 1000,
              end: v.endMs / 1000,
              session: [run.run, v.session, v.page].join('/'),
              caption: c.ac + ' · ' + v.caption,
              label: [
                run.deployment.build,
                run.project,
                run.run,
                v.session,
                v.page,
                o.retry,
                c.ac,
                o.assertion,
              ].join(' / '),
            })),
          )
    }),
  )
  const json = JSON.stringify({
    clips,
    media: Object.fromEntries(media),
    ticket: packet.ticket,
    gaps: packet.runs.flatMap((r) => r.gaps),
  }).replaceAll('<', '\\u003c')
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
    <style>body{background:#111;color:white;font:18px system-ui}video,button{display:block;max-width:100%}
    video{max-height:65vh}button{font:inherit;margin:6px}strong{font-size:24px}</style>
    <h1></h1><strong></strong><video controls></video><p></p><script>
    const {clips,media,ticket,gaps}=${json}, player=document.querySelector('video')
    document.querySelector('h1').textContent=ticket
    document.querySelector('p').textContent=gaps.join(' · ')
    let current, session
    function select(c) {
      if(current!==c.file) player.src='data:video/webm;base64,'+media[current=c.file]
      session=c.session
      player.currentTime=c.start
      player.play()
    }
    function update(){
      document.querySelector('strong').textContent=clips.filter(c=>
      c.file===current && c.session===session && c.start<=player.currentTime && player.currentTime<c.end)
      .map(c=>c.caption).join(' / ') || 'Between indexed checks'
    }
    player.ontimeupdate=update
    player.onplay=()=>requestAnimationFrame(function frame(){
      update()
      if(!player.paused) requestAnimationFrame(frame)
    })
    for(const c of clips){
      const b=document.createElement('button')
      b.textContent=c.label+' ('+c.start+'–'+c.end+'s)'
      b.onclick=()=>select(c)
      document.body.append(b)
    }</script>`
}
