/**
 * Table settings → "Save for everyone" helpers (BirdTable SettingsDrawer).
 *
 * MCP-verified 2026-11-25 (headed, CapEx → Table → Table settings):
 *  - Since app commit 65add7db4 (2026-11-16, "Add confirmation modal for saving column settings
 *    organization-wide") the drawer's "Save for everyone" button sends NO request. It opens a
 *    confirm modal — title "Save for everyone", text "These column settings will be saved for
 *    everyone in your organization.", buttons "Cancel" / "Save for everyone". Only confirming it
 *    sends PUT /api/table-view-config?labels=1 (200). Callers that only clicked the drawer button
 *    waited 60s for a PUT that never came (TC559 CI failure), and closing the drawer afterwards
 *    discarded the change (labels cleanup silently did nothing).
 *  - The organization save also carries `columnOrder` when the drawer draft's order differs from
 *    the org's (e.g. this user has a personal column order), which would share that personal order
 *    with everyone. "Reset to organization default" only resets the DRAFT (labels/order/sections)
 *    to the org version — nothing is saved — so resetting first makes the save carry the label only.
 */
const { expect } = require("@playwright/test");
const { Logger } = require("./logger");
const { healingLocator } = require("./locatorHealer");

function tableSettingsDrawer(page) {
  return page
    .getByRole("dialog")
    .filter({ has: page.getByText("Table settings", { exact: true }) })
    .first();
}

function saveForEveryoneConfirmModalStrategies(page) {
  return [
    {
      name: "dialog has 'saved for everyone in your organization' (visible)",
      locator: page
        .getByRole("dialog")
        .filter({ hasText: /saved for everyone in your organization/i })
        .locator("visible=true"),
    },
    {
      name: "dialog(name=Save for everyone) without Table settings (visible)",
      locator: page
        .getByRole("dialog", { name: "Save for everyone" })
        .filter({ hasNot: page.getByText("Table settings", { exact: true }) })
        .locator("visible=true"),
    },
  ];
}

/** Resets the open drawer's DRAFT to the organization version (saves nothing). */
async function resetDraftToOrgDefault(page) {
  const reset = healingLocator([
    {
      name: "drawer → button(Reset to organization default)",
      locator: tableSettingsDrawer(page).getByRole("button", {
        name: "Reset to organization default",
      }),
    },
    {
      name: "visible button(Reset to organization default)",
      locator: page
        .getByRole("button", { name: "Reset to organization default" })
        .locator("visible=true"),
    },
  ]).first();
  if (await reset.isVisible().catch(() => false)) {
    await reset.click();
    Logger.info(
      'Table settings: "Reset to organization default" (draft only) so the save carries labels only'
    );
    return true;
  }
  return false;
}

/**
 * After the drawer's "Save for everyone" click: confirms the modal (if shown) and returns the
 * PUT /api/table-view-config?labels=1 response, or null when no modal appeared. The status is
 * asserted against `expectStatus` (200 by default; pass null when the caller asserts it itself,
 * e.g. a save the server must reject with 400).
 */
async function confirmSaveForEveryoneIfAsked(
  page,
  { timeout = 80000, expectStatus = 200 } = {}
) {
  const modal = healingLocator(saveForEveryoneConfirmModalStrategies(page)).first();
  const shown = await modal
    .waitFor({ state: "visible", timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (!shown) return null;
  const putDone = page.waitForResponse(
    res =>
      res.url().includes("/api/table-view-config") &&
      res.url().includes("labels=1") &&
      res.request().method() === "PUT",
    { timeout }
  );
  const confirm = healingLocator([
    {
      name: "modal → button(Save for everyone)",
      locator: modal.getByRole("button", { name: "Save for everyone", exact: true }),
    },
    {
      name: "modal → last button",
      locator: modal.getByRole("button").last(),
    },
  ]).first();
  await expect(async () => {
    if (await modal.isVisible().catch(() => false)) await confirm.click({ timeout: 10000 });
    await expect(modal).toBeHidden({ timeout: 10000 });
  }, 'FAIL: "Save for everyone" confirmation must close after confirming').toPass({
    timeout: 60000,
    intervals: [1000, 2000],
  });
  const res = await putDone;
  if (expectStatus !== null) {
    expect(res.status(), "FAIL: PUT /api/table-view-config labels (save for everyone)").toBe(
      expectStatus
    );
  }
  Logger.info(`Table settings: "Save for everyone" confirmed → PUT ${res.status()}`);
  return res;
}

module.exports = { resetDraftToOrgDefault, confirmSaveForEveryoneIfAsked, tableSettingsDrawer };
