import type { Page } from '@playwright/test'

export async function search(page: Page, title: string) {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Title' }).fill(title)
  await page.getByRole('button', { name: 'Search' }).click()
}
