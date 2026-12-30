import { vi } from 'vitest'
import { load } from 'cheerio'
import { createServer } from '#/server/server.js'
import { signedIn } from '#/test-helpers/sign-in.js'

const json = (body) => new Response(JSON.stringify(body), { status: 200 })

const issue = (id) => ({
  id,
  ruleId: '2',
  status: 'active',
  workflowStatus: 'todo',
  spolExclusive: true,
  updatedAtUtc: '2026-01-02T00:00:00Z',
  context: { cph: '01/234/5678', ruleNumber: '2', errorCode: '02' }
})

const page = (items) => ({ items, totalCount: 21, pageNumber: 1, pageSize: 20 })

describe('Issue SPOL only filter', () => {
  let server
  let fetch

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const { pathname } = new URL(url)
      if (pathname === '/v1/users') {
        return json({ items: [], totalCount: 0 })
      }
      if (pathname === '/v1/issues') {
        return json(page([issue('from-spol')]))
      }
      if (pathname === '/v1/issues/by-cph') {
        return json(
          page([
            { cph: '01/234/5678', issueCount: 1, issues: [issue('from-spol')] }
          ])
        )
      }
      return json([])
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const searchQuery = (path) =>
    new URL(fetch.mock.calls.find(([url]) => new URL(url).pathname === path)[0])
      .searchParams

  const filterOf = ($) => $('form.app-filters [data-module="app-spol-only"]')

  test('Should hide the SPOL only filter until it is asked for, and send nothing for it', async () => {
    const response = await server.inject({ url: '/issues', auth: signedIn })

    expect(response.statusCode).toBe(200)
    const $ = load(response.result)
    const filter = filterOf($)
    expect(filter.attr('hidden')).toBeDefined()
    expect(filter.find('input[name="spolOnly"]').val()).toBe('true')
    expect(filter.find('input[name="spolOnly"]').is(':checked')).toBe(false)
    expect(filter.find('label').text().trim()).toBe('SPOL only')
    expect(searchQuery('/v1/issues').has('spolExclusive')).toBe(false)
    expect($('main').text()).not.toContain(
      'Showing only issues raised from SPOL'
    )
  })

  test('Should show the filter ticked while it is in use, ask for issues from SPOL, and keep it in pagination and the Grouped tab', async () => {
    const response = await server.inject({
      url: '/issues?filtered=true&spolOnly=true',
      auth: signedIn
    })

    expect(searchQuery('/v1/issues').get('spolExclusive')).toBe('true')
    const $ = load(response.result)
    const filter = filterOf($)
    expect(filter.attr('hidden')).toBeUndefined()
    expect(filter.find('input[name="spolOnly"]').is(':checked')).toBe(true)
    expect($('main').text()).toContain('Showing only issues raised from SPOL.')
    expect($('.govuk-pagination__next a').attr('href')).toContain(
      'spolOnly=true'
    )
    expect(
      $('.app-sub-navigation a')
        .filter((_, a) => $(a).text() === 'Grouped')
        .attr('href')
    ).toBe('/issues/grouped?filtered=true&spolOnly=true')
  })

  test('Should ask the grouped view for issues from SPOL only', async () => {
    const response = await server.inject({
      url: '/issues/grouped?filtered=true&spolOnly=true',
      auth: signedIn
    })

    expect(response.statusCode).toBe(200)
    expect(searchQuery('/v1/issues/by-cph').get('spolExclusive')).toBe('true')
    expect(filterOf(load(response.result)).attr('hidden')).toBeUndefined()
  })

  test('Should ignore any other value', async () => {
    const response = await server.inject({
      url: '/issues?filtered=true&spolOnly=yes',
      auth: signedIn
    })

    expect(searchQuery('/v1/issues').has('spolExclusive')).toBe(false)
    expect(filterOf(load(response.result)).attr('hidden')).toBeDefined()
  })
})
