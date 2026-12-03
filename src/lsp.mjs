// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// DS's language server, `ds lsp`, in Monaco: completion, hover, signature
// help, go to definition, the outline (Ctrl-Shift-O), semantic highlighting,
// references (Shift-F12) and rename (F2), in Monaco's own widgets, each kept
// to the document (ds-editor-core's lsp-results). The host runs the server
// and hands the editor one function that carries messages to it, as for
// ds-codemirror-editor.
//
// Monaco's providers are per language, not per editor, so they are
// registered once for each Monaco, and answer through the document of the
// model asked about (ds-editor-core's lspDocument). Positions: LSP's are
// 0-based UTF-16 units, Monaco's 1-based UTF-16 units.
import {
    documentSymbols,
    localRanges,
    localRename,
    lspDocument as coreDocument,
    SEMANTIC_LEGEND,
} from '@ds-lang/editor-core';
import { DS_LANGUAGE_ID } from './ds-language.mjs';

export { LSP_METHODS } from '@ds-lang/editor-core';

/**
 * One editor's document on the server: ds-editor-core's, its untitled: URIs
 * under ds-monaco-editor's name.
 *
 * @param {(messages: object[]) => Promise<any>} send carries messages to the host's ds lsp
 * @param {{uri?: string, editor?: string}} [options] as ds-editor-core's lspDocument takes them
 */
export function lspDocument(send, options = {}) {
    return coreDocument(send, { editor: 'ds-monaco-editor', ...options });
}

/** Each Monaco's documents, by model URI, once its providers are registered. */
const registries = new WeakMap();

const toLsp = p => ({ line: p.lineNumber - 1, character: p.column - 1 });

const toRange = r => ({
    startLineNumber: r.start.line + 1,
    startColumn: r.start.character + 1,
    endLineNumber: r.end.line + 1,
    endColumn: r.end.character + 1,
});

const markdown = d => (d === undefined || d === null ? undefined : typeof d === 'string' ? d : { value: d.value });

function register(monaco) {
    const docs = new Map();
    const K = monaco.languages.CompletionItemKind;
    // LSP's CompletionItemKind numbers, as ds lsp gives them, to Monaco's.
    const kinds = { 3: K.Function, 5: K.Field, 6: K.Variable, 7: K.Class, 9: K.Module, 14: K.Keyword, 21: K.Constant, 22: K.Struct, 24: K.Operator };
    const ask = (model, method, params) => {
        const doc = docs.get(model.uri.toString());
        return doc ? doc.ask(model.getValue(), method, params) : Promise.resolve(null);
    };

    monaco.languages.registerCompletionItemProvider(DS_LANGUAGE_ID, {
        triggerCharacters: ['.', ':'],
        async provideCompletionItems(model, position) {
            const r = await ask(model, 'textDocument/completion', { position: toLsp(position) });
            const items = (r && (Array.isArray(r) ? r : r.items)) || [];
            const word = model.getWordUntilPosition(position);
            const range = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
            };
            return {
                suggestions: items.map(it => ({
                    label: it.label,
                    kind: kinds[it.kind] !== undefined ? kinds[it.kind] : K.Text,
                    detail: it.detail,
                    documentation: markdown(it.documentation),
                    insertText: it.insertText || it.label,
                    insertTextRules: it.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
                    range,
                })),
            };
        },
    });

    monaco.languages.registerHoverProvider(DS_LANGUAGE_ID, {
        async provideHover(model, position) {
            const r = await ask(model, 'textDocument/hover', { position: toLsp(position) });
            if (!r || !r.contents) {
                return null;
            }
            const value = typeof r.contents === 'string' ? r.contents : r.contents.value;
            return value ? { contents: [{ value }], range: r.range ? toRange(r.range) : undefined } : null;
        },
    });

    monaco.languages.registerSignatureHelpProvider(DS_LANGUAGE_ID, {
        signatureHelpTriggerCharacters: ['(', ','],
        async provideSignatureHelp(model, position) {
            const r = await ask(model, 'textDocument/signatureHelp', { position: toLsp(position) });
            if (!r || !r.signatures || !r.signatures.length) {
                return null;
            }
            return {
                value: {
                    signatures: r.signatures.map(s => ({
                        label: s.label,
                        documentation: markdown(s.documentation),
                        parameters: (s.parameters || []).map(p => ({ label: p.label })),
                    })),
                    activeSignature: r.activeSignature || 0,
                    activeParameter: r.activeParameter || 0,
                },
                dispose() {},
            };
        },
    });

    monaco.languages.registerDefinitionProvider(DS_LANGUAGE_ID, {
        async provideDefinition(model, position) {
            const doc = docs.get(model.uri.toString());
            const r = await ask(model, 'textDocument/definition', { position: toLsp(position) });
            const found = (Array.isArray(r) ? r : r ? [r] : []).filter(l => doc && l.uri === doc.uri);
            return found.map(l => ({ uri: model.uri, range: toRange(l.range) }));
        },
    });

    // LSP's SymbolKind counts from 1 (File), Monaco's from 0.
    const symbol = s => ({
        name: s.name,
        detail: s.detail,
        kind: Math.max(0, s.kind - 1),
        tags: [],
        range: toRange(s.range),
        selectionRange: toRange(s.selectionRange),
        children: s.children.map(symbol),
    });
    monaco.languages.registerDocumentSymbolProvider(DS_LANGUAGE_ID, {
        displayName: 'ds lsp',
        async provideDocumentSymbols(model) {
            const doc = docs.get(model.uri.toString());
            const r = await ask(model, 'textDocument/documentSymbol', {});
            return doc ? documentSymbols(r, doc.uri).map(symbol) : [];
        },
    });

    const legend = { tokenTypes: [...SEMANTIC_LEGEND.tokenTypes], tokenModifiers: [...SEMANTIC_LEGEND.tokenModifiers] };
    monaco.languages.registerDocumentSemanticTokensProvider(DS_LANGUAGE_ID, {
        getLegend: () => legend,
        async provideDocumentSemanticTokens(model) {
            const r = await ask(model, 'textDocument/semanticTokens/full', {});
            return r && Array.isArray(r.data) ? { data: new Uint32Array(r.data) } : null;
        },
        releaseDocumentSemanticTokens() {},
    });

    // The declaration among the references, whichever Monaco action asks, as
    // ds-codemirror-editor lists them: Shift-F12 then peeks every site.
    monaco.languages.registerReferenceProvider(DS_LANGUAGE_ID, {
        async provideReferences(model, position) {
            const doc = docs.get(model.uri.toString());
            const r = await ask(model, 'textDocument/references', {
                position: toLsp(position),
                context: { includeDeclaration: true },
            });
            return doc ? localRanges(r, doc.uri).map(range => ({ uri: model.uri, range: toRange(range) })) : [];
        },
    });

    // A rename's edits, or why there are none.
    const renameAt = async (model, position, newName) => {
        const doc = docs.get(model.uri.toString());
        if (!doc) {
            return { error: 'no language server' };
        }
        const r = await doc.request(model.getValue(), 'textDocument/rename', { position: toLsp(position), newName });
        if (!r || r.error) {
            return { error: r ? r.error : 'the language server did not answer' };
        }
        return localRename(r.result, doc.uri);
    };

    monaco.languages.registerRenameProvider(DS_LANGUAGE_ID, {
        // ds lsp has no prepareRename: F2 asks for the name renamed to
        // itself, so a name it refuses is refused at once, in Monaco's message
        // at the cursor (a refusal of the edits goes to Monaco's notification
        // service, which a standalone page does not show).
        async resolveRenameLocation(model, position) {
            const word = model.getWordAtPosition(position);
            if (!word) {
                return { range: toRange({ start: toLsp(position), end: toLsp(position) }), text: '', rejectReason: 'no name here' };
            }
            const range = {
                startLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endLineNumber: position.lineNumber,
                endColumn: word.endColumn,
            };
            const trial = await renameAt(model, position, word.word);
            return trial.error ? { range, text: word.word, rejectReason: `${word.word} is not renamed: ${trial.error}` } : { range, text: word.word };
        },
        async provideRenameEdits(model, position, newName) {
            const local = await renameAt(model, position, newName);
            if (local.error) {
                return { edits: [], rejectReason: local.error };
            }
            return {
                edits: local.edits.map(e => ({
                    resource: model.uri,
                    versionId: undefined,
                    textEdit: { range: toRange(e.range), text: e.newText },
                })),
            };
        },
    });

    return docs;
}

/**
 * A model's link to the host's ds lsp: its document on the server, and the
 * providers, registered with this Monaco the first time.
 *
 * @param {any} monaco the host's monaco
 * @param {any} model the editor's model, of the DS language
 * @param {(messages: object[]) => Promise<any>} send carries messages to the host's ds lsp
 * @param {{uri?: string}} [options] the document's URI on the server, an untitled: one under ds-monaco-editor's name unless given
 * @returns {{doc: ReturnType<typeof lspDocument>, dispose: () => void}} the document, and what closes it
 */
export function dsLsp(monaco, model, send, options = {}) {
    let docs = registries.get(monaco);
    if (!docs) {
        docs = register(monaco);
        registries.set(monaco, docs);
    }
    const key = model.uri.toString();
    const doc = lspDocument(send, options);
    docs.set(key, doc);
    return {
        doc,
        dispose() {
            if (docs.get(key) === doc) {
                docs.delete(key);
            }
            doc.close();
        },
    };
}
