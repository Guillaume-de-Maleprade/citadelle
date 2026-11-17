mod support;

use citadelle_git::Repo;
use support::TestRepo;

#[test]
fn conflicted_diffs_keep_each_files_content_with_a_fixed_process_budget() {
    // Trace real Git launches in an isolated test process, without changing
    // the environment of other tests running in parallel.
    const TRACE: &str = "CITADELLE_CONFLICT_TRACE";
    let Ok(trace) = std::env::var(TRACE) else {
        let dir = tempfile::tempdir().unwrap();
        let trace = dir.path().join("git-trace.json");
        let result = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "conflicted_diffs_keep_each_files_content_with_a_fixed_process_budget",
                "--nocapture",
            ])
            .env(TRACE, &trace)
            .env("GIT_TRACE2_EVENT", &trace)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}\n{}",
            String::from_utf8_lossy(&result.stdout),
            String::from_utf8_lossy(&result.stderr)
        );
        return;
    };
    let repo = TestRepo::new();
    repo.git(&["config", "core.autocrlf", "false"]);
    let paths = [
        "a unchanged.txt",
        "b space.txt",
        "c-é.txt",
        "d binary",
        "e deleted",
    ];
    for path in paths {
        repo.write(path, &format!("base {path}\n"));
    }
    repo.commit_all("base");
    repo.git(&["switch", "-c", "feature"]);
    for path in paths {
        repo.write(path, &format!("feature {path}\n"));
    }
    repo.commit_all("feature");
    repo.git(&["switch", "main"]);
    for path in paths {
        repo.write(path, &format!("main {path}\n"));
    }
    repo.commit_all("main");
    let merge = std::process::Command::new("git")
        .args(["merge", "feature"])
        .current_dir(repo.path())
        .output()
        .unwrap();
    assert!(!merge.status.success());
    // Unmerged index entries remain even when a working copy equals HEAD,
    // becomes binary, or is deleted. None may shift a later file's patch.
    repo.write(paths[0], &format!("main {}\n", paths[0]));
    repo.write_bytes(paths[3], b"\0binary resolution");
    std::fs::remove_file(repo.path().join(paths[4])).unwrap();
    let open = Repo::open(repo.path()).unwrap();
    let launches = || {
        std::fs::read_to_string(&trace)
            .unwrap()
            .lines()
            .filter(|line| line.contains("\"event\":\"start\""))
            .count()
    };
    let before = launches();
    let changes = open.working_dir_changes().unwrap();
    let processes = launches() - before;
    assert!(
        processes <= 14,
        "view launched {processes} Git processes for five conflicts; budget is fixed at 14 including SSH lookups"
    );
    assert_eq!(
        changes
            .conflicted
            .iter()
            .map(|file| file.diff.path.as_str())
            .collect::<Vec<_>>(),
        paths
    );
    assert!(changes.conflicted[0].diff.hunks.is_empty());
    assert_eq!(changes.conflicted[0].conflicts, 0);
    for index in [1, 2] {
        let file = &changes.conflicted[index];
        assert_eq!(file.conflicts, 1);
        let lines: Vec<_> = file
            .diff
            .hunks
            .iter()
            .flat_map(|hunk| &hunk.lines)
            .map(|line| line.text.as_str())
            .collect();
        assert!(lines.contains(&format!("feature {}", paths[index]).as_str()));
        assert!(lines.contains(&"<<<<<<< HEAD"));
        assert!(!lines.iter().any(|line| line.contains(paths[3])));
    }
    assert_eq!(
        changes.conflicted[3].diff.binary.unwrap().new_size,
        Some(18)
    );
    assert_eq!(changes.conflicted[4].diff.removed, 1);
    assert!(changes.unstaged.is_empty());
    assert!(changes.staged.is_empty());
}
