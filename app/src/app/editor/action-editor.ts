import { Component, ElementRef, afterRenderEffect, computed, inject } from '@angular/core';

import { ActionForm, FormInput, Place } from '../commands/commands';
import { Commands } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ICON_NAMES, IconName, isIconName } from '../icon/icon-set';
import { selectionHeader } from '../palette/palette-list';
import { RunStore, outcomeText } from '../runs/run-store';
import { ActionEditorStore } from './action-editor-store';
import { ActionHistory } from './action-history';
import { PLACES, VARIABLES, blankInput, insertToken, shortcutOf } from './action-form';

const LAYER_TAGS = { builtIn: 'Built-in', user: 'User file', repo: 'Repo file' } as const;
/** The Test output shows at most this many lines; the Run log keeps them all. */
const TEST_LINES = 200;

/**
 * The action editor (spec §33.2): a modal dialog over the window with every
 * field of one action, its preview for the selection it opened on, Test,
 * and the History of its config changes.
 */
@Component({
  selector: 'app-action-editor',
  imports: [Icon, ActionHistory],
  template: `
    @if (editor.form(); as form) {
      <div class="overlay" (pointerdown)="$event.stopPropagation()">
        <section class="dialog" role="dialog" aria-modal="true" [attr.aria-label]="editor.title()">
          <header>
            <h2>{{ editor.title() }}</h2>
            @if (editor.original(); as original) {
              <span class="tag" [class]="original.layer">{{ layerTag(original.layer) }}</span>
              @if (original.overriddenBy.length) {
                <span class="tag override">override</span>
              }
            }
            <span class="grow"></span>
            @if (editor.original()?.entryLine != null) {
              <button type="button" class="small" (click)="openFile()">
                <app-icon name="external" /> Open file
              </button>
            }
            @if (!editor.isNew()) {
              <button
                type="button"
                class="small"
                [attr.aria-pressed]="editor.tab() === 'history'"
                (click)="editor.toggleHistory()"
              >
                <app-icon name="history" /> History ({{ editor.history().length }})
              </button>
            }
          </header>

          <div class="body">
            @if (editor.tab() === 'history') {
              <h3 class="section">Config changes to {{ form.id }}</h3>
              <app-action-history />
            } @else {
              @if (editor.unreviewed()) {
                <div class="unreviewed-bar" role="status">
                  <span class="tag unreviewed">unreviewed</span>
                  <span class="grow"
                    >Last changed by an agent over MCP. Saving here clears the mark.</span
                  >
                  <button type="button" class="small" (click)="editor.toggleHistory()">
                    See the change
                  </button>
                </div>
              }

              <div class="row top">
                <label class="grow">
                  <span class="caption">Label <span class="req">*</span></span>
                  <input
                    class="label-input"
                    [value]="form.label"
                    placeholder="What the button or menu entry says"
                    (input)="editor.update({ label: value($event) })"
                  />
                  @if (errors()['label']; as error) {
                    <span class="err">{{ error }}</span>
                  }
                </label>
                <label class="id">
                  <span class="caption">Id <span class="req">*</span></span>
                  <input
                    class="mono"
                    [value]="form.id"
                    [disabled]="!editor.isNew()"
                    [title]="editor.isNew() ? '' : 'An id never changes once saved'"
                    (input)="editor.setId(value($event))"
                  />
                  @if (errors()['id']; as error) {
                    <span class="err">{{ error }}</span>
                  } @else if (warnings()['id']; as warning) {
                    <span class="warn">{{ warning }}</span>
                  } @else {
                    <span class="hint">{{
                      editor.isNew() ? 'From the label; editable until the first save.' : 'Fixed.'
                    }}</span>
                  }
                </label>
              </div>

              <label>
                <span class="caption">Description</span>
                <input
                  [value]="form.description"
                  placeholder="One line, shown in the tooltip and searched by the palette"
                  (input)="editor.update({ description: value($event) })"
                />
              </label>

              <label>
                <span class="caption">
                  Command <span class="req">*</span> · <code>sh -c</code> in the repo folder, every
                  value quoted
                </span>
                <textarea
                  #command
                  class="mono command"
                  spellcheck="false"
                  [value]="form.command"
                  placeholder="git log -1 \${sha}"
                  (input)="editor.update({ command: value($event) })"
                ></textarea>
              </label>
              @if (errors()['command']; as error) {
                <span class="err">{{ error }}</span>
              }
              <div class="chips">
                @for (name of chips(); track name) {
                  <button
                    type="button"
                    class="chip mono"
                    [class.struck]="struck(name)"
                    [title]="
                      struck(name) ? 'No ticked place can fill this' : 'Insert at the cursor'
                    "
                    (click)="insert(command, name)"
                  >
                    {{ '\${' + name + '}' }}
                  </button>
                }
              </div>

              <div class="preview-box">
                <div class="preview-head">
                  <span class="muted grow"
                    >Preview for the selection when the editor opened: {{ selectionText() }}</span
                  >
                  @if (editor.view()?.preview; as preview) {
                    <span
                      [class.ok]="preview.status === 'Runnable'"
                      [class.err]="preview.status !== 'Runnable'"
                      >{{ preview.status }}</span
                    >
                  }
                </div>
                <pre
                  class="cmd"
                >@if (editor.view()?.preview; as preview) {@for (part of preview.parts; track $index) {@switch (part.kind) {@case ('text') {<span>{{ part.text }}</span>}@case ('filled') {<span class="filled" [title]="'\${' + part.name + '}'">{{ part.text }}</span>}@case ('missing') {<span class="missing">{{ '\${' + part.name + '}' }}</span>}}}} @else {<span class="muted">{{ editor.view() ? 'No repo is open' : 'Checking…' }}</span>}</pre>
                <div class="row">
                  <button
                    type="button"
                    class="small"
                    [disabled]="!editor.view()"
                    (click)="editor.test()"
                  >
                    <app-icon name="run" /> Test
                  </button>
                  <span class="hint"
                    >Runs it for real on that selection, inputs and confirm first.</span
                  >
                </div>
                @if (editor.testRun(); as run) {
                  <pre class="out"
                    >{{ '$ ' + run.command }}
{{ testLines() }}{{ run.end ? '[' + outcome(run.end.outcome) + ']' : '… running' }}</pre>
                }
              </div>

              <h3 class="section">
                Places <span class="muted">none ticked: actions list, CLI and MCP only</span>
              </h3>
              <div class="places">
                @for (place of places; track place) {
                  <label class="check">
                    <input
                      type="checkbox"
                      [checked]="form.places.includes(place)"
                      (change)="togglePlace(form, place, checked($event))"
                    />
                    {{ place }}
                    @if (gap(place); as variable) {
                      <span class="err inline" [title]="'This place never has \${' + variable + '}'"
                        >always greyed</span
                      >
                    }
                  </label>
                }
              </div>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="form.multi"
                  (change)="editor.update({ multi: checked($event) })"
                />
                Works on several selected items
              </label>
              @if (errors()['multi']; as error) {
                <span class="err">{{ error }}</span>
              }

              <h3 class="section">
                Inputs
                <span class="muted"
                  >asked in one dialog before the run; use as <code>{{ '\${name}' }}</code></span
                >
              </h3>
              @if (form.inputs.length) {
                <table class="inputs">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Title</th>
                      <th>Default</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (input of form.inputs; track $index; let i = $index) {
                      <tr>
                        <td>
                          <input
                            class="mono"
                            [value]="input.name"
                            (input)="setInput(form, i, { name: value($event) })"
                          />
                        </td>
                        <td>
                          <select (change)="setInput(form, i, { type: $any(value($event)) })">
                            @for (type of inputTypes; track type) {
                              <option [value]="type" [selected]="input.type === type">
                                {{ type }}
                              </option>
                            }
                          </select>
                        </td>
                        <td>
                          <input
                            [value]="input.title"
                            (input)="setInput(form, i, { title: value($event) })"
                          />
                        </td>
                        <td>
                          @if (input.type === 'checkbox') {
                            <div class="row">
                              <input
                                class="mono"
                                placeholder="value when ticked"
                                [value]="input.value"
                                (input)="setInput(form, i, { value: value($event) })"
                              />
                              <label class="check" title="Ticked by default">
                                <input
                                  type="checkbox"
                                  [checked]="input.checked"
                                  (change)="setInput(form, i, { checked: checked($event) })"
                                />
                                on
                              </label>
                            </div>
                          } @else {
                            <input
                              class="mono"
                              [value]="input.default"
                              (input)="setInput(form, i, { default: value($event) })"
                            />
                          }
                        </td>
                        <td>
                          <button
                            type="button"
                            class="small ghost"
                            aria-label="Remove input"
                            (click)="removeInput(form, i)"
                          >
                            <app-icon name="close" />
                          </button>
                        </td>
                      </tr>
                      @if (input.type === 'choice') {
                        <tr>
                          <td></td>
                          <td colspan="4">
                            <input
                              class="mono"
                              placeholder="Options, separated by |"
                              [value]="input.options.join(' | ')"
                              (input)="setInput(form, i, { options: options(value($event)) })"
                            />
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              }
              @if (errors()['inputs']; as error) {
                <span class="err">{{ error }}</span>
              }
              <button type="button" class="small add" (click)="addInput(form)">Add input</button>

              <h3 class="section">More</h3>
              <div class="more">
                <label>
                  <span class="caption">Confirm</span>
                  <select (change)="setConfirm(form, value($event))">
                    <option value="no" [selected]="form.confirm.kind === 'no'">No</option>
                    <option value="yes" [selected]="form.confirm.kind === 'yes'">Yes</option>
                    <option value="message" [selected]="form.confirm.kind === 'message'">
                      Yes, with a message
                    </option>
                  </select>
                  @if (form.confirm.kind === 'message') {
                    <input
                      [value]="form.confirm.message"
                      (input)="
                        editor.update({ confirm: { kind: 'message', message: value($event) } })
                      "
                    />
                  }
                  @if (form.inputs.length && form.confirm.kind !== 'no') {
                    <span class="hint">The input dialog's Run is the confirmation.</span>
                  }
                  @if (errors()['confirm']; as error) {
                    <span class="err">{{ error }}</span>
                  }
                </label>
                <label>
                  <span class="caption">Icon</span>
                  <span class="row">
                    <app-icon [name]="iconName(form.icon)" />
                    <select (change)="editor.update({ icon: value($event) })">
                      <option value="" [selected]="!form.icon">(none)</option>
                      @for (icon of icons; track icon) {
                        <option [value]="icon" [selected]="form.icon === icon">{{ icon }}</option>
                      }
                    </select>
                  </span>
                </label>
                <label>
                  <span class="caption">Shortcut</span>
                  <input
                    class="mono"
                    readonly
                    placeholder="Press keys…"
                    [value]="form.shortcut"
                    (keydown)="record($event)"
                  />
                  @if (warnings()['shortcut']; as warning) {
                    <span class="warn">{{ warning }}</span>
                  } @else {
                    <span class="hint">Backspace clears it.</span>
                  }
                </label>
                <label>
                  <span class="caption">Output</span>
                  <select (change)="editor.update({ output: $any(value($event)) })">
                    <option value="log" [selected]="form.output === 'log'">Log</option>
                    <option value="message" [selected]="form.output === 'message'">
                      Commit message
                    </option>
                  </select>
                </label>
                <label>
                  <span class="caption">Timeout (s)</span>
                  <input
                    type="number"
                    min="1"
                    placeholder="No limit"
                    [value]="form.timeout ?? ''"
                    (input)="editor.update({ timeout: timeout(value($event)) })"
                  />
                  @if (errors()['timeout']; as error) {
                    <span class="err">{{ error }}</span>
                  }
                </label>
                <div class="flags">
                  <label class="check">
                    <input
                      type="checkbox"
                      [checked]="form.ai"
                      (change)="editor.update({ ai: checked($event) })"
                    />
                    AI action
                  </label>
                  <label class="check">
                    <input
                      type="checkbox"
                      [checked]="form.enabled"
                      (change)="editor.update({ enabled: checked($event) })"
                    />
                    Enabled
                  </label>
                </div>
              </div>
              @for (key of otherErrors(); track key) {
                <span class="err">{{ key }}: {{ errors()[key] }}</span>
              }

              @if (editor.builtIn()) {
                <div class="builtin">
                  <span class="tag">Built-in</span>
                  <span class="grow">
                    Override writes
                    @if (editor.view()?.overrideFields?.length) {
                      <strong>{{ editor.view()!.overrideFields!.join(', ') }}</strong>
                    } @else {
                      <em>nothing yet</em>
                    }
                    to the user file.
                  </span>
                  @if (editor.original()?.overriddenBy?.includes('user')) {
                    <button type="button" class="small" (click)="editor.resetToBuiltIn()">
                      Reset to built-in
                    </button>
                  }
                </div>
              }
            }
          </div>

          <footer>
            @if (editor.builtIn()) {
              <span class="muted">Saved as an override in the user file</span>
            } @else {
              <label class="save-to">
                <span class="muted">Save to</span>
                <select (change)="editor.setSaveTo(value($event) === 'repo')">
                  <option value="user" [selected]="!editor.toRepo()">User file (all repos)</option>
                  <option value="repo" [selected]="editor.toRepo()">
                    Repo file (shared, committed)
                  </option>
                </select>
              </label>
              @if (!editor.toRepo() && editor.original()?.layer === 'repo') {
                <span class="warn">The repo entry still takes precedence in this repo.</span>
              }
            }
            <span class="grow"></span>
            @if (editor.error(); as error) {
              <span class="err footer-error" role="alert">{{ error }}</span>
            }
            <button type="button" (click)="editor.cancel()">Cancel</button>
            <button
              type="button"
              class="primary"
              [disabled]="!editor.canSave()"
              (click)="editor.save()"
            >
              Save
            </button>
          </footer>
        </section>
      </div>
    }
  `,
  styles: `
    .overlay {
      position: fixed;
      inset: 0;
      z-index: 25;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: 4vh;
      background: rgb(0 0 0 / 0.35);
    }
    .dialog {
      display: flex;
      flex-direction: column;
      width: min(760px, calc(100vw - 32px));
      max-height: 92vh;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      color: var(--text);
      box-shadow: var(--shadow);
    }
    header,
    footer {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
    }
    header {
      border-bottom: 1px solid var(--line);
    }
    footer {
      border-top: 1px solid var(--line);
    }
    h2 {
      margin: 0;
      font-size: 15px;
    }
    .body {
      padding: 4px 16px 14px;
      overflow: auto;
    }
    .grow {
      flex: 1;
      min-width: 0;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .row.top {
      align-items: flex-start;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 3px;
      margin-top: 10px;
    }
    label.check {
      flex-direction: row;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
    }
    .caption {
      font-size: 11px;
      color: var(--muted);
    }
    .req,
    .err {
      color: var(--del-text);
    }
    .err,
    .warn,
    .hint {
      font-size: 11px;
    }
    .err {
      display: block;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .err.inline {
      display: inline;
    }
    .warn {
      color: var(--warn);
    }
    .hint,
    .muted {
      color: var(--muted);
    }
    .muted {
      font-size: 11px;
      font-weight: normal;
    }
    .ok {
      color: var(--add-text);
      font-size: 11px;
    }
    .id {
      width: 220px;
    }
    input,
    textarea,
    select,
    button {
      font: inherit;
      color: inherit;
    }
    input:not([type='checkbox']),
    textarea,
    select {
      box-sizing: border-box;
      width: 100%;
      padding: 5px 8px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel2);
    }
    .mono {
      font-family: var(--mono);
      font-size: 12px;
    }
    .command {
      min-height: 58px;
      resize: vertical;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel2);
      cursor: pointer;
    }
    button:hover:not(:disabled),
    button[aria-pressed='true'] {
      border-color: var(--accent);
    }
    button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    button.small {
      padding: 2px 8px;
      font-size: 12px;
    }
    button.ghost {
      border-color: transparent;
      background: transparent;
    }
    button.primary {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--on-accent);
    }
    .tag {
      padding: 0 6px;
      border-radius: 4px;
      background: var(--panel2);
      color: var(--muted);
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .tag.user {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .tag.repo,
    .tag.override {
      background: var(--warn-soft);
      color: var(--warn);
    }
    .tag.unreviewed {
      background: var(--warn);
      color: var(--on-accent);
    }
    .unreviewed-bar,
    .builtin {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 10px;
      padding: 6px 10px;
      border: 1px solid var(--warn);
      border-radius: var(--radius);
      background: var(--warn-soft);
      font-size: 12px;
    }
    .builtin {
      border-color: var(--line);
      background: var(--panel2);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 4px;
    }
    .chip {
      padding: 0 7px;
      border-radius: 10px;
      font-size: 11px;
    }
    .chip.struck {
      opacity: 0.5;
      text-decoration: line-through;
    }
    .preview-box {
      margin-top: 12px;
      padding: 8px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
    }
    .preview-head {
      display: flex;
      gap: 8px;
      margin-bottom: 4px;
    }
    pre {
      margin: 0 0 6px;
      padding: 8px 10px;
      border-radius: var(--radius);
      font: 12px var(--mono);
      white-space: pre-wrap;
      word-break: break-all;
    }
    .cmd {
      background: var(--panel2);
    }
    .filled {
      border-radius: 3px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .missing {
      border-radius: 3px;
      background: var(--del);
      color: var(--del-text);
    }
    .out {
      max-height: 160px;
      margin-top: 6px;
      overflow: auto;
      background: #111;
      color: #ddd;
    }
    .section {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin: 16px 0 2px;
      font-size: 12px;
      color: var(--muted);
    }
    .places {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 0 12px;
    }
    .inputs {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .inputs th {
      font-weight: 500;
      text-align: left;
      color: var(--muted);
    }
    .inputs td,
    .inputs th {
      padding: 3px 4px;
    }
    .add {
      margin-top: 6px;
    }
    .more {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0 16px;
    }
    .flags {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
    }
    .save-to {
      flex-direction: row;
      align-items: center;
      margin: 0;
    }
    .save-to select {
      width: auto;
    }
  `,
})
export class ActionEditor {
  protected readonly editor = inject(ActionEditorStore);
  private readonly commands = inject(Commands);
  private readonly runs = inject(RunStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly places = PLACES;
  protected readonly icons = ICON_NAMES;
  protected readonly inputTypes = ['text', 'choice', 'checkbox', 'branch'] as const;

  protected readonly errors = computed(() => this.editor.view()?.errors ?? {});
  protected readonly warnings = computed(() => this.editor.view()?.warnings ?? {});
  /** Errors no field shows next to it. */
  protected readonly otherErrors = computed(() =>
    Object.keys(this.errors()).filter(
      (key) => !['label', 'id', 'command', 'multi', 'inputs', 'confirm', 'timeout'].includes(key),
    ),
  );
  protected readonly chips = computed(() => [
    ...VARIABLES,
    ...(this.editor
      .form()
      ?.inputs.map((input) => input.name)
      .filter(Boolean) ?? []),
  ]);
  protected readonly selectionText = computed(() => {
    const selection = this.editor.selection();
    return selection ? selectionHeader(selection) : '';
  });
  protected readonly testLines = computed(() => {
    const run = this.editor.testRun();
    if (!run) return '';
    const lines = run.lines.slice(-TEST_LINES).map((line) => line.text);
    return lines.length ? lines.join('\n') + '\n' : '';
  });

  constructor() {
    let opened = false;
    afterRenderEffect(() => {
      const open = this.editor.isOpen();
      if (open && !opened) this.host.querySelector<HTMLElement>('.label-input')?.focus();
      opened = open;
    });
  }

  protected layerTag(layer: keyof typeof LAYER_TAGS): string {
    return LAYER_TAGS[layer];
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected struck(name: string): boolean {
    return this.editor.view()?.unfillable.includes(name) ?? false;
  }

  protected gap(place: Place): string | null {
    return this.editor.view()?.alwaysGreyed.find((gap) => gap.place === place)?.variable ?? null;
  }

  protected insert(textarea: HTMLTextAreaElement, name: string): void {
    const { text, caret } = insertToken(
      textarea.value,
      textarea.selectionStart,
      textarea.selectionEnd,
      name,
    );
    this.editor.update({ command: text });
    textarea.value = text;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
  }

  protected togglePlace(form: ActionForm, place: Place, on: boolean): void {
    this.editor.update({
      places: PLACES.filter((p) => (p === place ? on : form.places.includes(p))),
    });
  }

  protected setInput(form: ActionForm, index: number, changes: Partial<FormInput>): void {
    this.editor.update({
      inputs: form.inputs.map((input, i) => (i === index ? { ...input, ...changes } : input)),
    });
  }

  protected addInput(form: ActionForm): void {
    this.editor.update({ inputs: [...form.inputs, blankInput()] });
  }

  protected removeInput(form: ActionForm, index: number): void {
    this.editor.update({ inputs: form.inputs.filter((_, i) => i !== index) });
  }

  protected options(text: string): string[] {
    return text.split('|').map((option) => option.trim());
  }

  protected setConfirm(form: ActionForm, kind: string): void {
    this.editor.update({
      confirm:
        kind === 'message'
          ? {
              kind: 'message',
              message: form.confirm.kind === 'message' ? form.confirm.message : 'Are you sure?',
            }
          : kind === 'yes'
            ? { kind: 'yes' }
            : { kind: 'no' },
    });
  }

  protected timeout(text: string): number | null {
    return text.trim() === '' ? null : Math.trunc(Number(text));
  }

  protected record(event: KeyboardEvent): void {
    if (event.key === 'Tab' || event.key === 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const shortcut = shortcutOf(event);
    if (shortcut !== null) this.editor.update({ shortcut });
  }

  protected iconName(name: string): IconName {
    return isIconName(name) ? name : 'run';
  }

  protected outcome(outcome: Parameters<typeof outcomeText>[0]): string {
    return outcomeText(outcome);
  }

  protected openFile(): void {
    const original = this.editor.original();
    if (original)
      void this.commands
        .openConfigFile(original.id)
        .catch((error) => this.runs.notify(String(error)));
  }
}
