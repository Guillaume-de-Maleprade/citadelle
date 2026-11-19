//! Icon names (spec §13.4): the client's own icons, written bare, and the
//! icon packs, written `pack:name`. A pack is vendored at a pinned version
//! and accepts its own aliases (ADR 0004); `build.rs` compiles its names in
//! from `assets/icon-packs/`.

/// The client's own icons: the bare names `icon =` accepts. Keep in sync with
/// `app/src/app/icon/icon-set.ts`.
pub(crate) const BUILT_IN: &[&str] = &[
    "fetch",
    "pull",
    "push",
    "branch",
    "commit",
    "merge",
    "rebase",
    "stash",
    "tag",
    "stage",
    "unstage",
    "discard",
    "file",
    "repo",
    "search",
    "run",
    "shield",
    "warning",
    "copy",
    "undo",
    "edit",
    "ai",
    "sparkles",
    "history",
    "settings",
    "sun",
    "moon",
    "chevron",
    "check",
    "close",
    "external",
    "terminal",
    "checkout",
    "cherry-pick",
    "reset",
    "trash",
    "unstash",
];

/// One icon pack the client ships.
#[derive(Debug)]
pub struct IconPack {
    /// The prefix before `:` in `icon =`.
    pub name: &'static str,
    /// The pinned upstream version.
    pub version: &'static str,
    /// Current names, sorted.
    names: &'static [&'static str],
    /// Old names and the current name each stands for, sorted by alias.
    aliases: &'static [(&'static str, &'static str)],
}

impl IconPack {
    /// The number of icons (current names only).
    pub fn count(&self) -> usize {
        self.names.len()
    }

    /// Whether `name` is a current name or an alias.
    fn has(&self, name: &str) -> bool {
        self.names.binary_search(&name).is_ok()
            || self.aliases.binary_search_by_key(&name, |(a, _)| a).is_ok()
    }
}

static PACKS: &[IconPack] = include!(concat!(env!("OUT_DIR"), "/icon_packs.rs"));

/// Every icon pack the client ships.
pub fn icon_packs() -> &'static [IconPack] {
    PACKS
}

fn find_pack(name: &str) -> Result<&'static IconPack, String> {
    PACKS.iter().find(|pack| pack.name == name).ok_or_else(|| {
        let names: Vec<_> = PACKS.iter().map(|pack| pack.name).collect();
        format!("unknown icon pack \"{name}\"; packs: {}", names.join(", "))
    })
}

/// Checks an `icon =` value: a bare name of the client's own icons, or
/// `pack:name` with a current name or an alias. The error suggests the name
/// when one is clearly closest.
pub(crate) fn check_icon(value: &str) -> Result<(), String> {
    let (prefix, name, candidates): (&str, &str, Vec<&str>) = match value.split_once(':') {
        Some((pack, name)) => {
            let pack = find_pack(pack)?;
            if pack.has(name) {
                return Ok(());
            }
            let candidates = pack
                .names
                .iter()
                .copied()
                .chain(pack.aliases.iter().map(|(alias, _)| *alias))
                .collect();
            (pack.name, name, candidates)
        }
        None if BUILT_IN.contains(&value) => return Ok(()),
        None => ("", value, BUILT_IN.to_vec()),
    };
    let written = |name: &str| match prefix {
        "" => name.to_owned(),
        pack => format!("{pack}:{name}"),
    };
    Err(match closest(name, &candidates) {
        Some(near) => format!(
            "unknown icon \"{value}\"; did you mean \"{}\"?",
            written(near)
        ),
        None => format!("unknown icon \"{value}\""),
    })
}

/// The one candidate clearly closest to `name`: at most two edits away, and
/// nearer than every other candidate.
fn closest<'a>(name: &str, candidates: &[&'a str]) -> Option<&'a str> {
    let mut best: Option<(usize, &str)> = None;
    let mut tied = false;
    for candidate in candidates {
        let distance = edit_distance(name, candidate);
        match best {
            Some((d, _)) if distance > d => {}
            Some((d, _)) if distance == d => tied = true,
            _ => {
                best = Some((distance, candidate));
                tied = false;
            }
        }
    }
    let (distance, near) = best?;
    (!tied && distance <= 2 && distance * 2 < name.chars().count()).then_some(near)
}

/// Edits (insert, delete, substitute, swap two neighbours) between `a` and `b`.
fn edit_distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut rows = vec![vec![0; b.len() + 1]; a.len() + 1];
    for (i, row) in rows.iter_mut().enumerate() {
        row[0] = i;
    }
    for (j, cell) in rows[0].iter_mut().enumerate() {
        *cell = j;
    }
    for i in 1..=a.len() {
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut d = (rows[i - 1][j] + 1)
                .min(rows[i][j - 1] + 1)
                .min(rows[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                d = d.min(rows[i - 2][j - 2] + 1);
            }
            rows[i][j] = d;
        }
    }
    rows[a.len()][b.len()]
}

/// The current names in `pack` (the client's own icons when `None`) whose
/// name or alias contains `query`: an exact match first, then names that
/// start with it, then the rest, each group in the pack's order. An empty query
/// lists every icon.
pub fn list_icons(pack: Option<&str>, query: &str) -> Result<Vec<&'static str>, String> {
    let (names, aliases): (&[&str], &[(&str, &str)]) = match pack {
        Some(pack) => {
            let pack = find_pack(pack)?;
            (pack.names, pack.aliases)
        }
        None => (BUILT_IN, &[]),
    };
    let query = query.trim().to_lowercase();
    let rank = |name: &str| {
        let alias_hit = || {
            aliases
                .iter()
                .any(|(alias, current)| *current == name && alias.contains(query.as_str()))
        };
        if name == query {
            Some(0u8)
        } else if name.starts_with(query.as_str()) {
            Some(1)
        } else if name.contains(query.as_str()) {
            Some(2)
        } else if alias_hit() {
            Some(3)
        } else {
            None
        }
    };
    let mut hits: Vec<(u8, &'static str)> = names
        .iter()
        .filter_map(|name| rank(name).map(|rank| (rank, *name)))
        .collect();
    hits.sort_by_key(|(rank, _)| *rank);
    Ok(hits.into_iter().map(|(_, name)| name).collect())
}
