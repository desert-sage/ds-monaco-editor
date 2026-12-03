<!-- SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors -->
<!-- SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later -->

# ds-monaco-editor

`@ds-lang/monaco-editor`: the DS editor kit for [Monaco](https://microsoft.github.io/monaco-editor/): [Desert Sage (DS)](https://ds-lang.org) rulesets in the host page's own Monaco editor, with the DS compiler running in the browser for live diagnostics; completion, hover, signature help, go to definition, the outline (Ctrl-Shift-O), semantic highlighting, references (Shift-F12) and rename (F2) within the document from DS's language server for hosts that run Node; on a debugging session on the host's `ds dap` (`dsDebugger`), breakpoints in the glyph margin, the stop marked, stepping both ways (F5, Shift-F5, F10, Shift-F10, F11, Shift-F11, F6), and rule, fact, cache and exception breakpoints; and recordings of a run with their replay and inspect views, for the DS integrations to embed in their own pages.

It is `@ds-lang/codemirror-editor`'s counterpart, with the same options and the same core: everything no editor needs is `@ds-lang/editor-core`'s. Monaco itself is not bundled: a host passes its own to `createEditor`.

## License

Copyright (c) 2026 Dan Finster and the Desert Sage Contributors.

Licensed under `BSD-4-Clause OR AGPL-3.0-or-later`, either at the licensee's choice; [LICENSE](LICENSE) holds both texts.
