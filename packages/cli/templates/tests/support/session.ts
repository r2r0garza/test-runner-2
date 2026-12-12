import { readFileSync } from 'node:fs'
import { chromium, test as base, type BrowserContext, type Page } from '@playwright/test'
export { expect } from '@playwright/test'

type State = Awaited<ReturnType<BrowserContext['storageState']>>
type Session = {
  role: string
  tenant: string
  expires: number
  state: State
  lease?: string
  records?: string[]
}

// For plain Playwright set TICKETTEST_SESSION to a private, short-lived session file.
export const test = base.extend<{ session: Session }>({
  session: async ({}, use) => {
    const path = process.env.TICKETTEST_SESSION
    if (!path) throw new Error('Sign in to obtain a session')
    const session: Session = JSON.parse(readFileSync(path, 'utf8'))
    if (!session.role || !session.tenant || !session.state ||
        !Number.isSafeInteger(session.expires) || session.expires <= Date.now())
      throw new Error('Reauthenticate before replay')
    await use(session)
  },
  storageState: async ({ session }, use) => use(session.state),
})

// Call from the app's login() with a signed-in landmark. The adapter must
// still identify the resulting session before it can be used.
export async function guidedLogin(url: string, signedIn: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({ headless: false })
  try {
    const page = await browser.newPage()
    await page.goto(url)
    await signedIn(page)
    return await page.context().storageState()
  } finally { await browser.close() }
}
