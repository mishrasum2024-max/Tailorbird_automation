const { expect } = require("@playwright/test");
const { Logger } = require("./logger");

/**
 * Invoice Date is now required before "Confirm Invoice" enables on the owner-side Invoice
 * Details page (/jobs/{jobId}/invoices/{invoiceId}).
 *
 * MCP-verified 2026-12-01 on job 4304, draft invoice #40633:
 *  - The field is a Mantine DatePickerInput: <p>Invoice Date:</p> followed by
 *    <button data-dates-input="true"> showing a "Select invoice date" placeholder span when empty.
 *  - Picking a day sends PUT /api/bird-table/cells {"columnName":"invoice_date", ...} and Confirm
 *    Invoice turns enabled straight away. Clearing the date disables Confirm again.
 *  - Once set, the button shows the date text (e.g. "December 1, 2026") instead of the placeholder.
 *
 * Safe to call from any invoice-confirm flow:
 *  - Date already set   -> no change, returns true.
 *  - Field not rendered -> no change, returns false (older layout / a different invoice screen),
 *    so callers that never had this field keep working exactly as before.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ timeout?: number }} [options] how long to wait for the field to render
 * @returns {Promise<boolean>} true when the invoice has a date after the call
 */
async function ensureInvoiceDateSet(page, { timeout = 15000 } = {}) {
  const trigger = page
    .getByText("Invoice Date:", { exact: true })
    .first()
    .locator(
      'xpath=following-sibling::*[1]//button[@data-dates-input="true"]'
    );
  // 2026-12-09: Invoice Date is now an <input> (Mantine DateInput), not a button — pick the date
  // from its calendar. null means the older button layout is shown, so the code below handles it.
  const pickedFromCalendar = await ensureInvoiceDateSetFromCalendar(page, { timeout });
  if (pickedFromCalendar !== null) return pickedFromCalendar;

  const present = await trigger
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
  if (!present) {
    Logger.info("[InvoiceDate] Invoice Date field not shown — skipping.");
    return false;
  }
  // A non-draft (submitted/approved) invoice renders the field read-only — never touch it.
  if (!(await trigger.isEnabled().catch(() => false))) {
    Logger.info("[InvoiceDate] Invoice Date field is read-only — skipping.");
    return false;
  }

  const isEmpty = async () =>
    (await trigger.locator(".mantine-DatePickerInput-placeholder").count()) >
    0;
  if (!(await isEmpty())) {
    Logger.info(
      `[InvoiceDate] Already set to "${(await trigger.innerText()).trim()}".`
    );
    return true;
  }

  Logger.step("Setting Invoice Date to today");
  const saved = page
    .waitForResponse(
      r =>
        r.request().method() === "PUT" &&
        r.url().includes("/api/bird-table/cells") &&
        (r.request().postData() || "").includes('"columnName":"invoice_date"'),
      { timeout: 20000 }
    )
    .catch(() => null);

  // TC24 TC368 headed run: right after a grid amount edit, the first click only blurred the still-open
  // cell editor and the calendar never opened. Re-click the field until the calendar is showing.
  const todayBtn = page
    .locator('[data-dates-dropdown="true"]:visible button[data-today="true"]')
    .first();
  await expect(async () => {
    if (!(await todayBtn.isVisible())) {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
    }
    await expect(todayBtn).toBeVisible({ timeout: 3000 });
  }, "FAIL: Invoice Date calendar must open").toPass({ timeout: 30000 });
  await todayBtn.click();

  const res = await saved;
  if (res) {
    expect(res.status(), "FAIL: Invoice Date must be saved").toBeLessThan(300);
  }
  await expect
    .poll(isEmpty, {
      message: "FAIL: Invoice Date still empty after picking today",
      timeout: 10000,
    })
    .toBe(false);
  Logger.success(
    `[InvoiceDate] Set to "${(await trigger.innerText()).trim()}".`
  );
  return true;
}

/**
 * Sets Invoice Date by picking today in the field's calendar — the date is never typed in.
 *
 * MCP-verified 2026-12-09 on job 4304, draft invoice #42340: the field is now a Mantine DateInput —
 * <p>Invoice Date:</p> followed by <input data-dates-input="true" placeholder="Select invoice date">,
 * whose value is "" while no date is set (the old button + placeholder span are gone). Clicking it
 * opens the same calendar as before: [data-dates-dropdown="true"] with a button[data-today="true"].
 * Confirm Invoice stays disabled until a date is set.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ timeout?: number }} [options] how long to wait for the field to render
 * @returns {Promise<boolean|null>} true when the invoice has a date after the call; false when the
 *   field is not shown or is read-only; null when the older button layout is shown instead (left to
 *   ensureInvoiceDateSet's button flow)
 */
async function ensureInvoiceDateSetFromCalendar(page, { timeout = 15000 } = {}) {
  const label = page.getByText("Invoice Date:", { exact: true }).first();
  const field = label.locator(
    'xpath=following-sibling::*[1]//input[@data-dates-input="true"]'
  );
  const olderButton = label.locator(
    'xpath=following-sibling::*[1]//button[@data-dates-input="true"]'
  );

  const shown = await field
    .or(olderButton)
    .first()
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
  if (!shown) {
    Logger.info("[InvoiceDate] Invoice Date field not shown — skipping.");
    return false;
  }
  if (!(await field.isVisible().catch(() => false))) return null;

  // A non-draft (submitted/approved) invoice renders the field read-only — never touch it.
  if (!(await field.isEditable().catch(() => false))) {
    Logger.info("[InvoiceDate] Invoice Date field is read-only — skipping.");
    return false;
  }

  const currentValue = async () =>
    (await field.inputValue().catch(() => "")).trim();
  if (await currentValue()) {
    Logger.info(`[InvoiceDate] Already set to "${await currentValue()}".`);
    return true;
  }

  Logger.step("Setting Invoice Date to today from the calendar");
  const saved = page
    .waitForResponse(
      r =>
        r.request().method() === "PUT" &&
        r.url().includes("/api/bird-table/cells") &&
        (r.request().postData() || "").includes('"columnName":"invoice_date"'),
      { timeout: 20000 }
    )
    .catch(() => null);

  // Same guard as the button flow: a click right after a grid edit can only blur the open cell
  // editor, so re-click the field until the calendar is showing.
  const todayBtn = page
    .locator('[data-dates-dropdown="true"]:visible button[data-today="true"]')
    .first();
  await expect(async () => {
    if (!(await todayBtn.isVisible())) {
      await field.scrollIntoViewIfNeeded();
      await field.click();
    }
    await expect(todayBtn).toBeVisible({ timeout: 3000 });
  }, "FAIL: Invoice Date calendar must open").toPass({ timeout: 30000 });
  await todayBtn.click();

  const res = await saved;
  if (res) {
    expect(res.status(), "FAIL: Invoice Date must be saved").toBeLessThan(300);
  }
  await expect
    .poll(currentValue, {
      message: "FAIL: Invoice Date still empty after picking today in the calendar",
      timeout: 10000,
    })
    .not.toBe("");
  Logger.success(
    `[InvoiceDate] Set to "${await currentValue()}" from the calendar.`
  );
  return true;
}

/**
 * Fills the Invoice Details "Title:" field (placeholder "Enter title") when it is empty.
 *
 * MCP-verified 2026-12-01 on job 4304, draft invoice #40633: fill + Tab sends
 * PUT /api/bird-table/cells {"columnName":"title", ...} and the value survives a reload.
 *
 *  - Title already set  -> left untouched (flows that set their own title keep it), returns true.
 *  - Field not rendered -> no change, returns false.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ title?: string, timeout?: number }} [options]
 * @returns {Promise<boolean>} true when the invoice has a title after the call
 */
async function ensureInvoiceTitleSet(
  page,
  { title = `Auto Invoice ${Date.now()}`, timeout = 15000 } = {}
) {
  const input = page.getByPlaceholder("Enter title", { exact: true }).first();

  const present = await input
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
  if (!present) {
    Logger.info("[InvoiceTitle] Title field not shown — skipping.");
    return false;
  }

  if (!(await input.isEditable().catch(() => false))) {
    Logger.info("[InvoiceTitle] Title field is read-only — skipping.");
    return false;
  }
  const current = (await input.inputValue()).trim();
  if (current) {
    Logger.info(`[InvoiceTitle] Already set to "${current}".`);
    return true;
  }

  Logger.step(`Setting invoice Title to "${title}"`);
  const saved = page
    .waitForResponse(
      r =>
        r.request().method() === "PUT" &&
        r.url().includes("/api/bird-table/cells") &&
        (r.request().postData() || "").includes('"columnName":"title"'),
      { timeout: 20000 }
    )
    .catch(() => null);

  await input.fill(title);
  await input.press("Tab");

  const res = await saved;
  if (res) {
    expect(res.status(), "FAIL: invoice Title must be saved").toBeLessThan(300);
  }
  await expect(input, "FAIL: invoice Title not kept").toHaveValue(title, {
    timeout: 10000,
  });
  Logger.success(`[InvoiceTitle] Set to "${title}".`);
  return true;
}

/**
 * Fills the Invoice Details header fields needed before Confirm Invoice: Title (if empty) and
 * Invoice Date (if empty). Each part is skipped when already set or not shown.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ title?: string, timeout?: number }} [options]
 */
async function ensureInvoiceTitleAndDateSet(page, options = {}) {
  await ensureInvoiceTitleSet(page, options);
  const dated = await ensureInvoiceDateSet(page, { timeout: options.timeout });
  if (dated) await reloadIfConfirmStale(page);
}

/**
 * Batch run 2026-12-01 (TC19 TC609, TC24 TC368–370): Title, Date, vendor and amount were all saved,
 * yet Confirm Invoice stayed disabled for 45s. MCP check on the same draft (#40644): after a fresh
 * load Confirm was enabled, and setting the date on a freshly loaded page enables it in ~0.2s — the
 * button state goes stale when the line amount/vendor were edited in the same page session.
 * Reconciliation Hub's working flow reloads after saving for the same reason. So: give Confirm a
 * few seconds, and if it is still disabled, reload once (all fields are already saved server-side).
 */
async function reloadIfConfirmStale(page) {
  const confirm = page
    .getByRole("button", { name: /^confirm invoice$/i })
    .first();
  if (!(await confirm.isVisible().catch(() => false))) return;
  const enabled = await expect(confirm)
    .toBeEnabled({ timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  if (enabled) return;

  Logger.info(
    "[InvoiceDate] Confirm Invoice still disabled after Title/Date saved — reloading once."
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await confirm.waitFor({ state: "visible", timeout: 80000 }).catch(() => {});
}

module.exports = {
  ensureInvoiceDateSet,
  ensureInvoiceDateSetFromCalendar,
  ensureInvoiceTitleSet,
  ensureInvoiceTitleAndDateSet,
};
