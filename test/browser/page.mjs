// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The test page, as a host embeds the kit: the host's own Monaco (its AMD
// build from node_modules, loaded first, as a page with Monaco has it), the
// built dist/ files, the host's @ds-lang/ds served from node_modules, and a
// host library for `import house`. It leaves the editor, the model and the
// compiler on window.dsKit for the tests. With ?debug=1 the editor shows
// test/fixtures/debug.ds with the debugger, on a session the host's ds dap
// opened on its recording (serve.mjs POST /dap/launch), left on
// window.dsKit.debug, and the debug inspector under it, with its call stack,
// Variables, Watch and console, as ds-codemirror-editor's page does.
import { createDebugInspector, createEditor, dapSession, dsDebugger, startBrowserLsp, startCompiler } from '/dist/ds-monaco-editor.js';

const VS = '/node_modules/monaco-editor/min/vs';
await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${VS}/loader.js`;
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
});
window.require.config({ paths: { vs: VS } });
await new Promise(resolve => window.require(['vs/editor/editor.main'], resolve));
const monaco = window.monaco;

const DS = '/node_modules/@ds-lang/ds';
const house = await (await fetch('/test/fixtures/house.ds')).text();

const compiler = startCompiler({
    worker: '/dist/compiler-worker.js',
    runner: `${DS}/lib/dsc-wasm.js`,
    dsc: `${DS}/build/ds_dsc/ds_dsc.mjs`,
    wasm: `${DS}/build/ds_dsc/dsc_cli.wasm`,
    file: 'kitchen.ds',
    libraries: { 'house.ds': house },
});

// The host's language-server endpoint (serve.mjs POST /lsp), as a host's
// transport hands it to the editor; ?lsp=0 leaves it out.
const params = new URLSearchParams(location.search);
// ?lsp=browser: ds lsp in a worker in the page (dist/lsp-worker.js), on the
// wasm dsc and house.ds, as a host that runs no ds lsp gives it.
const browserLsp =
    params.get('lsp') === 'browser'
        ? startBrowserLsp({
              worker: '/dist/lsp-worker.js',
              dsc: `${DS}/build/ds_dsc/ds_dsc.mjs`,
              wasm: `${DS}/build/ds_dsc/dsc_cli.wasm`,
              libraries: { 'house.ds': house },
          })
        : null;
const lsp = browserLsp
    ? browserLsp.lsp
    : params.get('lsp') === '0'
      ? undefined
      : async messages => {
              const r = await fetch('/lsp', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ messages }),
              });
              return r.ok ? r.json() : null;
          };

let debug = null;
if (params.get('debug') === '1') {
    const post = async (url, body) => {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return r.ok ? r.json() : null;
    };
    const launched = await post('/dap/launch', {});
    const session = dapSession(request => post('/dap', request), { generation: launched.generation });
    debug = { launched, session, source: await (await fetch('/test/fixtures/debug.ds')).text() };
}

const changes = [];
const editor = createEditor({
    monaco,
    parent: document.getElementById('editor'),
    doc: debug ? debug.source : params.get('doc') || '',
    compiler,
    lsp,
    file: 'kitchen.ds',
    onChange: text => changes.push(text),
});
if (debug) {
    debug.dbg = dsDebugger(monaco, editor, debug.session);
    debug.inspector = createDebugInspector({ parent: document.getElementById('inspector'), session: debug.session });
}

window.dsKit = { monaco, editor, model: editor.getModel(), compiler, changes, debug };
