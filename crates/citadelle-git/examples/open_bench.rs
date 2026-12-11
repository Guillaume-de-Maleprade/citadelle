//! Times the git reads a repo open runs (the load-time work): each read on
//! its own, then all of them at once as the app starts them.
//!
//! `cargo run -p citadelle-git --release --example open_bench -- <repo> [runs]`

use std::path::Path;
use std::time::Instant;

use citadelle_git::{HistoryOrder, HistoryScope, Repo, TreeRefKind};

fn time<T>(label: &str, work: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let value = work();
    println!(
        "{:>7.1} ms  {label}",
        start.elapsed().as_secs_f64() * 1000.0
    );
    value
}

/// The scope a repo opens with: HEAD, every local branch and every tag.
fn default_scope(repo: &Repo) -> HistoryScope {
    HistoryScope::of(
        repo.branch_tree()
            .unwrap()
            .refs
            .into_iter()
            .filter(|r| r.kind != TreeRefKind::Remote)
            .map(|r| r.full_name),
    )
}

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("usage: open_bench <repo> [runs]");
    let runs: usize = args.next().map_or(2, |n| n.parse().unwrap());
    for run in 0..runs {
        println!("--- run {run}");
        let total = Instant::now();
        let repo = time("open", || Repo::open(Path::new(&path)).unwrap());
        time("fingerprint", || repo.fingerprint().unwrap());
        let shown = default_scope(&repo);
        time("history_page shown topo", || {
            repo.history_page(&shown, HistoryOrder::Topo, 0, 500)
                .unwrap()
        });
        time("history_page head topo", || {
            repo.history_page(&HistoryScope::default(), HistoryOrder::Topo, 0, 500)
                .unwrap()
        });
        time("history_page head firstParent", || {
            repo.history_page(&HistoryScope::default(), HistoryOrder::FirstParent, 0, 500)
                .unwrap()
        });
        time("working_dir_counts", || repo.working_dir_counts().unwrap());
        time("head_state", || repo.head_state().unwrap());
        time("branch_tree", || repo.branch_tree().unwrap());
        time("working_dir_changes", || {
            repo.working_dir_changes().unwrap()
        });
        time("operation", || repo.operation().unwrap());
        println!(
            "{:>7.1} ms  TOTAL sequential",
            total.elapsed().as_secs_f64() * 1000.0
        );

        let wall = Instant::now();
        let repo = Repo::open(Path::new(&path)).unwrap();
        let open_done = wall.elapsed().as_secs_f64() * 1000.0;
        let shown = default_scope(&repo);
        let ms = |at: Instant| at.elapsed().as_secs_f64() * 1000.0;
        std::thread::scope(|s| {
            s.spawn(|| repo.fingerprint().unwrap());
            s.spawn(|| {
                let page = repo
                    .history_page_without_files(&shown, HistoryOrder::FirstParent, 0, 500)
                    .unwrap()
                    .0;
                println!("{:>7.1} ms  quick history page shown", ms(wall));
                drop(page);
                repo.history_page(&shown, HistoryOrder::FirstParent, 0, 500)
                    .unwrap();
                println!("{:>7.1} ms  exact page with file counts", ms(wall));
            });
            s.spawn(|| {
                repo.working_dir_counts().unwrap();
                println!("{:>7.1} ms  counts", ms(wall));
            });
            s.spawn(|| repo.head_state().unwrap());
            s.spawn(|| {
                repo.branch_tree().unwrap();
                println!("{:>7.1} ms  branch tree", ms(wall));
            });
            s.spawn(|| {
                repo.working_dir_changes().unwrap();
                println!("{:>7.1} ms  zones", ms(wall));
            });
        });
        println!(
            "{open_done:>7.1} ms  open returns
{:>7.1} ms  PARALLEL wall",
            ms(wall)
        );
    }
}
