// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// DS in Monaco: the language, its configuration and its Monarch tokenizer. As
// in ds-codemirror-editor, a unit literal (a number welded to a unit symbol)
// is its own token, `number.unit`, and a capitalised name, a schema's, is
// `type.identifier`. Colours are the host's Monaco theme's.

/** The language's id in Monaco. */
export const DS_LANGUAGE_ID = 'ds';

const UNIT = /\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?_?[a-zA-Zµ°ΩÅ][\wµ°ΩÅ]*/;
const NUMBER = /\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/;

/** The Monarch tokenizer. */
export const dsMonarch = {
    // Every rule is compiled with the `u` flag: a DS name is XID ([LNAM.2]).
    unicode: true,
    // DS's reserved words ([LLEX.9.6]), by class.
    keywords: [
        // clauses
        'activated', 'activation', 'after', 'alias', 'all_time', 'ambient', 'as', 'at', 'base', 'by', 'cache_deleted', 'cached',
        'called', 'capacity', 'cooldown', 'count', 'default', 'dimension', 'emitted', 'empty', 'error', 'explicit', 'field',
        'filter_fields', 'for', 'formula', 'from_base', 'fx_pair', 'gap', 'has', 'hold', 'hydrates', 'hydration', 'implicit',
        'initial', 'inputs', 'inverting', 'key', 'kwarg', 'latest', 'let', 'literal', 'logged', 'logical', 'max_limit',
        'max_window', 'mutable', 'never', 'no', 'none', 'on', 'over', 'persist', 'produces', 'published', 'record_event',
        'recorded', 'required', 'response', 'responses', 'retained', 'retracted', 'sample', 'sampled', 'scalar', 'scope', 'skip',
        'sliding', 'storage', 'then', 'timeout', 'to', 'to_base', 'tolerance', 'ttl', 'tumbling', 'type', 'until', 'via',
        'where', 'within', 'wm', 'zero',
        // actions
        'cache', 'cache_delete', 'call', 'emit', 'log', 'publish', 'withdraw',
        // declarations
        'const', 'from', 'import', 'opaque', 'rule', 'schema', 'series', 'service', 'test', 'unit', 'use',
        // operators
        'and', 'contains', 'in', 'is', 'not', 'or', 'overlaps',
        // rate modifiers
        'nocooldown', 'retain',
    ],
    typeKeywords: ['Bool', 'Bytes', 'ComputationError', 'Date', 'Duration', 'Float', 'Int', 'Interval', 'Json', 'Schema', 'String', 'Time', 'TypeError'],
    constants: ['false', 'inf', 'nan', 'NaN', 'null', 'true'],
    builtins: [
        'abs', 'len', 'monotonic_ns', 'now', 'round', 'dwell',
        'active_fraction', 'bool_and', 'bool_or', 'count_distinct', 'count_of', 'direction', 'first', 'integral', 'last', 'max',
        'mean', 'median', 'min', 'onset_rate', 'pstdev', 'pvariance', 'rate', 'stdev', 'sum', 'variance',
    ],
    tokenizer: {
        root: [
            [/#.*$/, 'comment'],
            [/"""/, 'string', '@longString'],
            [/"/, 'string', '@string'],
            [/(~)(\s*)(\/(?:\\.|[^/\\\n])*\/)/, ['operator', 'white', 'regexp']],
            [UNIT, 'number.unit'],
            [NUMBER, 'number'],
            [/->/, 'keyword'],
            // A DS name: XID_Start or `_`, then XID_Continue. A capitalised one,
            // in any script with case, is a schema's, a type, as
            // ds-codemirror-editor's mode has it.
            [/[\p{XID_Start}_]\p{XID_Continue}*/u, { cases: { '@keywords': 'keyword', '@typeKeywords': 'type', '@constants': 'constant', '@builtins': 'predefined', '~[\\p{Lu}\\p{Lt}].*': 'type.identifier', '@default': 'identifier' } }],
        ],
        string: [
            [/\{[^}]*\}/, 'variable'],
            [/\\./, 'string.escape'],
            [/"/, 'string', '@pop'],
            [/[^"\\{]+/, 'string'],
        ],
        longString: [
            [/"""/, 'string', '@pop'],
            [/[^"]+/, 'string'],
            [/"/, 'string'],
        ],
    },
};

/** The language configuration: comments, brackets, pairs. */
export const dsLanguageConfiguration = {
    comments: { lineComment: '#' },
    brackets: [
        ['(', ')'],
        ['[', ']'],
        ['{', '}'],
    ],
    autoClosingPairs: [
        { open: '(', close: ')' },
        { open: '[', close: ']' },
        { open: '{', close: '}' },
        { open: '"', close: '"' },
    ],
};

/**
 * Registers DS with the host's Monaco, once.
 *
 * @param {any} monaco the host's monaco
 * @returns {string} the language's id
 */
export function registerDsLanguage(monaco) {
    if (!monaco.languages.getLanguages().some(l => l.id === DS_LANGUAGE_ID)) {
        monaco.languages.register({ id: DS_LANGUAGE_ID, extensions: ['.ds'], aliases: ['DS', 'Desert Sage'] });
        monaco.languages.setLanguageConfiguration(DS_LANGUAGE_ID, dsLanguageConfiguration);
        monaco.languages.setMonarchTokensProvider(DS_LANGUAGE_ID, dsMonarch);
    }
    return DS_LANGUAGE_ID;
}
