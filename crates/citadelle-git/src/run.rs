//! The action runner (spec §9): a resolved command run by Git for Windows'
//! `sh -c` in the repo folder, with the shared process setup (§4).

mod hint;
mod lines;

pub use hint::{SignInHint, SignInKind, sign_in_hint};
