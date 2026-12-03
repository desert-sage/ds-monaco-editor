// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The kit on ds-editor-core, as ds-codemirror-editor's core.test.mjs checks
// that kit: its page entry gives everything the core gives, the same values,
// but for lspDocument, whose documents carry this kit's name; the Node
// server is the core's; and its bundle holds neither Monaco (the host's) nor
// CodeMirror.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import * as core from '@ds-lang/editor-core';
import * as coreServer from '@ds-lang/editor-core/lsp-server';
import * as kit from '../src/index.mjs';
import * as server from '../src/node/ds-lsp.mjs';

test('the page entry gives everything ds-editor-core gives', () => {
    for (const [name, value] of Object.entries(core)) {
        if (name !== 'lspDocument') {
            assert.equal(kit[name], value, name);
        }
    }
    for (const name of ['createEditor', 'dsLinter', 'dsLsp', 'registerDsLanguage', 'toMonacoMarkers', 'createInspector', 'startCompiler']) {
        assert.equal(typeof kit[name], 'function', name);
    }
    assert.equal(kit.DS_LANGUAGE_ID, 'ds');
});

test("the kit's lsp documents carry its name", () => {
    const send = async () => null;
    assert.match(kit.lspDocument(send).uri, /^untitled:ds-monaco-editor\/[0-9a-f]{16}\/\d+\.ds$/);
    assert.equal(kit.lspDocument(send, { uri: 'file:///x.ds' }).uri, 'file:///x.ds');
});

test("./lsp-server is the core's", () => {
    for (const [name, value] of Object.entries(coreServer)) {
        assert.equal(server[name], value, name);
    }
});

test('the bundle holds neither Monaco nor CodeMirror', async () => {
    const r = await build({
        entryPoints: ['src/index.mjs'],
        bundle: true,
        format: 'esm',
        platform: 'browser',
        write: false,
        metafile: true,
        logLevel: 'silent',
    });
    const inputs = Object.keys(r.metafile.inputs);
    assert.ok(inputs.some(p => p.endsWith('src/ds-language.mjs')));
    assert.deepEqual(
        inputs.filter(p => /node_modules\/(monaco-editor|@codemirror|codemirror|@lezer)\//.test(p)),
        [],
    );
});
