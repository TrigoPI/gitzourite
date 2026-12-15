use std::cmp::Reverse;
use std::collections::HashSet;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::commit::{self, CommitSummary};
use super::error::{GitError, GitErrorKind};
use super::runner::{Git, Reach};
use super::stash::{self, Entry};

/// Commits per page: enough to fill a tall window several times over, few
/// enough that a page reads in a blink on a large repository.
const PAGE_SIZE: usize = 200;

/// Per matching commit: its id and committer date, to merge two searches.
const MATCH_FORMAT: &str = "--format=%H%x00%ct";

/// Which commits the history shows.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryFilter {
    /// Also follow the remote branches.
    pub remotes: bool,
    /// Also follow the tags.
    pub tags: bool,
    /// Text to look for; blank shows every commit.
    pub text: String,
}

/// One page of the history, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub commits: Vec<HistoryRow>,
    /// Whether a page follows this one.
    pub has_more: bool,
    /// How many commits a search matches on all its pages; `None` without
    /// text, where counting would walk the whole history.
    pub match_count: Option<usize>,
}

/// What a row of the history stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RowKind {
    Commit,
    /// A stash entry, drawn off the commit it was stashed on.
    Stash,
}

/// A row of the history: a commit's summary, and whether it is a stash's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRow {
    #[serde(flatten)]
    pub commit: CommitSummary,
    pub kind: RowKind,
}

impl HistoryRow {
    fn commit(commit: CommitSummary) -> Self {
        Self {
            commit,
            kind: RowKind::Commit,
        }
    }
}

/// A commit a text search found, with the date it is ordered by.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Match {
    sha: String,
    committer_date: i64,
}

/// The page of the history that starts `skip` commits in.
///
/// The commits are those reachable from the local branches, from the
/// remote branches and the tags when the filter asks for them, and from
/// HEAD (a detached HEAD has commits on no branch). Without text, they come
/// in `--date-order`, each stash among them as a row of its own whose only
/// parent is its base: the commits git made inside a stash, for its index
/// and its untracked files, are never rows, and `skip` counts rows.
///
/// With text, a commit matches when any of these holds, case-insensitively
/// and with the text taken literally:
/// - the text is 4 to 64 hex characters naming it by a unique prefix of its
///   id (an ambiguous or unknown prefix names nothing). That commit comes
///   first;
/// - its message, subject or body, contains the text;
/// - its author's name or email contains the text.
///
/// The message and author matches follow, newest committer date first.
/// Git ANDs `--grep` with `--author`, so each is a search of its own and
/// the union is made here.
pub fn page(
    git: &Git,
    dir: &Path,
    filter: &HistoryFilter,
    skip: usize,
) -> Result<HistoryPage, GitError> {
    let head = commit::verify(git, dir, "HEAD")?;
    let refs = log_refs(filter, head.is_some());
    let text = filter.text.trim();
    if text.is_empty() {
        let stashes = if head.is_some() {
            stash::entries(git, dir)?
        } else {
            Vec::new()
        };
        unfiltered_page(git, dir, &refs, &stashes, skip)
    } else {
        search_page(git, dir, &refs, text, skip)
    }
}

/// The revisions the log starts from. `--all` would also follow the stash
/// and notes, which are not history. An unborn HEAD is left out: `git log
/// HEAD` fails in an empty repository.
fn log_refs(filter: &HistoryFilter, head_has_commit: bool) -> Vec<&'static str> {
    let mut refs = vec!["--branches"];
    if filter.remotes {
        refs.push("--remotes");
    }
    if filter.tags {
        refs.push("--tags");
    }
    if head_has_commit {
        refs.push("HEAD");
    }
    refs
}

fn unfiltered_page(
    git: &Git,
    dir: &Path,
    refs: &[&str],
    stashes: &[Entry],
    skip: usize,
) -> Result<HistoryPage, GitError> {
    let internal: HashSet<&str> = stashes
        .iter()
        .flat_map(|entry| entry.internal().iter().map(String::as_str))
        .collect();
    let stash_shas: HashSet<&str> = stashes.iter().map(|entry| entry.sha.as_str()).collect();
    let mut revisions = refs.to_vec();
    revisions.extend(stashes.iter().map(|entry| entry.sha.as_str()));
    let start = if internal.is_empty() {
        skip
    } else {
        walked_position(git, dir, &revisions, &internal, skip)?
    };
    let skip = format!("--skip={start}");
    // One more row than a page tells whether another page follows; the
    // window also holds room for every internal commit it may leave out.
    let count = format!("--max-count={}", PAGE_SIZE + 1 + internal.len());
    let mut args = vec!["--date-order", &skip, &count];
    args.extend(&revisions);
    // A file named like a revision (`HEAD`) must not make it ambiguous.
    args.push("--");
    let mut rows = rows_of(commit::summaries(git, dir, &args)?, &stash_shas, &internal);
    let has_more = rows.len() > PAGE_SIZE;
    rows.truncate(PAGE_SIZE);
    Ok(HistoryPage {
        commits: rows,
        has_more,
        match_count: None,
    })
}

/// How many commits `git log` walks past to show `rows` rows, the internal
/// commits of the stashes left out: what `--skip` takes. Only ids are read,
/// and no more than the rows and every internal commit.
fn walked_position(
    git: &Git,
    dir: &Path,
    revisions: &[&str],
    internal: &HashSet<&str>,
    rows: usize,
) -> Result<usize, GitError> {
    if rows == 0 {
        return Ok(0);
    }
    let count = format!("--max-count={}", rows + internal.len());
    let mut args = vec!["rev-list", "--date-order", &count];
    args.extend(revisions);
    args.push("--");
    let walked = git.run(dir, args, Reach::Local)?;
    Ok(position_after(walked.lines(), internal, rows))
}

/// The number of `walked` ids to pass over to leave `rows` of them that
/// are not `internal` behind; all of them when there are fewer.
fn position_after<'a>(
    walked: impl Iterator<Item = &'a str>,
    internal: &HashSet<&str>,
    rows: usize,
) -> usize {
    let mut seen = 0;
    let mut passed = 0;
    for sha in walked {
        if seen == rows {
            break;
        }
        passed += 1;
        if !internal.contains(sha) {
            seen += 1;
        }
    }
    passed
}

/// The rows of `commits`: a stash's own commit keeps only its first
/// parent, its base, and the commits inside a stash are left out.
fn rows_of(
    commits: Vec<CommitSummary>,
    stashes: &HashSet<&str>,
    internal: &HashSet<&str>,
) -> Vec<HistoryRow> {
    commits
        .into_iter()
        .filter(|commit| !internal.contains(commit.sha.as_str()))
        .map(|mut commit| {
            if stashes.contains(commit.sha.as_str()) {
                commit.parents.truncate(1);
                HistoryRow {
                    commit,
                    kind: RowKind::Stash,
                }
            } else {
                HistoryRow::commit(commit)
            }
        })
        .collect()
}

/// A search lists commits only: a stash is not part of the history it
/// searches.
fn search_page(
    git: &Git,
    dir: &Path,
    refs: &[&str],
    text: &str,
    skip: usize,
) -> Result<HistoryPage, GitError> {
    let named = match commit::find(git, dir, text)? {
        Some(sha) if is_reachable(git, dir, &sha, refs)? => Some(sha),
        _ => None,
    };
    let by_message = search(git, dir, refs, &format!("--grep={text}"))?;
    let by_author = search(git, dir, refs, &format!("--author={text}"))?;
    let found = merge_matches(named, by_message, by_author);
    let (shas, has_more) = page_of(&found, skip);
    let match_count = Some(found.len());
    if shas.is_empty() {
        return Ok(HistoryPage {
            commits: Vec::new(),
            has_more,
            match_count,
        });
    }
    // Lists the commits as given, in the order given, without their
    // ancestors.
    let mut args = vec!["--no-walk=unsorted"];
    args.extend(shas.iter().map(String::as_str));
    args.push("--");
    Ok(HistoryPage {
        commits: commit::summaries(git, dir, &args)?
            .into_iter()
            .map(HistoryRow::commit)
            .collect(),
        has_more,
        match_count,
    })
}

/// Whether `sha` is in the history the refs show: `rev-list` lists nothing
/// when every commit reachable from `sha` is reachable from them.
fn is_reachable(git: &Git, dir: &Path, sha: &str, refs: &[&str]) -> Result<bool, GitError> {
    let mut args = vec!["rev-list", "--max-count=1", sha, "--not"];
    args.extend(refs);
    args.push("--");
    Ok(git.run(dir, args, Reach::Local)?.trim().is_empty())
}

/// The commits `pattern` (`--grep=` or `--author=`) matches, as a
/// case-insensitive fixed string, in the history the refs show.
fn search(git: &Git, dir: &Path, refs: &[&str], pattern: &str) -> Result<Vec<Match>, GitError> {
    let mut args = vec!["-i", "-F", "--date-order", MATCH_FORMAT, pattern];
    args.extend(refs);
    args.push("--");
    parse_matches(&commit::log(git, dir, &args)?)
}

/// `git log -z` with `MATCH_FORMAT`: id and date, each ending with a NUL.
fn parse_matches(stdout: &str) -> Result<Vec<Match>, GitError> {
    let fields: Vec<&str> = stdout.split_terminator('\0').collect();
    let (pairs, rest) = fields.as_chunks::<2>();
    if !rest.is_empty() {
        return Err(GitError::new(
            GitErrorKind::Failed,
            "a search printed an id without its date",
        ));
    }
    pairs
        .iter()
        .map(|&[sha, date]| {
            let committer_date = date.parse().map_err(|_| {
                GitError::new(GitErrorKind::Failed, format!("{date} is not a unix date"))
            })?;
            Ok(Match {
                sha: sha.to_owned(),
                committer_date,
            })
        })
        .collect()
}

/// The commit named by its id first, then the message and author matches
/// once each, newest committer date first. The sort is stable, so commits
/// of the same date keep git's order, the message matches first.
fn merge_matches(
    named: Option<String>,
    by_message: Vec<Match>,
    by_author: Vec<Match>,
) -> Vec<String> {
    let mut seen: HashSet<String> = named.iter().cloned().collect();
    let mut found: Vec<Match> = by_message
        .into_iter()
        .chain(by_author)
        .filter(|found| seen.insert(found.sha.clone()))
        .collect();
    found.sort_by_key(|found| Reverse(found.committer_date));
    named
        .into_iter()
        .chain(found.into_iter().map(|found| found.sha))
        .collect()
}

/// The ids of the page that starts `skip` in, and whether more follow.
fn page_of(found: &[String], skip: usize) -> (&[String], bool) {
    let start = skip.min(found.len());
    let end = skip.saturating_add(PAGE_SIZE).min(found.len());
    (&found[start..end], end < found.len())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::super::testing::{git_at, git_in};
    use super::*;

    fn filter(remotes: bool, tags: bool, text: &str) -> HistoryFilter {
        HistoryFilter {
            remotes,
            tags,
            text: text.to_owned(),
        }
    }

    fn found(sha: &str, committer_date: i64) -> Match {
        Match {
            sha: sha.to_owned(),
            committer_date,
        }
    }

    #[test]
    fn follows_the_branches_and_what_the_filter_adds() {
        assert_eq!(
            log_refs(&filter(false, false, ""), true),
            ["--branches", "HEAD"]
        );
        assert_eq!(
            log_refs(&filter(true, true, ""), true),
            ["--branches", "--remotes", "--tags", "HEAD"]
        );
        assert_eq!(
            log_refs(&filter(false, true, ""), false),
            ["--branches", "--tags"]
        );
    }

    #[test]
    fn puts_the_named_commit_first_then_the_rest_newest_first_once_each() {
        let merged = merge_matches(
            Some("named".to_owned()),
            vec![found("m-new", 30), found("both", 20), found("named", 10)],
            vec![found("a-newest", 40), found("both", 20), found("a-tie", 20)],
        );

        assert_eq!(merged, ["named", "a-newest", "m-new", "both", "a-tie"]);
    }

    #[test]
    fn merges_matches_without_a_named_commit() {
        assert_eq!(
            merge_matches(None, vec![found("m", 1)], vec![found("a", 2)]),
            ["a", "m"]
        );
        assert!(merge_matches(None, Vec::new(), Vec::new()).is_empty());
    }

    #[test]
    fn slices_a_page_of_matches() {
        let found: Vec<String> = (0..PAGE_SIZE + 5).map(|index| index.to_string()).collect();

        let (first, more_after_first) = page_of(&found, 0);
        let (second, more_after_second) = page_of(&found, PAGE_SIZE);
        let (beyond, more_beyond) = page_of(&found, usize::MAX);

        assert_eq!(first.len(), PAGE_SIZE);
        assert!(more_after_first);
        assert_eq!(second, &found[PAGE_SIZE..]);
        assert!(!more_after_second);
        assert!(beyond.is_empty());
        assert!(!more_beyond);
    }

    #[test]
    fn parses_search_matches() {
        assert_eq!(
            parse_matches("aaaa\x001700000000\0bbbb\x001600000000\0").unwrap(),
            [found("aaaa", 1_700_000_000), found("bbbb", 1_600_000_000)]
        );
        assert!(parse_matches("").unwrap().is_empty());
        assert_eq!(
            parse_matches("aaaa\0").unwrap_err().kind,
            GitErrorKind::Failed
        );
    }

    fn ids(names: &[&'static str]) -> HashSet<&'static str> {
        names.iter().copied().collect()
    }

    #[test]
    fn passes_over_the_internal_commits_to_reach_a_row() {
        let walked = ["w", "i", "u", "a", "b", "j", "c"];
        let internal = ids(&["i", "u", "j"]);
        let at = |rows| position_after(walked.iter().copied(), &internal, rows);

        assert_eq!(at(0), 0);
        assert_eq!(at(1), 1);
        assert_eq!(at(2), 4);
        assert_eq!(at(3), 5);
        assert_eq!(at(4), 7);
        assert_eq!(at(9), 7);
    }

    fn summary(sha: &str, parents: &[&str]) -> CommitSummary {
        let signature = commit::Signature {
            name: "Léa".to_owned(),
            email: "lea@example.com".to_owned(),
            date: 1,
        };
        CommitSummary {
            sha: sha.to_owned(),
            parents: parents.iter().map(|&parent| parent.to_owned()).collect(),
            author: signature.clone(),
            committer: signature,
            subject: sha.to_owned(),
        }
    }

    #[test]
    fn keeps_a_stash_on_its_base_and_leaves_out_what_is_inside_it() {
        let rows = rows_of(
            vec![
                summary("w", &["b", "i", "u"]),
                summary("i", &["b"]),
                summary("u", &[]),
                summary("b", &["a"]),
            ],
            &ids(&["w"]),
            &ids(&["i", "u"]),
        );

        let shapes: Vec<(&str, &[String], RowKind)> = rows
            .iter()
            .map(|row| (row.commit.sha.as_str(), &row.commit.parents[..], row.kind))
            .collect();
        assert_eq!(
            shapes,
            [
                ("w", &["b".to_owned()][..], RowKind::Stash),
                ("b", &["a".to_owned()][..], RowKind::Commit),
            ]
        );
    }

    #[test]
    fn deserializes_the_filter_from_camel_case() {
        let parsed: HistoryFilter = serde_json::from_value(
            serde_json::json!({ "remotes": true, "tags": false, "text": " bob " }),
        )
        .unwrap();

        assert_eq!(parsed, filter(true, false, " bob "));
    }

    #[test]
    fn serializes_a_page_in_camel_case() {
        let page = HistoryPage {
            commits: Vec::new(),
            has_more: true,
            match_count: Some(201),
        };

        assert_eq!(
            serde_json::to_value(page).unwrap(),
            serde_json::json!({ "commits": [], "hasMore": true, "matchCount": 201 })
        );
    }

    #[test]
    fn serializes_a_row_as_its_summary_and_its_kind() {
        let row = HistoryRow {
            commit: summary("w", &["b"]),
            kind: RowKind::Stash,
        };

        let json = serde_json::to_value(row).unwrap();

        assert_eq!(json["sha"], "w");
        assert_eq!(json["parents"], serde_json::json!(["b"]));
        assert_eq!(json["kind"], "stash");
    }

    // Integration: real git in temporary folders.

    /// The first commit's date; each next commit is a minute later, so date
    /// order is the order of creation.
    const EPOCH: i64 = 1_700_000_000;
    const MINUTE: i64 = 60;

    fn git() -> Git {
        Git::locate().unwrap()
    }

    fn head(dir: &Path) -> String {
        git_in(dir, &["rev-parse", "HEAD"]).trim().to_owned()
    }

    fn commit_at(dir: &Path, timestamp: i64, message: &str) -> String {
        git_at(
            dir,
            timestamp,
            &["commit", "-q", "--allow-empty", "-m", message],
        );
        head(dir)
    }

    fn subjects(page: &HistoryPage) -> Vec<&str> {
        page.commits
            .iter()
            .map(|row| row.commit.subject.as_str())
            .collect()
    }

    fn everything() -> HistoryFilter {
        filter(true, true, "")
    }

    #[test]
    fn pages_a_linear_history() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        let total = PAGE_SIZE + 3;
        for index in 0..total {
            let offset = i64::try_from(index).unwrap() * MINUTE;
            commit_at(dir.path(), EPOCH + offset, &format!("commit {index}"));
        }

        let first = page(&git(), dir.path(), &everything(), 0).unwrap();
        let second = page(&git(), dir.path(), &everything(), PAGE_SIZE).unwrap();
        let search = filter(true, true, "commit");
        let found = page(&git(), dir.path(), &search, 0).unwrap();
        let found_next = page(&git(), dir.path(), &search, PAGE_SIZE).unwrap();

        // A search counts its matches past the page it reads.
        assert_eq!(found.commits.len(), PAGE_SIZE);
        assert_eq!(found.match_count, Some(total));
        assert_eq!(found_next.match_count, Some(total));
        assert_eq!(first.match_count, None);
        assert_eq!(first.commits.len(), PAGE_SIZE);
        assert!(first.has_more);
        assert_eq!(
            first.commits[0].commit.subject,
            format!("commit {}", total - 1)
        );
        assert_eq!(subjects(&second), ["commit 2", "commit 1", "commit 0"]);
        assert!(!second.has_more);
        assert!(second.commits[2].commit.parents.is_empty());
    }

    #[test]
    fn reads_an_empty_repository_as_no_commit() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);

        let empty = page(&git(), dir.path(), &everything(), 0).unwrap();
        let searched = page(&git(), dir.path(), &filter(true, true, "abcd"), 0).unwrap();

        assert_eq!(
            empty,
            HistoryPage {
                commits: Vec::new(),
                has_more: false,
                match_count: None
            }
        );
        assert!(searched.commits.is_empty());
        assert_eq!(searched.match_count, Some(0));
    }

    #[test]
    fn orders_branches_and_merges_by_date_with_every_parent() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        let root = commit_at(dir.path(), EPOCH, "root");
        git_in(dir.path(), &["checkout", "-q", "-b", "one"]);
        let one = commit_at(dir.path(), EPOCH + MINUTE, "one");
        git_in(dir.path(), &["checkout", "-q", "-b", "two", &root]);
        let two = commit_at(dir.path(), EPOCH + 2 * MINUTE, "two");
        git_in(dir.path(), &["checkout", "-q", "-b", "three", &root]);
        let three = commit_at(dir.path(), EPOCH + 3 * MINUTE, "three");
        git_in(dir.path(), &["checkout", "-q", "main"]);
        let main = commit_at(dir.path(), EPOCH + 4 * MINUTE, "main");
        git_at(
            dir.path(),
            EPOCH + 5 * MINUTE,
            &["merge", "-q", "--no-ff", "-m", "merge one", "one"],
        );
        let merge = head(dir.path());
        git_at(
            dir.path(),
            EPOCH + 6 * MINUTE,
            &["merge", "-q", "--no-ff", "-m", "octopus", "two", "three"],
        );

        let history = page(&git(), dir.path(), &everything(), 0).unwrap();

        assert_eq!(
            subjects(&history),
            [
                "octopus",
                "merge one",
                "main",
                "three",
                "two",
                "one",
                "root"
            ]
        );
        assert_eq!(history.commits[0].commit.parents, [merge, two, three]);
        assert_eq!(history.commits[1].commit.parents, [main, one]);
    }

    #[test]
    fn follows_remote_branches_and_tags_only_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("source");
        fs::create_dir(&source).unwrap();
        git_in(&source, &["init", "-q"]);
        commit_at(&source, EPOCH, "shared");
        let clone = dir.path().join("clone");
        git_in(
            dir.path(),
            &[
                "clone",
                "-q",
                source.to_str().unwrap(),
                clone.to_str().unwrap(),
            ],
        );
        commit_at(&source, EPOCH + MINUTE, "on the remote");
        git_in(&clone, &["fetch", "-q"]);
        git_in(&clone, &["checkout", "-q", "-b", "tagged"]);
        commit_at(&clone, EPOCH + 2 * MINUTE, "tagged only");
        git_in(&clone, &["tag", "-a", "v1", "-m", "version one"]);
        git_in(&clone, &["checkout", "-q", "main"]);
        git_in(&clone, &["branch", "-q", "-D", "tagged"]);

        let local = page(&git(), &clone, &filter(false, false, ""), 0).unwrap();
        let with_remotes = page(&git(), &clone, &filter(true, false, ""), 0).unwrap();
        let with_tags = page(&git(), &clone, &filter(false, true, ""), 0).unwrap();

        assert_eq!(subjects(&local), ["shared"]);
        assert_eq!(subjects(&with_remotes), ["on the remote", "shared"]);
        assert_eq!(subjects(&with_tags), ["tagged only", "shared"]);
    }

    #[test]
    fn follows_a_detached_head() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        commit_at(dir.path(), EPOCH, "on main");
        git_in(dir.path(), &["checkout", "-q", "--detach"]);
        commit_at(dir.path(), EPOCH + MINUTE, "detached");
        // A file named like the revision must not make the log ambiguous.
        fs::write(dir.path().join("HEAD"), "").unwrap();

        let history = page(&git(), dir.path(), &everything(), 0).unwrap();

        assert_eq!(subjects(&history), ["detached", "on main"]);
    }

    #[test]
    fn searches_messages_authors_and_ids_together() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        let named = commit_at(dir.path(), EPOCH, "unrelated");
        commit_at(
            dir.path(),
            EPOCH + MINUTE,
            "fix the parser\n\nreported by Zoé",
        );
        git_at(
            dir.path(),
            EPOCH + 2 * MINUTE,
            &[
                "commit",
                "-q",
                "--allow-empty",
                "--author=Zoe Martin <zoe@example.com>",
                "-m",
                "by her",
            ],
        );
        commit_at(dir.path(), EPOCH + 3 * MINUTE, "zoe in the subject");
        commit_at(dir.path(), EPOCH + 4 * MINUTE, "nothing");

        let by_text = page(&git(), dir.path(), &filter(false, false, "  ZOE "), 0).unwrap();
        let by_email = page(&git(), dir.path(), &filter(false, false, "example.com"), 0).unwrap();
        let by_body = page(&git(), dir.path(), &filter(false, false, "zoé"), 0).unwrap();
        let by_id = page(&git(), dir.path(), &filter(false, false, &named[..7]), 0).unwrap();
        let literal = page(&git(), dir.path(), &filter(false, false, "fix.*parser"), 0).unwrap();

        assert_eq!(subjects(&by_text), ["zoe in the subject", "by her"]);
        assert_eq!(by_text.match_count, Some(2));
        assert_eq!(subjects(&by_email), ["by her"]);
        assert_eq!(subjects(&by_body), ["fix the parser"]);
        assert_eq!(subjects(&by_id), ["unrelated"]);
        assert!(!by_id.has_more);
        assert!(literal.commits.is_empty());
    }

    #[test]
    fn puts_a_commit_named_by_its_id_before_text_matches() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        let named = commit_at(dir.path(), EPOCH, "first");
        let prefix = &named[..6];
        commit_at(dir.path(), EPOCH + MINUTE, &format!("mentions {prefix}"));

        let history = page(&git(), dir.path(), &filter(false, false, prefix), 0).unwrap();

        assert_eq!(subjects(&history), ["first", &format!("mentions {prefix}")]);
    }

    #[test]
    fn leaves_out_a_named_commit_outside_the_shown_history() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        commit_at(dir.path(), EPOCH, "kept");
        git_in(dir.path(), &["checkout", "-q", "-b", "gone"]);
        let gone = commit_at(dir.path(), EPOCH + MINUTE, "gone");
        git_in(dir.path(), &["checkout", "-q", "main"]);
        git_in(dir.path(), &["branch", "-q", "-D", "gone"]);

        let history = page(&git(), dir.path(), &filter(false, false, &gone), 0).unwrap();

        assert!(history.commits.is_empty());
    }

    fn kinds(page: &HistoryPage) -> Vec<(&str, RowKind)> {
        page.commits
            .iter()
            .map(|row| (row.commit.subject.as_str(), row.kind))
            .collect()
    }

    /// Stashes a change to `file` and a new untracked file at `timestamp`.
    fn stash_at(dir: &Path, timestamp: i64, file: &str) -> String {
        fs::write(dir.join(file), format!("{timestamp}\n")).unwrap();
        fs::write(dir.join(format!("untracked-{timestamp}")), "u\n").unwrap();
        git_at(
            dir,
            timestamp,
            &["stash", "push", "-q", "--include-untracked"],
        );
        git_in(dir, &["rev-parse", "refs/stash"]).trim().to_owned()
    }

    #[test]
    fn shows_each_stash_as_a_row_on_its_base_in_date_order() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        fs::write(dir.path().join("file"), "start\n").unwrap();
        git_in(dir.path(), &["add", "file"]);
        git_at(dir.path(), EPOCH, &["commit", "-q", "-m", "root"]);
        let root = head(dir.path());
        let stash = stash_at(dir.path(), EPOCH + MINUTE, "file");
        commit_at(dir.path(), EPOCH + 2 * MINUTE, "later");

        let history = page(&git(), dir.path(), &everything(), 0).unwrap();
        let searched = page(&git(), dir.path(), &filter(true, true, "WIP"), 0).unwrap();

        let rows = kinds(&history);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0], ("later", RowKind::Commit));
        assert!(rows[1].0.starts_with("WIP on main: "));
        assert_eq!(rows[1].1, RowKind::Stash);
        assert_eq!(rows[2], ("root", RowKind::Commit));
        assert_eq!(history.commits[1].commit.sha, stash);
        assert_eq!(history.commits[1].commit.parents, [root]);
        assert!(searched.commits.is_empty());
    }

    #[test]
    fn pages_rows_past_the_commits_inside_the_stashes() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        fs::write(dir.path().join("file"), "start\n").unwrap();
        git_in(dir.path(), &["add", "file"]);
        git_at(dir.path(), EPOCH, &["commit", "-q", "-m", "root"]);
        let mut time = EPOCH;
        let mut stashes = Vec::new();
        for index in 0..PAGE_SIZE + 3 {
            time += MINUTE;
            // A stash now and then, its commits interleaved with the rows.
            if index % 50 == 7 {
                stashes.push(stash_at(dir.path(), time, "file"));
                time += MINUTE;
            }
            commit_at(dir.path(), time, &format!("commit {index}"));
        }

        let first = page(&git(), dir.path(), &everything(), 0).unwrap();
        let second = page(&git(), dir.path(), &everything(), first.commits.len()).unwrap();

        let all: Vec<&str> = first
            .commits
            .iter()
            .chain(&second.commits)
            .map(|row| row.commit.sha.as_str())
            .collect();
        let unique: HashSet<&str> = all.iter().copied().collect();
        let mut every = vec!["rev-list", "--count", "main"];
        every.extend(stashes.iter().map(String::as_str));
        let walked = git_in(dir.path(), &every);
        assert_eq!(first.commits.len(), PAGE_SIZE);
        assert!(first.has_more);
        assert!(!second.has_more);
        // Every commit of main, the root, and one row per stash.
        assert_eq!(all.len(), PAGE_SIZE + 3 + 1 + stashes.len());
        assert_eq!(unique.len(), all.len());
        // Git walks the stashes' inner commits too, which are no rows.
        let inner = 2 * stashes.len();
        assert_eq!(walked.trim().parse::<usize>().unwrap(), all.len() + inner);
        for stash in &stashes {
            assert!(unique.contains(stash.as_str()));
        }
    }

    #[test]
    fn reports_a_folder_outside_any_repository() {
        let dir = tempfile::tempdir().unwrap();

        let error = page(&git(), dir.path(), &everything(), 0).unwrap_err();

        assert_eq!(error.kind, GitErrorKind::NotARepository);
    }
}
