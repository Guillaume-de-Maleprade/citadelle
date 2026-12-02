import type {
  Action,
  EditorFields,
  EditorInput,
  EditorView,
  Input,
  Place,
  PlacedAction,
  Writer,
} from '../commands/commands';

/** The seven places in spec order (§6.2). */
export const PLACES: readonly Place[] = [
  'toolbar',
  'palette',
  'commit',
  'working',
  'file',
  'branch',
  'commit-box',
];

/** Variables every command may use (§6.3), in the order chips show them. */
export const VARIABLES = ['repo', 'head', 'sha', 'shas', 'file', 'files', 'branch'] as const;

/** A new action's id from its label: lowercase, spaces (and other symbols) to `-`. */
export function idFromLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Empty editor fields; `place` is ticked when the editor opened from that place. */
export function newFields(place: Place | null): EditorFields {
  return {
    id: '',
    label: '',
    description: '',
    command: '',
    places: place ? [place] : [],
    multi: false,
    inputs: [],
    confirm: { kind: 'no' },
    icon: '',
    layout: 'icon-left',
    shortcut: '',
    enabled: true,
    output: 'log',
    timeout: null,
    ai: false,
    detach: false,
  };
}

/**
 * Every editor field. The editor shows a check error under one of these
 * keys next to that field; any other key shows at the end of the dialog.
 */
export const EDITOR_FIELDS = Object.keys(newFields(null)) as readonly (keyof EditorFields)[];

/** The editor fields showing an effective action's fields. */
export function fieldsOf(action: Action): EditorFields {
  return {
    id: action.id,
    label: action.label,
    description: action.description ?? '',
    command: action.command,
    places: [...action.places],
    multi: action.multi,
    inputs: action.inputs.map(editorInput),
    confirm: action.confirm
      ? action.confirm.kind === 'yes'
        ? { kind: 'yes' }
        : { kind: 'message', message: action.confirm.message }
      : { kind: 'no' },
    icon: action.icon ?? '',
    layout: action.layout,
    shortcut: action.shortcut ?? '',
    enabled: action.enabled,
    output: action.output,
    timeout: action.timeout,
    ai: action.ai,
    detach: action.detach,
  };
}

/** Duplicate… (§33.4): a new action prefilled from `action`, id suffixed `-copy`. */
export function duplicateFields(action: Action): EditorFields {
  return {
    ...fieldsOf(action),
    id: `${action.id.replace(/^builtin\./, '')}-copy`,
    label: `${action.label} (copy)`,
  };
}

/** A blank inputs table row. */
export function blankInput(): EditorInput {
  return {
    name: 'value',
    type: 'text',
    title: '',
    default: '',
    options: [],
    value: '',
    checked: false,
  };
}

function editorInput(input: Input): EditorInput {
  const row = { ...blankInput(), name: input.name, type: input.type, title: input.title ?? '' };
  switch (input.type) {
    case 'checkbox':
      return { ...row, value: input.value, checked: input.default };
    case 'choice':
      return { ...row, options: [...input.options], default: input.default ?? '' };
    default:
      return { ...row, default: input.default ?? '' };
  }
}

function input(row: EditorInput): Input {
  const base = { name: row.name, title: row.title || null };
  switch (row.type) {
    case 'checkbox':
      return { ...base, type: 'checkbox', value: row.value, default: row.checked };
    case 'choice':
      return {
        ...base,
        type: 'choice',
        options: row.options.filter((option) => option !== ''),
        default: row.default || null,
      };
    default:
      return { ...base, type: row.type, default: row.default || null };
  }
}

/** `${name}` put in place of `text[start, end)`, with the cursor after it. */
export function insertToken(
  text: string,
  start: number,
  end: number,
  name: string,
): { text: string; caret: number } {
  const token = '${' + name + '}';
  return { text: text.slice(0, start) + token + text.slice(end), caret: start + token.length };
}

/**
 * The editor's fields as the action a Test starts (§33.2): it goes through the normal
 * run rules, inputs and confirm first, with its preview as the command.
 */
export function draftAction(fields: EditorFields, preview: EditorView['preview']): PlacedAction {
  const runnable = preview?.status === 'Runnable';
  return {
    id: fields.id,
    layer: 'user',
    overriddenBy: [],
    fieldSources: {},
    entryLine: null,
    label: fields.label || fields.id,
    description: fields.description || null,
    command: fields.command,
    places: [...fields.places],
    multi: fields.multi,
    inputs: fields.inputs.map(input),
    confirm:
      fields.confirm.kind === 'no'
        ? null
        : fields.confirm.kind === 'yes'
          ? { kind: 'yes' }
          : { kind: 'message', message: fields.confirm.message },
    icon: fields.icon || null,
    layout: fields.layout,
    shortcut: fields.shortcut || null,
    enabled: true,
    output: fields.output,
    timeout: fields.timeout,
    ai: fields.ai,
    detach: fields.detach,
    untrusted: false,
    resolved: runnable
      ? preview!.parts.map((part) => ('text' in part ? part.text : '')).join('')
      : null,
    greyed: runnable ? null : (preview?.status ?? 'No repo is open'),
    unreviewed: false,
  };
}

const NAMED: Record<string, string> = {
  ' ': 'space',
  Enter: 'enter',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end',
  Delete: 'delete',
  Backspace: 'backspace',
};

/**
 * The shortcut a key press records (§22.3): modifiers then the key, digits
 * from the number row. `null` for a lone modifier; `''` for a plain
 * Backspace or Delete, which clears it.
 */
export function shortcutOf(event: KeyboardEvent): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return null;
  const plain = !event.ctrlKey && !event.altKey && !event.shiftKey;
  if (plain && (event.key === 'Backspace' || event.key === 'Delete')) return '';
  const digit = /^Digit(\d)$/.exec(event.code)?.[1];
  const key = digit ?? NAMED[event.key] ?? event.key.toLowerCase();
  return [
    ...(event.ctrlKey ? ['ctrl'] : []),
    ...(event.altKey ? ['alt'] : []),
    ...(event.shiftKey ? ['shift'] : []),
    key,
  ].join('+');
}

/** Who made a config change, as History names them (§33.3). */
export function writerLabel(writer: Writer): string {
  switch (writer) {
    case 'form':
      return 'You, in the editor';
    case 'cli':
      return 'You, with the CLI';
    case 'mcp':
      return 'An agent, over MCP';
    case 'review':
      return 'You reviewed it';
  }
}
