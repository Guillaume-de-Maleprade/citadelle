import type { Action } from '../commands/commands';
import { span } from '../runs/fuzzy';

export const LAYER_LABELS: Record<Action['layer'], string> = {
  builtIn: 'Built-in',
  user: 'User file',
  repo: 'Repo file',
};

export function actionGroups(
  actions: readonly Action[],
  query: string,
  aiActions: boolean,
  unreviewed: ReadonlySet<string> = new Set(),
) {
  const q = query.trim().toLowerCase();
  return (['builtIn', 'user', 'repo'] as const)
    .map((layer) => ({
      label: LAYER_LABELS[layer],
      rows: actions
        .filter(
          (action) =>
            action.layer === layer &&
            (!q || span(q, `${action.label} ${action.description ?? ''}`.toLowerCase()) !== null),
        )
        .map((action) => ({
          action,
          marks: actionMarks(action, aiActions, unreviewed.has(action.id)),
        })),
    }))
    .filter((group) => group.rows.length);
}

export function actionMarks(action: Action, aiActions: boolean, unreviewed = false): string[] {
  return [
    ...(!action.enabled ? ['off'] : []),
    ...(unreviewed ? ['unreviewed'] : []),
    ...(action.overriddenBy?.length ? ['override'] : []),
    ...(action.ai && !aiActions ? ['AI actions are off'] : []),
    ...(action.untrusted ? ['not trusted'] : []),
    ...(action.shortcutWarning ? [action.shortcutWarning] : []),
  ];
}

/** Only config fields, in spec order; transport metadata is not a config field. */
export function actionFields(action: Action) {
  return (
    [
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
    ] as const
  ).map((name) => {
    let value: unknown = action[name];
    if (name === 'confirm' && action.confirm) {
      value = action.confirm.kind === 'yes' ? true : action.confirm.message;
    }
    return {
      name,
      value: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      source: LAYER_LABELS[action.fieldSources[name] ?? action.layer],
    };
  });
}
