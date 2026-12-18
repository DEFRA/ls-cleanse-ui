// @vitest-environment happy-dom
import { vi } from 'vitest'

const tabs = `
  <div class="govuk-tabs" data-module="govuk-tabs">
    <ul class="govuk-tabs__list">
      <li class="govuk-tabs__list-item"><a class="govuk-tabs__tab" href="#history">History</a></li>
      <li class="govuk-tabs__list-item"><a class="govuk-tabs__tab" href="#notes">Notes</a></li>
    </ul>
    <div class="govuk-tabs__panel" id="history"></div>
    <div class="govuk-tabs__panel" id="notes"></div>
  </div>`

/** Runs the page script afresh, as each page load does, and returns the tab list. */
async function load(html) {
  document.body.className = 'govuk-frontend-supported'
  document.body.innerHTML = html
  vi.resetModules()
  await import('./application.js')
  return document.querySelector('.govuk-tabs__list')
}

describe('#application', () => {
  beforeAll(() => {
    // Set by the GOV.UK Frontend stylesheet; the tabs read it to know they have room to be tabs.
    document.documentElement.style.setProperty(
      '--govuk-breakpoint-tablet',
      '40.0625em'
    )
  })

  test('Should start the tabs on a page', async () => {
    expect((await load(tabs)).getAttribute('role')).toBe('tablist')
  })

  test('Should leave the dashboard to start its own tabs', async () => {
    const list = await load(`<div data-module="app-dashboard">${tabs}</div>`)

    expect(list.hasAttribute('role')).toBe(false)
  })
})
