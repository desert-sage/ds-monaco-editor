// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The editor with ds lsp in a worker in the page (index.html?lsp=browser:
// startBrowserLsp, dist/lsp-worker.js), as a host that runs no ds lsp gives
// it, in Chromium: completion after a binding's `.` and a hover, on a schema
// imported from house.ds, the library the page gives; and nothing goes to the
// host's POST /lsp.
import { test, expect } from '@playwright/test';

const IMPORTED =
    'use default\n\nfrom house import Temp\n\nrule warm:\n    Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

async function open(page) {
    const errors = [];
    const posted = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('request', r => {
        if (r.url().endsWith('/lsp')) {
            posted.push(r.url());
        }
    });
    await page.goto(`/test/browser/index.html?lsp=browser&doc=${encodeURIComponent(IMPORTED)}`);
    await page.waitForFunction(() => window.dsKit, null, { timeout: 60000 });
    await page.evaluate(() => window.dsKit.compiler.ready);
    // ds lsp answers from the last text that compiled: give the worker its first compile.
    await page.waitForTimeout(3000);
    return { errors, posted };
}

/** Puts the cursor at an offset of the text, and the focus in the editor. */
const caret = (page, offset) =>
    page.evaluate(o => {
        const { editor, model } = window.dsKit;
        editor.focus();
        editor.setPosition(model.getPositionAt(o));
    }, offset);

test("ds lsp in the page: completion after a binding's `.` offers its imported schema's slots", async ({ page }) => {
    const { errors, posted } = await open(page);
    await caret(page, IMPORTED.indexOf('t.c') + 2);
    await page.keyboard.press('Control+Space');
    const list = page.locator('.suggest-widget');
    await expect(list).toBeVisible({ timeout: 60000 });
    await expect(list).toContainText('room');
    expect(posted).toEqual([]);
    expect(errors).toEqual([]);
});

test("ds lsp in the page: hovering an imported schema's name shows its text", async ({ page }) => {
    const { posted } = await open(page);
    await caret(page, IMPORTED.lastIndexOf('Temp t') + 1);
    await page.evaluate(() => window.dsKit.editor.trigger('test', 'editor.action.showHover', {}));
    const tip = page.locator('.monaco-hover:not(.hidden)');
    await expect(tip).toBeVisible({ timeout: 60000 });
    await expect(tip).toContainText('Temp');
    expect(posted).toEqual([]);
});
