// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The DS editor kit for Monaco, its page entry: ds-editor-core, which any
// editor shares, and Monaco's parts. Monaco itself is the host's.
export * from '@ds-lang/editor-core';
export { DS_LANGUAGE_ID, dsLanguageConfiguration, dsMonarch, registerDsLanguage } from './ds-language.mjs';
export { MARKER_OWNER, positionOf, toMonacoMarkers } from './diagnostics.mjs';
export { createEditor, dsLinter } from './editor.mjs';
export { dsLsp, lspDocument } from './lsp.mjs';
export { dsDebugger } from './debugger.mjs';
