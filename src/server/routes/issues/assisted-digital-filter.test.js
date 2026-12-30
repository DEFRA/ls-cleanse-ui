import { vi } from 'vitest'
import { load } from 'cheerio'
import { createServer } from '#/server/server.js'
import { signedIn } from '#/test-helpers/sign-in.js'

const json = (body) => new Response(JSON.stringify(body), { status: 200 })

const issue = (id, extra = {}) => ({
  id,
  ruleId: '2',
  status: 'active',
  workflowStatus: 'todo',
  updatedAtUtc: '2026-01-02T00:00:00Z',
  context: {
    cph: '01/234/5678',
    ruleNumber: '2',
    errorCode: '02',
    errorDescription: `Finding ${id}`
  },
  ...extra
})

const page = (items) => ({ items, totalCount: 21, pageNumber: 1, pageSize: 20 })

describe('Issue assisted digital filter', () => {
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
        return json(
          page([
            issue('ad', { assistedDigital: true, spolExclusive: true }),
            issue('not-ad', { assistedDigital: false, spolExclusive: false }),
            issue('unrecorded', { assistedDigital: null })
          ])
        )
      }
      if (pathname === '/v1/issues/by-cph') {
        return json(
          page([
            {
              cph: '01/234/5678',
              issueCount: 1,
              assistedDigital: true,
              issues: [issue('from-spol', { spolExclusive: true })]
            },
            {
              cph: '01/234/9999',
              issueCount: 1,
              assistedDigital: null,
              issues: [issue('found-by-rules')]
            }
          ])
        )
      }
      if (pathname === '/v1/holdings') {
        return json({
          cph: '01/234/5678',
          status: 'todo',
          version: 1,
          issues: [],
          notes: [],
          history: []
        })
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

  const chosen = ($) => $('input[name="assistedDigital"]:checked').val()

  test('Should ask the list for assisted digital holdings only, and keep the choice in pagination and the Grouped tab', async () => {
    const response = await server.inject({
      url: '/issues?filtered=true&assistedDigital=only',
      auth: signedIn
    })

    expect(response.statusCode).toBe(200)
    expect(searchQuery('/v1/issues').get('assistedDigital')).toBe('only')
    const $ = load(response.result)
    expect(chosen($)).toBe('only')
    expect($('.govuk-pagination__next a').attr('href')).toContain(
      'assistedDigital=only'
    )
    expect(
      $('.app-sub-navigation a')
        .filter((_, a) => $(a).text() === 'Grouped')
        .attr('href')
    ).toBe('/issues/grouped?filtered=true&assistedDigital=only')
  })

  test('Should ask the grouped view to exclude assisted digital holdings, and keep it when sorting', async () => {
    const response = await server.inject({
      url: '/issues/grouped?filtered=true&assistedDigital=exclude',
      auth: signedIn
    })

    expect(response.statusCode).toBe(200)
    expect(searchQuery('/v1/issues/by-cph').get('assistedDigital')).toBe(
      'exclude'
    )
    const $ = load(response.result)
    expect(chosen($)).toBe('exclude')
    expect($('th[aria-sort] a').first().attr('href')).toContain(
      'assistedDigital=exclude'
    )
  })

  test.each(['', '&assistedDigital=all', '&assistedDigital=sometimes'])(
    'Should send no assisted digital filter, and select All, for "%s"',
    async (choice) => {
      const response = await server.inject({
        url: `/issues?filtered=true${choice}`,
        auth: signedIn
      })

      expect(response.statusCode).toBe(200)
      expect(searchQuery('/v1/issues').has('assistedDigital')).toBe(false)
      expect(chosen(load(response.result))).toBe('all')
    }
  )

  test('Should offer All, Only and Exclude as small radios in the filters', async () => {
    const response = await server.inject({ url: '/issues', auth: signedIn })

    const $ = load(response.result)
    const radios = $('form.app-filters .govuk-radios')
    expect(radios.hasClass('govuk-radios--small')).toBe(true)
    expect(radios.closest('fieldset').find('legend').text().trim()).toBe(
      'Assisted digital'
    )
    expect(
      radios
        .find('.govuk-radios__item')
        .map((_, item) => [
          [$(item).find('input').val(), $(item).find('label').text().trim()]
        ])
        .get()
    ).toEqual([
      ['all', 'All'],
      ['only', 'Only assisted digital'],
      ['exclude', 'Exclude assisted digital']
    ])
  })

  test('Should tag assisted digital holdings, and issues from SPOL, in the list', async () => {
    const response = await server.inject({ url: '/issues', auth: signedIn })

    const $ = load(response.result)
    const tags = $('main tbody tr')
      .map((_, row) => [
        $(row)
          .find('td')
          .slice(0, 2)
          .find('.govuk-tag')
          .map((_, tag) => $(tag).text().trim())
          .get()
      ])
      .get()
    expect(tags).toEqual([['Assisted digital', 'From SPOL'], [], []])
    expect(
      $('.govuk-tag:contains("Assisted digital")').attr('class')
    ).toContain('govuk-tag--grey')
  })

  test('Should tag an assisted digital CPH in the grouped view, and its issues from SPOL', async () => {
    const response = await server.inject({
      url: '/issues/grouped',
      auth: signedIn
    })

    const $ = load(response.result)
    const parents = $('.app-grouped-table__parent th')
    expect(parents.first().text()).toContain('Assisted digital')
    expect(parents.last().text()).not.toContain('Assisted digital')
    const children = $('.app-grouped-table__child')
    expect(children.first().text()).toContain('From SPOL')
    expect(children.last().text()).not.toContain('From SPOL')
  })

  test('Should remember the assisted digital filter for Back to issues', async () => {
    const list = await server.inject({
      url: '/issues?filtered=true&assistedDigital=only',
      auth: signedIn
    })
    const session = [list.headers['set-cookie']]
      .flat()
      .find((cookie) => cookie?.startsWith('session='))
      .split(';')[0]

    const holding = await server.inject({
      url: '/holdings/01/234/5678',
      headers: { cookie: session },
      auth: signedIn
    })

    expect(holding.statusCode).toBe(200)
    expect(load(holding.result)('a.govuk-back-link').attr('href')).toBe(
      '/issues?filtered=true&assistedDigital=only'
    )
  })
})
