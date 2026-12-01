require("dotenv").config();

const { test, expect } = require("@playwright/test");
const { Logger } = require("../utils/logger");
const { ReconcileDrawerPage } = require("../pages/reconcileDrawerPage");
const drawerData = require("../fixture/reconcileDrawer.json");

const D = drawerData.drawer;
const J = drawerData.jobSelector;

test.use({
  storageState: drawerData.sessionFile,
  video: "retain-on-failure",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
});

// Runs as the reconciliation user of "Big 4 Properties" (RECON_USER_EMAIL / RECON_USER_PASSWORD in .env).
// The session file is created or refreshed in beforeAll; every test is independent and read-only.
test.describe("Reconciliation Hub - Reconcile Invoice drawer", () => {
  test.describe.configure({ timeout: 300000 });

  let drawer;

  test.beforeAll(async ({ browser }) => {
    await ReconcileDrawerPage.ensureSession(browser);
  });

  test.beforeEach(async ({ page }) => {
    drawer = new ReconcileDrawerPage(page);
    await drawer.openHub();
    drawer.startWriteMonitor();
  });

  const expectNoWrites = async () => {
    await test.step("Nothing was saved", async () => {
      expect(drawer.stopWriteMonitor(), "FAIL: the pencil tool must not send any write request").toEqual([]);
    });
  };

  test("TC619 @regression @reconciliationHub @reconcileDrawer : RC-01 Pencil row actions and the Reconcile Invoice drawer in its initial state", async () => {
    const { row, detail } = await drawer.requireInvoice(1);
    const hubRow = await drawer.getHubRow(row.id);

    await test.step("Row shows only the pencil and archive actions", async () => {
      await drawer.searchInvoice(row.invoice_number);
      await drawer.expectReconcileRowActions();
    });

    const loaded = await test.step("Pencil opens the drawer", async () => {
      const body = await drawer.openDrawer(row.id);
      await expect(drawer.drawerClose, "FAIL: drawer close button").toBeVisible();
      Logger.success("Drawer open with its close button");
      return body;
    });

    await test.step("PMS message alert", async () => {
      await drawer.expectPmsMessage(loaded.invoice);
    });

    await test.step("Section titles and Project Details before a job is chosen", async () => {
      await drawer.expectTexts([D.sections.project, D.sections.invoice, D.sections.scope, D.labels.job], "drawer layout");
      await expect(drawer.jobInput, "FAIL: Job placeholder").toHaveAttribute("placeholder", D.placeholders.job);
      await drawer.expectProjectDetailsBeforeJob(loaded.invoice);
    });

    await test.step("Invoice Details match the hub list row", async () => {
      await drawer.expectInvoiceDetails(hubRow, loaded.invoice);
    });

    await test.step("Invoice Scope Details: alert, columns, disabled line selects, amounts, disabled Reconcile", async () => {
      await drawer.expectInitialScope(loaded.details);
    });

    await test.step("PMS Payable header fields and line items match the payable", async () => {
      await drawer.expectPayable(loaded.pmsPayable);
    });

    await test.step("Close the drawer", async () => {
      await drawer.closeWith("button");
    });

    Logger.info(`Invoice ${detail.invoice.invoice_number} checked`);
    await expectNoWrites();
  });

  test("TC620 @regression @reconciliationHub @reconcileDrawer : RC-02 Job dropdown lists the property's approved jobs by type and filters by text", async () => {
    const { row, detail } = await drawer.requireInvoice(1);
    const jobs = await drawer.getApprovedJobs(detail.invoice.property_id);
    expect(jobs.length, `FAIL: precondition - "${drawerData.propertyName}" must have at least one approved job`).toBeGreaterThan(0);
    const expectedLabels = jobs.map(job => drawer.jobLabel(job));
    Logger.info(`Approved jobs on the property: ${jobs.length}`);

    await drawer.searchInvoice(row.invoice_number);
    await drawer.openDrawer(row.id);

    await test.step("Every approved job is offered once with its type badge", async () => {
      await drawer.openDropdown(drawer.jobInput);
      const labels = await drawer.readJobOptionLabels();
      expect([...labels].sort(), "FAIL: job options must equal the approved jobs").toEqual([...expectedLabels].sort());
      for (const job of jobs) {
        const label = drawer.jobLabel(job);
        await expect(drawer.jobOptionBadge(label, J.groupLabels[job.job_type]), `FAIL: "${label}" must carry the "${J.groupLabels[job.job_type]}" badge`).toHaveCount(1);
      }
      Logger.success(`Job dropdown lists ${labels.length} job(s) with matching type badges`);
    });

    await test.step("One group per job type", async () => {
      const types = [...new Set(jobs.map(job => job.job_type))];
      for (const type of types) {
        await expect(drawer.group(J.groupLabels[type]), `FAIL: group "${J.groupLabels[type]}"`).toBeVisible();
        Logger.info(`Group "${J.groupLabels[type]}" shown`);
      }
      Logger.success(`${types.length} job-type group(s) shown`);
    });

    await test.step("Typing filters the jobs", async () => {
      const narrowing = jobs.map(job => job.title).find(title => expectedLabels.filter(l => l.toLowerCase().includes(title.toLowerCase())).length < jobs.length);
      const term = narrowing ?? jobs[0].title;
      const expected = expectedLabels.filter(label => label.toLowerCase().includes(term.toLowerCase()));
      await drawer.jobInput.fill(term);
      await expect.poll(async () => (await drawer.readJobOptionLabels()).sort(), { message: `FAIL: options for "${term}"`, timeout: drawerData.timeouts.ui }).toEqual([...expected].sort());
      Logger.success(`"${term}" leaves ${expected.length} of ${jobs.length} job(s)`);
      await drawer.jobInput.fill(J.noMatchTerm);
      await expect(drawer.options, "FAIL: an unknown term must leave no option").toHaveCount(0);
      Logger.success(`"${J.noMatchTerm}" leaves no option`);
    });

    await test.step("Escape closes the dropdown and leaves the Job empty", async () => {
      await drawer.jobInput.fill("");
      await drawer.page.keyboard.press("Escape");
      await expect(drawer.listbox, "FAIL: dropdown must close").toBeHidden();
      await expect(drawer.jobInput, "FAIL: Job stays empty").toHaveValue("");
      await expect(drawer.reconcileButton, "FAIL: Reconcile stays disabled").toBeDisabled();
      Logger.success("Escape closed the dropdown; Job empty, Reconcile disabled");
    });

    await drawer.closeWith("escape");
    await expectNoWrites();
  });

  test("TC621 @regression @reconciliationHub @reconcileDrawer : RC-03 Non Contract job: vendor, GL and unit options and the Reconcile button state", async () => {
    const { row, detail } = await drawer.requireInvoice(1);
    const chosen = await drawer.requireJob(row.id, detail.invoice.property_id, J.jobTypes.nonContract, d => (d.budgetItemOptions || []).length > 0, "a Non Contract job with GL options");
    const vendors = await drawer.getJson(drawerData.api.vendors);
    const vendorLabel = vendor => (vendor.vendor_id ? drawer.fill(drawerData.formats.nameWithCode, { name: vendor.name, code: vendor.vendor_id }) : vendor.name);
    const invoiceVendor = vendors.find(vendor => vendor.id === detail.invoice.invoice_vendor_org_id);

    await drawer.searchInvoice(row.invoice_number);
    await drawer.openDrawer(row.id);
    await drawer.selectJob(row.id, chosen.label, chosen.job.id);

    await test.step("Project Details switch to Non Contract mode", async () => {
      await expect(drawer.sectionField(D.sections.project, D.labels.contractNumber), "FAIL: Contract # is hidden for a Non Contract job").toHaveCount(0);
      await expect(drawer.vendorInput, "FAIL: Vendor becomes a dropdown").toBeVisible();
      await expect(drawer.vendorInput, "FAIL: Vendor is pre-filled with the invoice vendor").toHaveValue(invoiceVendor ? vendorLabel(invoiceVendor) : "");
      await drawer.expectTexts(D.nonContractColumns, "Non Contract columns");
      await drawer.expectLineAmounts(D.placeholders.gl, chosen.detail.details);
      Logger.success("Project Details in Non Contract mode");
    });

    await test.step("Vendor options match the vendor list", async () => {
      await drawer.openDropdown(drawer.vendorInput);
      expect((await drawer.readOptionTexts()).sort(), "FAIL: vendor options").toEqual(vendors.map(vendorLabel).map(t => t.replace(/\s+/g, " ").trim()).sort());
      Logger.success(`Vendor dropdown lists ${vendors.length} vendor(s)`);
      await drawer.closeDropdown();
    });

    const line = drawer.lineRows(D.placeholders.gl);
    const glInput = drawer.lineInput(line, D.placeholders.gl);
    const unitInput = drawer.lineInput(line, D.placeholders.unit);
    const glOptions = chosen.detail.budgetItemOptions;

    await test.step("GL options carry their GL number", async () => {
      await drawer.openDropdown(glInput);
      const texts = await drawer.readOptionTexts();
      expect(texts, "FAIL: one GL option per budget item").toHaveLength(glOptions.length);
      for (const item of glOptions) {
        const gl = item.subtitle ? drawer.fill(drawerData.formats.hashCode, { code: item.subtitle }) : "";
        expect(texts.some(t => t.includes(item.label) && t.includes(gl)), `FAIL: GL option "${item.label}" ${gl}`).toBe(true);
      }
      Logger.success(`GL dropdown lists ${glOptions.length} option(s) with GL numbers`);
      await drawer.closeDropdown();
    });

    await test.step("Unit options match the property units", async () => {
      await drawer.openDropdown(unitInput);
      expect((await drawer.readOptionTexts()).sort(), "FAIL: unit options").toEqual(chosen.detail.unitOptions.map(u => u.name).sort());
      Logger.success(`Unit dropdown lists ${chosen.detail.unitOptions.length} unit(s)`);
      await drawer.closeDropdown();
    });

    await test.step("Reconcile is disabled until vendor and GL are set; unit is optional", async () => {
      await drawer.expectReconcileState(false, D.hints.nonContract);
      if (!invoiceVendor) {
        await drawer.openDropdown(drawer.vendorInput);
        await drawer.option(vendorLabel(vendors.find(v => v.name))).click();
        await expect(drawer.listbox).toBeHidden();
      }
      const item = glOptions.find(option => option.label);
      await drawer.chooseLineOption(line, D.placeholders.gl, item.label);
      const selected = item.subtitle ? `${item.label}${D.glSelectedSeparator}${drawer.fill(drawerData.formats.hashCode, { code: item.subtitle })}` : item.label;
      await expect(glInput, "FAIL: chosen GL shows its number").toHaveValue(selected);
      Logger.info(`GL chosen: "${selected}"`);
      await drawer.expectReconcileState(true);
      await drawer.clearInput(D.placeholders.vendor);
      await drawer.expectReconcileState(false, D.hints.nonContract);
      Logger.success("Reconcile state follows vendor and GL");
    });

    await drawer.closeWith("escape");
    await expectNoWrites();
  });

  test("TC622 @regression @reconciliationHub @reconcileDrawer : RC-04 Unit Interior job: contract, vendor, scope and unit options and the Reconcile button state", async () => {
    const { row, detail } = await drawer.requireInvoice(1);
    const chosen = await drawer.requireJob(row.id, detail.invoice.property_id, J.jobTypes.unitInterior, d => (d.contractOptions || []).length > 0, "a Unit Interior job with contract lines");
    const contracts = chosen.detail.contractOptions;
    const jobOption = (detail.jobOptions || []).find(option => option.id === chosen.job.id);

    await drawer.searchInvoice(row.invoice_number);
    await drawer.openDrawer(row.id);
    await drawer.selectJob(row.id, chosen.label, chosen.job.id);

    await test.step("Project Details show the job's contract and vendor", async () => {
      await drawer.expectSectionValues(D.sections.project, {
        [D.labels.contractNumber]: String(jobOption ? jobOption.contract_number : chosen.job.id),
        [D.labels.vendor]: chosen.job.vendor_name
          ? chosen.job.vendor_id ? drawer.fill(drawerData.formats.nameWithHashCode, { name: chosen.job.vendor_name, code: chosen.job.vendor_id }) : chosen.job.vendor_name
          : D.emptyValue,
      });
      await drawer.expectTexts(D.unitInteriorColumns, "Unit Interior columns");
      Logger.success("Project Details show the contract and vendor");
    });

    const line = drawer.lineRows(D.placeholders.scope);
    const scopeInput = drawer.lineInput(line, D.placeholders.scope);
    const unitInput = drawer.lineInput(line, D.placeholders.unitInteriorUnit);

    await test.step("Scope and unit options come from the job's contract lines", async () => {
      await drawer.openDropdown(scopeInput);
      expect((await drawer.readOptionTexts()).sort(), "FAIL: scope options").toEqual([...new Set(contracts.map(c => c.scope_name))].sort());
      await drawer.closeDropdown();
      await drawer.openDropdown(unitInput);
      expect((await drawer.readOptionTexts()).sort(), "FAIL: unit options").toEqual(contracts.map(c => c.unit_name).sort());
      await drawer.closeDropdown();
      Logger.success(`Scope options: ${new Set(contracts.map(c => c.scope_name)).size}, unit options: ${contracts.length}`);
    });

    await test.step("Scope alone keeps Reconcile disabled; scope and unit enable it and fill the budget item", async () => {
      await drawer.expectReconcileState(false, D.hints.contract);
      const contract = contracts.find(c => c.scope_name && c.unit_name);
      expect(contract, "FAIL: precondition - a contract line with both scope and unit must exist").toBeTruthy();
      await drawer.chooseLineOption(line, D.placeholders.scope, contract.scope_name);
      await drawer.expectReconcileState(false, D.hints.contract);
      await drawer.chooseLineOption(line, D.placeholders.unitInteriorUnit, contract.unit_name);
      await expect(line, "FAIL: budget item fills in from the contract").toContainText(contract.budget_item_name);
      Logger.info(`Scope "${contract.scope_name}", unit "${contract.unit_name}" → budget item "${contract.budget_item_name}"`);
      await drawer.expectReconcileState(true);
      Logger.success("Reconcile enabled once scope and unit are set");
    });

    await test.step("Clearing the job returns the drawer to its initial state", async () => {
      await drawer.clearInput(D.placeholders.job);
      await expect(drawer.selectJobAlert, "FAIL: 'select a job' alert returns").toBeVisible();
      await drawer.expectInitialScope(detail.details);
    });

    await drawer.closeWith("outside");
    await expectNoWrites();
  });

  test("TC623 @regression @reconciliationHub @reconcileDrawer : RC-05 Every line needs a GL; the drawer closes without saving and reopens clean", async () => {
    const minimum = drawerData.minimumLineItemsForMultiLineCase;
    const { row, detail } = await drawer.requireInvoice(minimum);
    const chosen = await drawer.requireJob(row.id, detail.invoice.property_id, J.jobTypes.nonContract, d => (d.budgetItemOptions || []).length > 0, "a Non Contract job with GL options");
    const item = chosen.detail.budgetItemOptions.find(option => option.label);

    await drawer.searchInvoice(row.invoice_number);
    await drawer.openDrawer(row.id);
    await drawer.selectJob(row.id, chosen.label, chosen.job.id);

    await test.step("A GL on some lines keeps Reconcile disabled; all lines enable it", async () => {
      await expect(drawer.vendorInput, "FAIL: precondition - the invoice vendor must be pre-filled (matched to a vendor)").not.toHaveValue("", { timeout: drawerData.timeouts.ui });
      const lines = await drawer.lineRows(D.placeholders.gl).all();
      expect(lines.length, "FAIL: one row per invoice line").toBe(detail.details.length);
      const [lastLine, ...otherLines] = [...lines].reverse();
      for (const line of otherLines) {
        await drawer.chooseLineOption(line, D.placeholders.gl, item.label);
        await drawer.expectReconcileState(false, D.hints.nonContract);
      }
      Logger.info(`GL set on ${otherLines.length} of ${lines.length} line(s) - still disabled`);
      await drawer.chooseLineOption(lastLine, D.placeholders.gl, item.label);
      await drawer.expectReconcileState(true);
      Logger.success(`GL set on all ${lines.length} line(s) - enabled`);
    });

    await test.step("Closing refreshes the grid and reopening starts clean", async () => {
      const [refresh] = await Promise.all([
        drawer.page.waitForResponse(r => r.url().includes(drawerData.api.hubListMarker) && r.request().method() === "GET", { timeout: drawerData.timeouts.ui }),
        drawer.closeWith("button"),
      ]);
      expect(refresh.status(), "FAIL: closing the drawer refreshes the hub").toBe(200);
      for (const method of ["escape", "outside"]) {
        await drawer.openDrawer(row.id);
        await expect(drawer.jobInput, "FAIL: Job starts empty on reopen").toHaveValue("");
        await drawer.expectInitialScope(detail.details);
        await drawer.closeWith(method);
      }
      Logger.success("Drawer reopens clean after button, Escape and outside-click closes");
    });

    await expectNoWrites();
  });

  test("TC624 @regression @reconciliationHub @reconcileDrawer : RC-06 Reconcile sends the chosen job, vendor and GL in its pre-flight check (request aborted, nothing saved)", async () => {
    const { row, detail } = await drawer.requireInvoice(1);
    const chosen = await drawer.requireJob(row.id, detail.invoice.property_id, J.jobTypes.nonContract, d => (d.budgetItemOptions || []).length > 0, "a Non Contract job with GL options");
    const item = chosen.detail.budgetItemOptions.find(option => option.label);
    const pf = drawerData.preflight;

    await drawer.searchInvoice(row.invoice_number);
    await drawer.openDrawer(row.id);
    await drawer.selectJob(row.id, chosen.label, chosen.job.id);

    await test.step("Choose a GL on every line so Reconcile is enabled", async () => {
      await expect(drawer.vendorInput, "FAIL: precondition - the invoice vendor must be pre-filled (matched to a vendor)").not.toHaveValue("", { timeout: drawerData.timeouts.ui });
      for (const line of await drawer.lineRows(D.placeholders.gl).all()) await drawer.chooseLineOption(line, D.placeholders.gl, item.label);
      await drawer.expectReconcileState(true);
    });

    const sent = await test.step("Reconcile sends the pre-flight check (aborted before it reaches the server)", async () => {
      const body = await drawer.reconcileWithPreflightAborted();
      Logger.info(`Pre-flight: mode ${body.payload?.mode}, job ${body.payload?.job_id}, vendor ${body.payload?.vendor_id}, ${body.payload?.lines?.length} line(s)`);
      return body;
    });

    await test.step("The pre-flight body carries the invoice, job, vendor and one GL per line", async () => {
      expect(sent.table_name, "FAIL: pre-flight table").toBe(pf.tableName);
      expect(Number(sent.context_data.invoice_id), "FAIL: pre-flight context invoice").toBe(Number(row.id));
      expect(sent.payload.mode, "FAIL: pre-flight mode").toBe(pf.nonContractMode);
      expect(Number(sent.payload.invoice_id), "FAIL: pre-flight invoice").toBe(Number(row.id));
      expect(Number(sent.payload.job_id), "FAIL: pre-flight job").toBe(Number(chosen.job.id));
      expect(Number(sent.payload.vendor_id), "FAIL: pre-flight vendor must be the invoice vendor").toBe(Number(detail.invoice.invoice_vendor_org_id));
      expect(sent.payload.lines.map(l => Number(l.invoiceDetailId)).sort(), "FAIL: one pre-flight line per invoice line").toEqual(detail.details.map(d => Number(d.invoice_detail_id)).sort());
      expect(sent.payload.lines.every(l => Number(l.budgetItemId) === Number(item.value ?? item.id)), `FAIL: every line must carry GL "${item.label}"`).toBe(true);
      Logger.success("Pre-flight body matches the drawer choices");
    });

    await test.step("The invoice is still reconcile-needed", async () => {
      expect((await drawer.getHubRow(row.id)).payment_status, "FAIL: an aborted reconcile must leave the invoice untouched").toBe(drawerData.hub.reconcileNeededStatus);
      Logger.success(`Invoice ${row.invoice_number} is still ${drawerData.hub.reconcileNeededStatus}`);
    });

    await drawer.closeWith("escape");
    await test.step("Only the aborted pre-flight was attempted", async () => {
      expect(drawer.stopWriteMonitor(), "FAIL: the only write attempted must be the aborted pre-flight check").toEqual([`POST ${drawerData.api.preflight}`]);
    });
  });
});
