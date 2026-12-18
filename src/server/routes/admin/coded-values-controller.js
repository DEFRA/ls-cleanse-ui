import { CleanseApiError } from '#/server/common/helpers/cleanse/client.js'
import { listActionCategories } from '#/server/common/helpers/cleanse/action-categories.js'

const nameLimit = 100

const categoriesList = 'action-categories'

/**
 * The admin-maintained lists, two pages of them. Entries are added and switched on or off, never
 * renamed or deleted, so what was recorded against one keeps its meaning.
 */
const pages = {
  actionTypes: {
    path: '/admin/action-types',
    title: 'Action types',
    intro:
      'What caseworkers can record doing about a holding, such as "Updated SAM". Categories group them on the holding page, such as Email for "Email added" and "Email removed". An action type can be in one category, and the same name can be in more than one. Switching off an action type, or its category, stops it being offered, but it stays on the actions already recorded.',
    sections: [
      {
        list: categoriesList,
        heading: 'Categories',
        noun: 'category',
        addLabel: 'Add a category'
      },
      {
        list: 'action-types',
        heading: 'Action types',
        noun: 'action type',
        addLabel: 'Add an action type',
        categorised: true
      }
    ]
  },
  outcomeReasons: {
    path: '/admin/outcome-reasons',
    title: 'Outcome reasons',
    intro:
      "Why an issue was resolved, or can't be. A reason is optional for Resolved and required for Can't resolve, so Can't resolve is only offered while one of its reasons is switched on. A reason switched off is no longer offered, but stays on the issues that have it.",
    sections: [
      {
        list: 'resolved-reasons',
        heading: 'Resolved reasons',
        noun: 'Resolved reason',
        addLabel: 'Add a Resolved reason'
      },
      {
        list: 'cant-resolve-reasons',
        heading: "Can't resolve reasons",
        noun: "Can't resolve reason",
        addLabel: "Add a Can't resolve reason"
      }
    ]
  }
}

/** The choices for an action type's category: none, those switched on, and its own if it is not. */
function categoryItems(categories, selected = '') {
  return [
    { value: '', text: 'No category', selected: !selected },
    ...categories
      .filter((category) => category.isActive || category.id === selected)
      .map((category) => ({
        value: category.id,
        text: category.name,
        selected: category.id === selected
      }))
  ]
}

/** Action types grouped by category, in the categories' order, those in none last, each with its choices for moving. */
function categorised(types, categories, error) {
  const order = new Map(
    categories.map((category, index) => [category.id, index])
  )
  const rank = (type) => order.get(type.categoryId) ?? categories.length
  return types
    .map((type) => ({
      ...type,
      categoryItems: categoryItems(categories, type.categoryId ?? ''),
      error: error?.entryId === type.id ? error.text : null
    }))
    .sort((a, b) => rank(a) - rank(b))
}

async function render(request, h, page, { error, statusCode = 200 } = {}) {
  const lists = await Promise.all(
    page.sections.map((section) =>
      section.list === categoriesList
        ? listActionCategories(request.cleanse)
        : request.cleanse.listCodedValues(section.list)
    )
  )
  const categories =
    lists[
      page.sections.findIndex((section) => section.list === categoriesList)
    ] ?? []
  const flash = request.yar.flash('notification')
  const addError = error && !error.entryId ? error : null
  const offered = categories.some((category) => category.isActive)

  return h
    .view('admin/coded-values', {
      pageTitle: page.title,
      error: Boolean(error),
      errors: error
        ? [{ text: error.text, href: error.href ?? `#name-${error.list}` }]
        : [],
      notification: flash.length ? flash[0] : null,
      path: page.path,
      intro: page.intro,
      sections: page.sections.map((section, index) => ({
        ...section,
        entries: section.categorised
          ? categorised(lists[index], categories, error)
          : lists[index],
        // Nothing to choose until a category has been added.
        categoryColumn: Boolean(section.categorised) && categories.length > 0,
        newCategoryItems:
          section.categorised && offered
            ? categoryItems(
                categories,
                addError?.list === section.list ? addError.categoryId : ''
              )
            : null,
        error: addError?.list === section.list ? addError.text : null,
        name: addError?.list === section.list ? addError.name : ''
      }))
    })
    .code(statusCode)
}

const sectionOf = (page, list) =>
  page.sections.find((section) => section.list === list)

function show(page) {
  return { handler: (request, h) => render(request, h, page) }
}

function add(page) {
  return {
    async handler(request, h) {
      const section = sectionOf(page, request.payload?.list)
      const name = String(request.payload?.name ?? '').trim()
      const categoryId = section?.categorised
        ? String(request.payload?.categoryId ?? '').trim()
        : ''
      const fail = (text, statusCode = 400) =>
        render(request, h, page, {
          error: {
            list: section?.list ?? page.sections[0].list,
            text,
            name,
            categoryId
          },
          statusCode
        })

      if (!section) {
        return fail('Choose which list to add to')
      }
      if (!name) {
        return fail(`Enter the name of the ${section.noun}`)
      }
      if (name.length > nameLimit) {
        return fail(`A name can be up to ${nameLimit} characters`)
      }

      try {
        await request.cleanse.addCodedValue(
          section.list,
          categoryId ? { name, categoryId } : { name }
        )
      } catch (error) {
        if (error instanceof CleanseApiError && error.isConflict) {
          return fail(
            `"${name}" is already in the ${categoryId ? 'category' : 'list'}`
          )
        }
        if (error instanceof CleanseApiError && error.status === 400) {
          return fail(error.detail ?? 'Check the name and try again')
        }
        throw error
      }

      request.yar.flash('notification', `"${name}" added`)
      return h.redirect(page.path)
    }
  }
}

/** Moves an action type to another category, or out of one, keeping what was recorded against it. */
function setCategory(page) {
  return {
    async handler(request, h) {
      const { id } = request.params
      const categoryId = String(request.payload?.categoryId ?? '').trim()

      let entry
      try {
        entry = await request.cleanse.setCodedValueCategory(
          'action-types',
          id,
          {
            categoryId: categoryId || null
          }
        )
      } catch (error) {
        if (
          error instanceof CleanseApiError &&
          (error.isConflict || error.status === 400)
        ) {
          return render(request, h, page, {
            error: {
              entryId: id,
              href: `#category-${id}`,
              text: error.isConflict
                ? 'That category already has an action type with this name'
                : (error.detail ?? 'Choose a category from the list')
            },
            statusCode: 400
          })
        }
        throw error
      }

      const category = categoryId
        ? (await request.cleanse.listCodedValues(categoriesList)).find(
            (value) => value.id === categoryId
          )
        : null
      request.yar.flash(
        'notification',
        category
          ? `"${entry.name}" moved to ${category.name}`
          : `"${entry.name}" now has no category`
      )
      return h.redirect(page.path)
    }
  }
}

function setActive(page) {
  return {
    async handler(request, h) {
      const section = sectionOf(page, request.payload?.list)
      if (!section) {
        return render(request, h, page, {
          error: {
            list: page.sections[0].list,
            text: 'Something went wrong. Try again.'
          },
          statusCode: 400
        })
      }

      const active = request.payload?.active === 'true'
      const entry = await request.cleanse.setCodedValueActive(
        section.list,
        request.params.id,
        { isActive: active }
      )

      request.yar.flash(
        'notification',
        `"${entry.name}" ${active ? 'switched on' : 'switched off'}`
      )
      return h.redirect(page.path)
    }
  }
}

export const actionTypesController = show(pages.actionTypes)
export const addActionTypeController = add(pages.actionTypes)
export const setActionTypeActiveController = setActive(pages.actionTypes)
export const setActionTypeCategoryController = setCategory(pages.actionTypes)

export const outcomeReasonsController = show(pages.outcomeReasons)
export const addOutcomeReasonController = add(pages.outcomeReasons)
export const setOutcomeReasonActiveController = setActive(pages.outcomeReasons)
