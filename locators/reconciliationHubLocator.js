// Reconciliation Hub locator strategies. Every function returns [{ name, locator }] for healingLocator().
// Rules (every strategy below was matched against beta on 2026-12-01):
//  - role + accessible name with exact: true first, scoped to the smallest container;
//  - a second strategy only when it is an independent signal that also matched - no dead or substring fallbacks;
//  - healingLocator() unions strategies with .or(), so a second strategy must resolve to the same node(s).
// "App limit" marks elements the app renders with no role/name/label/test id; a role plus a stable attribute
// is the strongest hook available for them.

function rootPage(scope) {
  return typeof scope.page === "function" ? scope.page() : scope;
}

// Smallest <div> inside `scope` that contains every `inner` locator.
function innermost(scope, page, ...inner) {
  const matching = root => inner.reduce((loc, has) => loc.filter({ has }), root.locator("div"));
  return matching(scope).filter({ hasNot: matching(page) });
}

// The grid host (<revo-grid>) has role=treegrid. Rows and cells carry aria-rowindex / aria-colindex, numbered across
// the pinned column sections (RevoGrid's data-rgcol / data-rgrow restart per section and are not used).
// RevoGrid also renders pinned row sections (e.g. a totals footer, type="rowPinEnd") that repeat the same
// aria-rowindex / aria-colindex (verified 2026-12-01), so data rows are scoped to the data row section (type="rgRow").
function treegrid(page) {
  return page.getByRole("treegrid");
}

function gridRows(page) {
  return treegrid(page).locator('revogr-data[type="rgRow"]').getByRole("row");
}

function rowAt(page, ariaRowIndex) {
  return gridRows(page).and(page.locator(`[aria-rowindex="${ariaRowIndex}"]`));
}

// Row-action cells are the only grid cells that contain buttons (grid links and checkboxes have other roles).
function actionCells(page, ariaRowIndex) {
  const rows = ariaRowIndex ? rowAt(page, ariaRowIndex) : gridRows(page);
  return rows.getByRole("gridcell").filter({ has: page.getByRole("button") });
}

// App limit: nav items are <a> without href (no link role).
function navItemStrategies(page, label) {
  const nav = page.getByRole("navigation");
  return [
    { name: `nav a has text(exact) ${label}`, locator: nav.locator("a").filter({ has: page.getByText(label, { exact: true }) }).filter({ visible: true }) },
    { name: `nav .mantine-NavLink-root has text(exact) ${label}`, locator: nav.locator(".mantine-NavLink-root").filter({ has: page.getByText(label, { exact: true }) }).filter({ visible: true }) },
  ];
}

// App limit: see navItemStrategies.
function navItemLabelsStrategies(page) {
  return [
    { name: "nav a .mantine-NavLink-label", locator: page.getByRole("navigation").locator("a .mantine-NavLink-label") },
  ];
}

// The signed-in user's card is the left panel's user-menu trigger (aria-haspopup="menu"); its e-mail paragraph.
function navUserEmailStrategies(page) {
  return [
    { name: "nav user-menu trigger role:paragraph containing @", locator: page.getByRole("navigation").locator('[aria-haspopup="menu"]').getByRole("paragraph").filter({ hasText: "@" }) },
  ];
}

function breadcrumbHomeStrategies(page, text) {
  const main = page.getByRole("main");
  return [
    { name: `main role:link ${text}`, locator: main.getByRole("link", { name: text, exact: true }) },
    { name: `main a[href="/"] has text(exact) ${text}`, locator: main.locator('a[href="/"]').filter({ has: page.getByText(text, { exact: true }) }) },
  ];
}

function breadcrumbCurrentStrategies(page, text) {
  return [
    { name: `main text(exact) ${text}`, locator: page.getByRole("main").getByText(text, { exact: true }) },
  ];
}

function tabStrategies(page, name) {
  return [
    { name: `role:tab ${name}`, locator: page.getByRole("tab", { name, exact: true }) },
  ];
}

function invoicesPanelStrategies(page, name) {
  return [
    { name: `role:tabpanel ${name}`, locator: page.getByRole("tabpanel", { name, exact: true }) },
  ];
}

function searchInputStrategies(scope, placeholder) {
  return [
    { name: `role:textbox ${placeholder}`, locator: scope.getByRole("textbox", { name: placeholder, exact: true }) },
  ];
}

function namedButtonStrategies(scope, name) {
  return [
    { name: `role:button ${name}`, locator: scope.getByRole("button", { name, exact: true }) },
  ];
}

// The grid toolbar buttons also carry data-table-action="true" (independent attribute, same node).
function toolbarButtonStrategies(page, label) {
  return [
    { name: `role:button ${label}`, locator: page.getByRole("button", { name: label, exact: true }) },
    { name: `button[data-table-action] has text(exact) ${label}`, locator: page.locator('button[data-table-action="true"]').filter({ has: page.getByText(label, { exact: true }) }) },
  ];
}

function tableButtonStrategies(page, label, testId) {
  return [
    { name: `testid ${testId}`, locator: page.getByTestId(testId) },
    { name: `role:button ${label}`, locator: page.getByRole("button", { name: label, exact: true }) },
  ];
}

function tooltipStrategies(page) {
  return [
    { name: "role:tooltip", locator: page.getByRole("tooltip") },
  ];
}

function columnHeaderStrategies(page, name) {
  return [
    { name: `role:columnheader ${name}`, locator: page.getByRole("columnheader", { name, exact: true }) },
  ];
}

function allColumnHeadersStrategies(page) {
  return [
    { name: "treegrid role:columnheader", locator: treegrid(page).getByRole("columnheader") },
  ];
}

// App limit: group / pin / sort header buttons have no aria-label, title or text; the class is the only hook.
function headerButtonStrategies(header, cssClass) {
  return [
    { name: `header role:button .${cssClass}`, locator: header.getByRole("button").and(rootPage(header).locator(`.${cssClass}`)) },
  ];
}

// The <revo-grid> host carries role=treegrid; getSource() is called on this element.
function gridStrategies(page) {
  return [
    { name: "role:treegrid", locator: treegrid(page) },
  ];
}

function rowCheckboxStrategies(page) {
  return [
    { name: "treegrid role:row role:checkbox", locator: gridRows(page).getByRole("checkbox") },
  ];
}

// aria-rowindex is 1-based and absolute: getSource() index + 1.
function rowCheckboxAtStrategies(page, ariaRowIndex) {
  return [
    { name: `treegrid role:row [aria-rowindex=${ariaRowIndex}] role:checkbox`, locator: rowAt(page, ariaRowIndex).getByRole("checkbox") },
  ];
}

function headerCheckboxStrategies(page) {
  return [
    { name: "treegrid role:columnheader role:checkbox", locator: treegrid(page).getByRole("columnheader").getByRole("checkbox") },
  ];
}

// One row action. Only "View Invoice" has a name (title); the other actions are icon-only buttons (app limit),
// matched by role + their lucide icon. The name strategy heals once the app adds aria-labels.
// Pass ariaRowIndex to target one row's action.
function rowActionStrategies(page, name, iconClass, ariaRowIndex) {
  const cells = actionCells(page, ariaRowIndex);
  return [
    { name: `action cells role:button ${name}`, locator: cells.getByRole("button", { name, exact: true }) },
    { name: `action cells role:button with svg.${iconClass}`, locator: cells.getByRole("button").filter({ has: page.locator(`svg.${iconClass}`) }) },
  ];
}

function allRowActionButtonsStrategies(page) {
  return [
    { name: "action cells role:button", locator: actionCells(page).getByRole("button") },
  ];
}

function textStrategies(scope, text) {
  return [
    { name: `text(exact) ${text}`, locator: scope.getByText(text, { exact: true }) },
  ];
}

function rowLinkStrategies(page, name) {
  return [
    { name: `grid rows role:link ${name}`, locator: gridRows(page).getByRole("link", { name, exact: true }) },
  ];
}

// App limit: the filter panel is a Mantine Paper with no role or label.
function filterPanelStrategies(page, optionsTitle, applyLabel) {
  return [
    { name: "Paper has Filter Options + Apply", locator: page.locator(".mantine-Paper-root").filter({ has: page.getByText(optionsTitle, { exact: true }) }).filter({ has: page.getByRole("button", { name: applyLabel, exact: true }) }) },
  ];
}

// App limit: sections are plain stacks; two independent structural strategies, both matched.
function filterSectionStrategies(panel, page, title) {
  const heading = page.getByText(title, { exact: true });
  const checkbox = page.getByRole("checkbox");
  return [
    { name: `innermost section(${title}) with checkboxes`, locator: innermost(panel, page, heading, checkbox) },
    { name: `innermost .mantine-Stack-root(${title}) with checkboxes`, locator: panel.locator(".mantine-Stack-root").filter({ has: heading }).filter({ has: checkbox }).filter({ hasNot: page.locator(".mantine-Stack-root").filter({ has: heading }).filter({ has: checkbox }) }) },
  ];
}

function approvalsSearchStrategies(page, placeholder) {
  return [
    { name: `role:textbox ${placeholder}`, locator: page.getByRole("textbox", { name: placeholder, exact: true }) },
  ];
}

function approvalRowStrategies(page, text) {
  return [
    { name: `data row with role:gridcell ${text}`, locator: gridRows(page).filter({ has: page.getByRole("gridcell", { name: text, exact: true }) }) },
    { name: `data row has text(exact) ${text}`, locator: gridRows(page).filter({ has: page.getByText(text, { exact: true }) }) },
  ];
}

function rowByIndexButtonStrategies(page, ariaRowIndex, name) {
  return [
    { name: `treegrid role:row [aria-rowindex=${ariaRowIndex}] role:button ${name}`, locator: rowAt(page, ariaRowIndex).getByRole("button", { name, exact: true }) },
  ];
}

function filterOptionCheckboxStrategies(section, label) {
  return [
    { name: `role:checkbox ${label}`, locator: section.getByRole("checkbox", { name: label, exact: true }) },
  ];
}

function removeChipStrategies(panel, ariaLabel) {
  return [
    { name: `role:button ${ariaLabel}`, locator: panel.getByRole("button", { name: ariaLabel, exact: true }) },
  ];
}

// Every chip's remove button is named exactly "Remove <Section> filter" (fixture filterPanel.removeChipPrefix /
// removeChipSuffix). Kept as a hardcoded literal: no RegExp is built from input (Semgrep detect-non-literal-regexp).
const REMOVE_CHIP_NAME = /^Remove .+ filter$/;

function allRemoveChipButtonsStrategies(panel) {
  return [
    { name: "role:button name ^Remove <section> filter$", locator: panel.getByRole("button", { name: REMOVE_CHIP_NAME }) },
  ];
}

// A chip is the smallest block holding one remove button; its text is "<Section>: <value>".
function appliedChipStrategies(panel) {
  const page = rootPage(panel);
  return [
    { name: "smallest block holding a chip remove button", locator: innermost(panel, page, page.getByRole("button", { name: REMOVE_CHIP_NAME })) },
  ];
}

// App limit: the panel's close (x) has no aria-label.
function panelCloseStrategies(panel) {
  return [
    { name: "panel role:button .mantine-CloseButton-root", locator: panel.getByRole("button").and(rootPage(panel).locator(".mantine-CloseButton-root")) },
  ];
}

function dateInputStrategies(panel, label, placeholder) {
  return [
    { name: `placeholder ${placeholder}`, locator: panel.getByPlaceholder(placeholder, { exact: true }) },
    { name: `label ${label}`, locator: panel.getByLabel(label, { exact: true }) },
  ];
}

function dialogByNameStrategies(page, name) {
  return [
    { name: `role:dialog ${name}`, locator: page.getByRole("dialog", { name, exact: true }) },
    { name: `role:dialog has heading ${name}`, locator: page.getByRole("dialog").filter({ has: page.getByRole("heading", { name, exact: true }) }) },
  ];
}

function dialogByTextStrategies(page, text) {
  return [
    { name: `role:dialog has text(exact) ${text}`, locator: page.getByRole("dialog").filter({ has: page.getByText(text, { exact: true }) }) },
  ];
}

// App limit: the view popover's save / cancel icons have no aria-label; role + lucide icon.
function iconButtonStrategies(scope, lucideClass) {
  return [
    { name: `role:button with svg.${lucideClass}`, locator: scope.getByRole("button").filter({ has: rootPage(scope).locator(`svg.${lucideClass}`) }) },
  ];
}

function savedViewItemStrategies(popover, name) {
  return [
    { name: `role:button ${name}`, locator: popover.getByRole("button", { name, exact: true }) },
  ];
}

// App limit: the delete icon inside a saved view has no aria-label; role + trash icon.
function savedViewDeleteStrategies(item) {
  return [
    { name: "nested role:button with svg.lucide-trash-2", locator: item.getByRole("button").filter({ has: rootPage(item).locator("svg.lucide-trash-2") }) },
  ];
}

function displayNameInputStrategies(dialog, label) {
  return [
    { name: `role:textbox ${label}`, locator: dialog.getByRole("textbox", { name: label, exact: true }) },
  ];
}

// Required fields render "<label> *" (asterisk aria-hidden): the accessible name is the label, the <label> text
// carries the asterisk. Both were matched; for optional fields only the first two apply.
function labelledInputStrategies(dialog, label, requiredMarker = "") {
  const strategies = [
    { name: `role:textbox ${label}`, locator: dialog.getByRole("textbox", { name: label, exact: true }) },
    { name: `label ${label}`, locator: dialog.getByLabel(label, { exact: true }) },
  ];
  if (requiredMarker) strategies.push({ name: `label ${label}${requiredMarker}`, locator: dialog.getByLabel(`${label}${requiredMarker}`, { exact: true }) });
  return strategies;
}

// App limit: the modal's close (x) has no aria-label; it is the only button in the dialog banner.
function dialogCloseIconStrategies(dialog) {
  return [
    { name: "dialog banner role:button", locator: dialog.getByRole("banner").getByRole("button") },
  ];
}

// App commit dec0cb929 (2026-12-02) moved date fields to DateField (Mantine DateInput). MCP-verified
// 2026-12-04 (headed): its calendar is a portal div[data-dates-dropdown="true"] with no role=dialog.
function calendarDropdownStrategies(page) {
  return [
    { name: "css:[data-dates-dropdown=true]:visible", locator: page.locator('[data-dates-dropdown="true"]:visible') },
    { name: "role:dialog has role:table", locator: page.getByRole("dialog").filter({ has: page.getByRole("table") }) },
  ];
}

// Payment Date is now an <input> (DateField, value MM/DD/YYYY) instead of a button showing
// "December 4, 2026". MCP-verified 2026-12-04: accessible name "Payment Date", label "Payment Date *".
function paymentDateFieldStrategies(dialog, label) {
  return [
    { name: `role:textbox ${label}`, locator: dialog.getByRole("textbox", { name: label, exact: true }) },
    { name: `role:button ${label}`, locator: dialog.getByRole("button", { name: label, exact: true }) },
  ];
}

// Neutral click target that closes an open DateField calendar but keeps the modal open. MCP-verified
// 2026-12-04: Escape now closes the calendar AND the Mark as Paid modal; clicking the title closes
// only the calendar.
function dialogTitleStrategies(dialog) {
  return [
    { name: "css:[class*=Modal-title]", locator: dialog.locator('[class*="Modal-title"]') },
    { name: "role:heading", locator: dialog.getByRole("heading").first() },
  ];
}

// App limit: calendar arrows have no aria-label; data-direction is the only hook.
function calendarArrowStrategies(calendar, direction) {
  return [
    { name: `role:button [data-direction=${direction}]`, locator: calendar.getByRole("button").and(rootPage(calendar).locator(`[data-direction="${direction}"]`)) },
  ];
}

// Calendar day buttons are named "<day> <Month> <year>", e.g. "15 November 2026".
function calendarDayStrategies(calendar, dayName) {
  return [
    { name: `role:button ${dayName}`, locator: calendar.getByRole("button", { name: dayName, exact: true }) },
  ];
}

function toastStrategies(page, title) {
  return [
    { name: `role:alert has text(exact) ${title}`, locator: page.getByRole("alert").filter({ has: page.getByText(title, { exact: true }) }) },
  ];
}

// App limit: the grouping chip is a Mantine Badge with no role.
function groupChipStrategies(panel, label) {
  return [
    { name: `badge has text(exact) ${label}`, locator: panel.locator(".mantine-Badge-root").filter({ has: rootPage(panel).getByText(label, { exact: true }) }) },
  ];
}

// App limit: the chip's x is an aria-hidden lucide icon.
function groupChipRemoveStrategies(panel, label) {
  return [
    { name: `badge(${label}) svg.lucide-x`, locator: panel.locator(".mantine-Badge-root").filter({ has: rootPage(panel).getByText(label, { exact: true }) }).locator("svg.lucide-x") },
  ];
}

// dec0cb929: Invoice Date is now <input data-dates-input placeholder="Select invoice date"> (MCP-verified
// 2026-12-04 on draft invoice #41212); the old DatePickerInput button is kept as a fallback.
function invoiceDateButtonStrategies(page, placeholder) {
  return [
    { name: `placeholder ${placeholder} [data-dates-input]`, locator: page.getByPlaceholder(placeholder, { exact: true }).and(page.locator('[data-dates-input="true"]')) },
    { name: `role:button ${placeholder}`, locator: page.getByRole("button", { name: placeholder, exact: true }) },
  ];
}

function todayDayStrategies(page, todayName) {
  return [
    { name: `visible role:button ${todayName}`, locator: page.getByRole("button", { name: todayName, exact: true }).filter({ visible: true }) },
  ];
}

function placeholderInputStrategies(page, placeholder) {
  return [
    { name: `placeholder ${placeholder}`, locator: page.getByPlaceholder(placeholder, { exact: true }) },
  ];
}

// Data cells of one column, by the header's aria-colindex (unique across column sections; pinned rows excluded).
function columnCellsStrategies(page, ariaColIndex) {
  return [
    { name: `treegrid data rows role:gridcell [aria-colindex=${ariaColIndex}]`, locator: gridRows(page).getByRole("gridcell").and(page.locator(`[aria-colindex="${ariaColIndex}"]`)) },
  ];
}

// The in-cell editor RevoGrid opens on Enter: the only textbox inside the treegrid while a cell is edited
// (a Mantine NumberInput for amounts). It mounts asynchronously, ~0.5-1 s after Enter (verified 2026-12-01).
function gridCellEditorStrategies(page) {
  return [
    { name: "treegrid role:textbox (cell editor)", locator: treegrid(page).getByRole("textbox") },
  ];
}

// The Add column form in Table settings is a real <form>; its buttons are scoped to it.
function addColumnFormButtonStrategies(dialog, columnNameLabel, name) {
  const page = rootPage(dialog);
  return [
    { name: `form(${columnNameLabel}) role:button ${name}`, locator: dialog.locator("form").filter({ has: page.getByRole("textbox", { name: columnNameLabel, exact: true }) }).getByRole("button", { name, exact: true }) },
  ];
}

function confirmDialogStrategies(page, title, message) {
  return [
    { name: `role:dialog ${title} has text(exact) message`, locator: page.getByRole("dialog", { name: title, exact: true }).filter({ has: page.getByText(message, { exact: true }) }) },
    { name: "innermost role:dialog has text(exact) message", locator: page.getByRole("dialog").filter({ has: page.getByText(message, { exact: true }) }).filter({ hasNot: page.getByRole("dialog").filter({ has: page.getByText(message, { exact: true }) }) }) },
  ];
}

function gridTextStrategies(page, text) {
  return [
    { name: `grid rows text(exact) ${text}`, locator: gridRows(page).getByText(text, { exact: true }) },
  ];
}

// Destination pages (property / project / job) have no heading; the name is shown as exact text in main.
function mainTextStrategies(page, text) {
  return [
    { name: `main text(exact) ${text}`, locator: page.getByRole("main").getByText(text, { exact: true }) },
  ];
}

// Jobs (Contracts & POs) list. MCP-verified 2026-12-08 (headed) on "Job for automation PMS Reconcile": the title
// cell is plain text, and the row's job-ID cell is its only link to /jobs/<id>?tab= (the other links go to the
// project and the property). The ID changes whenever the job is recreated, so the row is found by its exact title.
const JOB_ID_LINK_NAME = /^\d+$/;

function jobIdLinkStrategies(page, jobTitle) {
  const row = gridRows(page).filter({ has: page.getByRole("gridcell", { name: jobTitle, exact: true }) });
  return [
    { name: `job row(${jobTitle}) role:link ^<digits>$`, locator: row.getByRole("link", { name: JOB_ID_LINK_NAME }) },
    { name: `job row(${jobTitle}) a[href^="/jobs/"]`, locator: row.locator('a[href^="/jobs/"]') },
  ];
}

module.exports = {
  rootPage,
  innermost,
  approvalsSearchStrategies,
  approvalRowStrategies,
  rowByIndexButtonStrategies,
  confirmDialogStrategies,
  gridTextStrategies,
  mainTextStrategies,
  jobIdLinkStrategies,
  calendarArrowStrategies,
  calendarDayStrategies,
  columnCellsStrategies,
  addColumnFormButtonStrategies,
  appliedChipStrategies,
  gridCellEditorStrategies,
  navItemStrategies,
  navItemLabelsStrategies,
  navUserEmailStrategies,
  breadcrumbHomeStrategies,
  breadcrumbCurrentStrategies,
  tabStrategies,
  invoicesPanelStrategies,
  searchInputStrategies,
  namedButtonStrategies,
  toolbarButtonStrategies,
  tableButtonStrategies,
  tooltipStrategies,
  columnHeaderStrategies,
  allColumnHeadersStrategies,
  headerButtonStrategies,
  gridStrategies,
  rowCheckboxStrategies,
  rowCheckboxAtStrategies,
  headerCheckboxStrategies,
  rowActionStrategies,
  allRowActionButtonsStrategies,
  textStrategies,
  rowLinkStrategies,
  filterPanelStrategies,
  filterSectionStrategies,
  filterOptionCheckboxStrategies,
  removeChipStrategies,
  allRemoveChipButtonsStrategies,
  panelCloseStrategies,
  dateInputStrategies,
  dialogByNameStrategies,
  dialogByTextStrategies,
  iconButtonStrategies,
  savedViewItemStrategies,
  savedViewDeleteStrategies,
  displayNameInputStrategies,
  labelledInputStrategies,
  dialogCloseIconStrategies,
  calendarDropdownStrategies,
  paymentDateFieldStrategies,
  dialogTitleStrategies,
  toastStrategies,
  groupChipRemoveStrategies,
  groupChipStrategies,
  invoiceDateButtonStrategies,
  todayDayStrategies,
  placeholderInputStrategies,
};
