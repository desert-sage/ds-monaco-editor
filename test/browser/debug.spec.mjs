// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The debugger in Monaco, in Chromium, on the real ds dap the test server
// launches on a recording of test/fixtures/debug.ds (page.mjs ?debug=1), as
// ds-codemirror-editor's debug.spec.mjs checks CodeMirror: a click in the glyph
// margin sets a breakpoint ds dap verifies, and one on a line no rule starts
// is unverified with ds dap's message; F5 runs to it, its line marked; F10 and
// Shift-F10 step both ways; a logpoint set by Alt-click writes its line to the
// output; a fact breakpoint stops on Warm's assert; Go to lists the rule's
// recorded firings and moves to one; the debug hover shows a binding with its
// parts and a slot's value; and the call stack, Variables, Watch and console
// the page puts beside the editor follow the stops; Into… lists the firings
// warm's emit caused (fan and note) and steps in to note; and Ctrl-Shift-F5
// restarts at entry with the breakpoint kept.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const SOURCE = fs.readFileSync(new URL('../fixtures/debug.ds', import.meta.url), 'utf8');
const RULE = SOURCE.split('\n').indexOf('rule warm:') + 1;

const open = async page => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('/test/browser/index.html?debug=1');
    await page.waitForFunction(() => window.dsKit && window.dsKit.debug && window.dsKit.debug.dbg, null, { timeout: 60000 });
    return errors;
};

/** A click in the glyph margin on a line, 1-based, with Alt held where asked. */
async function marginClick(page, line, alt = false) {
    const { x, y } = await page.evaluate(l => {
        const { editor, monaco } = window.dsKit;
        const box = editor.getDomNode().getBoundingClientRect();
        const layout = editor.getLayoutInfo();
        const top = editor.getTopForLineNumber(l) - editor.getScrollTop();
        const height = editor.getOption(monaco.editor.EditorOption.lineHeight);
        return { x: box.left + layout.glyphMarginLeft + layout.glyphMarginWidth / 2, y: box.top + top + height / 2 };
    }, line);
    if (alt) {
        await page.keyboard.down('Alt');
    }
    await page.mouse.click(x, y);
    if (alt) {
        await page.keyboard.up('Alt');
    }
}

const stopLine = page => page.locator('.ds-stopline');
const configure = page => page.evaluate(() => window.dsKit.debug.session.request('configurationDone'));
const focus = page => page.evaluate(() => window.dsKit.editor.focus());
const breakpoints = page => page.evaluate(() => window.dsKit.debug.dbg.breakpoints().map(b => ({ line: b.line, verified: b.verified, message: b.message })));

test('a breakpoint from the glyph margin, verified, and one ds dap does not take, with its message', async ({ page }) => {
    const errors = await open(page);
    await marginClick(page, RULE);
    await expect(page.locator('.ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await marginClick(page, 1);
    await expect(page.locator('.ds-bp.unverified')).toHaveCount(1, { timeout: 30000 });
    const [first] = (await breakpoints(page)).filter(b => b.line === 1);
    expect(first.verified).toBe(false);
    expect(first.message).toMatch(/rule, after or on response lines/);
    await marginClick(page, 1);
    await expect(page.locator('.ds-bp')).toHaveCount(1, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test('F5 runs to the breakpoint and marks its line; F10 and Shift-F10 step both ways', async ({ page }) => {
    const errors = await open(page);
    await marginClick(page, RULE);
    await expect(page.locator('.ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
    await expect(page.locator('.ds-stop')).toHaveCount(1);
    expect(await page.evaluate(() => window.dsKit.editor.getPosition().lineNumber)).toBe(RULE);
    await page.keyboard.press('F10');
    await expect(stopLine(page)).toHaveText(/^Stopped: step/, { timeout: 30000 });
    await page.keyboard.press('Shift+F10');
    await expect(stopLine(page)).toHaveText(/^Stopped: step/, { timeout: 30000 });
    await page.locator('.ds-controls button[data-command="continue"]').click();
    await expect(stopLine(page)).toHaveText(/^Stopped: (breakpoint|step|entry)/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test('a logpoint set by Alt-click writes its line to the output', async ({ page }) => {
    const errors = await open(page);
    await marginClick(page, RULE, true);
    const edit = page.locator('.ds-bpedit');
    await expect(edit).toBeVisible();
    await edit.locator('input[name="logMessage"]').fill('warm in {t.room}');
    await edit.locator('button').click();
    await expect(page.locator('.ds-bp.logpoint')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(page.locator('.ds-debug-panel .ds-output li', { hasText: 'warm in kitchen' })).toHaveCount(1, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test("a fact breakpoint stops on Warm's assert", async ({ page }) => {
    const errors = await open(page);
    const form = page.locator('.ds-facts');
    await form.locator('input[name="schema"]').fill('Warm');
    await form.locator('button').click();
    await expect(page.locator('.ds-debugnote')).toHaveText('Breaking on Warm assert.', { timeout: 30000 });
    await configure(page);
    await page.locator('.ds-controls button[data-command="continue"]').click();
    await expect(stopLine(page)).toHaveText(/^Stopped: data breakpoint, Warm #\d+ asserted/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test("Go to lists the rule's recorded firings, and moves to one", async ({ page }) => {
    const errors = await open(page);
    await configure(page);
    await page.evaluate(line => window.dsKit.editor.setPosition({ lineNumber: line, column: 1 }), RULE);
    await page.locator('.ds-goto').click();
    const targets = page.locator('.ds-targets li');
    await expect(targets).toHaveCount(2, { timeout: 30000 });
    await expect(targets.first()).toHaveText(/^!\d+ at T=1\.000s/);
    await targets.last().click();
    await expect(stopLine(page)).toHaveText(/^Stopped: goto/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

/** Stopped at the rule's first firing (the kitchen at 25). */
const toFirstFiring = async page => {
    await marginClick(page, RULE);
    await expect(page.locator('.ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
};

/** Monaco's hover at a line and column, 1-based, as the pointer resting there shows it. */
const hoverAt = async (page, line, column) => {
    await page.evaluate(([l, c]) => {
        const { editor } = window.dsKit;
        editor.setPosition({ lineNumber: l, column: c });
        editor.focus();
        editor.trigger('test', 'editor.action.showHover', {});
    }, [line, column]);
};

test("the debug hover: a binding's value with its parts, and a slot's", async ({ page }) => {
    const errors = await open(page);
    const where = SOURCE.split('\n')[RULE];
    // Not stopped: no hover from the debugger.
    expect(await page.evaluate(([l, c]) => window.dsKit.debug.dbg.hoverAt(l, c), [RULE + 1, where.indexOf(' t ') + 2])).toBe(null);
    await toFirstFiring(page);
    const tip = page.locator('.monaco-hover:not(.hidden)');
    // `t` in `Temp t where t.c > 20.0`: the binding, from Bindings.
    await hoverAt(page, RULE + 1, where.indexOf(' t ') + 2);
    await expect(tip).toContainText('t = Temp #1', { timeout: 30000 });
    await expect(tip).toContainText('room: "kitchen"');
    // `c` in `t.c`: the slot, from evaluate.
    await page.keyboard.press('Escape');
    await hoverAt(page, RULE + 1, where.indexOf('t.c') + 3);
    await expect(tip).toContainText(/t\.c = 25/, { timeout: 30000 });
    expect(await page.evaluate(([l, c]) => window.dsKit.debug.dbg.hoverAt(l, c), [RULE + 1, where.indexOf('t.c') + 3])).toEqual({
        line: RULE + 1,
        from: where.indexOf('t.c') + 3,
        to: where.indexOf('t.c') + 4,
        text: expect.stringMatching(/^t\.c = 25(\.0)?$/),
    });
    expect(errors).toEqual([]);
});

test('the call stack, Variables, Watch and the console beside the editor', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await expect(page.locator('.ds-stack-part .ds-thread-name').first()).toHaveText('warm(t=kitchen)', { timeout: 30000 });
    const bindings = page.locator('.ds-variables-part li.ds-scope[data-name="Bindings"] > ul.ds-vars');
    await expect(bindings.locator(':scope > li > .ds-var-row')).toHaveText([/t\s*:\s*Temp #1/]);
    const watch = page.locator('.ds-watch-part');
    await watch.locator('input[name="expression"]').fill('t.room');
    await watch.locator('button[type="submit"]').click();
    await expect(watch.locator('li.ds-watch .ds-var-row')).toHaveText(/t\.room\s*:\s*"kitchen"/);
    const input = page.locator('.ds-console-part input[name="expression"]');
    await input.fill('t.c > 20.0');
    await input.press('Enter');
    await expect(page.locator('.ds-console > li.ds-out .ds-var-value')).toHaveText(['true']);
    // On to the hall's firing, from the editor: each again.
    await focus(page);
    await page.keyboard.press('F5');
    await expect(page.locator('.ds-stack-part .ds-thread-name').first()).toHaveText('warm(t=hall)', { timeout: 30000 });
    await expect(watch.locator('li.ds-watch .ds-var-row')).toHaveText(/t\.room\s*:\s*"hall"/);
    expect(errors).toEqual([]);
});

const NOTE = SOURCE.split('\n').indexOf('rule note:') + 1;

test('Into… lists the firings the action caused, and steps in to the one picked', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await page.locator('.ds-into').click();
    const targets = page.locator('.ds-targets li[data-step-target]');
    await expect(targets).toHaveText(['!2 fan(w=kitchen)', '!3 note(w=kitchen)'], { timeout: 30000 });
    await targets.last().click();
    await expect(stopLine(page)).toHaveText(new RegExp(`^Stopped: step at line ${NOTE} \\(`), { timeout: 30000 });
    await expect(targets).toHaveCount(0);
    // note's action caused no firing.
    await page.locator('.ds-into').click();
    await expect(page.locator('.ds-debugnote')).toHaveText('The action here caused no firing.');
    expect(errors).toEqual([]);
});

test('Ctrl-Shift-F5 restarts at entry with the breakpoint kept, and F5 runs to it again', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await focus(page);
    await page.keyboard.press('Control+Shift+F5');
    await expect(stopLine(page)).toHaveText('Stopped: entry.', { timeout: 30000 });
    await expect(page.locator('.ds-bp:not(.unverified)')).toHaveCount(1);
    expect((await breakpoints(page)).map(b => [b.line, b.verified])).toEqual([[RULE, true]]);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
    // The panel's button does the same.
    await page.locator('.ds-controls button[data-command="restart"]').click();
    await expect(stopLine(page)).toHaveText('Stopped: entry.', { timeout: 30000 });
    expect(errors).toEqual([]);
});
