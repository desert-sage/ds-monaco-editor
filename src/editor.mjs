// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// A DS editor in the host's Monaco: the language, the compiler's diagnostics
// as markers, and the host's ds lsp, as ds-codemirror-editor's createEditor
// gives them in CodeMirror. The kit does not bundle Monaco: the host passes
// its own.
import { registerDsLanguage } from './ds-language.mjs';
import { MARKER_OWNER, toMonacoMarkers } from './diagnostics.mjs';
import { dsLsp } from './lsp.mjs';

/**
 * Checks a model with the compiler after each pause in typing, and sets its
 * markers. A failed call sets none.
 *
 * @param {any} monaco the host's monaco
 * @param {any} model the model
 * @param {{diagnose: (source: string) => Promise<any>}} compiler the compiler (ds-editor-core's startCompiler)
 * @param {{file?: string, delay?: number, onClean?: (text: string) => void}} [options] the document's name in the compiler's diagnostics, the pause in milliseconds (500 unless given), and what hears text the compiler finds no error in
 * @returns {{check: () => Promise<void>, dispose: () => void}} a check now, and what stops checking
 */
export function dsLinter(monaco, model, compiler, { file = 'rules.ds', delay = 500, onClean } = {}) {
    let timer = null;
    let latest = 0;
    let disposed = false;
    const check = async () => {
        const run = ++latest;
        const source = model.getValue();
        let markers;
        try {
            markers = toMonacoMarkers(model, await compiler.diagnose(source), file, monaco.MarkerSeverity);
        } catch {
            return;
        }
        // A later check, or a closed model, has the last word.
        if (disposed || run !== latest || model.isDisposed()) {
            return;
        }
        monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
        if (onClean && !markers.some(m => m.severity === monaco.MarkerSeverity.Error)) {
            onClean(source);
        }
    };
    const listener = model.onDidChangeContent(() => {
        clearTimeout(timer);
        timer = setTimeout(check, delay);
    });
    timer = setTimeout(check, 0);
    return {
        check,
        dispose() {
            disposed = true;
            clearTimeout(timer);
            listener.dispose();
        },
    };
}

/**
 * A DS editor in an element.
 *
 * @param {object} options the editor
 * @param {any} options.monaco the host's monaco
 * @param {HTMLElement} options.parent where it goes
 * @param {string} [options.doc] its text
 * @param {{diagnose: (source: string) => Promise<any>}} [options.compiler] the compiler; without it, no markers
 * @param {(messages: object[]) => Promise<any>} [options.lsp] carries messages to the host's ds lsp; without it, no completion, hover, signature help, definition, outline, semantic highlighting, references or rename
 * @param {string} [options.file] the document's name in the compiler's diagnostics
 * @param {(text: string) => void} [options.onChange] called with the text after each change
 * @param {object} [options.options] the host's own editor options, over the kit's
 * @returns {any} the editor (monaco.editor.IStandaloneCodeEditor); its dispose closes the model, the checks and the lsp document
 */
export function createEditor({ monaco, parent, doc = '', compiler, lsp, file = 'rules.ds', onChange, options = {} }) {
    const language = registerDsLanguage(monaco);
    const model = monaco.editor.createModel(doc, language);
    const editor = monaco.editor.create(parent, {
        model,
        automaticLayout: true,
        minimap: { enabled: false },
        tabSize: 4,
        insertSpaces: true,
        // ds lsp's semantic tokens, over the grammar's colours, where the host's theme colours their types.
        'semanticHighlighting.enabled': true,
        ...options,
    });
    const owned = [];
    const server = lsp ? dsLsp(monaco, model, lsp) : null;
    if (server) {
        owned.push(server);
    }
    if (compiler) {
        // Completion and hover answer from the last text that compiled: the
        // server is given the text whenever the compiler finds no error in it.
        const onClean = server ? text => server.doc.sync(text) : undefined;
        owned.push(dsLinter(monaco, model, compiler, { file, onClean }));
    }
    if (onChange) {
        owned.push(model.onDidChangeContent(() => onChange(model.getValue())));
    }
    const dispose = editor.dispose.bind(editor);
    editor.dispose = () => {
        for (const o of owned) {
            o.dispose();
        }
        dispose();
        model.dispose();
    };
    return editor;
}
