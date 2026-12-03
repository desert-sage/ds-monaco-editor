// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The compiler's diagnostics as Monaco markers, against a model's two
// methods the kit reads: dsc's character columns as UTF-16 columns, a
// zero-width span widened, a library's diagnostic and a failure on the first
// character, positions clamped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positionOf, toMonacoMarkers } from '../src/diagnostics.mjs';

const model = text => {
    const lines = text.split('\n');
    return { getLineCount: () => lines.length, getLineContent: n => lines[n - 1] };
};
const SEV = { Error: 8, Warning: 4 };

test('character columns as UTF-16 columns, clamped', () => {
    const m = model('a > 85_°F\n𝔸 x\n');
    assert.deepEqual(positionOf(m, { line: 1, column: 5 }), { lineNumber: 1, column: 5 });
    // 𝔸 is one character and two UTF-16 units: column 3 (x) is UTF-16 column 4.
    assert.deepEqual(positionOf(m, { line: 2, column: 3 }), { lineNumber: 2, column: 4 });
    assert.deepEqual(positionOf(m, { line: 9, column: 99 }), { lineNumber: 3, column: 1 });
    assert.deepEqual(positionOf(m, { line: 0, column: 0 }), { lineNumber: 1, column: 1 });
    assert.deepEqual(positionOf(m, null), { lineNumber: 1, column: 1 });
});

test('a diagnostic here, a zero-width one, one in a library, and a failure', () => {
    const m = model('use default\n\nrule r:\n    Nothing n\n');
    const result = {
        diagnostics: [
            { code: 'DS_X', severity: 'error', message: 'bad', hint: 'fix it', span: { file: 'k.ds', start: { line: 4, column: 5 }, end: { line: 4, column: 12 } } },
            { code: 'DS_Z', severity: 'warning', message: 'here', span: { start: { line: 3, column: 1 } } },
            { code: 'DS_Y', severity: 'error', message: 'meh', span: { file: '/lib/house.ds', start: { line: 7, column: 2 } } },
        ],
        failure: 'boom',
    };
    assert.deepEqual(toMonacoMarkers(m, result, 'k.ds', SEV), [
        { severity: 8, message: 'bad\n\nhint: fix it', startLineNumber: 4, startColumn: 5, endLineNumber: 4, endColumn: 12, code: 'DS_X', source: 'dsc' },
        { severity: 4, message: 'here', startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 2, code: 'DS_Z', source: 'dsc' },
        { severity: 8, message: 'meh (in /lib/house.ds)', startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2, code: 'DS_Y', source: 'dsc' },
        { severity: 8, message: 'the compiler failed to analyse this file: boom', startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 },
    ]);
});

test('a zero-width span at the end of a line marks the character before it', () => {
    const m = model('ab\n');
    const [marker] = toMonacoMarkers(m, { diagnostics: [{ severity: 'error', message: 'x', span: { start: { line: 1, column: 3 } } }] }, 'k.ds', SEV);
    assert.deepEqual([marker.startColumn, marker.endColumn], [2, 3]);
});
