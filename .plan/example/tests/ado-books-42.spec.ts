import { test, expect } from '@playwright/test'
import { search } from '../support/library'

test('ADO-42 AC1 clearing a search restores the catalog after reload', async ({ page }) => {
  await search(page, 'Atlas')
  const rows = page.getByRole('listitem')
  await expect(rows).toHaveText(['Atlas'])
  await page.getByRole('link', { name: 'Clear' }).click()
  await expect(page.getByRole('heading'), 'AC1 clear restores catalog').toHaveText('All titles')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('')
  await expect(rows).toHaveText(['Atlas', 'C++ & Me', 'C Guide'])
})
