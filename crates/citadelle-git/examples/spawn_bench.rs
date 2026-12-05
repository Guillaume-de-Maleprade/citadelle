//! How git process starts scale when several run at once: plain `Command`
//! against the Job Object path every app git call takes.
use std::process::{Command, Stdio};
use std::time::Instant;

use citadelle_git::process::Process;

fn main() {
    let dir = std::env::args().nth(1).unwrap();
    let make = || {
        let mut command = Command::new("git");
        command
            .current_dir(&dir)
            .args(["rev-parse", "HEAD"])
            .stdin(Stdio::null());
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
        command
    };
    for n in [1usize, 4, 12, 16] {
        for job in [false, true] {
            let wall = Instant::now();
            std::thread::scope(|s| {
                for _ in 0..n {
                    s.spawn(|| {
                        let mut command = make();
                        if job {
                            Process::spawn(&mut command)
                                .unwrap()
                                .wait_with_output()
                                .unwrap();
                        } else {
                            command.output().unwrap();
                        }
                    });
                }
            });
            let ms = wall.elapsed().as_secs_f64() * 1000.0;
            println!("{n:>2} at once, job {job:>5}: {ms:>6.1} ms");
        }
    }
    let start = Instant::now();
    for _ in 0..20 {
        let mut command = make();
        Process::spawn(&mut command)
            .unwrap()
            .wait_with_output()
            .unwrap();
    }
    println!(
        "20 in a row, job: {:>6.1} ms each",
        start.elapsed().as_secs_f64() * 50.0
    );
    let start = Instant::now();
    for _ in 0..20 {
        make().output().unwrap();
    }
    println!(
        "20 in a row, plain: {:>6.1} ms each",
        start.elapsed().as_secs_f64() * 50.0
    );
}
