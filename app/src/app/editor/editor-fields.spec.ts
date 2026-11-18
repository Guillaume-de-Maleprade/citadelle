import { placedAction } from '../commands/mock-commands';
import {
  draftAction,
  duplicateFields,
  fieldsOf,
  idFromLabel,
  insertToken,
  newFields,
  shortcutOf,
  writerLabel,
} from './editor-fields';

describe('editor fields', () => {
  it('fills a new id from the label: lowercase, spaces to dashes', () => {
    expect(idFromLabel('Deploy to Prod')).toBe('deploy-to-prod');
    expect(idFromLabel('  Run: tests!  ')).toBe('run-tests');
  });

  it('opens a new action with its place ticked', () => {
    const fields = newFields('commit');
    expect(fields.places).toEqual(['commit']);
    expect(fields.id).toBe('');
    expect(fields.enabled).toBe(true);
    expect(fields.confirm).toEqual({ kind: 'no' });
    expect(newFields(null).places).toEqual([]);
  });

  it('reads every field of an effective action into editor fields', () => {
    const fields = fieldsOf(
      placedAction({
        id: 'reset',
        description: 'Moves the branch',
        confirm: { kind: 'message', message: 'Sure?' },
        timeout: 30,
        icon: 'undo',
        inputs: [
          { name: 'mode', title: 'Mode', type: 'choice', options: ['soft', 'hard'], default: null },
          { name: 'force', title: null, type: 'checkbox', value: '--force', default: true },
        ],
      }),
    );
    expect(fields).toMatchObject({
      id: 'reset',
      description: 'Moves the branch',
      confirm: { kind: 'message', message: 'Sure?' },
      timeout: 30,
      icon: 'undo',
      shortcut: '',
    });
    expect(fields.inputs).toEqual([
      {
        name: 'mode',
        type: 'choice',
        title: 'Mode',
        default: '',
        options: ['soft', 'hard'],
        value: '',
        checked: false,
      },
      {
        name: 'force',
        type: 'checkbox',
        title: '',
        default: '',
        options: [],
        value: '--force',
        checked: true,
      },
    ]);
  });

  it('duplicates an action under its id with -copy, built-in prefix dropped', () => {
    const fields = duplicateFields(placedAction({ id: 'builtin.fetch', label: 'Fetch' }));
    expect(fields.id).toBe('fetch-copy');
    expect(fields.label).toBe('Fetch (copy)');
    expect(fields.command).toBe('git fetch --all --prune');
  });

  it('inserts a variable chip at the cursor, replacing the selected text', () => {
    expect(insertToken('git show ', 9, 9, 'sha')).toEqual({
      text: 'git show ${sha}',
      caret: 15,
    });
    expect(insertToken('git show HEAD', 9, 13, 'sha').text).toBe('git show ${sha}');
  });

  it('turns the fields into the action a Test asks inputs and confirmation for', () => {
    const fields = fieldsOf(
      placedAction({
        confirm: { kind: 'yes' },
        inputs: [{ name: 'name', title: null, type: 'text', default: null }],
      }),
    );
    const action = draftAction(fields, {
      parts: [
        { kind: 'text', text: 'git switch -c ' },
        { kind: 'filled', name: 'name', text: "''" },
      ],
      status: 'Runnable',
    });
    expect(action.inputs).toEqual([{ name: 'name', title: null, type: 'text', default: null }]);
    expect(action.confirm).toEqual({ kind: 'yes' });
    expect(action.resolved).toBe("git switch -c ''");
    expect(action.greyed).toBeNull();
    expect(action.unreviewed).toBe(false);
    expect(draftAction(fields, { parts: [], status: 'Greyed out: needs ${sha}' }).greyed).toBe(
      'Greyed out: needs ${sha}',
    );
  });

  it('records a key combination as a shortcut string', () => {
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
    expect(shortcutOf(key({ key: 'D', code: 'KeyD', ctrlKey: true, shiftKey: true }))).toBe(
      'ctrl+shift+d',
    );
    expect(shortcutOf(key({ key: '&', code: 'Digit1', ctrlKey: true }))).toBe('ctrl+1');
    expect(shortcutOf(key({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }))).toBe('alt+up');
    expect(shortcutOf(key({ key: 'F7', code: 'F7' }))).toBe('f7');
    expect(shortcutOf(key({ key: 'Control', code: 'ControlLeft', ctrlKey: true }))).toBeNull();
    expect(shortcutOf(key({ key: 'Backspace', code: 'Backspace' }))).toBe('');
  });

  it('names who made a change', () => {
    expect(writerLabel('form')).toBe('You, in the editor');
    expect(writerLabel('cli')).toBe('You, with the CLI');
    expect(writerLabel('mcp')).toBe('An agent, over MCP');
    expect(writerLabel('review')).toBe('You reviewed it');
  });
});
