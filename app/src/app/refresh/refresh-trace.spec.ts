import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { RefreshTrace, TraceLog, traced } from './refresh-trace';

class FakeTraceLog extends TraceLog {
  on = true;
  lines: string[] = [];
  async enabled(): Promise<boolean> {
    return this.on;
  }
  async write(text: string): Promise<void> {
    this.lines.push(text);
  }
}

describe('RefreshTrace', () => {
  let log: FakeTraceLog;
  let trace: RefreshTrace;

  /** A store's signal, declared through `traced` as a store does. */
  function store<T>(name: string, initial: T) {
    return runInInjectionContext(TestBed.inject(Injector), () => traced(name, signal(initial)));
  }

  beforeEach(() => {
    log = new FakeTraceLog();
    TestBed.configureTestingModule({ providers: [{ provide: TraceLog, useValue: log }] });
    trace = TestBed.inject(RefreshTrace);
  });

  it('tells a store that changed value from one set to an equal value', async () => {
    const zones = store('zones', { staged: ['a.ts'] });
    await trace.start();
    TestBed.tick();

    zones.set({ staged: ['a.ts'] });
    TestBed.tick();
    zones.set({ staged: ['a.ts', 'b.ts'] });
    TestBed.tick();

    expect(log.lines).toEqual(['store zones: set to an equal value', 'store zones: changed']);
  });

  it('follows a store declared after the trace started', async () => {
    await trace.start();
    const toolbar = store('toolbar', [1]);
    TestBed.tick();

    toolbar.set([2]);
    TestBed.tick();

    expect(log.lines).toEqual(['store toolbar: changed']);
  });

  it('logs nothing while the flag is off', async () => {
    log.on = false;
    const zones = store('zones', 1);
    await trace.start();

    zones.set(2);
    TestBed.tick();
    trace.log('refresh: index');

    expect(log.lines).toEqual([]);
  });
});
