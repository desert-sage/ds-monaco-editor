// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The kit in a real browser with the host's Monaco, as ds-codemirror-editor's
// editor.spec.mjs checks CodeMirror: the compiler worker loads the host's
// dsc, the editor marks a refusal where the compiler puts it, the mark goes
// when the text is fixed, a ruleset importing the host library is clean, and
// the DS language tells keywords, types and unit literals apart.
import { test, expect } from '@playwright/test';

const BROKEN = 'use default\n\nrule r:\n    Nothing n\n->\n    log info "x"\n';
const GOOD = 'use default\n\nimport house\n\nrule warm:\n    house.Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

const open = async (page, doc) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/test/browser/index.html?doc=${encodeURIComponent(doc)}`);
    await page.waitForFunction(() => window.dsKit, null, { timeout: 60000 });
    const version = await page.evaluate(() => window.dsKit.compiler.ready);
    expect(version).toMatch(/\d+\.\d+\.\d+/);
    return errors;
};

const markers = page =>
    page.evaluate(() =>
        window.dsKit.monaco.editor.getModelMarkers({ owner: 'ds' }).map(m => ({
            severity: m.severity,
            startLineNumber: m.startLineNumber,
            startColumn: m.startColumn,
            endLineNumber: m.endLineNumber,
            endColumn: m.endColumn,
            message: m.message,
        })),
    );

test('a refusal is marked where the compiler puts it, and goes when fixed', async ({ page }) => {
    const errors = await open(page, BROKEN);
    await expect.poll(async () => (await markers(page)).length, { timeout: 60000 }).toBe(1);
    // The span dsc reports (ASCII here, so columns are characters): the
    // marker covers it, or its first character where the span has no width.
    // It starts at `Nothing`, line 4 column 5.
    const span = await page.evaluate(async src => {
        const { diagnostics } = await window.dsKit.compiler.diagnose(src);
        return diagnostics[0].span;
    }, BROKEN);
    expect(span.start).toMatchObject({ line: 4, column: 5 });
    const [m] = await markers(page);
    const end = span.end && span.end.line === 4 && span.end.column > span.start.column ? span.end.column : span.start.column + 1;
    expect(m).toMatchObject({ startLineNumber: 4, startColumn: 5, endLineNumber: 4, endColumn: end });
    expect(m.severity).toBe(await page.evaluate(() => window.dsKit.monaco.MarkerSeverity.Error));
    await expect(page.locator('.squiggly-error').first()).toBeAttached();

    await page.evaluate(t => window.dsKit.model.setValue(t), GOOD);
    await expect.poll(async () => (await markers(page)).length, { timeout: 60000 }).toBe(0);
    await expect(page.locator('.squiggly-error')).toHaveCount(0);
    expect(await page.evaluate(() => window.dsKit.changes.at(-1))).toBe(GOOD);
    expect(errors).toEqual([]);
});

test("the host's library is on the search path", async ({ page }) => {
    await open(page, GOOD);
    const result = await page.evaluate(src => window.dsKit.compiler.diagnose(src), GOOD);
    expect(result).toEqual({ diagnostics: [] });
    const compiled = await page.evaluate(async src => {
        const r = await window.dsKit.compiler.compile(src);
        return { ok: r.ok, length: r.bytes ? r.bytes.byteLength : 0 };
    }, GOOD);
    expect(compiled.ok).toBe(true);
    expect(compiled.length).toBeGreaterThan(0);
});

test('the DS language tells keywords, types and unit literals apart', async ({ page }) => {
    const text = 'rule r:\n    house.Temp t where t.c > 85_°F\n';
    await open(page, text);
    // Monaco's own tokenizer, by the kit's grammar: the token at each word's start.
    const types = await page.evaluate(t => {
        const lines = window.dsKit.monaco.editor.tokenize(t, 'ds');
        const at = (line, word) => {
            const col = t.split('\n')[line].indexOf(word);
            return lines[line].filter(k => k.offset <= col).at(-1).type;
        };
        return { rule: at(0, 'rule'), temp: at(1, 'Temp'), unit: at(1, '85_°F'), where: at(1, 'where') };
    }, text);
    expect(types).toEqual({ rule: 'keyword.ds', temp: 'type.identifier.ds', unit: 'number.unit.ds', where: 'keyword.ds' });
    // And on screen, in the host's theme, three different colours.
    const styleOf = word =>
        page.evaluate(w => [...document.querySelectorAll('.view-lines span span')].find(s => s.textContent === w)?.className || null, word);
    await expect.poll(() => styleOf('rule')).toBeTruthy();
    const [rule, unit, temp] = [await styleOf('rule'), await styleOf('85_°F'), await styleOf('Temp')];
    expect(rule && unit && temp).toBeTruthy();
    expect(new Set([rule, unit, temp]).size).toBe(3);
});

test('the DS language takes a DS name as LNAM.2 has it: XID, not ASCII alone', async ({ page }) => {
    const text = '    Messwert größe where größe.wärme > 20.0\nÄrger Δt 温度 _intern\n';
    await open(page, text);
    // Each word one token, with its type; punctuation, which the grammar leaves
    // alone, is Monaco's default, `source`.
    const words = await page.evaluate(t => {
        const lines = window.dsKit.monaco.editor.tokenize(t, 'ds');
        const src = t.split('\n');
        return lines.slice(0, 2).map((ks, i) =>
            ks
                .map((k, j) => [src[i].slice(k.offset, j + 1 < ks.length ? ks[j + 1].offset : src[i].length).trim(), k.type])
                .filter(([w]) => w),
        );
    }, text);
    expect(words).toEqual([
        [['Messwert', 'type.identifier.ds'], ['größe', 'identifier.ds'], ['where', 'keyword.ds'], ['größe', 'identifier.ds'], ['.', 'source.ds'], ['wärme', 'identifier.ds'], ['>', 'source.ds'], ['20.0', 'number.ds']],
        [['Ärger', 'type.identifier.ds'], ['Δt', 'type.identifier.ds'], ['温度', 'identifier.ds'], ['_intern', 'identifier.ds']],
    ]);
});
