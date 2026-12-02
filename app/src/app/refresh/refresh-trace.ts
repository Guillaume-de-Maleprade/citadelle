import { Injector, Service, Signal, effect, inject, untracked } from '@angular/core';
import { invoke, isTauri } from '@tauri-apps/api/core';

import { RepoChanges } from './repo-changes';

/** Where trace lines go: the Rust side's terminal, through two commands. */
@Service({ factory: () => new TauriTraceLog() })
export abstract class TraceLog {
  /** `CITADELLE_TRACE_REFRESH` is on. */
  abstract enabled(): Promise<boolean>;
  /** Prints one line, timestamped, to the terminal. */
  abstract write(text: string): Promise<void>;
}

class TauriTraceLog extends TraceLog {
  async enabled(): Promise<boolean> {
    return isTauri() && invoke<boolean>('trace_refresh_enabled');
  }
  write(text: string): Promise<void> {
    return invoke('trace_refresh_log', { text });
  }
}

/**
 * The refresh trace (#165): with `CITADELLE_TRACE_REFRESH=1`, prints each
 * refresh and which traced stores changed value to the terminal. Off by
 * default; while off, no store is followed.
 */
@Service()
export class RefreshTrace {
  private readonly sink = inject(TraceLog);
  private readonly injector = inject(Injector);
  private readonly stores: [string, Signal<unknown>][] = [];
  private on = false;

  /** Follows `value` under `name`, once the trace is on. Use `traced` instead. */
  watch(name: string, value: Signal<unknown>): void {
    this.stores.push([name, value]);
    if (this.on) this.follow(name, value);
  }

  /** Reads the flag; turns the trace on for the stores declared so far and later. */
  async start(): Promise<void> {
    this.on = await this.sink.enabled().catch(() => false);
    if (this.on) for (const [name, value] of this.stores) this.follow(name, value);
  }

  /** One trace line, when the trace is on. */
  log(text: string): void {
    if (this.on) this.sink.write(text).catch(() => {});
  }

  /**
   * Logs each time `value` notifies: "changed", or "set to an equal value"
   * (a fresh object with the same content, which still rerenders what reads
   * it). Compares by JSON, so traced values must be plain data.
   */
  private follow(name: string, value: Signal<unknown>): void {
    let before = JSON.stringify(untracked(value));
    let first = true;
    effect(
      () => {
        const now = JSON.stringify(value());
        if (first) {
          first = false;
          return;
        }
        this.log(`store ${name}: ${now === before ? 'set to an equal value' : 'changed'}`);
        before = now;
      },
      { injector: this.injector },
    );
  }
}

/**
 * Declares a store's signal as traced under `name`, where the signal is
 * declared: `readonly changes = traced('zones', signal(...))`.
 */
export function traced<S extends Signal<unknown>>(name: string, value: S): S {
  inject(RefreshTrace).watch(name, value);
  return value;
}

/** The kinds set in `changes`, as the Rust watcher lines name them. */
export function changeKinds(changes: RepoChanges): string {
  const kinds = (Object.keys(changes) as (keyof RepoChanges)[]).filter((kind) => changes[kind]);
  return kinds.join(', ') || 'nothing';
}
