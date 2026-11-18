import type {
  Action,
  ActionForm,
  FormInput,
  FormView,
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

/** An empty form; `place` is ticked when the editor opened from that place. */
export function newForm(place: Place | null): ActionForm {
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
    shortcut: '',
    enabled: true,
    output: 'log',
    timeout: null,
    ai: false,
  };
}

/**
 * Every field of the form. The editor shows a check error under one of these
 * keys next to that field; any other key shows at the end of the form.
 */
export const FORM_FIELDS = Object.keys(newForm(null)) as readonly (keyof ActionForm)[];

/** The form showing an effective action's fields. */
export function formOf(action: Action): ActionForm {
  return {
    id: action.id,
    label: action.label,
    description: action.description ?? '',
    command: action.command,
    places: [...action.places],
    multi: action.multi,
    inputs: action.inputs.map(formInput),
    confirm: action.confirm
      ? action.confirm.kind === 'yes'
        ? { kind: 'yes' }
        : { kind: 'message', message: action.confirm.message }
      : { kind: 'no' },
    icon: action.icon ?? '',
    shortcut: action.shortcut ?? '',
    enabled: action.enabled,
    output: action.output,
    timeout: action.timeout,
    ai: action.ai,
  };
}

/** Duplicate… (§33.4): a new action prefilled from `action`, id suffixed `-copy`. */
export function duplicateForm(action: Action): ActionForm {
  return {
    ...formOf(action),
    id: `${action.id.replace(/^builtin\./, '')}-copy`,
    label: `${action.label} (copy)`,
  };
}

/** A blank inputs table row. */
export function blankInput(): FormInput {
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

function formInput(input: Input): FormInput {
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

function input(row: FormInput): Input {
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
 * The form as the action a Test starts (§33.2): it goes through the normal
 * run rules, inputs and confirm first, with its preview as the command.
 */
export function draftAction(form: ActionForm, preview: FormView['preview']): PlacedAction {
  const runnable = preview?.status === 'Runnable';
  return {
    id: form.id,
    layer: 'user',
    overriddenBy: [],
    fieldSources: {},
    entryLine: null,
    label: form.label || form.id,
    description: form.description || null,
    command: form.command,
    places: [...form.places],
    multi: form.multi,
    inputs: form.inputs.map(input),
    confirm:
      form.confirm.kind === 'no'
        ? null
        : form.confirm.kind === 'yes'
          ? { kind: 'yes' }
          : { kind: 'message', message: form.confirm.message },
    icon: form.icon || null,
    shortcut: form.shortcut || null,
    enabled: true,
    output: form.output,
    timeout: form.timeout,
    ai: form.ai,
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
