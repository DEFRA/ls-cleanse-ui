import {
  createAll,
  Button,
  Checkboxes,
  ErrorSummary,
  PasswordInput,
  Radios,
  SkipLink,
  Tabs
} from 'govuk-frontend'

import { initAssignableUsers } from './assignable-users.js'
import { initGroupedTables } from './grouped-table.js'
import { initSpolOnlyFilter } from './spol-only-filter.js'

createAll(Button)
createAll(Checkboxes)
createAll(ErrorSummary)
createAll(PasswordInput)
createAll(Radios)
createAll(SkipLink)
// The dashboard starts its own tabs, after it has put the chosen tab in the fragment.
if (!document.querySelector('[data-module="app-dashboard"]')) {
  createAll(Tabs)
}

initGroupedTables()
initAssignableUsers()
initSpolOnlyFilter()
