// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The debugger in the host's Monaco, on a debugging session (ds-editor-core's
// dapSession) on the host's `ds dap`. ds-codemirror-editor's
// debugger (debugger.mjs there) gives the same, on the same keys:
//
//   the glyph margin  a click on a line sets or clears its breakpoint; an Alt-
//                     or Shift-click opens it to edit, with its condition, hit
//                     count and log message. ds dap says whether each is
//                     verified; an unverified one is greyed, with ds dap's
//                     message on hover
//   the stop          the line ds dap stopped at, marked and kept in view
//   F5 continue, Shift-F5 reverse continue, F10 next, Shift-F10 step back,
//   F11 step in, Shift-F11 step out, F6 pause, Ctrl-Shift-F5 restart (the
//   breakpoints kept)
//   the panel         below the editor: the same controls as buttons, the stop,
//                     the step granularity, go to a target from the cursor's
//                     line, step in to one of the firings the action caused
//                     (Into…), the function, fact, cache and exception
//                     breakpoints, and ds dap's output
//   the hover         while stopped, the value of the name under the pointer
//                     at the top frame, with its parts (ds-editor-core's
//                     hoverText)
//
// The call stack, Variables, Watch, the console and the event log are
// ds-editor-core's (createDebugInspector), which a host puts beside the
// editor.
//
// Breakpoints are decorations, which Monaco keeps on their lines as the text
// changes, and are sent to ds dap as lines.
import { expressionAt, hoverText } from '@ds-lang/editor-core';

const STYLE = `
.ds-bp::before { content: '●'; color: var(--ds-code-bad, #cf222e); }
.ds-bp.unverified::before { color: var(--ds-code-soft, #8c959f); }
.ds-bp.logpoint::before { content: '◆'; }
.ds-bp.conditional { font-weight: 700; }
.ds-stop { background: var(--ds-code-stop, rgba(255, 213, 0, 0.35)); }
.ds-debug-panel { padding: 4px 8px; font-family: var(--ds-code-font, monospace); max-height: 16em; overflow: auto; border-top: 1px solid var(--ds-view-border, #d0d7de); }
.ds-debug-panel button, .ds-debug-panel input, .ds-debug-panel select { font: inherit; }
.ds-debug-panel button { margin-right: 4px; }
.ds-debug-panel .ds-row { margin: 2px 0; }
.ds-debug-panel .ds-stopline { font-weight: 600; }
.ds-debug-panel .bad { color: var(--ds-code-bad, #cf222e); }
.ds-debug-panel ul, .ds-debug-panel ol { margin: 2px 0; padding-left: 1.5em; }
`;

function addStyle(doc) {
    if (!doc.getElementById('ds-monaco-debug')) {
        const style = doc.createElement('style');
        style.id = 'ds-monaco-debug';
        style.textContent = STYLE;
        doc.head.appendChild(style);
    }
}

const STEPS = [
    ['F5', 'continue', 'Continue'],
    ['Shift+F5', 'reverseContinue', 'Reverse'],
    ['F10', 'next', 'Step'],
    ['Shift+F10', 'stepBack', 'Back'],
    ['F11', 'stepIn', 'In'],
    ['Shift+F11', 'stepOut', 'Out'],
    ['F6', 'pause', 'Pause'],
    ['Ctrl+Shift+F5', 'restart', 'Restart'],
];

const FILTERS = [
    ['unanswered_call', 'Unanswered call'],
    ['fault', 'Fault'],
    ['engine_error', 'Engine error'],
];

/**
 * The debugger on a session, for a Monaco editor showing the session's source.
 *
 * @param {any} monaco the host's monaco
 * @param {any} editor the editor (createEditor's, or the host's own)
 * @param {ReturnType<typeof import('@ds-lang/editor-core').dapSession>} session the session, which the host has launched
 * @param {{panelParent?: HTMLElement}} [options] where the panel goes; just after the editor's element unless given
 * @returns {{toggle: (line: number, options?: object) => Promise<void>, sync: () => Promise<any[]>, step: (command: string) => Promise<any>, refresh: () => Promise<void>, hoverAt: (line: number, column: number) => Promise<{line: number, from: number, to: number, text: string} | null>, breakpoints: () => any[], dispose: () => void}} what the tests and a host's own controls use
 */
export function dsDebugger(monaco, editor, session, { panelParent } = {}) {
    const doc = editor.getContainerDomNode().ownerDocument;
    addStyle(doc);
    editor.updateOptions({ glyphMargin: true });
    const model = editor.getModel();

    /** Each breakpoint: its line, its decoration's id, what it asks, and what ds dap answered. */
    let breakpoints = [];
    /** The breakpoints' decorations, which Monaco keeps on their lines as the text changes. */
    let ids = [];
    const stopDecoration = editor.createDecorationsCollection([]);

    const lineOf = b => {
        const r = model.getDecorationRange(b.id);
        return r ? r.startLineNumber : null;
    };

    function draw() {
        ids = model.deltaDecorations(
            ids,
            breakpoints.map(b => ({
                range: new monaco.Range(b.line, 1, b.line, 1),
                options: {
                    stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
                    glyphMarginClassName: `ds-bp${b.verified === false ? ' unverified' : ''}${b.logMessage ? ' logpoint' : ''}${b.condition || b.hitCondition || b.logMessage ? ' conditional' : ''}`,
                    glyphMarginHoverMessage: {
                        value:
                            b.verified === false
                                ? b.message || 'not verified'
                                : [b.condition && `when ${b.condition}`, b.hitCondition && `hit ${b.hitCondition}`, b.logMessage && `log ${b.logMessage}`].filter(Boolean).join('; ') || 'breakpoint',
                    },
                },
            })),
        );
        breakpoints = breakpoints.map((b, i) => ({ ...b, id: ids[i] }));
    }

    /** Sends the line breakpoints, and keeps ds dap's answer to each. */
    async function sync() {
        breakpoints = breakpoints.map(b => ({ ...b, line: lineOf(b) || b.line }));
        const answered = await session.setLineBreakpoints(
            breakpoints.map(b => ({
                line: b.line,
                ...(b.condition ? { condition: b.condition } : {}),
                ...(b.hitCondition ? { hitCondition: b.hitCondition } : {}),
                ...(b.logMessage ? { logMessage: b.logMessage } : {}),
            })),
        );
        breakpoints = breakpoints.map((b, i) => (answered[i] ? { ...b, dapId: answered[i].id, verified: !!answered[i].verified, message: answered[i].message } : b));
        draw();
        return answered;
    }

    /** Sets or clears the breakpoint on a line (1-based), or sets it with these options. */
    async function toggle(line, options = null) {
        breakpoints = breakpoints.map(b => ({ ...b, line: lineOf(b) || b.line }));
        const there = breakpoints.find(b => b.line === line);
        if (options) {
            breakpoints = [...breakpoints.filter(b => b.line !== line), { line, ...options }];
        } else {
            breakpoints = there ? breakpoints.filter(b => b.line !== line) : [...breakpoints, { line }];
        }
        breakpoints.sort((a, b) => a.line - b.line);
        draw();
        await sync();
    }

    const step = command => session.request(command);

    // ---- the panel ----

    const el = (name, attrs = {}, parent = null, text = null) => {
        const e = doc.createElement(name);
        for (const [k, v] of Object.entries(attrs)) {
            e.setAttribute(k, String(v));
        }
        if (text !== null) {
            e.textContent = text;
        }
        if (parent) {
            parent.append(e);
        }
        return e;
    };

    // Its own class: ds-editor-core's debug inspector, which a host puts
    // beside it, is `ds-debug`, and the panel's styles are not the inspector's.
    const panel = el('div', { class: 'ds-debug-panel', 'aria-label': 'debugger' });
    if (panelParent) {
        panelParent.append(panel);
    } else {
        editor.getContainerDomNode().after(panel);
    }
    const stopLine = el('div', { class: 'ds-stopline' }, panel, 'Not stopped yet.');
    const note = el('div', { class: 'ds-debugnote' }, panel);
    const say = (text, bad = false) => {
        note.textContent = text;
        note.className = bad ? 'ds-debugnote bad' : 'ds-debugnote';
    };
    const answered = (r, what) => {
        if (!r.success) {
            say(`${what}: ${r.message || 'refused'}`, true);
        }
        return r;
    };

    // The line breakpoint editor, opened by Alt- or Shift-click in the margin.
    const edit = el('form', { class: 'ds-row ds-bpedit', hidden: '' }, panel);
    const editLine = el('span', {}, edit);
    const condition = el('input', { name: 'condition', placeholder: 'when (DS expression)', size: 22 }, edit);
    const hit = el('input', { name: 'hitCondition', placeholder: 'hit (5, >= 3)', size: 8 }, edit);
    const log = el('input', { name: 'logMessage', placeholder: 'log message (level={r.level})', size: 22 }, edit);
    el('button', { type: 'submit' }, edit, 'Set');
    let editing = null;
    const openEdit = line => {
        const b = breakpoints.find(x => x.line === line) || {};
        editing = line;
        editLine.textContent = `Line ${line}: `;
        condition.value = b.condition || '';
        hit.value = b.hitCondition || '';
        log.value = b.logMessage || '';
        edit.hidden = false;
        condition.focus();
    };
    edit.addEventListener('submit', async e => {
        e.preventDefault();
        const line = editing;
        edit.hidden = true;
        await toggle(line, {
            ...(condition.value ? { condition: condition.value } : {}),
            ...(hit.value ? { hitCondition: hit.value } : {}),
            ...(log.value ? { logMessage: log.value } : {}),
        });
    });
    edit.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.preventDefault();
            edit.hidden = true;
            editor.focus();
        }
    });

    const controls = el('div', { class: 'ds-row ds-controls' }, panel);
    for (const [key, command, label] of STEPS) {
        el('button', { type: 'button', 'data-command': command, title: key }, controls, label).addEventListener('click', async () => {
            answered(await step(command), label);
        });
    }
    const granularity = el('select', { 'aria-label': 'step granularity' }, controls);
    for (const g of ['action', 'rule', 'pump', 'input']) {
        el('option', { value: g }, granularity, g);
    }
    granularity.addEventListener('change', async () => {
        const r = answered(await session.request('ds/stepGranularity', { granularity: granularity.value }), 'Granularity');
        if (r.success && r.body) {
            granularity.value = r.body.granularity;
        }
    });
    const gotoButton = el('button', { type: 'button', class: 'ds-goto' }, controls, 'Go to…');
    const intoButton = el('button', { type: 'button', class: 'ds-into', title: 'step in to a firing the action caused' }, controls, 'Into…');
    const targets = el('ul', { class: 'ds-targets' }, panel);
    intoButton.addEventListener('click', async () => {
        targets.textContent = '';
        const list = await session.stepInTargets();
        if (!list.length) {
            say('The action here caused no firing.');
            return;
        }
        for (const t of list) {
            el('li', { 'data-step-target': t.id }, targets, t.label).addEventListener('click', async () => {
                targets.textContent = '';
                answered(await session.stepInto(t.id), 'Into');
            });
        }
    });
    gotoButton.addEventListener('click', async () => {
        targets.textContent = '';
        const line = editor.getPosition().lineNumber;
        const r = answered(await session.request('gotoTargets', { source: { path: 'rules.ds' }, line }), 'Go to');
        if (!r.success) {
            return;
        }
        if (!r.body.targets.length) {
            say(`No recorded instant of line ${line}.`);
        }
        for (const t of r.body.targets) {
            el('li', { 'data-target': t.id }, targets, t.label).addEventListener('click', async () => {
                targets.textContent = '';
                answered(await session.request('goto', { threadId: (session.state.stopped && session.state.stopped.threadId) || 1, targetId: t.id }), 'Go to');
            });
        }
    });

    const fn = el('form', { class: 'ds-row ds-functions' }, panel);
    el('span', {}, fn, 'Rules ');
    const fnNames = el('input', { name: 'functions', placeholder: 'rule, rule', size: 24 }, fn);
    el('button', { type: 'submit' }, fn, 'Break on');
    fn.addEventListener('submit', async e => {
        e.preventDefault();
        const names = fnNames.value.split(',').map(s => s.trim()).filter(Boolean);
        const r = answered(await session.request('setFunctionBreakpoints', { breakpoints: names.map(name => ({ name })) }), 'Rule breakpoints');
        if (r.success) {
            const bad = r.body.breakpoints.filter(b => !b.verified);
            say(bad.length ? bad.map(b => b.message).join('; ') : `Breaking on ${names.length} rule(s).`, !!bad.length);
        }
    });

    const fact = el('form', { class: 'ds-row ds-facts' }, panel);
    el('span', {}, fact, 'Facts ');
    const factSchema = el('input', { name: 'schema', placeholder: 'schema', size: 10 }, fact);
    const onAssert = el('input', { type: 'checkbox', name: 'assert', checked: '' }, fact);
    el('span', {}, fact, 'assert ');
    const onRetract = el('input', { type: 'checkbox', name: 'retract' }, fact);
    el('span', {}, fact, 'retract ');
    const factWhere = el('input', { name: 'where', placeholder: 'where (optional)', size: 18 }, fact);
    el('button', { type: 'submit' }, fact, 'Break on');
    fact.addEventListener('submit', async e => {
        e.preventDefault();
        const on = [onAssert.checked && 'assert', onRetract.checked && 'retract'].filter(Boolean);
        const bp = { schema: factSchema.value, on, ...(factWhere.value ? { where: factWhere.value } : {}) };
        const r = answered(await session.request('ds/setFactBreakpoints', { breakpoints: factSchema.value ? [bp] : [] }), 'Fact breakpoint');
        if (r.success) {
            const [b] = r.body.breakpoints;
            say(b ? (b.verified ? `Breaking on ${bp.schema} ${on.join(' and ')}.` : b.message) : 'No fact breakpoint.', !!(b && !b.verified));
        }
    });

    const cache = el('form', { class: 'ds-row ds-cache' }, panel);
    el('span', {}, cache, 'Cache ');
    const cacheKey = el('input', { name: 'key', placeholder: 'key (empty: any)', size: 14 }, cache);
    const cacheOn = {};
    for (const op of ['get', 'set', 'delete']) {
        cacheOn[op] = el('input', { type: 'checkbox', name: op, ...(op === 'get' ? {} : { checked: '' }) }, cache);
        el('span', {}, cache, `${op} `);
    }
    el('button', { type: 'submit' }, cache, 'Break on');
    cache.addEventListener('submit', async e => {
        e.preventDefault();
        const on = Object.keys(cacheOn).filter(op => cacheOn[op].checked);
        const r = answered(await session.request('ds/setCacheBreakpoints', { breakpoints: [{ key: cacheKey.value, on }] }), 'Cache breakpoint');
        if (r.success) {
            const [b] = r.body.breakpoints;
            say(b && !b.verified ? b.message : `Breaking on cache ${on.join(', ')}.`, !!(b && !b.verified));
        }
    });

    const ex = el('div', { class: 'ds-row ds-exceptions' }, panel);
    el('span', {}, ex, 'Stop on ');
    for (const [filter, label] of FILTERS) {
        const box = el('input', { type: 'checkbox', name: filter, ...(filter === 'engine_error' ? { checked: '' } : {}) }, ex);
        el('span', {}, ex, `${label} `);
        box.addEventListener('change', async () => {
            const filters = FILTERS.map(([f]) => f).filter(f => ex.querySelector(`input[name="${f}"]`).checked);
            answered(await session.request('setExceptionBreakpoints', { filters }), 'Exception breakpoints');
        });
    }
    const output = el('ol', { class: 'ds-output', 'aria-label': 'output' }, panel);

    /** Marks the stop's line, and brings the panel up to the session. */
    async function refresh() {
        const s = session.state.stopped;
        let line = null;
        let where = '';
        if (s && s.threadId !== undefined) {
            const stack = await session.request('stackTrace', { threadId: s.threadId, levels: 1 });
            const frame = stack.success && stack.body.stackFrames.length ? stack.body.stackFrames[0] : null;
            if (frame && frame.line) {
                line = frame.line;
                where = ` at line ${frame.line} (${frame.name})`;
            }
        }
        stopDecoration.set(line ? [{ range: new monaco.Range(line, 1, line, 1), options: { isWholeLine: true, className: 'ds-stop' } }] : []);
        if (line) {
            editor.setPosition({ lineNumber: line, column: 1 });
            editor.revealLineInCenterIfOutsideViewport(line);
        }
        stopLine.textContent = session.state.ended
            ? session.state.ended
            : s
              ? `Stopped: ${s.reason}${s.description ? `, ${s.description}` : ''}${where}.`
              : 'Not stopped yet.';
        output.textContent = '';
        for (const o of session.state.output.slice(-20)) {
            el('li', { class: o.category }, output, o.output.replace(/\n$/, ''));
        }
    }

    // A click in the glyph margin sets or clears; Alt- or Shift-click edits.
    const mouse = editor.onMouseDown(e => {
        if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || !e.target.position) {
            return;
        }
        const line = e.target.position.lineNumber;
        if (e.event.altKey || e.event.shiftKey) {
            openEdit(line);
        } else {
            toggle(line);
        }
    });

    const K = monaco.KeyCode;
    const M = monaco.KeyMod;
    const keys = { F5: K.F5, F6: K.F6, F10: K.F10, F11: K.F11 };
    // Ctrl is Ctrl, or Cmd on a Mac, as VS Code binds restart.
    const mods = { Shift: M.Shift, Ctrl: M.CtrlCmd };
    for (const [key, command] of STEPS) {
        const parts = key.split('+');
        const code = keys[parts.pop()];
        editor.addCommand(parts.reduce((m, p) => m | mods[p], 0) | code, () => {
            step(command);
        });
    }

    /**
     * What the debug hover shows at a line and column (1-based): the
     * expression there and its value where the session has stopped, or null.
     *
     * @param {number} line
     * @param {number} column
     * @returns {Promise<{line: number, from: number, to: number, text: string} | null>} the name's columns, 1-based, end exclusive
     */
    async function hoverAt(line, column) {
        const st = session.state;
        if (!st.stopped || st.ended) {
            return null;
        }
        const at = expressionAt(model.getLineContent(line), column - 1);
        if (!at) {
            return null;
        }
        const text = await hoverText(session, at.expression);
        return text === null ? null : { line, from: at.from + 1, to: at.to + 1, text };
    }

    // The hover, for this editor's model alone, in whatever language the host gave it.
    const hover = monaco.languages.registerHoverProvider(model.getLanguageId(), {
        async provideHover(m, position) {
            if (m !== model) {
                return null;
            }
            const v = await hoverAt(position.lineNumber, position.column);
            if (!v) {
                return null;
            }
            return {
                range: new monaco.Range(v.line, v.from, v.line, v.to),
                contents: [{ value: `\`\`\`\n${v.text}\n\`\`\`` }],
            };
        },
    });

    // Each answer that moved the session marks its stop. A `breakpoint` event
    // (a restart sends one for each) says again whether ds dap verified it.
    let moved = false;
    const unlisten = session.listen((kind, v) => {
        if (kind === 'event' && v.event === 'breakpoint' && v.body && v.body.breakpoint) {
            const bp = v.body.breakpoint;
            if (breakpoints.some(b => b.dapId === bp.id)) {
                breakpoints = v.body.reason === 'removed'
                    ? breakpoints.filter(b => b.dapId !== bp.id)
                    : breakpoints.map(b => (b.dapId === bp.id ? { ...b, line: lineOf(b) || b.line, verified: !!bp.verified, message: bp.message } : b));
                draw();
            }
        }
        if (kind === 'event' && (v.event === 'stopped' || v.event === 'terminated' || v.event === 'output')) {
            moved = true;
        }
        if (kind === 'answer' && moved) {
            moved = false;
            refresh();
        }
    });

    return {
        toggle,
        sync,
        step,
        refresh,
        hoverAt,
        breakpoints: () => breakpoints.map(b => ({ ...b, line: lineOf(b) || b.line })),
        dispose() {
            unlisten();
            hover.dispose();
            mouse.dispose();
            ids = model.deltaDecorations(ids, []);
            stopDecoration.clear();
            panel.remove();
        },
    };
}
