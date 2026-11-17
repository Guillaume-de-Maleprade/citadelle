import { TestBed } from '@angular/core/testing';

import { MockCommands, configView, provideMockCommands } from '../commands/mock-commands';
import { TrustReviewView } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { TrustStore } from './trust-store';

const HASH = 'ba7816bf';
const REVIEW: TrustReviewView = {
  hash: HASH,
  actions: [
    { id: 'deploy', label: 'Deploy', command: 'make deploy', isOverride: false },
    { id: 'builtin.push', label: 'Push', command: 'git push --force', isOverride: true },
  ],
  diff: null,
};

describe('TrustStore', () => {
  let mock: MockCommands;
  let store: TrustStore;

  beforeEach(async () => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    store = TestBed.inject(TrustStore);
  });

  it('shows the banner with the action count for an untrusted repo file', () => {
    mock.emitConfig(configView({ repoFile: { trust: 'untrusted', hash: HASH, actionCount: 2 } }));

    expect(store.banner()).toBe('This repo defines 2 actions');
  });

  it('shows no banner for a trusted, ignored or missing repo file', () => {
    expect(store.banner()).toBeNull();
    mock.emitConfig(configView({ repoFile: { trust: 'ignored', hash: HASH, actionCount: 2 } }));
    expect(store.banner()).toBeNull();
    mock.emitConfig(configView({ repoFile: { trust: 'trusted', hash: HASH, actionCount: 2 } }));
    expect(store.banner()).toBeNull();
  });

  it('says "1 action" for a single action', () => {
    mock.emitConfig(configView({ repoFile: { trust: 'untrusted', hash: HASH, actionCount: 1 } }));

    expect(store.banner()).toBe('This repo defines 1 action');
  });

  it('opens the review and trusts the version it showed', async () => {
    mock.review = REVIEW;

    await store.openReview();
    expect(store.review()).toEqual(REVIEW);

    await store.trust();
    expect(mock.calls).toContain(`trustRepoFile ${HASH}`);
    expect(store.review()).toBeNull();
  });

  it('reports a failed review read instead of leaving an unhandled rejection', async () => {
    vi.spyOn(mock, 'repoFileReview').mockRejectedValue('Could not read the repo file');

    await store.openReview();

    expect(store.review()).toBeNull();
    expect(store.error()).toBe('Could not read the repo file');
  });

  it('ignores the version the review showed', async () => {
    mock.review = REVIEW;
    await store.openReview();

    await store.ignore();

    expect(mock.calls).toContain(`ignoreRepoFile ${HASH}`);
    expect(store.review()).toBeNull();
  });

  it('cancel closes the review without deciding', async () => {
    mock.review = REVIEW;
    await store.openReview();

    store.cancel();

    expect(store.review()).toBeNull();
    expect(mock.calls.filter((call) => call.includes('RepoFile '))).toEqual([]);
  });

  it('keeps the review open with the error when the file changed under it', async () => {
    mock.review = REVIEW;
    mock.trustError = 'The repo file changed since this review; review it again';
    await store.openReview();

    await store.trust();

    expect(store.review()).toEqual(REVIEW);
    expect(store.error()).toBe('The repo file changed since this review; review it again');
  });
});
