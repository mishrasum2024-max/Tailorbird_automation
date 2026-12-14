/**
 * Unit Interior Locators
 * Scope: Jobs → Job Detail → Contracts tab → Units sub-tab
 * Job: "Automation Job, please don't delete it" (ID 3828)
 *
 * Grid columns (in order):
 *   [0] toggle (› expand button, only on Released rows)
 *   [1] checkbox
 *   [2] Unit  (number e.g. "101")
 *   [3] FP Type
 *   [4] Unit Type
 *   [5] Status
 *   [6] Start Date
 *   [7] End Date
 *   [8] Days In Renovation
 *
 * Toolbar buttons (always visible, enabled/disabled based on selection):
 *   Edit Scopes  – disabled always (scope editing is not allowed via this path)
 *   Update Status – enabled only when a row with a toggle (Released row) is selected
 *   Release Units – enabled as soon as any row is checked
 *
 * Update Status dropdown options:
 *   Not in Reno | Released | Not Started | In Progress | Completed | Cancelled
 *
 * Release Units dialog:
 *   Title:    "Release Units with Scopes"
 *   Subtitle: "Select which scopes apply to each unit before releasing them"
 *   Table headers: Units | Bid with material | Bid without material
 *   Action: "Release with Scopes"
 */

function unitInteriorLocators(page) {
    return {

        // ── Left navigation ───────────────────────────────────────────────────
        jobsNavLink: page.locator('nav')
            .locator('a, button, div')
            .filter({ hasText: /^Jobs \(Contracts & POs\)$/i })
            .first(),

        // ── Jobs listing toolbar ──────────────────────────────────────────────
        jobsListSearchInput: page.locator('input[placeholder="Search..."]').first(),

        // ── Job-level tab list ────────────────────────────────────────────────
        jobSummaryTab:   page.getByRole('tab', { name: 'Job Summary' }),
        bidsTab:         page.getByRole('tab', { name: 'Bids' }),
        contractsTab:    page.getByRole('tab', { name: 'Contracts' }),
        changeOrdersTab: page.getByRole('tab', { name: 'Change Orders' }),
        invoiceTab:      page.getByRole('tab', { name: 'Invoice' }),

        // ── Contracts tab panel ───────────────────────────────────────────────
        contractsTabPanel: page.getByRole('tabpanel', { name: 'Contracts' }),

        // Inner sub-tabs inside Contracts panel — exact: true prevents "Contract" matching "Contracts"
        contractSubTab:  page.getByRole('tab', { name: 'Contract', exact: true }),
        unitsSubTab:     page.getByRole('tab', { name: 'Units',    exact: true }),
        documentsSubTab: page.getByRole('tab', { name: 'Documents', exact: true }),

        // ── Units panel (the active tabpanel after clicking Units sub-tab) ────
        unitsPanel: page.getByRole('tabpanel', { name: 'Units' }),

        // ── Units toolbar ─────────────────────────────────────────────────────
        unitSearchInput: page.getByRole('textbox', { name: 'Search by unit name' }),

        // Action buttons – each has a different enabled/disabled rule (see module doc)
        editScopesBtn:   page.getByRole('button', { name: 'Edit Scopes' }),
        updateStatusBtn: page.getByRole('button', { name: 'Update Status' }),
        releaseUnitsBtn: page.getByRole('button', { name: 'Release Units' }),

        // ── Grid: column headers (scoped to Units panel to avoid collision) ───
        selectAllHeaderCheckbox: page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('columnheader')
            .getByRole('checkbox')
            .first(),

        unitColHeader:       page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Unit' }),
        fpTypeColHeader:     page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'FP Type' }),
        unitTypeColHeader:   page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Unit Type' }),
        statusColHeader:     page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Status' }),
        startDateColHeader:  page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Start Date' }),
        endDateColHeader:    page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'End Date' }),
        daysInRenoColHeader: page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Days In Renovation' }),
        actionsColHeader:    page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('columnheader', { name: 'Actions' }),

        // ── Grid: data rows ───────────────────────────────────────────────────

        // All data rows (rows that have at least one checkbox in them)
        allGridRows: page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('row')
            .filter({ has: page.getByRole('checkbox') }),

        // Row locator by unit number – works regardless of current status text
        rowByUnitNum: (num) => page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('row')
            .filter({
                has: page.getByRole('gridcell')
                    .filter({ has: page.getByText(String(num), { exact: true }) })
            })
            .first(),

        // Checkbox within a specific unit row
        rowCheckboxByUnitNum: (num) => page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('row')
            .filter({
                has: page.getByRole('gridcell')
                    .filter({ has: page.getByText(String(num), { exact: true }) })
            })
            .first()
            .getByRole('checkbox'),

        // Expand toggle button (› ) – only present on Released/toggle rows (105, 106, 107)
        rowToggleBtnByUnitNum: (num) => page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('row')
            .filter({
                has: page.getByRole('gridcell')
                    .filter({ has: page.getByText(String(num), { exact: true }) })
            })
            .first()
            .getByRole('button', { name: '›' }),

        // Unit actions kebab button in the Actions column per row
        unitActionsBtnByUnitNum: (num) => page.getByRole('tabpanel', { name: 'Units' })
            .locator('[role="treegrid"]')
            .getByRole('row')
            .filter({
                has: page.getByRole('gridcell')
                    .filter({ has: page.getByText(String(num), { exact: true }) })
            })
            .first()
            .getByRole('button', { name: 'Unit actions' }),

        // ── Update Status dropdown menu ───────────────────────────────────────
        updateStatusMenu: page.getByRole('menu', { name: 'Update Status' }),

        // Single menuitem by exact label
        statusMenuOption: (name) => page.getByRole('menuitem', { name }),

        // All expected option labels in order (used for assertions)
        EXPECTED_STATUS_OPTIONS: [
            'Not in Reno',
            'Released',
            'Not Started',
            'In Progress',
            'Completed',
            'Cancelled',
        ],

        // ── Release Units dialog ──────────────────────────────────────────────
        releaseUnitsDialog: page.getByRole('dialog'),

        // Expected text constants (avoids magic strings in tests)
        RELEASE_DIALOG_TITLE:    'Release Units with Scopes',
        RELEASE_DIALOG_SUBTITLE: 'Select which scopes apply to each unit before releasing them',

        // Dialog controls
        selectAllScopesCheckbox: page.getByRole('checkbox', { name: 'Select all scopes' }),
        applyToAllUnitsBtn:      page.getByRole('button', { name: 'Apply same Scope to all Units' }),
        releaseWithScopesBtn:    page.getByRole('button', { name: 'Release with Scopes' }),
        closeReleaseDialogBtn:   page.getByRole('button', { name: 'Close' }),

        // Dialog table column headers
        dialogUnitsColHeader:          page.getByRole('dialog').getByRole('columnheader', { name: 'Units' }),
        dialogBidWithMaterialHeader:   page.getByRole('dialog').getByRole('columnheader', { name: 'Bid with material' }),
        dialogBidWithoutMaterialHeader:page.getByRole('dialog').getByRole('columnheader', { name: 'Bid without material' }),

        // Dialog table body rows
        dialogTableBodyRows: page.getByRole('dialog').locator('tbody tr'),

        // Unit-scope checkbox e.g. "105 — Bid with material"
        dialogScopeCheckbox: (label) => page.getByRole('checkbox', { name: label }),

        // ── Expected static values (used across test assertions) ─────────────

        EXPECTED_COL_HEADERS: [
            'Unit',
            'FP Type',
            'Unit Type',
            'Status',
            'Start Date',
            'End Date',
            'Days In Renovation',
        ],

        EXPECTED_BUTTONS: ['Edit Scopes', 'Update Status', 'Release Units'],

        EXPECTED_DIALOG_TABLE_HEADERS: ['Units', 'Bid with material', 'Bid without material'],

        KNOWN_STATUS_VALUES: [
            'Not in Reno',
            'Released',
            'Not Started',
            'In Progress',
            'Completed',
            'Cancelled',
        ],

        // Units observed with the › toggle (Released rows) in the test job
        TOGGLE_UNITS: [105, 106, 107],

        // Units observed without the toggle (Not in Reno rows) in the test job
        PLAIN_UNITS: [101, 102, 103, 104, 108, 201],

        // ── Filter panel ─────────────────────────────────────────────────────
        // Filter button scoped to unitsPanel — avoids collision with Filter buttons
        // in Bids, Change Orders and Invoice panels
        filterButton: page.getByRole('tabpanel', { name: 'Units' })
            .getByRole('button', { name: 'Filter' }),

        // Filter popover — scoped to dialogs that contain a "Filters" heading paragraph
        filterDialog: page.locator('[role="dialog"]')
            .filter({ has: page.locator('p').filter({ hasText: 'Filters' }) }),

        // Filter textboxes (combobox-style — clicking opens a listbox of options)
        filterStatusInput:   page.getByRole('textbox', { name: 'Status' }),
        filterFpTypeInput:   page.getByRole('textbox', { name: 'FP Type' }),
        filterUnitTypeInput: page.getByRole('textbox', { name: 'Unit Type' }),

        // Listboxes that appear when the corresponding filter textbox is clicked
        filterStatusListbox:   page.getByRole('listbox', { name: 'Status' }),
        filterFpTypeListbox:   page.getByRole('listbox', { name: 'FP Type' }),
        filterUnitTypeListbox: page.getByRole('listbox', { name: 'Unit Type' }),

        // "Clear all" button — only rendered in the filter panel when ≥1 filter is active
        clearAllFiltersBtn: page.getByRole('button', { name: 'Clear all' }),

        // 0-based column indices within each data row's gridcells:
        //   0=toggle  1=checkbox  2=Unit  3=FP Type  4=Unit Type  5=Status
        FILTER_COL: { fpType: 3, unitType: 4, status: 5 },
    };
}

/**
 * Self-healing strategies for TC281 (tests/TC18_UnitInterior.spec.js — Contracts>Units
 * tab UI validation). All MCP-verified live 2026-08-06 (beta.tailorbird.com/jobs/3828,
 * "Automation Job, please don't delete it"). Centralizes raw locators previously written
 * directly in tests/TC18_UnitInterior.spec.js and pages/unitInteriorPage.js.
 * @param {import('@playwright/test').Page} page
 */
function unitInteriorElementStrategies(page) {
    return {
        /** Job-detail breadcrumb/content root. `<main>` is a unique HTML5 landmark per page — already maximally robust, tracked here only for consistency/health-check visibility, not padded with a fake fallback. */
        mainContent: [
            { name: 'css:main(original)', locator: page.locator('main') },
        ],
        /** Contracts sub-tab (Contract/Units/Documents), looked up dynamically by label in a loop. */
        contractSubTabByLabel: (label) => [
            { name: 'role:tab[name][exact](original)', locator: page.getByRole('tab', { name: label, exact: true }) },
        ],
        /** Contract-overview label/value text (Property, Vendor, Duration, etc.), scoped to a caller-supplied panel. */
        overviewLabelText: (panel, label) => [
            { name: 'text:label[exact,first](original)', locator: panel.getByText(label, { exact: true }).first() },
        ],
        /** Contract-overview "Edit" CTA, scoped to a caller-supplied panel. */
        overviewEditButton: (panel, ctaText) => [
            { name: 'role:button[name][first](original)', locator: panel.getByRole('button', { name: ctaText }).first() },
        ],
        /** Units-toolbar CTA, looked up dynamically by label (Edit Scopes/Update Status/Release Units) — same mechanism as the dedicated per-button exports above, centralized for the dynamic-label loop and assertButtonEnabled(). */
        toolbarButtonByLabel: (label) => [
            { name: 'role:button[name](original)', locator: page.getByRole('button', { name: label }) },
        ],
        /** Units tabpanel's full set of column headers. */
        allColumnHeadersInUnitsPanel: [
            { name: 'role:tabpanel[name=Units]>>role:columnheader(original)', locator: page.getByRole('tabpanel', { name: 'Units' }).getByRole('columnheader') },
        ],
        /** The Units panel's own treegrid. */
        unitsGrid: [
            { name: 'role:tabpanel[name=Units]>>role:treegrid[first](original)', locator: page.getByRole('tabpanel', { name: 'Units' }).locator('[role="treegrid"]').first() },
        ],
        /** Grid cell containing a given unit number (own-text filter — same node as the exact-text match, no parent/child split risk since gridcell text is a direct leaf). */
        gridCellByUnitNumber: (grid, unitNumber) => [
            { name: 'css:gridcell[has=text-exact][first](original)', locator: grid.locator('div[role="gridcell"]').filter({ has: page.getByText(String(unitNumber), { exact: true }) }).first() },
        ],
        /** Grid cell(s) in a specific rendered row, addressed by revo-grid's own `data-rgrow` attribute. */
        gridCellsByRgRow: (grid, rgRow) => [
            { name: 'css:gridcell[data-rgrow](original)', locator: grid.locator(`div[role="gridcell"][data-rgrow="${rgRow}"]`) },
        ],
        /** Row-level "Unit actions" button, looked up dynamically by its fixture-supplied accessible-name label. */
        unitActionsButtonByLabel: (label) => [
            { name: 'role:button[name][first](original)', locator: page.getByRole('button', { name: label }).first() },
        ],
    };
}

module.exports = { unitInteriorLocators, unitInteriorElementStrategies };

// Added 2026-12-07 (insert-only) — FEAT-1407 Support Multiple Active Jobs per Unit (TC625–TC634).
// MCP-verified live 2026-12-07 (owner session, Westerham Unit Interior jobs, headed browser); re-checked
// 2026-12-08 on the permanent jobs "MultiActiveJob A/B/C - automation, dont delete":
// - The Release dialog has NO accessible name (no aria-labelledby); its title is a <p> "Release Units
//   with Scopes", so the dialog is matched by that title text.
// - Its table has one column header per scope of the job ("Units", "Bid 1", "Bid 2" on Job A) and one
//   row per selected unit. Every unit row has one checkbox per scope, named exactly "<unit> — <scope>".
//   A scope the unit already has in this job is NOT pre-ticked.
// - A unit that is in renovation under another job shows, in its unit cell, a <p> (role paragraph)
//   "Also in renovation under Job #<id> (<status>) · " holding a link "View job" (href /jobs/<id>).
//   The dialog never lists the job it belongs to.
// - Jobs listing: the only textbox in <main>, placeholder and accessible name "Search...".
// Every strategy is scoped to the open dialog and its unit row; names are exact.
const FEAT1407_RELEASE_DIALOG_TITLE = 'Release Units with Scopes';

function multiActiveJobsStrategies(page) {
    const dialog = page.getByRole('dialog').filter({ has: page.getByText(FEAT1407_RELEASE_DIALOG_TITLE, { exact: true }) });
    return {
        /** The Release dialog itself (matched by its title; the dialog has no accessible name). */
        releaseDialog: () => [
            { name: 'role:dialog has title text(exact)', locator: dialog },
            { name: 'role:dialog has title paragraph', locator: page.getByRole('dialog').filter({ has: page.getByRole('paragraph').filter({ hasText: FEAT1407_RELEASE_DIALOG_TITLE }) }) },
        ],
        /** Scope column headers of the dialog table ("Units" is the first header and not a scope). */
        dialogColumnHeaders: () => [
            { name: 'role:dialog>>role:columnheader', locator: dialog.getByRole('columnheader') },
            { name: 'role:dialog>>role:table>>role:columnheader', locator: dialog.getByRole('table').getByRole('columnheader') },
            // 2026-12-09 (TC628/TC629 run + trace): this repo's locked @playwright/test 1.56.1 (what CI's
            // `npm ci` installs) gives a plain <th> (no scope attribute) NO columnheader role — the dialog's
            // <th>Units</th><th>Bid 1</th><th>Bid 2</th> matched 0 headers 180 times while 1.58.2 matches all 3.
            // The table's own header cells; the .or() union returns each header once on both versions.
            { name: 'role:dialog>>thead th', locator: dialog.locator('thead th') },
        ],
        /** One scope checkbox, named exactly "<unit> — <scope>". */
        scopeCheckbox: (unit, scope) => [
            { name: 'role:checkbox[name="<unit> — <scope>" exact]', locator: dialog.getByRole('checkbox', { name: `${unit} — ${scope}`, exact: true }) },
            { name: 'label:"<unit> — <scope>" exact', locator: dialog.getByLabel(`${unit} — ${scope}`, { exact: true }) },
        ],
        /** The dialog table row of one unit, found by its checkbox of the job's first scope (exact name, so
         *  unit 606 never matches 1606). Run-verified 2026-12-07: when a note is shown the unit cell is a bare
         *  text node + the note <p>, so the cell text is not exactly the unit number. */
        releaseDialogUnitRow: (unit, firstScope) => [
            { name: 'role:row has checkbox "<unit> — <first scope>" exact', locator: dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: `${unit} — ${firstScope}`, exact: true }) }) },
            { name: 'role:row has label "<unit> — <first scope>" exact', locator: dialog.getByRole('row').filter({ has: page.getByLabel(`${unit} — ${firstScope}`, { exact: true }) }) },
        ],
        /** The "Also in renovation under Job #…" note(s) inside one unit row. */
        otherJobNotes: (unitRow, notePrefix) => [
            { name: 'text:note prefix in unit row', locator: unitRow.getByText(notePrefix) },
            { name: 'role:paragraph has note prefix in unit row', locator: unitRow.getByRole('paragraph').filter({ hasText: notePrefix }) },
        ],
        /** The "View job" link inside one note. */
        viewJobLink: (note, linkName) => [
            { name: 'role:link[name=View job] exact', locator: note.getByRole('link', { name: linkName, exact: true }) },
            { name: 'text:View job exact', locator: note.getByText(linkName, { exact: true }) },
        ],
        /** Every scope checkbox of the dialog table (labelled "<unit> — <scope>"); "Select all scopes" sits
         *  outside the table and is not included. */
        dialogScopeCheckboxes: () => [
            { name: 'role:dialog>>role:table>>role:checkbox', locator: dialog.getByRole('table').getByRole('checkbox') },
            { name: 'role:dialog>>role:cell>>role:checkbox', locator: dialog.getByRole('cell').getByRole('checkbox') },
        ],
        /** Jobs listing search box (MCP-verified: the only textbox in <main>). */
        jobsSearchInput: () => [
            { name: 'role:main>>role:textbox[name=Search...] exact', locator: page.getByRole('main').getByRole('textbox', { name: 'Search...', exact: true }) },
            { name: 'role:main>>placeholder Search... exact', locator: page.getByRole('main').getByPlaceholder('Search...', { exact: true }) },
        ],
        /** Job ID link in the Jobs listing (exact ID text). */
        jobIdLink: (jobId) => [
            { name: 'role:main>>role:link[name=<id> exact]', locator: page.getByRole('main').getByRole('link', { name: String(jobId), exact: true }) },
            { name: 'css:main a[href*=/jobs/<id>] has exact text (last-resort fallback)', locator: page.getByRole('main').locator(`a[href*="/jobs/${jobId}"]`).filter({ has: page.getByText(String(jobId), { exact: true }) }) },
        ],
        /** Error toast(s) the app shows when POST unit-release fails ("Error / Failed to release units").
         *  MCP-verified 2026-12-07: it sits bottom-right over "Release with Scopes", does not auto-hide
         *  within 20s, has one close button; the dialog stays open with its scopes still ticked. */
        releaseErrorToasts: (text) => [
            { name: 'role:alert has text', locator: page.getByRole('alert').filter({ hasText: text }) },
            { name: 'css:.mantine-Notification-root has text (last-resort fallback)', locator: page.locator('.mantine-Notification-root').filter({ hasText: text }) },
        ],
        /** The close (x) button of one toast (MCP-verified: the toast has exactly one button). */
        toastCloseButton: (toast) => [
            { name: 'role:button in toast', locator: toast.getByRole('button') },
            { name: 'css:.mantine-Notification-closeButton (last-resort fallback)', locator: toast.locator('.mantine-Notification-closeButton') },
        ],
        // Added 2026-12-08: jobs A/B/C are opened step by step (left panel → Jobs listing → search the
        // title → the row's job-ID link), never by a stored id or URL. Same strategies the Reconciliation
        // Hub suite uses for this left panel item and this Jobs listing (run-verified in TC37).
        /** Left panel item "Jobs (Contracts & POs)". */
        jobsNavItem: (label) => require('./reconciliationHubLocator').navItemStrategies(page, label),
        /** Job-ID link in the Jobs listing row whose title cell is exactly `jobTitle`. */
        jobIdLinkByTitle: (jobTitle) => require('./reconciliationHubLocator').jobIdLinkStrategies(page, jobTitle),
    };
}

module.exports.multiActiveJobsStrategies = multiActiveJobsStrategies;
