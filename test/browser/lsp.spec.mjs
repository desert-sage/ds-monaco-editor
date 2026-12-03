// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The editor with the host's `ds lsp` (serve.mjs POST /lsp), in Chromium with
// the host's Monaco, as ds-codemirror-editor's lsp.spec.mjs checks CodeMirror:
// completion after a binding's `.` offers its schema's slots, hovering a
// schema name shows the server's text, two pages' documents stay apart, the
// outline lists the document's symbols, a schema's references and its rename
// reach each of its sites while a reserved word's rename is refused, the
// server's semantic tokens are asked for, and F12 on a binding goes to where
// the rule binds it. ds lsp answers these for names the document declares,
// so the schema is declared in the ruleset.
import { test, expect } from '@playwright/test';

const LOCAL =
    'use default\n\nschema Temp scope logical:\n    "A room\'s temperature."\n    room: String key "the room"\n' +
    '    c: Float mutable "degrees Celsius"\n\nrule warm:\n    Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

async function open(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/test/browser/index.html?doc=${encodeURIComponent(LOCAL)}`);
    await page.waitForFunction(() => window.dsKit, null, { timeout: 60000 });
    await page.evaluate(() => window.dsKit.compiler.ready);
    return errors;
}

/** Puts the cursor at an offset of the text, and the focus in the editor. */
const caret = (page, offset) =>
    page.evaluate(o => {
        const { editor, model } = window.dsKit;
        editor.focus();
        editor.setPosition(model.getPositionAt(o));
    }, offset);

test("completion after a binding's `.` offers its schema's slots", async ({ page }) => {
    const errors = await open(page);
    let completions = 0;
    page.on('request', r => {
        if (r.url().endsWith('/lsp') && (r.postData() || '').includes('textDocument/completion')) {
            completions++;
        }
    });
    // Right after `t.` in `t.c`, in text that compiles (the server answers
    // from the last text that parsed), asked with Ctrl-Space.
    await caret(page, LOCAL.indexOf('t.c') + 2);
    await page.keyboard.press('Control+Space');
    const list = page.locator('.suggest-widget');
    await expect(list).toBeVisible({ timeout: 30000 });
    await expect(list).toContainText('room');
    await expect(list.locator('.monaco-list-row')).not.toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(completions).toBe(1);
    expect(errors).toEqual([]);
});

test("hovering a schema name shows the server's text", async ({ page }) => {
    await open(page);
    // `Temp` in the rule's pattern, not its declaration.
    await caret(page, LOCAL.lastIndexOf('Temp t') + 1);
    await page.evaluate(() => window.dsKit.editor.trigger('test', 'editor.action.showHover', {}));
    const tip = page.locator('.monaco-hover:not(.hidden)');
    await expect(tip).toBeVisible({ timeout: 30000 });
    await expect(tip).toContainText('Temp');
});

test("two pages' documents on the one server do not meet", async ({ browser }) => {
    // Every editor of a host shares its server; each page's document has its
    // own URI. The second page's document becomes another ruleset, which
    // parses and declares no Temp; the first page's completion still answers
    // from its own text.
    const [p1, p2] = [await browser.newPage(), await browser.newPage()];
    await open(p1);
    await open(p2);
    const other = 'use default\n\nschema Other scope logical:\n    "Another."\n    k: String key "a key"\n';
    await p2.evaluate(t => window.dsKit.model.setValue(t), other);
    await p2.waitForTimeout(1500);
    await caret(p1, LOCAL.indexOf('t.c') + 2);
    await p1.keyboard.press('Control+Space');
    await expect(p1.locator('.suggest-widget')).toContainText('room', { timeout: 30000 });
    await p1.close();
    await p2.close();
});

test('Ctrl-Shift-O lists the outline, and picking a symbol goes to it', async ({ page }) => {
    const errors = await open(page);
    await caret(page, 0);
    await page.keyboard.press('Control+Shift+O');
    const list = page.locator('.quick-input-widget');
    await expect(list).toBeVisible({ timeout: 30000 });
    for (const name of ['Temp', 'room', 'c', 'warm']) {
        await expect(list.locator('.monaco-list-row', { hasText: name }).first()).toBeVisible();
    }
    await page.keyboard.type('warm');
    await page.keyboard.press('Enter');
    await expect
        .poll(() => page.evaluate(() => window.dsKit.editor.getPosition().lineNumber), { timeout: 30000 })
        .toBe(8);
    expect(errors).toEqual([]);
});

test('Shift-F12 on a schema name lists its references in the document', async ({ page }) => {
    await open(page);
    await caret(page, LOCAL.lastIndexOf('Temp t') + 1);
    await page.keyboard.press('Shift+F12');
    const peek = page.locator('.peekview-widget');
    await expect(peek).toBeVisible({ timeout: 30000 });
    await expect(peek.locator('.peekview-title')).toContainText('References (2)');
});

test('F2 renames a schema at each of its sites, and a reserved word is refused', async ({ page }) => {
    const errors = await open(page);
    await caret(page, LOCAL.lastIndexOf('Temp t') + 1);
    await page.keyboard.press('F2');
    const box = page.locator('.rename-box input');
    await expect(box).toBeVisible({ timeout: 30000 });
    await expect(box).toHaveValue('Temp');
    await box.fill('Heat');
    await page.keyboard.press('Enter');
    await expect
        .poll(() => page.evaluate(() => window.dsKit.model.getValue()), { timeout: 30000 })
        .toBe(LOCAL.replace(/Temp/g, 'Heat'));

    // On `rule`: the server refuses it at F2, Monaco says why at the cursor,
    // no box opens, and the text stays.
    const before = await page.evaluate(() => window.dsKit.model.getValue());
    await caret(page, before.indexOf('rule warm') + 1);
    await page.keyboard.press('F2');
    await expect(page.locator('.monaco-editor-overlaymessage')).toContainText('rule is not renamed', { timeout: 30000 });
    await expect(box).toBeHidden();
    expect(await page.evaluate(() => window.dsKit.model.getValue())).toBe(before);
    expect(errors).toEqual([]);
});

test('semantic highlighting is on, and the server is asked for the tokens', async ({ page }) => {
    let tokens = 0;
    page.on('response', async r => {
        if (r.url().endsWith('/lsp') && (r.request().postData() || '').includes('semanticTokens/full')) {
            const body = await r.json();
            if (body.results.some(x => x.result && x.result.data && x.result.data.length)) {
                tokens++;
            }
        }
    });
    await open(page);
    expect(await page.evaluate(() => window.dsKit.editor.getRawOptions()['semanticHighlighting.enabled'])).toBe(true);
    await expect.poll(() => tokens, { timeout: 30000 }).toBeGreaterThan(0);
});

test('F12 on a binding goes to where the rule binds it', async ({ page }) => {
    await open(page);
    const use = LOCAL.indexOf('t.c');
    const binding = LOCAL.indexOf('Temp t') + 'Temp '.length;
    await caret(page, use);
    await page.keyboard.press('F12');
    await expect
        .poll(() => page.evaluate(() => window.dsKit.model.getOffsetAt(window.dsKit.editor.getPosition())), { timeout: 30000 })
        .toBe(binding);
});
