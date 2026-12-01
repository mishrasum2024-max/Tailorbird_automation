// Reconcile Invoice drawer locator strategies. Every function returns [{ name, locator }] for healingLocator().
// Same rules as locators/reconciliationHubLocator.js: role + exact name first, scoped tightly, a second strategy only
// when it is an independent signal that also matched (verified on beta, org Big 4 Properties, 2026-12-01).
// Row actions (pencil / archive) come from reconciliationHubLocator.rowActionStrategies.
const { innermost } = require("./reconciliationHubLocator");

function organizationButtonStrategies(page, organizationName) {
  return [
    { name: `role:button ${organizationName}`, locator: page.getByRole("button", { name: organizationName, exact: true }) },
  ];
}

function namedTooltipStrategies(page, text) {
  return [
    { name: `role:tooltip ${text}`, locator: page.getByRole("tooltip", { name: text, exact: true }) },
  ];
}

function drawerStrategies(page, title) {
  return [
    { name: `role:dialog ${title}`, locator: page.getByRole("dialog", { name: title, exact: true }) },
    { name: `role:dialog has heading ${title}`, locator: page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: title, exact: true }) }) },
  ];
}

// App limit: the drawer's close (x) has no aria-label; it is the only button in the drawer banner.
function drawerCloseStrategies(drawer) {
  return [
    { name: "drawer banner role:button", locator: drawer.getByRole("banner").getByRole("button") },
  ];
}

// App limit: the overlay behind the drawer has no role; clicking it is the "click outside" close.
function drawerOverlayStrategies(page) {
  return [
    { name: ".mantine-Drawer-overlay", locator: page.locator(".mantine-Drawer-overlay") },
  ];
}

function namedAlertStrategies(scope, page, name) {
  return [
    { name: `role:alert ${name}`, locator: scope.getByRole("alert", { name, exact: true }) },
    { name: `role:alert has text(exact) ${name}`, locator: scope.getByRole("alert").filter({ has: page.getByText(name, { exact: true }) }) },
  ];
}

function textAlertStrategies(scope, page, text) {
  return [
    { name: `role:alert has text(exact) ${text}`, locator: scope.getByRole("alert").filter({ has: page.getByText(text, { exact: true }) }) },
  ];
}

function exactTextStrategies(scope, text) {
  return [
    { name: `text(exact) ${text}`, locator: scope.getByText(text, { exact: true }) },
  ];
}

function textboxStrategies(scope, name) {
  return [
    { name: `role:textbox ${name}`, locator: scope.getByRole("textbox", { name, exact: true }) },
  ];
}

// App limit: Mantine's clear button is aria-hidden with no name; it is the only button in the input's wrapper.
function inputClearStrategies(scope, page, name) {
  return [
    { name: `input wrapper(${name}) hidden role:button`, locator: scope.locator(".mantine-Input-wrapper").filter({ has: page.getByRole("textbox", { name, exact: true }) }).getByRole("button", { includeHidden: true }) },
  ];
}

function drawerButtonStrategies(scope, page, name) {
  return [
    { name: `role:button ${name}`, locator: scope.getByRole("button", { name, exact: true }) },
  ];
}

// App limit: drawer sections are plain <div>s of <p> label/value pairs with no roles. A section is the smallest
// block holding its title and the label; a field is the smallest block inside it holding the label. The second
// strategy reaches the same field node through the Grid column (both matched).
function sectionFieldStrategies(drawer, page, sectionTitle, label) {
  const labelText = page.getByText(label, { exact: true });
  const section = innermost(drawer, page, page.getByText(sectionTitle, { exact: true }), labelText);
  return [
    { name: `section(${sectionTitle}) innermost field(${label})`, locator: innermost(section, page, labelText) },
    { name: `section(${sectionTitle}) Grid-col > div field(${label})`, locator: section.locator(".mantine-Grid-col > div").filter({ has: labelText }) },
  ];
}

// App limit: invoice line rows are Mantine Grid rows with no role; each holds exactly one line's inputs.
function lineRowStrategies(scope, page, textboxName) {
  return [
    { name: `Grid row with role:textbox ${textboxName}`, locator: scope.locator(".mantine-Grid-root").filter({ has: page.getByRole("textbox", { name: textboxName, exact: true }) }) },
  ];
}

function openListboxStrategies(page) {
  return [
    { name: "visible role:listbox", locator: page.getByRole("listbox").filter({ visible: true }) },
  ];
}

function listboxOptionsStrategies(listbox) {
  return [
    { name: "role:option", locator: listbox.getByRole("option") },
  ];
}

// A job option holds exactly one paragraph, the "Project · Job" label.
function jobOptionLabelStrategies(option) {
  return [
    { name: "option role:paragraph", locator: option.getByRole("paragraph") },
  ];
}

// The job-type badge of one option, matched by its exact expected text.
function jobOptionBadgeStrategies(option, page, badge) {
  return [
    { name: `option text(exact) ${badge}`, locator: option.getByText(badge, { exact: true }) },
  ];
}

// Options' accessible names include the badge / GL suffix, so options are matched by their exact label text.
function optionByTextStrategies(listbox, page, text) {
  return [
    { name: `role:option has text(exact) ${text}`, locator: listbox.getByRole("option").filter({ has: page.getByText(text, { exact: true }) }) },
  ];
}

function optionGroupStrategies(listbox, page, label) {
  return [
    { name: `role:group ${label}`, locator: listbox.getByRole("group", { name: label, exact: true }) },
  ];
}

function payableTableStrategies(drawer) {
  return [
    { name: "role:table", locator: drawer.getByRole("table") },
  ];
}

function tableColumnHeaderStrategies(table) {
  return [
    { name: "role:columnheader", locator: table.getByRole("columnheader") },
  ];
}

function bodyRowStrategies(table) {
  return [
    { name: "role:row with role:cell", locator: table.getByRole("row").filter({ has: table.page().getByRole("cell") }) },
  ];
}

function tableCellStrategies(row) {
  return [
    { name: "role:cell", locator: row.getByRole("cell") },
  ];
}

module.exports = {
  organizationButtonStrategies,
  namedTooltipStrategies,
  drawerStrategies,
  drawerCloseStrategies,
  namedAlertStrategies,
  textAlertStrategies,
  exactTextStrategies,
  textboxStrategies,
  inputClearStrategies,
  drawerButtonStrategies,
  sectionFieldStrategies,
  lineRowStrategies,
  openListboxStrategies,
  listboxOptionsStrategies,
  jobOptionLabelStrategies,
  jobOptionBadgeStrategies,
  drawerOverlayStrategies,
  optionByTextStrategies,
  optionGroupStrategies,
  payableTableStrategies,
  tableColumnHeaderStrategies,
  bodyRowStrategies,
  tableCellStrategies,
};
