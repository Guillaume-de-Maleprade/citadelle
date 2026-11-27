/** The CSS snippets as Settings lists and the window applies them (spec §13.6). */

import type { ConfigFileError } from './commands';

/** A CSS snippet in the Settings list; its filename is its identity. */
export interface SnippetEntry {
  name: string;
  enabled: boolean;
}

/** One snippet's CSS as the window applies it, after the resource policy. */
export interface AppliedSnippet {
  name: string;
  css: string;
}

/** The CSS snippets as the backend has them (Rust: `SnippetsView`). */
export interface SnippetsView {
  /** The snippets folder, which Open snippets folder opens. */
  folder: string;
  /** The discovered snippets in effective order. */
  snippets: SnippetEntry[];
  /** The CSS to apply after the built-in styles, in order; empty when suspended or bypassed. */
  applied: AppliedSnippet[];
  /** Started with the snippet bypass: no snippet styling this session. */
  bypassed: boolean;
  /** All snippets are suspended (saved): no snippet styling until resumed. */
  suspended: boolean;
  /** The list is in a dragged order rather than alphabetical order. */
  manualOrder: boolean;
  /** One per enabled snippet that fails to read. */
  errors: ConfigFileError[];
}

/**
 * Suspended or bypassed, no snippet styling applies, whatever `applied`
 * holds. The backend's `view()` already leaves `applied` empty then; the
 * window checks again as a second guard.
 */
export function snippetStylingOff(view: Pick<SnippetsView, 'bypassed' | 'suspended'>): boolean {
  return view.bypassed || view.suspended;
}

/** A problem Check enabled snippets found (Rust: `snippets::check::Diagnostic`). */
export interface SnippetDiagnostic {
  /** The file can't be read, CSS the WebView skips, or an ignored import/resource. */
  kind: 'read' | 'syntax' | 'ignored';
  /** 1-based; `null` when the problem is the whole file. */
  line: number | null;
  column: number | null;
  message: string;
}

/** The diagnostics of one enabled snippet (Rust: `SnippetCheck`). */
export interface SnippetCheck {
  name: string;
  /** The full path, to find the file in an editor. */
  file: string;
  /** In file order; empty when the check found nothing. */
  diagnostics: SnippetDiagnostic[];
}
