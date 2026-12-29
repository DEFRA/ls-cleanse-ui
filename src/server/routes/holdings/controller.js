import { addDays } from 'date-fns'

import { config } from '#/config/config.js'
import {
  presentIssue,
  presentEvidence,
  holdingPath
} from '../issues/presenter.js'
import { issuesBackLink } from '../issues/list-controller.js'
import { CleanseApiError } from '#/server/common/helpers/cleanse/client.js'
import { listActionCategories } from '#/server/common/helpers/cleanse/action-categories.js'
import {
  knownUsers,
  userOptions
} from '#/server/common/helpers/cleanse/known-users.js'
import {
  canMoveTo,
  describeHoldingStatus,
  describeWorkflowStatus,
  holdingUpdates,
  suppressionPeriods
} from '#/server/common/constants/workflow.js'

const noteLimit = 2000

const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const contactNames = {
  PhoneCall: 'Phone call',
  LetterSent: 'Letter or email sent'
}

/** What the assisted digital form offers, and the flag each choice records. Null is not recorded. */
const assistedDigitalChoices = [
  { value: 'yes', text: 'Yes', flag: true },
  { value: 'no', text: 'No', flag: false }
]

const toArray = (value) => {
  if (value === undefined || value === null || value === '') {
    return []
  }
  return Array.isArray(value) ? value : [value]
}

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '')

/** The holding a request is about: a CPH within the configured rule group. */
const holdingOf = (request) => ({
  groupId: config.get('cleanse.groupId'),
  cph: request.params.cph
})

/**
 * Each issue checkbox carries the version the page showed as well as the id, so a change made
 * since then is refused rather than overwritten. The version comes first: an id may hold a colon.
 */
function readSelection(value) {
  const at = String(value).indexOf(':')
  const version = Number(String(value).slice(0, at))
  const id = String(value).slice(at + 1)
  return at > 0 && Number.isSafeInteger(version) && id ? { id, version } : null
}

const ruleLabel = (issue) =>
  issue ? `Rule ${issue.ruleNumber ?? issue.ruleId}` : 'An issue'

/** A history entry as the table shows it. Dates are left to the template to format. */
function presentEvent(event, issuesById) {
  const issue = issuesById.get(event.issueId)
  return {
    ...event,
    rule: ruleLabel(issue),
    status: event.workflowStatus
      ? describeWorkflowStatus(event.workflowStatus).name
      : null,
    contact: contactNames[event.actions?.[0]] ?? event.actions?.[0]
  }
}

/** A note, with what it was written with, or which issue an older per-issue comment was on. */
function presentNote(note, issuesById) {
  const issue = note.issueId ? issuesById.get(note.issueId) : null
  return {
    ...note,
    about:
      note.context ?? (note.issueId ? `Comment on ${ruleLabel(issue)}` : null)
  }
}

const reasonItems = (entries, selected, prompt) => [
  { value: '', text: prompt, selected: !selected },
  ...entries.map((entry) => ({
    value: entry.id,
    text: entry.name,
    selected: entry.id === selected
  }))
]

async function load(request) {
  const { groupId, cph } = holdingOf(request)
  const [
    holding,
    users,
    actionTypes,
    actionCategories,
    resolvedReasons,
    cantResolveReasons
  ] = await Promise.all([
    request.cleanse.getHolding(groupId, cph),
    knownUsers(request.cleanse),
    request.cleanse.listCodedValues('action-types', { activeOnly: true }),
    listActionCategories(request.cleanse, { activeOnly: true }),
    request.cleanse.listCodedValues('resolved-reasons', { activeOnly: true }),
    request.cleanse.listCodedValues('cant-resolve-reasons', {
      activeOnly: true
    })
  ])
  return {
    holding,
    users,
    actionTypes,
    actionCategories,
    resolvedReasons,
    cantResolveReasons
  }
}

/**
 * The action types under their categories, in the categories' order, with those in none at the
 * end. A group opens when one of its boxes is ticked, so a refused form shows what was chosen,
 * and the first group opens on refusal because the error summary links to its first box.
 * Empty while no action type has a category: then the form lists them plainly, as it always has.
 */
function actionGroups(types, categories, chosen, refused) {
  if (!types.some((type) => type.categoryId)) {
    return []
  }
  const known = new Set(categories.map((category) => category.id))
  const groupOf = (type) =>
    known.has(type.categoryId) ? type.categoryId : null
  return [...categories, { id: null, name: 'Other actions' }]
    .map((category) => ({
      name: category.name,
      items: types
        .filter((type) => groupOf(type) === category.id)
        .map((type) => ({
          value: type.id,
          text: type.name,
          checked: chosen.includes(type.id)
        }))
    }))
    .filter((group) => group.items.length > 0)
    .map((group, index) => ({
      ...group,
      open: group.items.some((item) => item.checked) || (refused && index === 0)
    }))
}

/**
 * The holding page, with any errors from a form and what was entered in it. Without a form's
 * values, the open issues are selected, which makes resolving everything one step.
 */
async function render(
  request,
  h,
  { errors = [], values = {}, statusCode = 200 } = {}
) {
  const data = await load(request)
  const { holding } = data
  const issuesById = new Map(
    holding.issues.map((raw) => [raw.id, presentIssue(raw)])
  )
  const issues = [...issuesById.values()].map((issue, index) => ({
    ...issue,
    evidence: presentEvidence(issue),
    checked:
      values.form === 'issues'
        ? (values.issues ?? []).includes(issue.id)
        : issue.isOpen,
    index: index + 1
  }))
  const openCount = issues.filter((issue) => issue.isOpen).length
  const flash = request.yar.flash('notification')
  const name = issues.find((issue) => issue.holdingName)?.holdingName

  return h
    .view('holdings/holding', {
      pageTitle: name ?? `CPH ${holding.cph}`,
      error: errors.length > 0,
      errors: errors.map(({ text, href }) => ({ text, href })),
      fieldError: Object.fromEntries(
        errors.filter((e) => e.field).map((e) => [e.field, e.text])
      ),
      notification: flash.length ? flash[0] : null,
      backLink: issuesBackLink(request.yar.get('lastIssuesQuery')),
      holdingHref: holdingPath(holding.cph),
      holding: {
        ...holding,
        name,
        status: describeHoldingStatus(holding.status),
        assistedDigitalName:
          assistedDigitalChoices.find(
            (choice) => choice.flag === holding.assistedDigital
          )?.text ?? 'Not recorded',
        openCount,
        closedCount: issues.length - openCount
      },
      issues,
      values,
      updateItems: holdingUpdates
        // Can't resolve needs a reason, so it is only offered while there is one to choose.
        .filter(
          (update) =>
            update.id !== 'nonactionable' || data.cantResolveReasons.length
        )
        .map((update) => ({
          value: update.id,
          text: update.name,
          checked:
            values.form === 'issues' && values.workflowStatus === update.id
        })),
      resolvedReasonItems: data.resolvedReasons.length
        ? reasonItems(
            data.resolvedReasons,
            values.resolvedReason,
            'No reason given'
          )
        : null,
      cantResolveReasonItems: reasonItems(
        data.cantResolveReasons,
        values.cantResolveReason,
        'Select a reason'
      ),
      periodItems: [
        { value: '', text: 'Select a period', selected: !values.period },
        ...suppressionPeriods.map((period) => ({
          value: period.id,
          text: period.name,
          selected: values.period === period.id
        }))
      ],
      assigneeItems: [
        {
          value: '',
          text: 'Unassigned',
          selected: !holding.assignedUserId
        },
        ...userOptions(data.users, holding.assignedUserId)
      ],
      assistedDigitalItems: assistedDigitalChoices.map(
        ({ value, text, flag }) => ({
          value,
          text,
          checked:
            values.form === 'assisted-digital'
              ? values.assistedDigital === value
              : holding.assistedDigital === flag
        })
      ),
      actionTypeItems: data.actionTypes.map((type) => ({
        value: type.id,
        text: type.name,
        checked:
          values.form === 'actions' &&
          (values.actionTypes ?? []).includes(type.id)
      })),
      actionTypeGroups: actionGroups(
        data.actionTypes,
        data.actionCategories,
        values.form === 'actions' ? (values.actionTypes ?? []) : [],
        values.form === 'actions' && errors.length > 0
      ),
      notes: holding.notes.map((note) => presentNote(note, issuesById)),
      history: holding.history.map((event) => presentEvent(event, issuesById))
    })
    .code(statusCode)
}

function flashAndReturn(request, h, message, fragment = '') {
  request.yar.flash('notification', message)
  return h.redirect(holdingPath(request.params.cph) + fragment)
}

/** The one API failure a caseworker can act on: someone else got there first. */
const isConflict = (error) =>
  error instanceof CleanseApiError && error.isConflict

const isRefused = (error) =>
  error instanceof CleanseApiError && error.status === 400

/** Checks what the API would refuse, so each issue that cannot move is named, not just the first. */
function validateUpdate(payload, current) {
  const values = {
    form: 'issues',
    issues: [],
    workflowStatus: trimmed(payload.workflowStatus),
    resolvedReason: trimmed(payload.resolvedReason),
    cantResolveReason: trimmed(payload.cantResolveReason),
    period: trimmed(payload.period)
  }
  const selection = toArray(payload.issues).map(readSelection)
  values.issues = selection.filter(Boolean).map((issue) => issue.id)

  const errors = []
  const update = holdingUpdates.find((u) => u.id === values.workflowStatus)
  const period = suppressionPeriods.find((p) => p.id === values.period)
  const reasonId =
    update?.id === 'resolved'
      ? values.resolvedReason
      : update?.id === 'nonactionable'
        ? values.cantResolveReason
        : ''

  if (selection.length === 0 || selection.some((issue) => !issue)) {
    errors.push({ text: 'Select the issues to update', href: '#issues' })
  }

  if (!update) {
    errors.push({
      text: 'Select a new status for the issues',
      href: '#workflowStatus',
      field: 'workflowStatus'
    })
  } else if (update.id === 'nonactionable' && !reasonId) {
    errors.push({
      text: "Select why the issues can't be resolved",
      href: '#cantResolveReason',
      field: 'cantResolveReason'
    })
  } else if (update.id === 'suppressed' && !period) {
    errors.push({
      text: 'Select how long to suppress the issues for',
      href: '#period',
      field: 'period'
    })
  }

  if (reasonId && !guid.test(reasonId)) {
    errors.push({
      text: 'Select a reason from the list',
      href: '#workflowStatus'
    })
  }

  // The same status again is allowed: it changes an outcome's reason, or a suppression's date.
  if (update && errors.length === 0) {
    for (const { id } of selection) {
      const issue = current.get(id)
      if (
        issue &&
        issue.workflowStatus !== update.id &&
        !canMoveTo(issue.workflowStatus, update.id)
      ) {
        errors.push({
          text: `${ruleLabel(issue)} is ${describeWorkflowStatus(issue.workflowStatus).name}, so it can't be moved to ${update.name}`,
          href: `#issue-${id}`
        })
      }
    }
  }

  return { values, errors, selection, update, period, reasonId }
}

async function updateIssues(request, h) {
  const { groupId, cph } = holdingOf(request)
  const current = new Map(
    (await request.cleanse.getHolding(groupId, cph)).issues.map((raw) => [
      raw.id,
      presentIssue(raw)
    ])
  )
  const { values, errors, selection, update, period, reasonId } =
    validateUpdate(request.payload ?? {}, current)

  if (errors.length) {
    return render(request, h, { errors, values, statusCode: 400 })
  }

  try {
    await request.cleanse.updateHoldingIssues({
      groupId,
      cph,
      workflowStatus: update.id,
      issues: selection.map(({ id, version }) => ({
        id,
        expectedVersion: version
      })),
      reasonId: reasonId || undefined,
      suppressUntilUtc: period
        ? addDays(new Date(), period.days).toISOString()
        : undefined
    })
  } catch (error) {
    if (isConflict(error)) {
      return render(request, h, {
        errors: [
          {
            text: 'Someone has changed these issues since you opened this page, so nothing was changed. Check them and try again.',
            href: '#issues'
          }
        ],
        statusCode: 409
      })
    }
    if (isRefused(error)) {
      const issue = current.get(error.subject)
      return render(request, h, {
        errors: [
          {
            text: `Nothing was changed. ${issue ? `${ruleLabel(issue)}: ` : ''}${error.detail ?? 'The issues could not be updated.'}`,
            href: issue ? `#issue-${issue.id}` : '#issues'
          }
        ],
        values,
        statusCode: 400
      })
    }
    throw error
  }

  const what = plural(selection.length, 'issue')
  const done =
    update.id === 'suppressed'
      ? `${update.done} for ${period.name}`
      : update.done
  return flashAndReturn(request, h, `${what} ${done}`)
}

async function assign(request, h) {
  const { groupId, cph } = holdingOf(request)
  const userId = trimmed(request.payload?.userId)
  const version = Number(request.payload?.expectedVersion)

  if ((userId && !guid.test(userId)) || !Number.isSafeInteger(version)) {
    return render(request, h, {
      errors: [{ text: 'Select a user or Unassigned', href: '#userId' }],
      statusCode: 400
    })
  }

  let holding
  try {
    holding = await request.cleanse.assignHolding({
      groupId,
      cph,
      userId: userId || null,
      expectedVersion: version
    })
  } catch (error) {
    if (isConflict(error)) {
      return render(request, h, {
        errors: [
          {
            text: 'Someone has changed who this holding is assigned to since you opened this page. Check the assignee and try again.',
            href: '#userId'
          }
        ],
        statusCode: 409
      })
    }
    if (isRefused(error)) {
      return render(request, h, {
        errors: [
          {
            text: 'That user is not available for assignment. Select another user.',
            href: '#userId'
          }
        ],
        statusCode: 400
      })
    }
    throw error
  }

  return flashAndReturn(
    request,
    h,
    holding.assignedTo
      ? `Holding assigned to ${holding.assignedTo}`
      : 'Holding unassigned'
  )
}

async function setAssistedDigital(request, h) {
  const { groupId, cph } = holdingOf(request)
  const choice = trimmed(request.payload?.assistedDigital)
  const flag = assistedDigitalChoices.find((c) => c.value === choice)?.flag
  const version = Number(request.payload?.expectedVersion)
  const values = { form: 'assisted-digital', assistedDigital: choice }

  if (flag === undefined || !Number.isSafeInteger(version)) {
    return render(request, h, {
      errors: [
        {
          text: 'Select yes if the holding is assisted digital',
          href: '#assistedDigital',
          field: 'assistedDigital'
        }
      ],
      values,
      statusCode: 400
    })
  }

  try {
    await request.cleanse.setHoldingAssistedDigital({
      groupId,
      cph,
      assistedDigital: flag,
      expectedVersion: version
    })
  } catch (error) {
    if (isConflict(error)) {
      return render(request, h, {
        errors: [
          {
            text: 'Someone has changed this holding since you opened this page. Check whether it is assisted digital and try again.',
            href: '#assistedDigital'
          }
        ],
        statusCode: 409
      })
    }
    if (isRefused(error)) {
      return render(request, h, {
        errors: [
          {
            text: error.detail ?? 'Assisted digital could not be saved.',
            href: '#assistedDigital'
          }
        ],
        values,
        statusCode: 400
      })
    }
    throw error
  }

  return flashAndReturn(
    request,
    h,
    flag
      ? 'Holding marked as assisted digital'
      : 'Holding marked as not assisted digital'
  )
}

async function recordActions(request, h) {
  const { groupId, cph } = holdingOf(request)
  const actionTypes = toArray(request.payload?.actionTypes).map(String)
  const values = { form: 'actions', actionTypes }

  if (actionTypes.length === 0 || actionTypes.some((id) => !guid.test(id))) {
    return render(request, h, {
      errors: [{ text: 'Select at least one action', href: '#actionTypes' }],
      values,
      statusCode: 400
    })
  }

  let recorded
  try {
    recorded = await request.cleanse.recordHoldingActions({
      groupId,
      cph,
      actionTypeIds: actionTypes
    })
  } catch (error) {
    if (isRefused(error)) {
      return render(request, h, {
        errors: [
          {
            text: error.detail ?? 'The actions could not be recorded.',
            href: '#actionTypes'
          }
        ],
        values,
        statusCode: 400
      })
    }
    throw error
  }

  return flashAndReturn(request, h, `Recorded: ${recorded.actions.join(', ')}`)
}

async function addNote(request, h) {
  const { groupId, cph } = holdingOf(request)
  const text = trimmed(request.payload?.text)
  const values = { form: 'note', text }

  const problem = !text
    ? 'Enter a note'
    : text.length > noteLimit
      ? 'A note can be up to 2,000 characters'
      : null
  if (problem) {
    return render(request, h, {
      errors: [{ text: problem, href: '#noteText', field: 'noteText' }],
      values,
      statusCode: 400
    })
  }

  await request.cleanse.addHoldingNote({ groupId, cph, text })
  return flashAndReturn(request, h, 'Note added', '#notes')
}

const forms = {
  issues: updateIssues,
  assignee: assign,
  'assisted-digital': setAssistedDigital,
  actions: recordActions,
  note: addNote
}

/**
 * The holding page carries five forms, told apart by a hidden field. Each POST redirects back on
 * success, so a refresh never repeats it, and redisplays the page with the error otherwise.
 */
export const holdingController = {
  get: (request, h) => render(request, h),

  post(request, h) {
    const handle = forms[request.payload?.form]
    if (!handle) {
      return render(request, h, {
        errors: [{ text: 'Something went wrong. Try again.', href: '#issues' }],
        statusCode: 400
      })
    }
    return handle(request, h)
  }
}
