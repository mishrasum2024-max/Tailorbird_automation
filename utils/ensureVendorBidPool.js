require('dotenv').config();
const { BidPage } = require('../pages/bidPage');
const { VendorBidPage } = require('../pages/vendorBidPage');
const { Logger } = require('./logger');

// Live-verified 2026-09-20: this property already carries multiple existing bids for this
// org and is a valid "Property" dropdown option in Create Bid, so it's safe to create more
// bids against it without needing a fresh property per run.
const STABLE_PROPERTY = 'Test Property 1_Cottages on Elm';

// IMPORTANT: `vendorsession.json` (the storageState every TC30-34 vendor-portal test runs
// as) does NOT belong to process.env.VENDOR_EMAIL — live-verified 2026-09-20 via a CI
// report's captured Profile page (TC498's error-context) that the actual logged-in vendor
// is "sumit corp" (Vendor ID 237), which is the env var only used for a separate, unrelated
// vendor login (TC01/TC31).
//
// MCP-verified live (2026-09-22): VENDOR_EMAIL below must be the vendor ORG's own "Primary
// Contact Email" as shown in the ADMIN-side Send to Vendors dialog (what
// assertSendToVendorsFlowByEmail actually searches/matches on), NOT the login email above.
// Confirmed via the `ai_bid_vendor` table's own vendor_id join: the oct30sumit@yopmail.com
// login is a different individual USER under the same "sumit corp" org (Vendor ID 237) —
// the org's own directory-listed Primary Contact Email, which is what the admin dialog
// displays and this file's row-matching relies on, is qa.vendor.user.1789477137786@yopmail.com.
// The org has exactly one record named exactly "sumit corp" in the full 14,500+-row vendor
// directory, so this is unambiguous. Using the login email here (as this constant did
// previously) can never match any admin-side row — that mismatch, not a locator bug, is
// what produces "no vendor row found containing the expected email" failures downstream.
const VENDOR_EMAIL = 'qa.vendor.user.1789477137786@yopmail.com';
const VENDOR_SEARCH_TERM = 'sumit corp';
const VENDOR_NAME = 'sumit corp';

const AI_BID_BOOK_PROMPT = 'Create an interior paint bid book. Scopes: Wall Paint, Ceiling Paint, Trim & Doors — each with 1 Material row and 1 Labor row. Include EXACTLY these columns in this order: Scope, Location, Item, Cost Type, Description, # Units, Unit Price, Aggregate, Weighted Avg Price, Notes.';

/**
 * Ensures at least one bid with Status "Invited" exists on VENDOR_EMAIL's vendor Bids
 * listing, creating and inviting one via the existing admin Create-Bid → generate Bid
 * Book → Send to Vendors flow (all pre-existing BidPage methods, nothing new invented)
 * if none currently exists.
 *
 * Why this is needed: the vendor Bids queue is a shared, persistent resource across the
 * whole regression suite — some tests (e.g. TC528's real Accept) permanently consume an
 * "Invited" bid out of it, so a later test in the same run can find the queue empty even
 * though the underlying feature works fine. Per explicit instruction: don't skip (or
 * hard-fail) on a missing precondition when the code to create it already exists —
 * create it instead, and only fail for real if creation itself fails.
 *
 * Uses fresh browser contexts (not the calling test's own `page`) so it can run from a
 * `test.beforeAll` shared across every test in a file without disturbing per-test state.
 * @param {import('@playwright/test').Browser} browser
 * @returns {Promise<{bidName: string}>}
 */
async function ensureInvitedBidForVendor(browser) {
    const vendorContext = await browser.newContext({ storageState: 'vendorsession.json' });
    try {
        const vendorPage = await vendorContext.newPage();
        await vendorPage.goto(process.env.BASE_URL, { waitUntil: 'load' });
        await vendorPage.waitForLoadState('domcontentloaded');
        await vendorPage.waitForTimeout(1500);
        const vendorBidPage = new VendorBidPage(vendorPage);
        await vendorBidPage.navigateToBids();
        const existing = await vendorBidPage.findBidRowByStatus('Invited');
        if (existing) {
            Logger.info(`ensureInvitedBidForVendor: "Invited" bid already exists — "${existing.bidName}". No action needed.`);
            return existing;
        }
    } finally {
        // Live-verified 2026-09-20: closing a manually-created extra context under this
        // project's project-wide `trace: 'retain-on-failure'` can throw a benign internal
        // trace-resource-export race (ENOENT on a temp .jpeg/.trace under
        // .playwright-artifacts-0) even though every real action already completed — never
        // let that artifact-cleanup noise fail the calling test.
        await vendorContext.close().catch((e) => Logger.info(`ensureInvitedBidForVendor: vendorContext.close() cleanup warning (ignored): ${e.message.split('\n')[0]}`));
    }

    Logger.info('ensureInvitedBidForVendor: no "Invited" bid found for this vendor — creating and inviting one via the admin flow (can take a couple of minutes: AI bid book generation + Send to Vendors).');
    const adminContext = await browser.newContext({ storageState: 'sessionState.json' });
    try {
        const adminPage = await adminContext.newPage();
        const bidPage = new BidPage(adminPage);
        await bidPage.navigateToBidsPage();
        await bidPage.openCreateBidModal();
        const bidName = `Auto_Invited_${Date.now()}`;
        // Added 2026-11-25 (insert-only). TC31 headed run: the first setup attempt submitted Create Bid,
        // waitForBidDetailPage() timed out after 30s, and the bid was never created (MCP: not in the
        // Bids list). MCP replay (3/3) shows the submit always sends POST /api/bird-table/rows within
        // ~0.1s, so the request itself was slow; closing the context after the 30s failure cancelled
        // it (same endpoint took 39.7s for project creation — approvalE2EPage.js). Wait for the create
        // response (up to 150s) and then the redirect (up to 80s) before the existing 30s check.
        const createStarted = Date.now();
        const createResponse = adminPage
            .waitForResponse(
                (res) =>
                    res.request().method() === 'POST' &&
                    new URL(res.url()).pathname === '/api/bird-table/rows' &&
                    (res.request().postData() || '').includes(bidName),
                { timeout: 150000 }
            )
            .catch(() => null);
        await bidPage.fillAndSubmitCreateBidForm({
            bidName,
            property: STABLE_PROPERTY,
            bidType: 'Unit Interior',
            detailLevel: 'Short & Summarized',
            priceBy: 'Lump Sum: by Scope',
            bidDueDate: '2026-12-31',
        });
        // Added 2026-11-25 (insert-only): see the comment above createResponse.
        const created = await createResponse;
        if (!created) {
            throw new Error(`ensureInvitedBidForVendor: Create Bid for "${bidName}" sent no create request (or no response within 150s).`);
        }
        Logger.info(`ensureInvitedBidForVendor: Create Bid "${bidName}" → POST ${created.status()} after ${Math.round((Date.now() - createStarted) / 1000)}s`);
        if (created.status() >= 300) {
            throw new Error(`ensureInvitedBidForVendor: Create Bid for "${bidName}" failed — POST /api/bird-table/rows ${created.status()}`);
        }
        await adminPage.waitForURL(/\/bids\/\d+/, { timeout: 80000 }).catch(() => {});
        await bidPage.waitForBidDetailPage();
        await bidPage.navigateToBidBookTab();
        await bidPage.assertBidBookTabElements();

        let tableGenerated = false;
        for (let ask = 1; ask <= 3 && !tableGenerated; ask++) {
            const message = ask === 1
                ? AI_BID_BOOK_PROMPT
                : `The bid book table has not appeared in the right-hand panel yet (attempt ${ask}). ${AI_BID_BOOK_PROMPT}`;
            tableGenerated = await bidPage.generateBidBookViaChat(message);
        }
        if (!tableGenerated) {
            throw new Error(`ensureInvitedBidForVendor: bid book table never generated for "${bidName}" after 3 AI chat attempts.`);
        }

        await bidPage.assertSendToVendorsFlowByEmail({
            searchTerm: VENDOR_SEARCH_TERM,
            vendorName: VENDOR_NAME,
            vendorEmail: VENDOR_EMAIL,
        });
        Logger.success(`ensureInvitedBidForVendor: created and invited "${bidName}" to ${VENDOR_EMAIL}.`);
        return { bidName };
    } finally {
        await adminContext.close().catch((e) => Logger.info(`ensureInvitedBidForVendor: adminContext.close() cleanup warning (ignored): ${e.message.split('\n')[0]}`));
    }
}

module.exports = { ensureInvitedBidForVendor };
