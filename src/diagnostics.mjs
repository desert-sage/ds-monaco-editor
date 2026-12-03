// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The compiler's diagnostics as Monaco markers: ds-editor-core's
// dsDiagnostics (dsc's 1-based lines and columns, columns in characters)
// placed in the model, whose columns are 1-based UTF-16 units. A diagnostic
// with no place in the document (a library's, a failed analysis) goes on the
// first character, as ds-codemirror-editor puts it.
import { dsDiagnostics } from '@ds-lang/editor-core';

/** The owner Monaco files the kit's markers under. */
export const MARKER_OWNER = 'ds';

/**
 * A 1-based line and character column as a Monaco position, clamped to the
 * model: the column walked by code point, so a line holding `°F` or an
 * astral character lands where dsc means.
 *
 * @param {{getLineCount: () => number, getLineContent: (line: number) => string}} model the model
 * @param {{line?: number, column?: number} | null} pos dsc's position
 * @returns {{lineNumber: number, column: number}} the position
 */
export function positionOf(model, pos) {
    const lineNumber = Math.max(1, Math.min((pos && pos.line) | 0 || 1, model.getLineCount()));
    const text = model.getLineContent(lineNumber);
    const chars = Array.from(text).slice(0, Math.max(0, ((pos && pos.column) | 0) - 1));
    return { lineNumber, column: chars.join('').length + 1 };
}

/**
 * The compiler's answer as marker data for monaco.editor.setModelMarkers.
 *
 * @param {any} model the model
 * @param {{diagnostics?: any[], failure?: string}} result the compiler's answer
 * @param {string} file the document's file name, as the compiler names it
 * @param {{Error: number, Warning: number}} severities monaco.MarkerSeverity
 * @returns {object[]} the markers
 */
export function toMonacoMarkers(model, result, file, severities) {
    return dsDiagnostics(result, file).map(d => {
        const start = positionOf(model, d.start || { line: 1, column: 1 });
        let end = d.start ? positionOf(model, d.end) : start;
        if (end.lineNumber < start.lineNumber || (end.lineNumber === start.lineNumber && end.column <= start.column)) {
            // A zero-width range shows nothing: mark the next character, or
            // the one before at the end of a line.
            const max = model.getLineContent(start.lineNumber).length + 1;
            end = { lineNumber: start.lineNumber, column: Math.min(start.column + 1, max) };
            if (end.column === start.column && start.column > 1) {
                start.column -= 1;
            }
        }
        const marker = {
            severity: d.severity === 'warning' ? severities.Warning : severities.Error,
            message: d.message,
            startLineNumber: start.lineNumber,
            startColumn: start.column,
            endLineNumber: end.lineNumber,
            endColumn: end.column,
        };
        if (d.code) {
            marker.code = d.code;
            marker.source = 'dsc';
        }
        return marker;
    });
}
