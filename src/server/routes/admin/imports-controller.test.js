import { vi } from 'vitest'
import { load } from 'cheerio'
import { createServer } from '#/server/server.js'
import { signedInAsAdmin } from '#/test-helpers/sign-in.js'

const datasetId = '0196a3a4-0000-7000-8000-000000000001'

/** The import and its report, as the backend gives them. */
function stubImport(job, items = []) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes('/rejections')
            ? { items, totalCount: items.length }
            : String(url).includes('/v1/imports/')
              ? job
              : { items: [job], totalCount: 1 }
        )
      )
  )
}

describe('SPOL imports', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const get = (url) => server.inject({ url, auth: signedInAsAdmin })

  /** The summary list as label and value pairs, in order. */
  const summaryOf = ($) =>
    $('.govuk-summary-list__row')
      .map((_, row) => [
        [
          $(row).find('.govuk-summary-list__key').text().trim(),
          $(row).find('.govuk-summary-list__value').text().trim()
        ]
      ])
      .get()

  const datasetJob = (counts = {}) => ({
    id: 'import-id',
    fileName: 'SPOL 27 Nov 2026 14:05',
    status: 'completed',
    source: 'dataset',
    datasetId,
    matched: 30,
    unmatched: 3,
    ...counts
  })

  /** What a processing run that did nothing in detail keeps. */
  const emptyStatistics = {
    statuses: [],
    statusChanges: [],
    issuesOtherwiseChanged: 0,
    issuesUnchanged: 0,
    spolIssuesMatched: 0,
    spolIssuesAtEnd: 0,
    holdings: 0,
    holdingsLocked: 0,
    assigneesChanged: 0,
    assistedDigital: 0,
    notAssistedDigital: 0,
    assistedDigitalChanged: 0,
    peopleNamed: 0,
    actionTypesAdded: [],
    actions: [],
    actionsAdded: 0,
    actionsRemoved: 0,
    reports: []
  }

  test('shows warnings without claiming the entire row was rejected and escapes details', async () => {
    stubImport(
      {
        id: 'import-id',
        fileName: 'spol.csv',
        status: 'completed',
        matched: 1,
        source: 'file'
      },
      [{ rowNumber: 2, reason: 'AssigneeAmbiguous', detail: '<Same Name>' }]
    )

    const response = await get('/admin/imports/import-id')

    expect(response.statusCode).toBe(200)
    expect(response.result).toContain('Import warnings and rejected rows')
    expect(response.result).toContain('Warnings do not prevent')
    expect(response.result).toContain('&lt;Same Name&gt;')
    expect(response.result).not.toContain('1 row could not be applied')
    expect(load(response.result)('a.govuk-back-link').attr('href')).toBe(
      '/admin/imports'
    )
  })

  test("names a dataset's items by SharePoint item ID, counts the users added and links back to it", async () => {
    stubImport(
      {
        id: 'import-id',
        fileName: 'SPOL 27 Nov 2026 14:05',
        status: 'completed',
        source: 'dataset',
        datasetId,
        usersCreated: 3
      },
      [
        {
          rowNumber: 31887,
          reason: 'issue_not_found',
          detail: 'No issue exists.'
        }
      ]
    )

    const $ = load((await get('/admin/imports/import-id')).result)

    expect($('a.govuk-back-link').attr('href')).toBe(
      `/admin/datasets/${datasetId}`
    )
    expect($('h2').text()).toContain('Import warnings and rejected items')
    expect($('th').first().text()).toBe('Item ID')
    expect($('td').first().text()).toBe('31887')
    const summary = $('.govuk-summary-list').text()
    expect(summary).toContain('Users added')
    expect(summary).toContain('3')
    expect(
      $(`.govuk-summary-list a[href="/admin/datasets/${datasetId}"]`).text()
    ).toBe('SPOL 27 Nov 2026 14:05')
  })

  test("says when a dataset's import outlived its dataset", async () => {
    stubImport({
      id: 'import-id',
      fileName: 'Old export',
      status: 'completed',
      source: 'dataset',
      datasetId: null
    })

    const $ = load((await get('/admin/imports/import-id')).result)

    expect($('.govuk-summary-list').text()).toContain('Old export (deleted)')
    expect($('a.govuk-back-link').attr('href')).toBe('/admin/imports')
  })

  test('has nowhere to upload a file, and points to SPOL datasets instead', async () => {
    stubImport({
      id: 'import-id',
      fileName: 'spol.csv',
      status: 'completed',
      createdAtUtc: '2026-11-27T10:00:00Z'
    })

    const response = await get('/admin/imports')

    expect(response.statusCode).toBe(200)
    const $ = load(response.result)
    expect($('input[type="file"]')).toHaveLength(0)
    expect($('form[enctype="multipart/form-data"]')).toHaveLength(0)
    expect($('main a[href="/admin/datasets"]').length).toBeGreaterThan(0)
    expect($('a[href="/admin/imports/import-id"]').text()).toBe('spol.csv')
  })

  test('refuses a file posted to the old upload address', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/admin/imports',
      auth: signedInAsAdmin
    })

    expect(response.statusCode).toBe(404)
  })

  test("Should count what a dataset's processing created, ignored, left alone and recorded", async () => {
    stubImport(
      datasetJob({
        issuesCreated: 4,
        closedUnmatched: 5,
        locked: 6,
        noLongerFound: 7,
        actionsRecorded: 8,
        statistics: emptyStatistics
      })
    )

    const summary = summaryOf(
      load((await get('/admin/imports/import-id')).result)
    )

    expect(summary).toEqual(
      expect.arrayContaining([
        ['Applied to an issue', '30'],
        ['Open in SPOL but no longer found by the rules', '7'],
        ['Issues created from SPOL', '4'],
        ['Closed in SPOL with no matching issue (ignored)', '5'],
        ['No matching issue and not created', '3'],
        ['Not updated because they were changed in Cleanse', '6'],
        ['Actions from SPOL contact dates', '8']
      ])
    )
    expect(summary.map(([label]) => label)).not.toContain('No matching issue')
  })

  test('Should show only what a processing run from before issues were raised from SPOL counted, and say so', async () => {
    stubImport(datasetJob({ usersCreated: 6 }))

    const $ = load((await get('/admin/imports/import-id')).result)
    const summary = Object.fromEntries(summaryOf($))

    expect(summary).toMatchObject({
      'Items in the dataset': '0',
      'Applied to an issue': '30',
      'No matching issue': '3',
      'Users added': '6'
    })
    const countedOnlySince = [
      'No matching issue and not created',
      'Issues created from SPOL',
      'Closed in SPOL with no matching issue (ignored)',
      'Not updated because they were changed in Cleanse',
      'Open in SPOL but no longer found by the rules',
      'Actions from SPOL contact dates',
      'Status changed',
      'Holdings in the import'
    ]
    expect(
      Object.keys(summary).filter((label) => countedOnlySince.includes(label))
    ).toEqual([])
    expect($('.govuk-inset-text').text()).toContain(
      'This import ran before Cleanse raised issues from SPOL'
    )
    expect($('h2').text()).not.toContain('Actions')
    expect($('table[data-report="statuses"]')).toHaveLength(0)
  })

  test('Should leave the report of an earlier file upload as it was', async () => {
    stubImport({
      id: 'import-id',
      fileName: 'spol.csv',
      status: 'completed',
      source: 'file',
      matched: 1,
      unmatched: 2
    })

    const labels = summaryOf(
      load((await get('/admin/imports/import-id')).result)
    ).map(([label]) => label)

    expect(labels).toContain('No matching issue')
    expect(labels).not.toContain('Issues created from SPOL')
    expect(labels).not.toContain('No matching issue and not created')
  })

  test('Should name each reason an item was set aside, and show any other as the backend gave it', async () => {
    const reasons = {
      issue_not_found: 'No matching issue',
      invalid_row: 'Not usable',
      suspect_date: 'Suspect date',
      assignee_unmatched: 'Assignee not found',
      assignee_ambiguous: 'Assignee name matches several people',
      assignee_conflict: 'Items name different assignees',
      assignee_several: 'Item names several people',
      assignee_not_assignable: "Assignee can't be assigned holdings",
      unknown_status: 'Status not recognised',
      holding_locked: 'Changed in Cleanse, not updated',
      assisted_digital_conflict: 'Items disagree on assisted digital',
      AssigneeAmbiguous: 'AssigneeAmbiguous'
    }
    stubImport(
      datasetJob(),
      Object.keys(reasons).map((reason, index) => ({
        rowNumber: index + 1,
        reason,
        detail: 'Detail'
      }))
    )

    const $ = load((await get('/admin/imports/import-id')).result)

    expect(
      $('tbody tr')
        .map((_, row) => $(row).find('td').eq(1).text().trim())
        .get()
    ).toEqual(Object.values(reasons))
  })

  /** A table's body as the text of each row's cells. */
  const tableOf = ($, name) =>
    $(`table[data-report="${name}"] tbody tr`)
      .map((_, row) => [
        $(row)
          .find('th, td')
          .map((_, cell) => $(cell).text().trim())
          .get()
      ])
      .get()

  const statistics = {
    statuses: [
      {
        spolStatus: 'New',
        cleanseStatus: 'todo',
        items: 4984,
        applied: 3000,
        statusChanged: 12,
        locked: 2,
        created: 1980,
        ignored: 0,
        notApplied: 2
      },
      {
        spolStatus: 'Completed',
        cleanseStatus: 'resolved',
        items: 23764,
        applied: 5000,
        statusChanged: 4100,
        locked: 0,
        created: 0,
        ignored: 18764,
        notApplied: 0
      },
      {
        spolStatus: '',
        cleanseStatus: null,
        items: 3,
        applied: 3,
        statusChanged: 0,
        locked: 0,
        created: 0,
        ignored: 0,
        notApplied: 0
      }
    ],
    statusChanges: [
      { from: 'todo', to: 'resolved', issues: 4100 },
      { from: 'resolved', to: 'todo', issues: 12 }
    ],
    issuesOtherwiseChanged: 800,
    issuesUnchanged: 3091,
    spolIssuesMatched: 5,
    spolIssuesAtEnd: 1985,
    holdings: 9000,
    holdingsLocked: 3,
    assigneesChanged: 4200,
    assistedDigital: 600,
    notAssistedDigital: 8000,
    assistedDigitalChanged: 650,
    peopleNamed: 37,
    actionTypesAdded: ['Letter sent', 'Phone call'],
    actions: [
      { name: 'Phone call', count: 2900 },
      { name: 'Letter sent', count: 620 }
    ],
    actionsAdded: 3500,
    actionsRemoved: 4,
    reports: [
      { name: 'assignee_conflict', count: 1234 },
      { name: 'holding_locked', count: 2 }
    ]
  }

  test("Should give the full statistics of a dataset's processing", async () => {
    stubImport(
      datasetJob({
        totalRows: 31887,
        processedRows: 31887,
        matched: 8003,
        issuesCreated: 1980,
        closedUnmatched: 18764,
        locked: 2,
        actionsRecorded: 3520,
        usersCreated: 6,
        statistics
      })
    )

    const $ = load((await get('/admin/imports/import-id')).result)
    const summary = Object.fromEntries(summaryOf($))

    expect(tableOf($, 'statuses')).toEqual([
      ['New', 'To do', '4,984', '3,000', '12', '2', '1,980', '0', '2'],
      [
        'Completed',
        'Resolved',
        '23,764',
        '5,000',
        '4,100',
        '0',
        '0',
        '18,764',
        '0'
      ],
      ['Blank', 'Not mapped', '3', '3', '0', '0', '0', '0', '0'],
      ['Total', '', '28,751', '8,003', '4,112', '2', '1,980', '18,764', '2']
    ])
    expect(tableOf($, 'status-changes')).toEqual([
      ['To do', 'Resolved', '4,100'],
      ['Resolved', 'To do', '12']
    ])
    expect(summary).toMatchObject({
      'Items in the dataset': '31,887',
      'Applied to an issue': '8,003',
      'Status changed': '4,112',
      'Only notes, priority or date received changed': '800',
      'Already up to date': '3,091',
      'Matched an issue raised from SPOL by an earlier import': '5',
      'Issues created from SPOL': '1,980',
      'Closed in SPOL with no matching issue (ignored)': '18,764',
      'Holdings in the import': '9,000',
      'Changed in Cleanse, so left as they were': '3',
      'Assignee changed': '4,200',
      'SPOL says the keeper is assisted digital': '600',
      'SPOL says the keeper is not assisted digital': '8,000',
      'Assisted digital changed': '650',
      'Action types added to the list': 'Letter sent, Phone call',
      'Actions from SPOL contact dates': '3,520',
      'Phone call actions': '2,900',
      'Letter sent actions': '620',
      'Recorded for the first time': '3,500',
      'Already recorded by an earlier import': '20',
      'Removed, as their date is no longer in SPOL': '4',
      'People named in Assigned to': '37',
      'Users added': '6'
    })
    expect(summary['Issues from SPOL in the group when it finished']).toMatch(
      /^1,985\s+View the issues from SPOL$/
    )
    expect(
      $('.govuk-summary-list a:contains("View the issues from SPOL")').attr(
        'href'
      )
    ).toBe('/issues?filtered=true&spolOnly=true')
    expect(tableOf($, 'reasons')).toEqual([
      ['Items name different assignees', '1,234'],
      ['Changed in Cleanse, not updated', '2']
    ])
  })

  test('Should say while it runs that nothing has changed status and the issues from SPOL are still to count', async () => {
    stubImport(
      datasetJob({
        status: 'processing',
        statistics: {
          ...statistics,
          statusChanges: [],
          spolIssuesAtEnd: null,
          actionTypesAdded: [],
          reports: []
        }
      })
    )

    const $ = load((await get('/admin/imports/import-id')).result)
    const summary = Object.fromEntries(summaryOf($))

    expect($('main').text()).toContain("The import changed no issue's status.")
    expect($('table[data-report="status-changes"]')).toHaveLength(0)
    expect($('table[data-report="reasons"]')).toHaveLength(0)
    expect(summary['Issues from SPOL in the group when it finished']).toBe(
      'Not known until it finishes'
    )
    expect(summary['Action types added to the list']).toBe('None')
  })
})
