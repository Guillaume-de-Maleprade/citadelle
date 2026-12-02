import { placedAction } from '../commands/mock-commands';
import { actionFields, actionGroups, actionMarks } from './actions-list';

describe('read-only actions list', () => {
  it('filters labels and descriptions as case-insensitive fuzzy subsequences without changing group order', () => {
    const actions = [
      placedAction({ id: 'a', label: 'Publish branch', description: null }),
      placedAction({
        id: 'b',
        layer: 'user',
        label: 'Ship',
        description: 'Publish branch to origin',
      }),
      placedAction({ id: 'c', label: 'Fetch' }),
    ];
    expect(
      actionGroups(actions, ' PBR ', false).flatMap((g) => g.rows.map((r) => r.action.id)),
    ).toEqual(['a', 'b']);
    expect(actionGroups(actions, 'xyz', false)).toEqual([]);
  });

  it('shows every effective config field with its own source, including false, empty lists and null', () => {
    const fields = actionFields(
      placedAction({
        layer: 'user',
        enabled: false,
        places: [],
        fieldSources: { command: 'repo', enabled: 'repo' },
      }),
    );
    expect(fields.map((field) => field.name)).toEqual([
      'id',
      'label',
      'description',
      'command',
      'places',
      'multi',
      'inputs',
      'confirm',
      'icon',
      'shortcut',
      'enabled',
      'output',
      'timeout',
      'ai',
      'detach',
    ]);
    expect(fields.find((field) => field.name === 'enabled')).toEqual({
      name: 'enabled',
      value: 'false',
      source: 'Repo file',
    });
    expect(fields.find((field) => field.name === 'places')).toEqual({
      name: 'places',
      value: '[]',
      source: 'User file',
    });
    expect(fields.find((field) => field.name === 'description')?.value).toBe('null');
    expect(
      actionFields(placedAction({ confirm: { kind: 'yes' } })).find(
        (field) => field.name === 'confirm',
      )?.value,
    ).toBe('true');
    expect(
      actionFields(placedAction({ confirm: { kind: 'message', message: 'Really?' } })).find(
        (field) => field.name === 'confirm',
      )?.value,
    ).toBe('Really?');
  });
  it('keeps every action in layer and place order, including off, no-place and AI-off rows', () => {
    const actions = [
      placedAction({ id: 'b', enabled: false, overriddenBy: ['user'] }),
      placedAction({ id: 'u', layer: 'user', places: [], ai: true }),
      placedAction({
        id: 'r',
        layer: 'repo',
        untrusted: true,
        shortcutWarning: 'held by Fetch (fetch)',
      }),
    ];
    const groups = actionGroups(actions, '', false);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.action.id)])).toEqual([
      ['Built-in', ['b']],
      ['User file', ['u']],
      ['Repo file', ['r']],
    ]);
    expect(groups.map((g) => g.rows[0].marks)).toEqual([
      ['off', 'override'],
      ['AI actions are off'],
      ['not trusted', 'held by Fetch (fetch)'],
    ]);
  });

  it('marks the unreviewed actions, from the ids the config view lists', () => {
    const actions = [placedAction({ id: 'a' }), placedAction({ id: 'b', layer: 'user' })];

    const groups = actionGroups(actions, '', false, new Set(['b']));

    expect(groups.map((g) => g.rows[0].marks)).toEqual([[], ['unreviewed']]);
    expect(actionMarks(placedAction({ enabled: false }), false, true)).toEqual([
      'off',
      'unreviewed',
    ]);
  });
});
