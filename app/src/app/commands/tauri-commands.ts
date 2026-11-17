import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';

import type {
  Commands,
  Commit,
  CommitDetails,
  ConfigView,
  GitCheck,
  HistoryScope,
  HunkPick,
  Layout,
  Repo,
  Theme,
  WorkingDirChanges,
  WorkingDirCounts,
} from './commands';

/** `Commands` over Tauri's `invoke`; command names match `crates/citadelle-app/src/lib.rs`. */
export class TauriCommands implements Commands {
  async checkGit(): Promise<GitCheck> {
    try {
      return { ok: true, version: await invoke<string>('check_git') };
    } catch (message) {
      return { ok: false, message: String(message) };
    }
  }

  openRepo(path: string): Promise<Repo> {
    return invoke<Repo>('open_repo', { path });
  }

  historyPage(scope: HistoryScope, skip: number): Promise<Commit[]> {
    return invoke<Commit[]>('history_page', { scope, skip });
  }

  workingDirCounts(): Promise<WorkingDirCounts> {
    return invoke<WorkingDirCounts>('working_dir_counts');
  }

  commitDetails(sha: string): Promise<CommitDetails> {
    return invoke<CommitDetails>('commit_details', { sha });
  }

  workingDirChanges(): Promise<WorkingDirChanges> {
    return invoke<WorkingDirChanges>('working_dir_changes');
  }

  stageFiles(paths: string[]): Promise<void> {
    return invoke<void>('stage_files', { paths });
  }

  unstageFiles(paths: string[]): Promise<void> {
    return invoke<void>('unstage_files', { paths });
  }

  stageAll(): Promise<void> {
    return invoke<void>('stage_all');
  }

  unstageAll(): Promise<void> {
    return invoke<void>('unstage_all');
  }

  stageHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void> {
    return invoke<void>('stage_hunks', { path, untracked, picks });
  }

  unstageHunks(path: string, oldPath: string | null, picks: HunkPick[]): Promise<void> {
    return invoke<void>('unstage_hunks', { path, oldPath, picks });
  }

  loadLayout(): Promise<Layout> {
    return invoke<Layout>('load_layout');
  }

  saveLayout(layout: Layout): Promise<void> {
    return invoke<void>('save_layout', { layout });
  }

  loadConfig(): Promise<ConfigView> {
    return invoke<ConfigView>('load_config');
  }

  onConfigChanged(listener: (view: ConfigView) => void): Promise<() => void> {
    return listen<ConfigView>('config-changed', (event) => listener(event.payload));
  }

  setTheme(theme: Theme): Promise<void> {
    return invoke<void>('set_theme', { theme });
  }

  async pickFolder(): Promise<string | null> {
    const picked = await open({ directory: true, multiple: false, title: 'Open a repo' });
    return typeof picked === 'string' ? picked : null;
  }

  minimizeWindow(): Promise<void> {
    return getCurrentWindow().minimize();
  }

  toggleMaximizeWindow(): Promise<void> {
    return getCurrentWindow().toggleMaximize();
  }

  closeWindow(): Promise<void> {
    return getCurrentWindow().close();
  }
}
