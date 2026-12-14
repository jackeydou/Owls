// Run with debug:app run in a fresh, isolated Owlto instance.
import assert from 'node:assert/strict'

export default async function verifyBrowserEmptyState({ page, main }) {
  const sidebar = page.locator('.router-right-tabs')
  if (!(await sidebar.isVisible()))
    await page.getByRole('button', { name: /Show right sidebar|显示右侧边栏/ }).click()

  const browser = sidebar.getByRole('button', { name: /^(Browser|浏览器)$/ })
  const projects = sidebar.getByRole('button', { name: /^(Projects|项目)$/ })
  const pane = page.locator('.browser-pane')
  const tabs = pane.getByRole('tab')
  const newTab = pane.getByRole('button', { name: /^(New tab|新标签页)$/ })
  const viewCount = () =>
    main('electron.BrowserWindow.getAllWindows()[0].contentView.children.length')
  const baseline = await viewCount()

  const closeFirst = () =>
    page.evaluate(async () => {
      const { value } = await window.owlto.browser.snapshot()
      const tab = value.tabs[0]
      let stop
      let timer
      const changed = new Promise((resolve, reject) => {
        stop = window.owlto.browser.onChanged((snapshot) => {
          if (!snapshot.tabs.some(({ id }) => id === tab.id)) resolve(snapshot)
        })
        timer = setTimeout(() => reject(new Error('Owlto did not send the updated tabs')), 5000)
      })
      try {
        const reply = await window.owlto.browser.close(tab.id)
        if (!reply.ok) throw new Error(reply.error.message)
        return await changed
      } finally {
        clearTimeout(timer)
        stop()
      }
    })

  await browser.click()
  await pane.locator('.browser-empty').waitFor()
  await newTab.click()
  await tabs.nth(0).waitFor()
  await newTab.click()
  await tabs.nth(1).waitFor()
  const oneLeft = await closeFirst()
  assert.equal(oneLeft.tabs.length, 1)
  assert.equal(oneLeft.activeId, oneLeft.tabs[0].id)
  await pane.getByRole('tab', { selected: true }).waitFor()

  assert.deepEqual(await closeFirst(), { activeId: null, tabs: [] })
  await pane.locator('.browser-empty').waitFor()
  assert.equal(await browser.getAttribute('aria-pressed'), 'true')
  assert.equal(await tabs.count(), 0)
  assert.equal(await pane.locator('.browser-viewport').count(), 0)
  assert.equal(await viewCount(), baseline)

  // Closing the last page from its tab hands focus to New tab instead of dropping it.
  await newTab.click()
  await tabs.nth(0).waitFor()
  await pane.getByRole('button', { name: /^(Close|关闭) / }).click()
  await pane.locator('.browser-empty').waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('.browser-tab-new'))
  assert.equal(await browser.getAttribute('aria-pressed'), 'true')
  assert.equal(await viewCount(), baseline)

  await newTab.click()
  await tabs.nth(0).waitFor()
  await projects.click()
  await projects.focus()
  assert.deepEqual(await closeFirst(), { activeId: null, tabs: [] })
  assert.equal(await projects.getAttribute('aria-pressed'), 'true')
  assert.equal(await projects.evaluate((element) => document.activeElement === element), true)
  assert.equal(await pane.count(), 0)
  assert.equal(await viewCount(), baseline)

  return 'PASS: remaining page, Browser empty state, New tab focus, and focus on another sidebar panel'
}
