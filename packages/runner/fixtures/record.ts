import { test as base, type Page } from '@playwright/test'
export { expect } from '@playwright/test'

// Give the 25 fps recorder painted frames on both sides of short actions and assertions.
async function paint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const start = performance.now()
        function frame(now: number) {
          if (now - start >= 160) resolve()
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
  )
}

export const test = base.extend({
  page: async ({ context }, use, info) => {
    context.on('page', () => {
      info.annotations.push({ type: 'recording-start', description: String(Date.now()) })
    })
    const page = await context.newPage()
    if (!page.video()) throw Error('Video recording unavailable')
    await paint(page)
    await use(page)
    await Promise.all(context.pages().map(paint))
  },
})
