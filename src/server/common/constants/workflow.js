/**
 * The vocabulary the backend owns, restated for display.
 *
 * `workflowStatus` is the official name. Some of the team say "substatus"; the wire never does.
 */

/** Machine-owned. Only a rule run moves an issue between these. */
export const issueStatuses = [
  { id: 'active', name: 'Active', colour: 'teal' },
  { id: 'inactive', name: 'Inactive', colour: 'grey' }
]

/**
 * Human-owned, and orthogonal to the above. A re-detection never changes it. `nonactionable` is
 * shown as "Can't resolve": it took in the former Ignored and Not actionable. In progress was
 * retired, so it is only named, for the history and any issue the backend has yet to move on.
 */
export const workflowStatuses = [
  { id: 'todo', name: 'To do', colour: 'blue' },
  { id: 'suppressed', name: 'Suppressed', colour: 'yellow' },
  { id: 'resolved', name: 'Resolved', colour: 'green' },
  { id: 'nonactionable', name: "Can't resolve", colour: 'orange' }
]

const inProgress = { id: 'in-progress', name: 'In progress', colour: 'purple' }

/** The queue a caseworker is actually meant to be working through. */
export const openWorkflowStatuses = ['todo']

/** The two outcomes. Each takes a reason from its own admin list. */
export const outcomeStatuses = ['resolved', 'nonactionable']

const allowedTransitions = {
  todo: ['resolved', 'suppressed', 'nonactionable'],
  'in-progress': ['todo', 'resolved', 'suppressed', 'nonactionable'],
  suppressed: ['todo', 'resolved', 'nonactionable'],
  resolved: ['todo', 'nonactionable'],
  nonactionable: ['todo']
}

/**
 * Whether a move is worth offering. Mirrors WorkflowTransitions in the backend, minus the
 * identity case: the domain accepts a no-op, but a button that changes nothing is just noise.
 */
export function canMoveTo(from, to) {
  return from !== to && (allowedTransitions[from] ?? []).includes(to)
}

/**
 * What a holding's issues can be given in one step, in the order the form offers them. A reason
 * list belongs to each outcome; suppression takes a period instead.
 */
export const holdingUpdates = [
  {
    id: 'resolved',
    name: 'Resolved',
    done: 'marked as resolved',
    reasons: 'resolved-reasons'
  },
  {
    id: 'nonactionable',
    name: "Can't resolve",
    done: "marked as Can't resolve",
    reasons: 'cant-resolve-reasons'
  },
  { id: 'suppressed', name: 'Suppressed', done: 'suppressed' },
  { id: 'todo', name: 'To do', done: 'moved back to To do' }
]

/** A holding's status is worked out from its active issues; the backend sends it ready-made. */
export const holdingStatuses = [
  { id: 'todo', name: 'To do', colour: 'blue' },
  { id: 'suppressed', name: 'Suppressed', colour: 'yellow' },
  { id: 'closed', name: 'Closed', colour: 'grey' }
]

/**
 * Suppression is always temporary. To make an issue go away for good a caseworker resolves it,
 * or marks it Can't resolve.
 */
export const suppressionPeriods = [
  { id: '7', name: '7 days', days: 7 },
  { id: '14', name: '14 days', days: 14 },
  { id: '30', name: '30 days', days: 30 }
]

export const runStates = [
  { id: 'running', name: 'Running', colour: 'blue' },
  { id: 'completed', name: 'Completed', colour: 'green' },
  { id: 'abandoned', name: 'Abandoned', colour: 'grey' },
  { id: 'failed', name: 'Failed', colour: 'red' },
  { id: 'cancelled', name: 'Cancelled', colour: 'grey' }
]

export const importStatuses = [
  { id: 'pending', name: 'Pending', colour: 'blue' },
  { id: 'processing', name: 'Processing', colour: 'purple' },
  { id: 'completed', name: 'Completed', colour: 'green' },
  { id: 'failed', name: 'Failed', colour: 'red' },
  { id: 'abandoned', name: 'Abandoned', colour: 'grey' }
]

export const datasetStatuses = [
  { id: 'empty', name: 'Empty', colour: 'grey' },
  { id: 'loading', name: 'Loading', colour: 'yellow' },
  { id: 'ready', name: 'Ready', colour: 'green' }
]

/**
 * Why a SPOL import set an item aside, or warned about it, as its report says. A reason not listed
 * here is shown as the backend gave it.
 */
const rejectionReasons = new Map([
  ['issue_not_found', 'No matching issue'],
  ['invalid_row', 'Not usable'],
  ['suspect_date', 'Suspect date'],
  ['assignee_unmatched', 'Assignee not found'],
  ['assignee_ambiguous', 'Assignee name matches several people'],
  ['assignee_conflict', 'Items name different assignees'],
  ['assignee_several', 'Item names several people'],
  ['assignee_not_assignable', "Assignee can't be assigned holdings"],
  ['unknown_status', 'Status not recognised'],
  ['holding_locked', 'Changed in Cleanse, not updated'],
  ['assisted_digital_conflict', 'Items disagree on assisted digital']
])

const byId = (list) => new Map(list.map((item) => [item.id, item]))

const issueStatusesById = byId(issueStatuses)
const workflowStatusesById = byId(workflowStatuses)
const holdingStatusesById = byId(holdingStatuses)
const runStatesById = byId(runStates)
const importStatusesById = byId(importStatuses)
const datasetStatusesById = byId(datasetStatuses)

// The audit log still says "ignored" for changes made before it merged into Can't resolve.
workflowStatusesById.set('ignored', workflowStatusesById.get('nonactionable'))
workflowStatusesById.set(inProgress.id, inProgress)
holdingStatusesById.set(inProgress.id, inProgress)

const unknown = (id) => ({ id, name: id, colour: 'grey' })

export const describeIssueStatus = (id) =>
  issueStatusesById.get(id) ?? unknown(id)
export const describeWorkflowStatus = (id) =>
  workflowStatusesById.get(id) ?? unknown(id)
export const describeHoldingStatus = (id) =>
  holdingStatusesById.get(id) ?? unknown(id)
export const describeRunState = (id) => runStatesById.get(id) ?? unknown(id)
export const describeImportStatus = (id) =>
  importStatusesById.get(id) ?? unknown(id)
export const describeDatasetStatus = (id) =>
  datasetStatusesById.get(id) ?? unknown(id)
export const describeRejectionReason = (reason) =>
  rejectionReasons.get(reason) ?? reason
