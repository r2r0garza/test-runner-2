import { test, expect } from '@playwright/test'
import { search } from '../support/library'

test('GH-17 BUG1 literal plus and ampersand survive a bookmarked search', async ({ page }) => {
  await search(page, 'C++ & Me')
  await expect(page.getByRole('heading'), 'BUG1 literal title survives submit')
    .toHaveText('Results for C++ & Me')
  await expect(page.getByRole('listitem')).toHaveText(['C++ & Me'])
  const bookmark = new URL(page.url())
  expect(bookmark.searchParams.get('q')).toBe('C++ & Me')
  await page.goto('/')
  await page.goto(bookmark.href)
  await expect(page.getByRole('listitem'), 'BUG1 bookmark restores exact result').toHaveText(['C++ & Me'])
})
