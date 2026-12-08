require("dotenv").config();

const { test, expect } = require("@playwright/test");
const { Logger } = require("../utils/logger");
const { ensureLeftPanelExpanded } = require("../utils/leftPanelExpander");
const { ReconciliationHubPage, isoToUsDate, isoToChipDate, addDaysIso, money, fillTemplate, maskEmail } = require("../pages/reconciliationHubPage");
const hub = require("../fixture/reconciliationHub.json");

const SN = hub.sectionNames;
const CC = hub.csvColumns;
const HB = hub.headerButtons;

test.use({
  storageState: "sessionState.json",
  video: "retain-on-failure",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
});

// Timeouts: 300 s per test by default; the three tests that create and approve invoices raise it to 600 s.
test.describe("Reconciliation Hub", () => {
  test.describe.configure({ timeout: 300000 });
  // Added 2026-12-07 (insert-only). CI TC614 "Apply must be enabled after choosing a filter" (disabled for 60s).
  // Root cause, MCP-verified (headed): hub filters are saved server-side in the user's
  // table-view-config __defaultConfig.filters (PUT on Apply, survives reload), and when the chosen value is
  // ALREADY applied, ticking it again leaves Apply disabled. playwright.yml runs `--workers=4` with
  // fullyParallel: true, so this file's tests ran at the same time as the same user: TC611 applies the same
  // "Property: Test property8 for Reconcile flow" filter and every beforeEach rewrites that shared config,
  // so TC614 could open with the filter already applied. Run this file's tests one after another in one
  // worker ("default" mode: each failure is still independent, nothing is skipped); other specs stay parallel.
  test.describe.configure({ mode: "default" });
  let rh;
  let listResponse;
  let restoreLayout = false;
  // This run's reference invoice. Nothing invoice-specific is hardcoded: beforeAll creates a new invoice on the
  // permanent PO job (fixture seed: property, project, job, vendor), confirms it and approves it on behalf, and
  // every value below (number, title, date, PMS property id) is read back from the hub data. It replaces the old
  // fixed seed invoice, which the daily cleanup deleted together with its job on 2026-12-08.
  let seed;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(600000);
    const ctx = await browser.newContext({ storageState: "sessionState.json" });
    try {
      const setup = new ReconciliationHubPage(await ctx.newPage());
      await setup.gotoDashboard();
      const { row, title } = await setup.createReferenceInvoice(`${Date.now()}`);
      const invoiceDateIso = String(row.invoice_date).slice(0, 10);
      seed = {
        ...hub.seed,
        invoiceNumber: row.invoice_number,
        invoiceTitle: title,
        invoiceDateIso,
        pmsPropertyId: row.pms_property_id,
        amount: hub.newInvoice.amount,
        display: { ...hub.seed.display, invoiceDate: isoToUsDate(invoiceDateIso) },
      };
      Logger.success(`Reference invoice for this run: "${seed.invoiceNumber}" ("${seed.invoiceTitle}", ${seed.invoiceDateIso})`);
    } finally {
      await ctx.close();
    }
  });

  // Archive this run's reference invoice so the hub does not collect one live invoice per run.
  test.afterAll(async ({ browser }) => {
    if (!seed) return;
    const ctx = await browser.newContext({ storageState: "sessionState.json" });
    try {
      const cleanup = new ReconciliationHubPage(await ctx.newPage());
      cleanup.createdTitles.push(seed.invoiceTitle);
      await cleanup.archiveCreatedInvoices();
    } catch (e) {
      Logger.error(`Reference invoice cleanup failed: ${e.message.split("\n")[0]}`);
    } finally {
      await ctx.close();
    }
  });

  test.beforeEach(async ({ page }) => {
    rh = new ReconciliationHubPage(page);
    restoreLayout = false;
    await rh.resetUserTableConfig();
    await rh.gotoDashboard();
    listResponse = await rh.openFromLeftPanel();
  });

  test.afterEach(async () => {
    await rh.archiveCreatedInvoices().catch(e => Logger.error(`Invoice cleanup failed: ${e.message.split("\n")[0]}`));
    if (!restoreLayout) return;
    Logger.info("Cleanup: restoring the organization-default hub layout");
    await rh.resetUserTableConfig().catch(e => Logger.error(`Layout reset failed: ${e.message.split("\n")[0]}`));
  });

  const nonArchived = rows => rows.filter(r => r.is_archived === false);

  test("TC610 @regression @reconciliationHub : RH-01 Reconciliation Hub opens from the left panel and shows every static UI element", async ({ page }) => {
    const tb = hub.toolbar;
    const fp = hub.filterPanel;
    const ts = hub.tableSettings;
    const mp = hub.markAsPaid;

    await test.step("Left panel item, URL, data API and breadcrumb", async () => {
      const labels = (await rh.navLabels.allInnerTexts()).map(t => t.trim()).filter(Boolean);
      const idx = labels.indexOf(hub.leftPanel.label);
      Logger.info(`Left panel items: ${labels.slice(0, 6).join(" | ")}`);
      expect(idx, `FAIL: "${hub.leftPanel.label}" must be item #${hub.leftPanel.position + 1} of the left panel`).toBe(hub.leftPanel.position);
      expect(labels[idx - 1], `FAIL: "${hub.leftPanel.label}" must follow "${hub.leftPanel.previousItem}"`).toBe(hub.leftPanel.previousItem);
      await expect(rh.navItem, "FAIL: Reconciliation Hub nav item must be active").toHaveAttribute("data-active", "true");
      expect(new URL(page.url()).pathname, "FAIL: hub URL").toBe(hub.path);
      expect(listResponse.status(), "FAIL: invoice_reconciliation API must return 200").toBe(200);
      await expect(rh.breadcrumbHome, "FAIL: breadcrumb Home link").toBeVisible();
      await expect(rh.breadcrumbHome).toHaveAttribute("href", hub.breadcrumb.homeHref);
      await expect(rh.breadcrumbCurrent, "FAIL: breadcrumb current page").toBeVisible();
      Logger.success("Nav item, URL, API and breadcrumb verified");
    });

    await test.step("Tabs: only Invoices (selected); no PO tab; clicking Invoices writes tab=invoices", async () => {
      await expect(rh.invoicesTab, "FAIL: Invoices tab must be visible").toBeVisible();
      await expect(rh.invoicesTab, "FAIL: Invoices tab must be selected").toHaveAttribute("aria-selected", "true");
      await expect(rh.poTab, "FAIL: PO tab must not show (send-po-to-pms is off)").toHaveCount(0);
      await rh.invoicesTab.click();
      await expect.poll(() => page.url(), { message: "FAIL: clicking Invoices must write the tab query" }).toContain(hub.tabQueryInvoices);
      await expect(rh.searchInput, "FAIL: grid toolbar must stay after the tab click").toBeVisible();
      Logger.success("Tabs verified");
    });

    await test.step("Toolbar controls and tooltips", async () => {
      await expect(rh.searchInput, "FAIL: search box").toHaveAttribute("placeholder", tb.searchPlaceholder);
      await expect(rh.searchButton, "FAIL: Search button").toBeVisible();
      for (const [btn, name] of [[rh.filterButton, tb.filter], [rh.viewButton, tb.view], [rh.tableButton, tb.table], [rh.exportButton, tb.export]]) {
        await expect(btn, `FAIL: toolbar button "${name}"`).toBeVisible();
      }
      expect(await rh.tooltipFor(rh.filterButton), "FAIL: Filter tooltip").toBe(hub.tooltips.filterOneActive);
      expect(await rh.tooltipFor(rh.viewButton), "FAIL: View tooltip").toBe(hub.tooltips.view);
      expect(await rh.tooltipFor(rh.tableButton), "FAIL: Table tooltip").toBe(hub.tooltips.table);
      expect(await rh.tooltipFor(rh.exportButton), "FAIL: Export tooltip").toBe(hub.tooltips.export);
      Logger.success("Toolbar verified");
    });

    await test.step("Grid: select-all checkbox, default columns + Actions, 3 header buttons each", async () => {
      await expect(rh.headerCheckbox, "FAIL: select-all checkbox").toBeVisible();
      await rh.forceGridFullWidth();
      await expect.poll(() => rh.headerTexts(), { message: "FAIL: grid must show the default columns in order, then Actions", timeout: hub.timeouts.ui }).toEqual([...hub.columns, hub.actionsColumn]);
      Logger.info(`Grid headers: ${(await rh.headerTexts()).join(" | ")}`);
      const apiVisible = (await rh.getApiColumns()).filter(c => c.isVisible !== false).map(c => c.label);
      expect(apiVisible, "FAIL: API visible columns must match the grid columns").toEqual(hub.columns);
      for (const name of hub.columns) {
        await expect(rh.columnHeader(name).getByRole("button"), `FAIL: "${name}" header must have group, pin and sort buttons`).toHaveCount(hub.headerButtonCount);
      }
      await rh.restoreGridWidth();
      Logger.success("Grid structure verified");
    });

    await test.step("Filter panel", async () => {
      await rh.openFilterPanel();
      await expect(rh.filterPanelTitle, "FAIL: Filters title").toBeVisible();
      await expect(rh.appliedFiltersTitle(1), "FAIL: Applied Filters (1)").toBeVisible();
      expect(await rh.appliedChips(), "FAIL: default chip").toEqual([rh.chipText(fp.defaultChip.section, fp.defaultChip.value)]);
      await expect(rh.chipRemoveButton(fp.defaultChip.section), "FAIL: default chip remove (x)").toBeVisible();
      await expect(rh.resetFiltersButton, "FAIL: Reset Filters").toBeVisible();
      await expect(rh.filterOptionsTitle, "FAIL: Filter Options").toBeVisible();
      const panelText = await rh.filterPanel.innerText();
      let last = -1;
      for (const s of fp.sections) {
        await expect(rh.filterSection(s), `FAIL: filter section "${s}"`).toBeAttached();
        const pos = panelText.indexOf(`\n${s}\n`, last + 1);
        expect(pos, `FAIL: filter section "${s}" must come after the previous one`).toBeGreaterThan(last);
        last = pos;
      }
      for (const s of fp.searchableSections) {
        const sec = rh.filterSection(s);
        await expect(sec.getByPlaceholder(fp.optionSearchPlaceholder, { exact: true }), `FAIL: "${s}" option search`).toBeAttached();
        await expect(rh.filterOption(s, fp.blankOption), `FAIL: "${s}" must offer "${fp.blankOption}"`).toBeAttached();
      }
      await expect(rh.dateFrom, "FAIL: Invoice Date From").toHaveAttribute("placeholder", fp.fromPlaceholder);
      await expect(rh.dateTo, "FAIL: Invoice Date To").toHaveAttribute("placeholder", fp.toPlaceholder);
      await expect(rh.clearButton, "FAIL: Clear").toBeVisible();
      await expect(rh.applyButton, "FAIL: Apply must be disabled until a change").toBeDisabled();
      await rh.closeFilterPanel();
      Logger.success("Filter panel verified");
    });

    await test.step("View popover", async () => {
      await rh.openViewPopover();
      await expect(rh.viewPopover.getByText(hub.viewPopover.title, { exact: true }), "FAIL: view popover title").toBeVisible();
      await expect(rh.viewNameInput, "FAIL: view name input").toBeVisible();
      await expect(rh.viewSaveIcon, "FAIL: save-view must be disabled while empty").toBeDisabled();
      await expect(rh.viewCancelIcon, "FAIL: cancel (x) icon").toBeVisible();
      await page.keyboard.press("Escape");
      await expect(rh.viewPopover).toBeHidden({ timeout: hub.timeouts.ui });
      Logger.success("View popover verified");
    });

    await test.step("Table settings (default state)", async () => {
      await rh.openTableSettings();
      const d = rh.tableSettings;
      for (const text of [ts.title, ts.subtitle, ts.organizationDefault, ts.columnsSection, ts.columnsHelp, ts.rowsSection, ts.rowsHelp]) {
        await expect(d.getByText(text, { exact: true }).filter({ visible: true }), `FAIL: Table settings text "${text}"`).not.toHaveCount(0);
      }
      for (const col of hub.tableSettingsColumns) {
        await expect(rh.displayNameInput(col), `FAIL: "${col}" display name`).toHaveValue(col);
        await expect(rh.tsButton(`${ts.pinPrefix}${col}`), `FAIL: "${ts.pinPrefix}${col}"`).toBeAttached();
        await expect(rh.tsButton(`${ts.hidePrefix}${col}`), `FAIL: "${ts.hidePrefix}${col}"`).toBeAttached();
      }
      await expect(d.getByRole("button", { name: ts.dragToReorder, exact: true }), "FAIL: one drag handle per column").toHaveCount(hub.tableSettingsColumns.length);
      for (const name of [ts.addColumn, ts.addSection, ts.cancel, ts.close]) await expect(rh.tsButton(name), `FAIL: "${name}"`).toBeVisible();
      await expect(rh.tsButton(ts.saveForEveryone), "FAIL: Save for everyone must be disabled with no changes").toBeDisabled();
      await expect(rh.tsButton(ts.saveChanges), "FAIL: Save changes must be disabled with no changes").toBeDisabled();
      await expect(rh.tsButton(ts.resetToOrgDefault), "FAIL: no reset link in the default state").toHaveCount(0);
      Logger.success("Table settings verified");
    });

    await test.step("Table settings: Add column form opens and its own Cancel closes only the form", async () => {
      const af = ts.addColumnForm;
      await rh.tsButton(ts.addColumn).click();
      await expect(rh.addColumnNameInput, "FAIL: Add column form must show Column name").toBeVisible({ timeout: hub.timeouts.ui });
      await expect(rh.addColumnNameInput, "FAIL: Column name placeholder").toHaveAttribute("placeholder", af.columnNamePlaceholder);
      await expect(rh.addColumnDescriptionInput, "FAIL: Description placeholder").toHaveAttribute("placeholder", af.descriptionPlaceholder);
      await expect(rh.tsButton(af.submit), "FAIL: Add column must be disabled while the form is empty").toBeDisabled();
      await expect(rh.tsButton(ts.cancel), "FAIL: the form adds its own Cancel next to the drawer's").toHaveCount(2);
      await rh.addColumnFormButton(ts.cancel).click();
      await expect(rh.addColumnNameInput, "FAIL: the form's Cancel must close the form").toHaveCount(0);
      await expect(rh.tableSettings, "FAIL: Table settings must stay open").toBeVisible();
      await expect(rh.tsButton(ts.addColumn), "FAIL: Add column button returns").toBeEnabled();
      await rh.closeTableSettings();
      Logger.success("Add column form verified");
    });

    await test.step("Mark as Paid modal labels (cancelled)", async () => {
      await rh.openMarkAsPaid({ first: true });
      const d = rh.markPaidDialog;
      for (const label of [mp.labels.vendor, mp.labels.invoiceNumber, mp.labels.invoiceDate, mp.labels.amount]) {
        await expect(d.getByText(label, { exact: true }).filter({ visible: true }), `FAIL: summary label "${label}"`).not.toHaveCount(0);
      }
      await expect(d.getByText(`${mp.labels.paidAmount}${mp.requiredMarker}`, { exact: true }), "FAIL: Paid Amount must be required").toBeVisible();
      await expect(d.getByText(`${mp.labels.paymentDate}${mp.requiredMarker}`, { exact: true }), "FAIL: Payment Date must be required").toBeVisible();
      await expect(rh.markPaidField(mp.labels.referenceNumber)).toHaveAttribute("placeholder", mp.referencePlaceholder);
      await expect(rh.markPaidField(mp.labels.remarks)).toHaveAttribute("placeholder", mp.remarksPlaceholder);
      await expect(rh.markPaidButton(mp.cancel)).toBeVisible();
      await expect(rh.markPaidButton(mp.confirm)).toBeVisible();
      await expect(rh.markPaidCloseIcon, "FAIL: modal close (x)").toBeVisible();
      await rh.markPaidButton(mp.cancel).click();
      await rh.expectMarkPaidClosed();
      Logger.success("Mark as Paid modal verified");
    });

    await test.step("Home breadcrumb leaves the hub", async () => {
      await rh.breadcrumbHome.click();
      await page.waitForURL(u => u.pathname !== hub.path, { timeout: hub.timeouts.ui });
      await expect(rh.navItem, "FAIL: hub nav item must not stay active").not.toHaveAttribute("data-active", "true");
      Logger.success(`Home breadcrumb -> ${page.url()}`);
    });
  });

  test("TC611 @regression @reconciliationHub : RH-02 Search, seed row data and rendered cells, row actions, View Invoice and grid links", async ({ page, context }) => {
    const seedApi = await rh.getSeedRow(seed.invoiceNumber);

    await test.step("Search with Enter isolates the seed invoice; row data matches", async () => {
      await rh.search(seed.invoiceNumber);
      await rh.expectGridRowCount(1, "FAIL: search must return exactly the seed invoice");
      const [row] = await rh.getGridRows();
      Logger.info(`Seed grid row: #${row.id} ${row.invoice_number}`);
      expect(row.invoice_number, "FAIL: Number").toBe(seed.invoiceNumber);
      expect(row.title, "FAIL: Title").toBe(seed.invoiceTitle);
      expect(row.vendor_name, "FAIL: Vendor").toBe(seed.vendor);
      expect(row.financial_type, "FAIL: Financial Type").toBe(seed.financialType);
      expect(hub.gridControls.jobTypeLabels[row.job_type], "FAIL: Job Type").toBe(seed.jobTypeLabel);
      expect(String(row.invoice_date).slice(0, 10), "FAIL: Invoice Date").toBe(seed.invoiceDateIso);
      expect(String(row.contract_number), "FAIL: ID must be the job id").toBe(String(seedApi.job_id));
      expect(Number(row.invoice_amount), "FAIL: Amount").toBe(seed.amount);
      expect(row.paid_amount, "FAIL: Paid Amount must be empty").toBeNull();
      expect(row.payment_status, "FAIL: Payment Status must be empty").toBeNull();
      expect(row.is_archived, "FAIL: must not be archived").toBe(false);
      await expect(rh.rowLink(seed.propertyName), "FAIL: Property link").toBeVisible();
      await expect(rh.rowLink(seed.projectName), "FAIL: Project link").toBeVisible();
      await expect(rh.rowLink(seed.jobName), "FAIL: Job link").toBeVisible();
      Logger.success("Seed row verified");
    });

    await test.step("Rendered cells show the seed values in their display format", async () => {
      const shown = seed.display;
      // Same order as hub.columns: Property ... Remarks.
      const values = [
        seed.propertyName, seed.pmsPropertyId, seed.projectName, seed.jobName, seed.jobTypeLabel, seed.financialType,
        String(seedApi.job_id), seed.vendor, shown.empty, seed.invoiceTitle, seed.invoiceNumber, shown.invoiceDate,
        shown.amount, shown.empty, shown.empty, shown.empty, shown.empty,
      ];
      const expected = Object.fromEntries(hub.columns.map((column, i) => [column, values[i]]));
      const cells = await rh.renderedCells(hub.columns);
      for (const [column, value] of Object.entries(expected)) {
        expect(cells[column], `FAIL: rendered "${column}" cell`).toEqual([value]);
      }
      Logger.success(`Rendered cells verified (${Object.keys(expected).length} columns)`);
    });

    await test.step("Row actions for an empty payment status: exactly View Invoice, Mark as Paid and Delete", async () => {
      await expect(rh.allRowActionButtons, `FAIL: exactly ${hub.rowActions.emptyStatusActionCount} row actions`).toHaveCount(hub.rowActions.emptyStatusActionCount);
      await expect(rh.viewInvoiceButtons, "FAIL: one View Invoice icon").toHaveCount(1);
      await expect(rh.markAsPaidButtons, "FAIL: one Mark as Paid icon").toHaveCount(1);
      // App PR #1614: the BirdTable grid adds its own Delete (archive) to every row.
      await expect(rh.rowAction("delete"), "FAIL: one Delete icon").toHaveCount(1);
      for (const key of hub.rowActions.absentForEmptyStatus) {
        await expect(rh.rowAction(key), `FAIL: "${hub.rowActions[key]}" must not show for an empty payment status`).toHaveCount(0);
      }
      expect(await rh.tooltipFor(rh.viewInvoiceButtons), "FAIL: eye tooltip").toBe(hub.tooltips.viewInvoice);
      expect(await rh.tooltipFor(rh.markAsPaidButtons), "FAIL: $ tooltip").toBe(hub.tooltips.markAsPaid);
      Logger.success("Row actions and tooltips verified");
    });

    await test.step("Clear search (x) restores the list; Search button filters", async () => {
      await expect(rh.clearSearchButton, "FAIL: Clear search shows while text is typed").toBeVisible();
      await rh.clearSearchButton.click();
      await expect(rh.searchInput).toHaveValue("");
      await expect(rh.clearSearchButton, "FAIL: Clear search hides when empty").toBeHidden();
      await expect.poll(async () => (await rh.getGridRows()).length, { message: "FAIL: clearing must restore the list" }).toBeGreaterThan(1);
      await rh.search(seed.invoiceNumber, { useButton: true });
      await rh.expectGridRowCount(1, "FAIL: Search button must filter like Enter");
      Logger.success("Clear search and Search button verified");
    });

    await test.step("No-match search shows the empty state", async () => {
      await rh.search(hub.noMatchSearchTerm);
      await rh.expectGridRowCount(0, "FAIL: no-match search must return no rows");
      await expect(rh.emptyStateTitle, "FAIL: empty state title").toBeVisible();
      await expect(rh.emptyStateSubtitle, "FAIL: empty state subtitle").toBeVisible();
      Logger.success("Empty state verified");
    });

    await test.step("View Invoice opens the invoice in a new tab", async () => {
      await rh.search(seed.invoiceNumber);
      await rh.expectGridRowCount(1, "FAIL: seed invoice");
      const [newPage] = await Promise.all([context.waitForEvent("page"), rh.viewInvoiceButtons.click()]);
      await newPage.waitForLoadState("domcontentloaded");
      expect(new URL(newPage.url()).pathname, "FAIL: View Invoice URL").toBe(`${seed.routes.job}${seedApi.job_id}${seed.routes.invoiceSegment}${seedApi.id}`);
      await expect(newPage.getByText(seed.invoicePage.heading, { exact: true }), "FAIL: invoice page heading").toBeVisible({ timeout: hub.timeouts.slow });
      await expect(rh.invoiceField(newPage, seed.invoicePage.numberField), "FAIL: invoice page number").toHaveValue(seed.invoiceNumber, { timeout: hub.timeouts.slow });
      await expect(newPage.getByPlaceholder(seed.invoicePage.titlePlaceholder, { exact: true }), "FAIL: invoice page title").toHaveValue(seed.invoiceTitle);
      expect(new URL(page.url()).pathname, "FAIL: hub tab must stay on the hub").toBe(hub.path);
      await newPage.close();
      Logger.success("View Invoice verified");
    });

    const links = [
      { name: seed.propertyName, check: u => u.pathname === seed.routes.property && u.searchParams.get(seed.routes.propertyIdParam) === String(seedApi.property_id) },
      { name: seed.projectName, check: u => u.pathname === `${seed.routes.project}${seedApi.project_id}` },
      { name: seed.jobName, check: u => u.pathname === `${seed.routes.job}${seedApi.job_id}` },
    ];
    for (const link of links) {
      await test.step(`Grid link "${link.name}" opens its page`, async () => {
        await rh.search(seed.invoiceNumber);
        await expect(rh.rowLink(link.name)).toBeVisible({ timeout: hub.timeouts.ui });
        await rh.rowLink(link.name).click();
        await page.waitForURL(u => link.check(u), { timeout: hub.timeouts.slow });
        await expect(rh.mainText(link.name).filter({ visible: true }), `FAIL: "${link.name}" page must show its name`).not.toHaveCount(0, { timeout: hub.timeouts.slow });
        Logger.success(`"${link.name}" -> ${page.url()}`);
        await page.goBack();
        await page.waitForURL(u => u.pathname === hub.path, { timeout: hub.timeouts.slow });
        await expect(rh.searchInput).toBeVisible({ timeout: hub.timeouts.slow });
      });
    }
  });

  test("TC612 @regression @reconciliationHub : RH-03 Property, Project, Job, Vendor, Invoice Date, Payment Status and Archived filters and the filter-panel controls", async () => {
    restoreLayout = true;
    const fp = hub.filterPanel;
    const seedApi = await rh.getSeedRow(seed.invoiceNumber);
    const apiRows = await rh.getApiRows();
    const defaultChip = rh.chipText(fp.defaultChip.section, fp.defaultChip.value);
    const seedUs = isoToUsDate(seed.invoiceDateIso);
    const seedChip = isoToChipDate(seed.invoiceDateIso);
    const dateOf = r => (r.invoice_date == null ? null : String(r.invoice_date).slice(0, 10));

    await test.step("Property, Project, Job and Vendor filters stack and narrow the grid", async () => {
      await rh.openFilterPanel();
      await expect(rh.applyButton, "FAIL: Apply disabled before a choice").toBeDisabled();
      const steps = [
        [SN.property, seed.propertyName, r => String(r.property_id) === String(seedApi.property_id)],
        [SN.project, seed.projectName, r => String(r.project_id) === String(seedApi.project_id)],
        [SN.job, seed.jobName, r => String(r.job_id) === String(seedApi.job_id)],
        [SN.vendor, seed.vendor, r => r.vendor_name === seed.vendor],
      ];
      for (const [i, [section, value, belongs]] of steps.entries()) {
        await rh.applySingleFilter(section, value);
        await expect(rh.appliedFiltersTitle(i + 2), `FAIL: applied count must be ${i + 2}`).toBeVisible();
        const rows = await rh.getGridRows();
        expect(rows.length, `FAIL: ${section} filter must keep rows`).toBeGreaterThan(0);
        expect(rows.every(belongs), `FAIL: every row must match ${section} "${value}"`).toBe(true);
        expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: seed invoice must remain").toBe(true);
        Logger.success(`${section} filter: ${rows.length} row(s), chip "${rh.chipText(section, value)}"`);
      }
      await rh.resetFilters();
      await expect.poll(() => rh.appliedChips(), { message: "FAIL: Reset Filters must leave only the default chip" }).toEqual([defaultChip]);
      Logger.success("Stacked filters verified and reset");
    });

    await test.step("Two vendors combine with OR; removing the chip with its x restores the list", async () => {
      const live = nonArchived(apiRows);
      const other = [...new Set(live.map(r => r.vendor_name).filter(v => v && v !== seed.vendor))][0];
      expect(other, "FAIL: precondition - a second vendor must have live hub invoices").toBeTruthy();
      const chip = await rh.applyFilterValues(SN.vendor, [seed.vendor, other]);
      const expected = live.filter(r => r.vendor_name === seed.vendor || r.vendor_name === other).length;
      const rows = await rh.getGridRows();
      expect(rows.length, "FAIL: two vendors must show the union of both vendors' rows").toBe(expected);
      expect(rows.every(r => [seed.vendor, other].includes(r.vendor_name)), "FAIL: only the two chosen vendors").toBe(true);
      expect(new Set(rows.map(r => r.vendor_name)).size, "FAIL: both vendors must be present").toBe(2);
      Logger.info(`Chip "${chip}": ${rows.length} row(s)`);
      await rh.chipRemoveButton(SN.vendor).click();
      await expect.poll(() => rh.appliedChips(), { message: "FAIL: the Vendor chip must be removed" }).toEqual([defaultChip]);
      await rh.expectGridRowCount(live.length, "FAIL: removing the chip must restore every live invoice");
      Logger.success(`Vendor OR filter (${expected} rows) and chip removal verified`);
    });

    await test.step("Invoice Date: inclusive range, From only, Until only, a later range, and a reversed range", async () => {
      await rh.openFilterPanel();
      await rh.setDateRange(seedUs, seedUs);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.invoiceDate, `${seedChip}${fp.dateRangeSeparator}${seedChip}`));
      let rows = await rh.getGridRows();
      expect(rows.length, "FAIL: the seed day must return rows").toBeGreaterThan(0);
      expect(rows.every(r => dateOf(r) === seed.invoiceDateIso), "FAIL: only rows of that day").toBe(true);
      expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: inclusive range keeps the seed").toBe(true);
      Logger.success(`Inclusive range: ${rows.length} row(s)`);

      await rh.resetFilters();
      await rh.setDateRange(seedUs, null);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.invoiceDate, `${fp.fromChipPrefix}${seedChip}`));
      rows = await rh.getGridRows();
      expect(rows.length, "FAIL: From-only must return rows").toBeGreaterThan(0);
      expect(rows.every(r => dateOf(r) !== null && dateOf(r) >= seed.invoiceDateIso), "FAIL: From-only keeps dates on or after the start").toBe(true);
      expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: From-only keeps the seed").toBe(true);
      Logger.success(`From only: ${rows.length} row(s)`);

      await rh.resetFilters();
      await rh.setDateRange(null, seedUs);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.invoiceDate, `${fp.untilChipPrefix}${seedChip}`));
      rows = await rh.getGridRows();
      expect(rows.length, "FAIL: Until-only must return rows").toBeGreaterThan(0);
      expect(rows.every(r => dateOf(r) !== null && dateOf(r) <= seed.invoiceDateIso), "FAIL: Until-only keeps dates on or before the end").toBe(true);
      expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: Until-only keeps the seed").toBe(true);
      Logger.success(`Until only: ${rows.length} row(s)`);

      await rh.resetFilters();
      const fromIso = addDaysIso(seed.invoiceDateIso, 1);
      const toIso = addDaysIso(seed.invoiceDateIso, hub.laterRangeDays);
      await rh.setDateRange(isoToUsDate(fromIso), isoToUsDate(toIso));
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.invoiceDate, `${isoToChipDate(fromIso)}${fp.dateRangeSeparator}${isoToChipDate(toIso)}`));
      rows = await rh.getGridRows();
      expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: later range must exclude the seed").toBe(false);
      if (rows.length) expect(rows.every(r => dateOf(r) >= fromIso && dateOf(r) <= toIso), "FAIL: rows inside the range").toBe(true);
      else await expect(rh.emptyStateTitle, "FAIL: an empty later range shows the empty state").toBeVisible();
      Logger.success(`Later range: ${rows.length} row(s), seed excluded`);

      await rh.resetFilters();
      const afterIso = addDaysIso(seed.invoiceDateIso, 1);
      const beforeIso = addDaysIso(seed.invoiceDateIso, -1);
      await rh.setDateRange(isoToUsDate(afterIso), isoToUsDate(beforeIso));
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.invoiceDate, `${isoToChipDate(afterIso)}${fp.dateRangeSeparator}${isoToChipDate(beforeIso)}`));
      await rh.expectGridRowCount(0, "FAIL: a To date before the From date must match nothing");
      await expect(rh.emptyStateTitle, "FAIL: reversed range shows the empty state").toBeVisible();
      await rh.resetFilters();
      Logger.success("Reversed range is accepted and matches nothing");
    });

    await test.step("Payment Status options; Blank and Reconcile Needed", async () => {
      await rh.openFilterPanel();
      for (const opt of fp.paymentStatusOptions) {
        await expect(rh.filterOption(SN.paymentStatus, opt), `FAIL: Payment Status option "${opt}"`).toBeAttached();
      }
      await rh.applySingleFilter(SN.paymentStatus, fp.blankOption);
      let rows = await rh.getGridRows();
      expect(rows.length, "FAIL: Blank must return rows").toBeGreaterThan(0);
      expect(rows.every(r => r.payment_status === null), "FAIL: Blank -> empty status only").toBe(true);
      expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: Blank keeps the seed").toBe(true);
      await rh.filterOption(SN.paymentStatus, fp.blankOption).uncheck();
      await rh.tickFilterOption(SN.paymentStatus, fp.reconcileNeededOption);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toContain(rh.chipText(SN.paymentStatus, fp.reconcileNeededOption));
      const expected = nonArchived(apiRows).filter(r => String(r.payment_status).toLowerCase() === hub.paymentStatusValues.reconcileNeeded).length;
      await rh.expectGridRowCount(expected, `FAIL: Reconcile Needed must show the ${expected} reconcile-needed invoice(s) the API lists`);
      rows = await rh.getGridRows();
      expect(rows.every(r => String(r.payment_status).toLowerCase() === hub.paymentStatusValues.reconcileNeeded), "FAIL: only reconcile_needed rows").toBe(true);
      if (expected === 0) await expect(rh.emptyStateTitle, "FAIL: empty state when nothing matches").toBeVisible();
      Logger.success(`Blank and Reconcile Needed (${expected}) verified`);
      await rh.resetFilters();
    });

    await test.step("Archived = True shows only archived rows; Archived = False shows only live rows", async () => {
      await rh.chipRemoveButton(fp.defaultChip.section).click();
      await rh.tickFilterOption(fp.defaultChip.section, fp.archivedOptions.true);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toEqual([rh.chipText(fp.defaultChip.section, fp.archivedOptions.true)]);
      let rows = await rh.getGridRows();
      expect(rows.length, "FAIL: archived invoices must exist").toBeGreaterThan(0);
      expect(rows.every(r => r.is_archived === true), "FAIL: only archived rows").toBe(true);
      Logger.success(`Archived = True: ${rows.length} row(s)`);
      await rh.resetFilters();

      await rh.chipRemoveButton(fp.defaultChip.section).click();
      await rh.tickFilterOption(fp.defaultChip.section, fp.archivedOptions.false);
      await rh.applyFilters();
      await expect.poll(() => rh.appliedChips()).toEqual([defaultChip]);
      await rh.expectGridRowCount(nonArchived(apiRows).length, "FAIL: Archived = False must show every live invoice");
      rows = await rh.getGridRows();
      expect(rows.every(r => r.is_archived === false), "FAIL: only live rows").toBe(true);
      Logger.success(`Archived = False: ${rows.length} row(s)`);
      await rh.resetFilters();
    });

    await test.step("Clear unticks pending choices and keeps only the default; x closes the panel", async () => {
      await rh.openFilterPanel();
      await rh.tickFilterOption(SN.vendor, seed.vendor);
      await expect(rh.applyButton).toBeEnabled();
      await rh.clearButton.click();
      await expect(rh.filterOption(SN.vendor, seed.vendor), "FAIL: Clear must untick").not.toBeChecked();
      await expect(rh.applyButton, "FAIL: Apply disabled after Clear").toBeDisabled();
      // Verified 2026-12-01: Clear also hides the default "Archived: False" chip, yet archived rows stay hidden.
      const chipsAfter = await rh.appliedChips();
      Logger.info(`Applied chips after Clear: ${JSON.stringify(chipsAfter)}`);
      expect(chipsAfter.filter(c => c !== defaultChip), "FAIL: Clear must leave no non-default filter").toEqual([]);
      const rows = await rh.getGridRows();
      expect(rows.length, "FAIL: default view must show rows").toBeGreaterThan(0);
      expect(rows.every(r => r.is_archived === false), "FAIL: default hides archived rows").toBe(true);
      await rh.closeFilterPanel();
      Logger.success("Clear and close verified");
    });
  });

  test("TC613 @regression @reconciliationHub : RH-04 Sort, pin, group, Table settings and saved views", async ({ page }) => {
    restoreLayout = true;
    const gc = hub.gridControls;
    const ts = hub.tableSettings;
    const seedApi = await rh.getSeedRow(seed.invoiceNumber);
    const byText = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });

    // Verified 2026-12-01: the sort is saved on project_id but orders rows by the displayed project name.
    await test.step("Sort cycles asc -> desc -> off and is saved", async () => {
      for (const order of gc.sortOrders) {
        const body = await rh.clickHeaderButton(gc.sortColumn, HB.sort.cssClass);
        expect(body.config.__defaultConfig.sorting.columns, `FAIL: sort ${order} must be saved`).toEqual([{ prop: gc.sortColumnKey, order }]);
        const texts = (await rh.columnCellTexts(gc.sortColumn)).filter(Boolean);
        expect(texts.length, "FAIL: sorted column must render cells").toBeGreaterThan(1);
        const expected = [...texts].sort(byText);
        expect(texts, `FAIL: "${gc.sortColumn}" cells must be ${order}`).toEqual(order === "asc" ? expected : expected.reverse());
        Logger.success(`Sorted ${order}: ${texts.slice(0, 3).join(" | ")}`);
      }
      const off = await rh.clickHeaderButton(gc.sortColumn, HB.sort.cssClass);
      expect(off.config.__defaultConfig.sorting.columns, "FAIL: third click must clear the sort").toEqual([]);
      Logger.success("Sort cleared on the third click");
    });

    await test.step("Group by Job Type shows one group per job type; removing it is saved", async () => {
      const labels = [...new Set((await rh.getGridRows()).map(r => gc.jobTypeLabels[r.job_type]))];
      expect(labels.length, "FAIL: rows must have at least one job type").toBeGreaterThan(0);
      const grouped = await rh.clickHeaderButton(gc.groupColumn, HB.group.cssClass);
      expect(grouped.config.__defaultConfig.grouping, "FAIL: grouping must be saved").toEqual([gc.groupColumnKey]);
      await expect(rh.groupChip(gc.groupColumn), "FAIL: grouping chip").toBeVisible();
      for (const label of labels) {
        await expect(rh.gridText(label).filter({ visible: true }), `FAIL: group "${label}"`).not.toHaveCount(0);
      }
      const ungrouped = await rh.removeGrouping(gc.groupColumn);
      expect(ungrouped.config.__defaultConfig.grouping, "FAIL: grouping removal must be saved").toEqual([]);
      await expect(rh.groupChip(gc.groupColumn)).toBeHidden();
      Logger.success(`Grouping verified: ${labels.join(", ")}`);
    });

    await test.step("Table settings: Hide / Show save at once", async () => {
      await rh.openTableSettings();
      await rh.clickTableSettingsSaving(`${ts.hidePrefix}${ts.hideColumn}`);
      await expect(rh.columnHeader(ts.hideColumn), "FAIL: hidden column must leave the grid").toHaveCount(0);
      await expect(rh.tsButton(`${ts.showPrefix}${ts.hideColumn}`)).toBeVisible();
      await rh.clickTableSettingsSaving(`${ts.showPrefix}${ts.hideColumn}`);
      await expect(rh.columnHeader(ts.hideColumn), "FAIL: shown column must return").toBeVisible();
      await rh.closeTableSettings();
      Logger.success("Hide / Show verified");
    });

    await test.step("Table settings: Cancel discards a staged rename and a staged section without saving", async () => {
      const puts = [];
      const onRequest = r => { if (r.url().includes(hub.api.viewConfig) && r.method() !== "GET") puts.push(`${r.method()} ${r.url()}`); };
      page.on("request", onRequest);
      try {
        await rh.openTableSettings();
        await rh.displayNameInput(ts.renameColumn).fill(ts.renameTo);
        await rh.tsButton(ts.addSection).click();
        await expect(rh.tableSettings.getByText(ts.unsavedChanges, { exact: true }), "FAIL: changes must be staged as unsaved").toBeVisible();
        await expect(rh.tsButton(ts.saveChanges), "FAIL: Save changes enables for staged changes").toBeEnabled();
        await rh.tsButton(ts.cancel).click();
        await expect(rh.tableSettings, "FAIL: Cancel must close Table settings").toBeHidden({ timeout: hub.timeouts.ui });
        await rh.openTableSettings();
        await expect(rh.displayNameInput(ts.renameColumn), "FAIL: Cancel must discard the rename").toHaveValue(ts.renameColumn);
        await expect(rh.tableSettings.getByText(ts.unsavedChanges, { exact: true }), "FAIL: nothing staged after Cancel").toHaveCount(0);
        await expect(rh.tsButton(ts.saveChanges), "FAIL: Save changes disabled after Cancel").toBeDisabled();
        await rh.closeTableSettings();
      } finally {
        page.off("request", onRequest);
      }
      expect(puts, "FAIL: Cancel must not save anything").toEqual([]);
      await rh.forceGridFullWidth();
      const headers = await rh.headerTexts();
      await rh.restoreGridWidth();
      expect(headers, "FAIL: the grid keeps the original header").toContain(ts.renameColumn);
      expect(headers, "FAIL: the discarded name must not reach the grid").not.toContain(ts.renameTo);
      Logger.success("Table settings Cancel discards staged changes");
    });

    await test.step("Saved view: save, reset, re-apply, delete", async () => {
      const name = `${hub.viewPopover.viewNamePrefix}${Date.now()}`;
      await rh.applySingleFilter(SN.property, hub.seed.propertyName);
      await rh.closeFilterPanel();
      const body = await rh.saveView(name);
      const saved = body.config.views.find(v => v.name === name);
      expect(saved, "FAIL: view must be saved").toBeTruthy();
      expect(saved.config.filters.property_id.value, "FAIL: view must keep the property filter").toEqual([String(seedApi.property_id)]);
      await expect(rh.viewPopover, "FAIL: popover closes after saving").toBeHidden();
      await rh.openViewPopover();
      await expect(rh.savedViewItem(name), "FAIL: saved view listed").toBeVisible();
      await rh.viewResetToDefault.click();
      await expect(rh.viewPopover).toBeHidden();
      await rh.resetFilters();
      await rh.closeFilterPanel();
      expect(new Set((await rh.getGridRows()).map(r => r.property_id)).size, "FAIL: reset must show every property").toBeGreaterThan(1);
      await rh.openViewPopover();
      await rh.selectSavedView(name);
      await expect.poll(async () => (await rh.getGridRows()).every(r => String(r.property_id) === String(seedApi.property_id)), { message: "FAIL: selecting the view must re-apply its filter" }).toBe(true);
      await rh.deleteView(name);
      expect(((await rh.getViewConfig()).views || []).some(v => v.name === name), "FAIL: view must be deleted").toBe(false);
      Logger.success(`Saved view "${name}" verified`);
    });

    await test.step("Pin moves a column to the left and unpin is saved", async () => {
      const pinned = await rh.clickHeaderButton(gc.pinColumn, HB.pin.cssClass);
      expect(pinned.config.__defaultConfig.columnPins[gc.pinColumnKey], "FAIL: pin must be saved").toBe(gc.pinnedValue);
      const headers = await rh.headerTexts();
      expect(headers[0], "FAIL: pinned column must become the first column").toBe(gc.pinColumn);
      const unpinned = await rh.clickHeaderButton(gc.pinColumn, HB.pin.cssClass);
      expect(unpinned.config.__defaultConfig.columnPins[gc.pinColumnKey], "FAIL: unpin must be saved").toBeNull();
      Logger.success("Pin / unpin verified");
    });

    await test.step("Table settings: rename + Save changes, then the per-column reset", async () => {
      await rh.openTableSettings();
      await rh.displayNameInput(ts.renameColumn).fill(ts.renameTo);
      await expect(rh.tsButton(ts.saveChanges), "FAIL: Save changes enables after a rename").toBeEnabled();
      const saved = await rh.clickTableSettingsSaving(ts.saveChanges);
      expect(saved.labels[ts.renameColumnKey], "FAIL: new label must be saved").toBe(ts.renameTo);
      await rh.expectToast(ts.savedToastTitle, ts.savedToastMessage);
      await expect(rh.tableSettings, "FAIL: drawer stays open after Save changes").toBeVisible();
      await expect(rh.tsButton(ts.saveChanges)).toBeDisabled();
      await rh.closeTableSettings();
      expect((await rh.getViewConfig()).columnLabels[ts.renameColumnKey], "FAIL: label must persist").toBe(ts.renameTo);
      await rh.openTableSettings();
      await expect(rh.displayNameInput(ts.renameColumn), "FAIL: reopened drawer must show the new name").toHaveValue(ts.renameTo);
      await rh.tsButton(`${ts.resetLabelPrefix}${ts.renameColumn}`).click();
      await expect(rh.displayNameInput(ts.renameColumn)).toHaveValue(ts.renameColumn);
      const reset = await rh.clickTableSettingsSaving(ts.saveChanges);
      expect(reset.labels[ts.renameColumnKey], "FAIL: label reset must be saved").toBeNull();
      await rh.closeTableSettings();
      Logger.success("Rename / per-column reset verified");
    });

    await test.step("Table settings: Reset to organization default is staged, then saved", async () => {
      await rh.openTableSettingsAfterSave();
      await rh.displayNameInput(ts.renameColumn).fill(ts.renameTo);
      await rh.clickTableSettingsSaving(ts.saveChanges);
      await rh.closeTableSettings();
      await rh.openTableSettingsAfterSave();
      await expect(rh.tsButton(ts.resetToOrgDefault), "FAIL: reset link must show once the layout differs").toBeVisible();
      await rh.tsButton(ts.resetToOrgDefault).click();
      await expect(rh.tableSettings.getByText(ts.unsavedChanges, { exact: true }), "FAIL: reset must be staged as unsaved").toBeVisible();
      await expect(rh.displayNameInput(ts.renameColumn), "FAIL: reset restores the default name").toHaveValue(ts.renameColumn);
      const reset = await rh.clickTableSettingsSaving(ts.saveChanges);
      expect(reset.labels[ts.renameColumnKey], "FAIL: organization reset must clear the label").toBeNull();
      await rh.closeTableSettings();
      await rh.reloadHub();
      // Added 2026-12-02 (insert-only). CI read "RH Job Type" back right after the reset although the reset PUT
      // itself carried labels.job_type = null (asserted just above). MCP-verified live (same user, headed, same
      // rename → Save → Reset to organization default → Save → reload sequence): the null PUT answers 200 and
      // every GET /api/table-view-config over the next 20s returns columnLabels {} — no other test saves this
      // label (this test's earlier Cancel step discards its rename and asserts zero PUTs). So the CI read was stale, not a lost reset.
      // Wait (max 60s, never throws) for the read to catch up; the original assertion below is unchanged and
      // still fails if the label genuinely persists.
      await expect
        .poll(async () => (await rh.getViewConfig()).columnLabels?.[ts.renameColumnKey], {
          timeout: 60000,
          intervals: [1000, 2000, 3000],
        })
        .toBeUndefined()
        .catch(() => Logger.info("TC613: label still present after 60s — asserting current state"));
      expect((await rh.getViewConfig()).columnLabels[ts.renameColumnKey], "FAIL: label must be gone").toBeUndefined();
      Logger.success("Reset to organization default verified");
    });
  });

  test("TC614 @regression @reconciliationHub : RH-05 Export (filtered and searched), row selection and bulk-archive Cancel", async ({ page }) => {
    restoreLayout = true;

    await test.step("Export downloads the filtered grid as CSV", async () => {
      await rh.applySingleFilter(SN.property, seed.propertyName);
      await rh.closeFilterPanel();
      const grid = await rh.getGridRows();
      const csv = await rh.exportCsv();
      expect(csv.fileName, "FAIL: export file name").toBe(hub.export.fileName);
      expect(csv.header, "FAIL: CSV columns = grid columns").toEqual(hub.columns);
      expect(csv.rows.length, "FAIL: CSV rows = grid rows").toBe(grid.length);
      const col = name => csv.header.indexOf(name);
      const seedRow = csv.rows.find(r => r[col(CC.number)] === seed.invoiceNumber);
      expect(seedRow, "FAIL: CSV must contain the seed invoice").toBeTruthy();
      expect(seedRow[col(CC.property)], "FAIL: CSV Property").toBe(seed.propertyName);
      expect(seedRow[col(CC.pmsPropertyId)], "FAIL: CSV PMS Property ID").toBe(seed.pmsPropertyId);
      expect(seedRow[col(CC.project)], "FAIL: CSV Project").toBe(seed.projectName);
      expect(seedRow[col(CC.job)].trim(), "FAIL: CSV Job").toBe(seed.jobName);
      expect(seedRow[col(CC.vendor)], "FAIL: CSV Vendor").toBe(seed.vendor);
      expect(seedRow[col(CC.title)], "FAIL: CSV Title").toBe(seed.invoiceTitle);
      expect(seedRow[col(CC.invoiceDate)], "FAIL: CSV Invoice Date").toBe(isoToUsDate(seed.invoiceDateIso));
      expect(seedRow[col(CC.amount)], "FAIL: CSV Amount").toBe(seed.csv.amount);
      await rh.resetFilters();
      await rh.closeFilterPanel();
      Logger.success(`Filtered export verified (${csv.rows.length} rows)`);
    });

    await test.step("Export respects the search box", async () => {
      await rh.search(seed.invoiceNumber);
      await rh.expectGridRowCount(1, "FAIL: search must isolate the seed invoice before exporting");
      const csv = await rh.exportCsv();
      expect(csv.rows.length, "FAIL: a searched export must contain only the matching row").toBe(1);
      const [row] = csv.rows;
      const value = name => row[csv.header.indexOf(name)];
      expect(value(CC.number), "FAIL: CSV Number").toBe(seed.invoiceNumber);
      expect(value(CC.amount), "FAIL: CSV Amount is the raw number").toBe(seed.csv.amount);
      for (const name of [CC.paidAmount, CC.paymentStatus, CC.referenceNumber, CC.remarks]) {
        expect(value(name), `FAIL: CSV "${name}" must be empty`).toBe(seed.csv.empty);
      }
      await rh.clearSearch();
      Logger.success("Searched export verified");
    });

    await test.step("Selecting one row swaps the toolbar; select-all checks every row", async () => {
      const [firstRow] = await rh.getGridRows();
      await rh.selectRowFor(firstRow.invoice_number);
      await expect(rh.archiveButton).toBeVisible();
      await rh.expectToolbarActive(false, "FAIL: toolbar must fade out while a row is selected");
      expect(await rh.headerCheckbox.evaluate(e => e.indeterminate), "FAIL: indeterminate select-all").toBe(true);
      await rh.unselectRowFor(firstRow.invoice_number);
      await rh.expectToolbarActive(true, "FAIL: toolbar back after unticking");
      await rh.headerCheckbox.check({ force: true });
      expect(await rh.rowCheckboxes.evaluateAll(cs => cs.length > 0 && cs.every(c => c.checked)), "FAIL: select-all must tick every row").toBe(true);
      await rh.headerCheckbox.uncheck({ force: true });
      expect(await rh.rowCheckboxes.evaluateAll(cs => cs.every(c => !c.checked)), "FAIL: untick-all must clear every row").toBe(true);
      Logger.success("Selection verified");
    });

    await test.step("Bulk Archive -> Cancel archives nothing", async () => {
      const before = (await rh.getGridRows()).length;
      const deletes = [];
      const onRequest = r => { if (r.url().includes(hub.api.bulkDelete) && r.method() === "POST") deletes.push(r.url()); };
      page.on("request", onRequest);
      const [rowA, rowB] = await rh.getGridRows();
      await rh.selectRowFor(rowA.invoice_number);
      await rh.selectRowFor(rowB.invoice_number);
      await rh.openBulkArchive();
      await rh.expectBulkArchiveWarnings([rowA, rowB]);
      await rh.bulkDialog.getByRole("button", { name: hub.bulkArchive.cancel, exact: true }).click();
      await expect(rh.bulkDialog).toBeHidden();
      page.off("request", onRequest);
      expect(deletes, "FAIL: Cancel must not call the archive API").toEqual([]);
      // App PR #1614: Cancel only closes the confirm; both rows stay ticked (verified live 2026-12-08).
      await expect.poll(() => rh.rowCheckboxes.evaluateAll(cs => cs.filter(c => c.checked).length), { message: "FAIL: Cancel keeps both rows selected" }).toBe(2);
      await rh.unselectRowFor(rowA.invoice_number);
      await rh.unselectRowFor(rowB.invoice_number);
      await rh.expectToolbarActive(true, "FAIL: toolbar back after unticking both rows");
      expect((await rh.getGridRows()).length, "FAIL: rows unchanged").toBe(before);
      Logger.success("Bulk archive Cancel verified");
    });
  });

  test("TC615 @regression @reconciliationHub : RH-06 Mark as Paid — cancel/reset, validations, then a successful payment with a past date", async ({ page }) => {
    test.setTimeout(600000);
    const mp = hub.markAsPaid;
    const seedApi = await rh.getSeedRow(seed.invoiceNumber);
    const amountText = money(seedApi.invoice_amount);

    await test.step("Summary, defaults, Cancel and x reset the form (no API call)", async () => {
      await rh.search(seed.invoiceNumber);
      await rh.expectGridRowCount(1, "FAIL: seed invoice");
      const posts = [];
      const onRequest = r => {
        if (!r.url().includes(hub.api.birdRows) || r.method() !== "POST") return;
        try {
          const body = JSON.parse(r.postData() || "{}");
          if (body?.data?.action === hub.api.markPaidAction) posts.push(r.url());
        } catch { /* ignore */ }
      };
      page.on("request", onRequest);
      await rh.openMarkAsPaid();
      const d = rh.markPaidDialog;
      await expect(d, "FAIL: vendor").toContainText(hub.seed.vendor);
      await expect(d, "FAIL: invoice #").toContainText(seed.invoiceNumber);
      await expect(d, "FAIL: invoice date").toContainText(await rh.browserLocaleDate(seedApi.invoice_date));
      await expect(d, "FAIL: amount").toContainText(amountText);
      await expect(rh.markPaidField(mp.labels.paidAmount)).toHaveAttribute("placeholder", amountText);
      await expect(rh.markPaidDateButton, "FAIL: Payment Date defaults to today").toHaveValue(await rh.browserTodayUs());
      await rh.markPaidField(mp.labels.paidAmount).fill(mp.draftAmount);
      await rh.markPaidField(mp.labels.referenceNumber).fill(mp.draftReference);
      await rh.markPaidButton(mp.cancel).click();
      await rh.expectMarkPaidClosed();
      await rh.openMarkAsPaid();
      await expect(rh.markPaidField(mp.labels.paidAmount), "FAIL: amount reset").toHaveValue("");
      await expect(rh.markPaidField(mp.labels.referenceNumber), "FAIL: reference reset").toHaveValue("");
      await expect(rh.markPaidDateButton, "FAIL: date reset").toHaveValue(await rh.browserTodayUs());
      await rh.markPaidCloseIcon.click();
      await rh.expectMarkPaidClosed();
      page.off("request", onRequest);
      expect(posts, "FAIL: Cancel / x must not call the payment API").toEqual([]);
      Logger.success("Cancel / x verified");
    });

    await test.step("Validations: blank, mismatch, zero, negative, non-numeric, future dates, field lengths", async () => {
      const posts = [];
      const onRequest = r => {
        if (!r.url().includes(hub.api.birdRows) || r.method() !== "POST") return;
        try {
          const body = JSON.parse(r.postData() || "{}");
          if (body?.data?.action === hub.api.markPaidAction) posts.push(r.url());
        } catch { /* ignore */ }
      };
      page.on("request", onRequest);
      await rh.openMarkAsPaid();
      const d = rh.markPaidDialog;
      const amount = rh.markPaidField(mp.labels.paidAmount);
      const mismatch = `${mp.errors.mismatchPrefix}${amountText}`;
      // Each invalid value is checked right after a mismatch, so the "invalid" error is always freshly shown.
      const expectMismatch = async () => {
        await amount.fill(mp.mismatchAmount);
        await rh.markPaidButton(mp.confirm).click();
        await expect(d, "FAIL: mismatch error").toContainText(mismatch);
        await expect(d, "FAIL: the invalid-amount error must clear for a valid number").not.toContainText(mp.errors.invalidAmount);
      };
      const expectInvalid = async (typed, label, shown) => {
        await amount.fill("");
        await amount.pressSequentially(typed);
        if (shown !== undefined) await expect(amount, `FAIL: ${label} input shows as`).toHaveValue(shown);
        await rh.markPaidButton(mp.confirm).click();
        await expect(d, `FAIL: ${label} amount error`).toContainText(mp.errors.invalidAmount);
        Logger.info(`${label} amount rejected`);
      };
      await rh.markPaidButton(mp.confirm).click();
      await expect(d, "FAIL: blank amount error").toContainText(mp.errors.invalidAmount);
      await expectMismatch();
      await expectInvalid(mp.zeroAmount, "zero");
      await expectMismatch();
      await expectInvalid(mp.negativeAmount, "negative", mp.negativeShown);
      await expectMismatch();
      await expectInvalid(mp.nonNumericAmount, "non-numeric", "");
      await rh.markPaidDateButton.click();
      await expect(rh.calendar, "FAIL: date picker opens").toBeVisible();
      await expect(rh.calendarNext, "FAIL: next month must be disabled (max = today)").toBeDisabled();
      const lastDay = await page.evaluate(() => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate() === t.getDate(); });
      if (!lastDay) expect(await rh.disabledCalendarDays(), "FAIL: days after today must be disabled").toBeGreaterThan(0);
      await rh.closeMarkPaidCalendar();
      await expect(rh.markPaidField(mp.labels.referenceNumber)).toHaveAttribute("maxlength", String(mp.referenceMaxLength));
      await expect(rh.markPaidField(mp.labels.remarks)).toHaveAttribute("maxlength", String(mp.remarksMaxLength));
      await rh.markPaidField(mp.labels.referenceNumber).fill(hub.fillChars.reference.repeat(mp.overflowLength.reference));
      await rh.markPaidField(mp.labels.remarks).fill(hub.fillChars.remarks.repeat(mp.overflowLength.remarks));
      expect((await rh.markPaidField(mp.labels.referenceNumber).inputValue()).length, "FAIL: reference capped").toBe(mp.referenceMaxLength);
      expect((await rh.markPaidField(mp.labels.remarks).inputValue()).length, "FAIL: remarks capped").toBe(mp.remarksMaxLength);
      await rh.markPaidButton(mp.cancel).click();
      await rh.expectMarkPaidClosed();
      page.off("request", onRequest);
      expect(posts, "FAIL: invalid input must never call the payment API").toEqual([]);
      await rh.clearSearch();
      Logger.success("Validations verified");
    });

    await test.step("Successful payment with a past date on a new invoice removes it from the hub", async () => {
      const runTag = `${Date.now()}`;
      const title = `${hub.newInvoice.titlePrefix}${runTag}`;
      const { ids, jobId } = await rh.createConfirmedInvoicesOnSeedJob(1, runTag);
      await rh.approveOnBehalf(jobId, ids);
      await rh.expectInvoiceStatus(jobId, ids[0], hub.newInvoice.approvedStatus);
      await rh.openFromLeftPanel();
      await rh.search(title);
      await rh.expectGridRowCount(1, "FAIL: the new approved invoice must be in the hub");
      const [row] = await rh.getGridRows();
      expect(row.payment_status, "FAIL: new invoice has no payment status").toBeNull();
      await rh.openMarkAsPaid();
      const reference = `${mp.referencePrefix}${runTag}`;
      await rh.markPaidField(mp.labels.paidAmount).fill(String(hub.newInvoice.amount));
      const paymentDate = await rh.pickPastPaymentDate(mp.pastPaymentDay);
      await rh.markPaidField(mp.labels.referenceNumber).fill(reference);
      await rh.markPaidField(mp.labels.remarks).fill(mp.remarks);
      const [res] = await Promise.all([
        page.waitForResponse(r => {
          if (!r.url().includes(hub.api.birdRows) || r.request().method() !== "POST") return false;
          try {
            const body = JSON.parse(r.request().postData() || "{}");
            return body?.table_name === "invoice_reconciliation"
              && body?.data?.action === hub.api.markPaidAction
              && Number(body?.context_data?.invoice_id) === ids[0];
          } catch {
            return false;
          }
        }, { timeout: hub.timeouts.ui }),
        rh.markPaidButton(mp.confirm).click(),
      ]);
      expect(res.status(), "FAIL: payment API must return 200").toBe(200);
      const body = await res.json();
      await rh.expectToast(mp.toastTitle, fillTemplate(mp.toastMessage, { invoiceNumber: body.invoiceNumber }));
      const sent = JSON.parse(res.request().postData());
      const payment = sent.data || {};
      Logger.info(`Payment sent: $${payment.paidAmount} on ${payment.paymentDate}, ref ${payment.referenceNumber} -> success ${body.success}`);
      expect(body.success, "FAIL: payment API success").toBe(true);
      expect(body.invoiceNumber, "FAIL: payment API invoice number").toBe(row.invoice_number);
      expect(payment.paidAmount, "FAIL: sent amount").toBe(hub.newInvoice.amount);
      expect(payment.paymentDate, "FAIL: sent payment date must be the past date picked").toBe(paymentDate.iso);
      expect(payment.referenceNumber, "FAIL: sent reference").toBe(reference);
      expect(payment.remarks, "FAIL: sent remarks").toBe(mp.remarks);
      await rh.expectMarkPaidClosed();
      await rh.search(title);
      await rh.expectGridRowCount(0, "FAIL: a paid invoice must leave the hub");
      const inv = (await rh.getJobInvoices(jobId)).find(r => Number(r.id) === ids[0]);
      expect(inv.payment_status, "FAIL: invoice must be paid").toBe(mp.paidStatus);
      expect(Number(inv.paid_amount), "FAIL: paid amount stored").toBe(hub.newInvoice.amount);
      expect(inv.payment_ref_number, "FAIL: reference stored").toBe(reference);
      Logger.success(`Invoice #${ids[0]} paid ($${hub.newInvoice.amount}, ${paymentDate.iso}) and removed from the hub`);
    });
  });

  test("TC616 @regression @reconciliationHub : RH-07 Bulk archive Confirm archives the selected invoices", async ({ page }) => {
    test.setTimeout(600000);
    restoreLayout = true;
    const b = hub.bulkArchive;
    const fp = hub.filterPanel;
    const runTag = `${Date.now()}`;
    const title = `${hub.newInvoice.titlePrefix}${runTag}`;
    const count = 2;

    const { ids, jobId } = await test.step("Create and approve two invoices on the seed job", async () => {
      const created = await rh.createConfirmedInvoicesOnSeedJob(count, runTag);
      await rh.approveOnBehalf(created.jobId, created.ids);
      Logger.success(`Invoices ${created.ids.join(", ")} approved`);
      return created;
    });

    await test.step("Select both and archive", async () => {
      await rh.openFromLeftPanel();
      await rh.search(title);
      await rh.expectGridRowCount(count, "FAIL: both new invoices must be in the hub");
      await rh.headerCheckbox.check({ force: true });
      await rh.openBulkArchive();
      await rh.expectBulkArchiveWarnings(await rh.getGridRows());
      const [res] = await Promise.all([
        page.waitForResponse(r => r.url().includes(hub.api.bulkDelete) && r.request().method() === "POST", { timeout: hub.timeouts.ui }),
        rh.bulkDialog.getByRole("button", { name: b.confirm, exact: true }).click(),
      ]);
      expect(res.status(), "FAIL: archive API must return 200").toBe(200);
      const body = await res.json();
      await rh.expectToast(b.toastTitle, rh.bulkToast(count));
      const sent = JSON.parse(res.request().postData());
      Logger.info(`Archive sent ids ${sent.row_ids.join(", ")} -> deleted ${body.deleted}`);
      expect([...sent.row_ids].sort(), "FAIL: archive must send both ids").toEqual([...ids].sort());
      expect(body.deleted, "FAIL: archived count").toBe(count);
      await rh.search(title);
      await rh.expectGridRowCount(0, "FAIL: archived invoices must leave the default view");
      await rh.expectToolbarActive(true, "FAIL: toolbar back after archiving");
      Logger.success("Bulk archive verified");
    });

    await test.step("Archived = True shows them without actions or selection", async () => {
      await rh.openFilterPanel();
      await rh.chipRemoveButton(fp.defaultChip.section).click();
      await rh.tickFilterOption(fp.defaultChip.section, fp.archivedOptions.true);
      await rh.applyFilters();
      await rh.closeFilterPanel();
      await rh.search(title);
      await rh.expectGridRowCount(count, "FAIL: both must show as archived");
      expect((await rh.getGridRows()).every(r => r.is_archived === true), "FAIL: rows must be archived").toBe(true);
      expect(await rh.rowCheckboxes.evaluateAll(cs => cs.length > 0 && cs.every(c => c.disabled)), "FAIL: archived rows not selectable").toBe(true);
      // App PR #1614: the hub hides its own actions on archived rows; only the grid's Delete stays, and the server
      // refuses it ("No active invoices found to archive for the selected rows.", Close only; verified live 2026-12-08).
      await expect(rh.allRowActionButtons, "FAIL: archived rows offer only Delete").toHaveCount(count);
      await expect(rh.rowAction("delete"), "FAIL: one Delete per archived row").toHaveCount(count);
      Logger.success(`Invoices ${ids.join(", ")} (job ${jobId}) archived`);
    });
  });

  test("TC617 @regression @reconciliationHub : RH-08 Only approved invoices reach the hub; approver sees it, vendor has no access", async ({ page, browser }) => {
    test.setTimeout(600000);
    const runTag = `${Date.now()}`;
    const title = `${hub.newInvoice.titlePrefix}${runTag}`;
    let created;

    await test.step("A Pending Approval invoice is not listed", async () => {
      created = await rh.createConfirmedInvoicesOnSeedJob(1, runTag);
      await rh.expectInvoiceStatus(created.jobId, created.ids[0], hub.newInvoice.pendingStatus);
      await rh.openFromLeftPanel();
      await rh.search(title);
      await rh.expectGridRowCount(0, "FAIL: a pending invoice must not be in the hub");
      await expect(rh.emptyStateTitle).toBeVisible();
      Logger.success(`Pending invoice #${created.ids[0]} is not listed`);
    });

    await test.step("After approval it is listed with an empty status and both actions", async () => {
      await rh.approveOnBehalf(created.jobId, created.ids);
      await rh.openFromLeftPanel();
      await rh.search(title);
      await rh.expectGridRowCount(1, "FAIL: the approved invoice must be in the hub");
      expect((await rh.getGridRows())[0].payment_status, "FAIL: empty payment status").toBeNull();
      await expect(rh.allRowActionButtons, "FAIL: exactly View Invoice, Mark as Paid and Delete").toHaveCount(hub.rowActions.emptyStatusActionCount);
      await expect(rh.viewInvoiceButtons).toHaveCount(1);
      await expect(rh.markAsPaidButtons).toHaveCount(1);
      await expect(rh.rowAction("delete")).toHaveCount(1);
      Logger.success(`Approved invoice #${created.ids[0]} is listed`);
    });

    await test.step("Approver: a different user of the same organization sees the nav item and the invoice", async () => {
      const ownerEmail = await rh.signedInUserEmail();
      const ownerOrg = (await rh.getCurrentOrganization()).name;
      const ctx = await browser.newContext({ storageState: hub.roles.approverSession });
      try {
        const approver = new ReconciliationHubPage(await ctx.newPage());
        await approver.gotoDashboard();
        expect((await approver.getCurrentOrganization()).name, "FAIL: approver must be in the owner's organization").toBe(ownerOrg);
        const approverEmail = await approver.signedInUserEmail();
        expect(approverEmail, "FAIL: the approver session must be a different user than the owner").not.toBe(ownerEmail);
        Logger.info(`Owner ${maskEmail(ownerEmail)}, approver ${maskEmail(approverEmail)} in "${ownerOrg}"`);
        const labels = (await approver.navLabels.allInnerTexts()).map(t => t.trim()).filter(Boolean);
        expect(labels.indexOf(hub.leftPanel.label), "FAIL: approver must see the hub at the same position").toBe(hub.leftPanel.position);
        await approver.openFromLeftPanel();
        await approver.search(title);
        await approver.expectGridRowCount(1, "FAIL: approver must see the invoice");
        await expect(approver.viewInvoiceButtons).toHaveCount(1);
        await expect(approver.markAsPaidButtons).toHaveCount(1);
        Logger.success("Approver access verified");
      } finally {
        await ctx.close();
      }
    });

    await test.step("Vendor: no nav item, the hub URL redirects away, and the hub API returns no invoices", async () => {
      const ctx = await browser.newContext({ storageState: hub.roles.vendorSession });
      try {
        const vp = await ctx.newPage();
        await vp.goto(process.env.BASE_URL, { waitUntil: "domcontentloaded" });
        await vp.waitForURL(u => u.pathname.startsWith(hub.roles.vendorLandingPath), { timeout: hub.timeouts.slow });
        await ensureLeftPanelExpanded(vp);
        const vendorNav = new ReconciliationHubPage(vp);
        await expect(vendorNav.navLabels.filter({ visible: true }), "FAIL: vendor nav must render").not.toHaveCount(0, { timeout: hub.timeouts.ui });
        const labels = (await vendorNav.navLabels.allInnerTexts()).map(t => t.trim());
        Logger.info(`Vendor nav: ${labels.join(" | ")}`);
        expect(labels, "FAIL: vendor must not see Reconciliation Hub").not.toContain(hub.leftPanel.label);

        await vp.goto(`${vendorNav.baseUrl}${hub.path}`, { waitUntil: "domcontentloaded" });
        await vp.waitForURL(u => u.pathname.startsWith(hub.roles.vendorLandingPath), { timeout: hub.timeouts.slow });
        expect(new URL(vp.url()).pathname, "FAIL: a vendor opening the hub URL must be redirected away").not.toBe(hub.path);
        Logger.info(`Vendor opening ${hub.path} lands on ${new URL(vp.url()).pathname}`);

        const rows = await vendorNav.getApiRows();
        expect(rows.length, "FAIL: the hub API must return no invoices to a vendor").toBe(0);
        expect(rows.some(r => r.invoice_number === seed.invoiceNumber), "FAIL: the vendor must not receive the seed invoice").toBe(false);
        Logger.success("Vendor has no hub access (nav, URL and API)");
      } finally {
        await ctx.close();
      }
    });

    await test.step("Cleanup: archive the invoice this test created", async () => {
      const archived = await rh.archiveRowsMatching(title);
      expect(archived, "FAIL: cleanup must archive the test invoice").toBe(1);
      Logger.success("Test invoice archived (single-invoice toast verified)");
    });
  });
});
