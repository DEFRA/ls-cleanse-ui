import { config } from '#/config/config.js'
import {
  describeImportStatus,
  describeRejectionReason,
  describeWorkflowStatus
} from '#/server/common/constants/workflow.js'

const decorate = (job) => ({
  ...job,
  statusDetail: describeImportStatus(job.status),
  // A dataset's report names items by SharePoint item ID; an earlier upload's, rows in its file.
  fromDataset: job.source === 'dataset'
})

const number = new Intl.NumberFormat('en-GB')

/** A count as the report shows it, with its thousands separated. */
const count = (value) => number.format(value ?? 0)

const row = (key, value) => ({ key: { text: key }, value: { text: value } })

const statusName = (id) => (id ? describeWorkflowStatus(id).name : 'Not mapped')

const statusColumns = [
  'items',
  'applied',
  'statusChanged',
  'locked',
  'created',
  'ignored',
  'notApplied'
]

const sumOf = (list, field) =>
  list.reduce((sum, entry) => sum + (entry[field] ?? 0), 0)

/** What became of the items with each SPOL status, and of them all together. */
function presentStatuses(statuses) {
  const counts = (entry) =>
    Object.fromEntries(
      statusColumns.map((column) => [column, count(entry[column])])
    )

  return {
    rows: statuses.map((status) => ({
      spolStatus: status.spolStatus || 'Blank',
      cleanseStatus: statusName(status.cleanseStatus),
      ...counts(status)
    })),
    total: counts(
      Object.fromEntries(
        statusColumns.map((column) => [column, sumOf(statuses, column)])
      )
    )
  }
}

/** The issues raised from SPOL that the group had when the import finished, with a link to those it has now. */
function spolIssuesRow(total) {
  const key = { text: 'Issues from SPOL in the group when it finished' }
  if (total === null || total === undefined) {
    return { key, value: { text: 'Not known until it finishes' } }
  }

  return {
    key,
    value: {
      html: `${count(total)} <a class="govuk-link govuk-link--no-visited-state" href="/issues?filtered=true&amp;spolOnly=true">View the issues from SPOL</a>`
    }
  }
}

/**
 * What a dataset's processing did, laid out for its report. The detail comes from the job's
 * statistics, which a processing run from before they were kept does not have, so it shows only
 * the counts.
 */
export function presentReport(job) {
  const statistics = job.statistics ?? null
  const actionsRecorded = job.actionsRecorded ?? 0

  return {
    items: [
      row('Items in the dataset', count(job.totalRows)),
      row('Items processed', count(job.processedRows)),
      row('Duplicate keys collapsed', count(job.duplicatesCollapsed)),
      row('Items without a usable key', count(job.invalid))
    ],
    statuses: statistics ? presentStatuses(statistics.statuses) : null,
    statusChanges: statistics
      ? statistics.statusChanges.map((change) => ({
          from: statusName(change.from),
          to: statusName(change.to),
          issues: count(change.issues)
        }))
      : null,
    issues: [
      row('Applied to an issue', count(job.matched)),
      ...(statistics
        ? [
            row(
              'Status changed',
              count(sumOf(statistics.statusChanges, 'issues'))
            ),
            row(
              'Only notes, priority or date received changed',
              count(statistics.issuesOtherwiseChanged)
            ),
            row('Already up to date', count(statistics.issuesUnchanged)),
            row(
              'Matched an issue raised from SPOL by an earlier import',
              count(statistics.spolIssuesMatched)
            )
          ]
        : []),
      row(
        'Open in SPOL but no longer found by the rules',
        count(job.noLongerFound)
      ),
      row(
        'Not updated because they were changed in Cleanse',
        count(job.locked)
      ),
      row('Issues created from SPOL', count(job.issuesCreated)),
      ...(statistics ? [spolIssuesRow(statistics.spolIssuesAtEnd)] : []),
      row(
        'Closed in SPOL with no matching issue (ignored)',
        count(job.closedUnmatched)
      ),
      row('No matching issue and not created', count(job.unmatched))
    ],
    holdings: statistics
      ? [
          row('Holdings in the import', count(statistics.holdings)),
          row(
            'Changed in Cleanse, so left as they were',
            count(statistics.holdingsLocked)
          ),
          row('Assignee changed', count(statistics.assigneesChanged)),
          row(
            'SPOL says the keeper is assisted digital',
            count(statistics.assistedDigital)
          ),
          row(
            'SPOL says the keeper is not assisted digital',
            count(statistics.notAssistedDigital)
          ),
          row(
            'Assisted digital changed',
            count(statistics.assistedDigitalChanged)
          )
        ]
      : null,
    actions: [
      ...(statistics
        ? [
            row(
              'Action types added to the list',
              statistics.actionTypesAdded.join(', ') || 'None'
            )
          ]
        : []),
      row('Actions from SPOL contact dates', count(actionsRecorded)),
      ...(statistics
        ? [
            ...statistics.actions.map((action) =>
              row(`${action.name} actions`, count(action.count))
            ),
            row('Recorded for the first time', count(statistics.actionsAdded)),
            row(
              'Already recorded by an earlier import',
              count(Math.max(0, actionsRecorded - statistics.actionsAdded))
            ),
            row(
              'Removed, as their date is no longer in SPOL',
              count(statistics.actionsRemoved)
            )
          ]
        : [])
    ],
    users: [
      ...(statistics
        ? [row('People named in Assigned to', count(statistics.peopleNamed))]
        : []),
      row('Users added', count(job.usersCreated))
    ],
    reports: statistics
      ? statistics.reports.map((report) => ({
          reason: describeRejectionReason(report.name),
          entries: count(report.count)
        }))
      : null
  }
}

export const importsController = {
  async handler(request, h) {
    const groupId = config.get('cleanse.groupId')
    const imports = await request.cleanse.searchImports({
      groupId,
      pageSize: 20
    })

    return h.view('admin/imports', {
      pageTitle: 'SPOL imports',
      groupId,
      imports: imports.items.map(decorate)
    })
  }
}

export const importDetailController = {
  async handler(request, h) {
    const job = await request.cleanse.getImport(request.params.id)
    const rejections = await request.cleanse.getImportRejections(
      request.params.id,
      {
        pageSize: 50
      }
    )
    const decorated = decorate(job)

    return h.view('admin/import-detail', {
      pageTitle: job.fileName,
      job: decorated,
      report: decorated.fromDataset ? presentReport(job) : null,
      rejections: rejections.items.map((rejection) => ({
        ...rejection,
        reasonText: describeRejectionReason(rejection.reason)
      })),
      rejectionTotal: rejections.totalCount,
      notification: request.yar.flash('notification')[0] ?? null
    })
  }
}
