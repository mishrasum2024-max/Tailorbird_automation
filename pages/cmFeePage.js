const { expect } = require('@playwright/test');
const { Logger } = require('../utils/logger');
const { cmFeeLocators } = require('../locators/cmFeeLocator');

class CMFeePage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;
    }

    loc() {
        return cmFeeLocators(this.page);
    }

    // ── Open / close ─────────────────────────────────────────────────────────────

    async openCmFeeConfiguration() {
        const loc = this.loc();
        Logger.step('Opening CM Fee Configuration dialog...');
        await expect(loc.cmFeeConfigButton).toBeVisible({ timeout: 15000 });
        await loc.cmFeeConfigButton.click();
        await expect(loc.cmFeeDialog).toBeVisible({ timeout: 15000 });
        Logger.success('CM Fee Configuration dialog opened');
    }

    async closeCmFeeViaCancel() {
        const loc = this.loc();
        Logger.step('Closing CM Fee Configuration dialog via Cancel...');
        await loc.cmFeeCancelButton.click();
        await expect(loc.cmFeeDialog).not.toBeVisible({ timeout: 8000 });
        Logger.success('Dialog closed via Cancel');
    }

    // ── UI assertions ────────────────────────────────────────────────────────────

    async assertDialogUiElements() {
        const loc = this.loc();
        Logger.step('Asserting CM Fee Configuration dialog UI elements...');

        await expect(loc.cmFeeDialog).toBeVisible();
        await expect(loc.cmFeeHeading).toBeVisible();
        await expect(loc.cmFeeHeading).toHaveText('Edit CM Fee Configuration');

        await expect(loc.cmFeeEnabledCheckbox).toBeVisible();

        await expect(loc.cmFeePercentageInput).toBeVisible();
        await expect(loc.cmFeePercentageInput).toHaveAttribute('placeholder', 'Enter cm fee percentage');

        await expect(loc.cmFeeBudgetItemInput).toBeVisible();
        await expect(loc.cmFeeBudgetItemInput).toHaveAttribute('placeholder', 'Select budget item');

        await expect(loc.cmFeeCancelButton).toBeVisible();
        await expect(loc.cmFeeSaveChangesButton).toBeVisible();
        await expect(loc.cmFeeSaveChangesButton).toBeDisabled();

        Logger.success('All CM Fee Configuration dialog UI elements asserted');
    }

    // ── Field interactions ───────────────────────────────────────────────────────

    /**
     * Sets the "CM Fee Enabled" checkbox to the given target state, only clicking
     * if it isn't already in that state (idempotent).
     * @param {boolean} targetChecked
     */
    async setCmFeeEnabled(targetChecked) {
        const loc = this.loc();
        const isChecked = await loc.cmFeeEnabledCheckbox.isChecked();
        if (isChecked !== targetChecked) {
            await loc.cmFeeEnabledCheckbox.click();
        }
        await expect(loc.cmFeeEnabledCheckbox).toBeChecked({ checked: targetChecked });
        Logger.info(`CM Fee Enabled checkbox set to: ${targetChecked}`);
    }

    async isCmFeeEnabled() {
        return this.loc().cmFeeEnabledCheckbox.isChecked();
    }

    async fillPercentage(value) {
        const loc = this.loc();
        await loc.cmFeePercentageInput.click();
        await loc.cmFeePercentageInput.fill(String(value));
        Logger.info(`CM Fee Percentage filled: "${value}"`);
    }

    async getPercentageValue() {
        return this.loc().cmFeePercentageInput.inputValue();
    }

    async selectBudgetItem(name) {
        const loc = this.loc();
        await loc.cmFeeBudgetItemInput.click();
        await expect(loc.cmFeeBudgetItemOption(name)).toBeVisible({ timeout: 10000 });
        await loc.cmFeeBudgetItemOption(name).click();
        Logger.info(`Budget Item selected: "${name}"`);
    }

    async getBudgetItemValue() {
        return this.loc().cmFeeBudgetItemInput.inputValue();
    }

    async isSaveChangesEnabled() {
        return this.loc().cmFeeSaveChangesButton.isEnabled();
    }

    /**
     * Clicks Save Changes and returns the success toast's full text.
     * @returns {Promise<string>}
     */
    async saveChanges() {
        const loc = this.loc();
        Logger.step('Saving CM Fee Configuration changes...');
        await expect(loc.cmFeeSaveChangesButton).toBeEnabled();
        await loc.cmFeeSaveChangesButton.click();
        await expect(loc.cmFeeSuccessToast).toBeVisible({ timeout: 15000 });
        // Added 2026-12-02 (insert-only). TC436 (4th headed run, TC28 suite setup) failed on the textContent()
        // below after the toBeVisible() above passed — the failure snapshot shows an empty alert (toast gone).
        // MCP-verified live on Test_property7_CM_Fee_Automation (20% → 21% → 20%, config restored): this
        // "Success / property_draw_config updated successfully" toast is visible only ~4.2s; while hovered it
        // stays (12s sampled) and closes ~4.3s after the mouse leaves. Hover it so the unchanged read sees it.
        // Added 2026-12-02 (insert-only). The hover below timed out in the 5th headed run ("element is not stable"
        // while the toast slid in, then "detached"). MCP-verified live on THIS toast (20% → 21% → 20%, config
        // restored): a DISPATCHED "mouseover" on it pauses its auto-close with the mouse elsewhere (held 12s) and a
        // dispatched "mouseout" releases it (closes ~4.4s later) — no stability wait, so it is held at once.
        const cmFeeToastHeld = await loc.cmFeeSuccessToast
            .dispatchEvent('mouseover', {}, { timeout: 60000 })
            .then(() => true)
            .catch(() => false);
        Logger.info(`CM Fee success toast auto-close ${cmFeeToastHeld ? 'paused' : 'not paused'}`);
        await loc.cmFeeSuccessToast.hover({ timeout: 60000 }).catch(() => {});
        const toastText = (await loc.cmFeeSuccessToast.textContent()).trim();
        await this.page.mouse.move(0, 0).catch(() => {}); // Added 2026-12-02 (insert-only): release the toast
        if (cmFeeToastHeld) await loc.cmFeeSuccessToast.dispatchEvent('mouseout', {}, { timeout: 60000 }).catch(() => {}); // Added 2026-12-02 (insert-only): resume its auto-close
        Logger.success(`CM Fee Configuration saved — toast: "${toastText}"`);
        return toastText;
    }
}

module.exports = { CMFeePage };
