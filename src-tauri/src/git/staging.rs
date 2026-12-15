use std::path::Path;

use serde::Deserialize;

use super::commit;
use super::error::{GitError, GitErrorKind};
use super::runner::{Git, Reach};
use super::status::{self, FileChange};

/// How many paths one git command is given: a working copy with thousands
/// of changes must not overflow the system's limit on arguments.
const PATHS_PER_COMMAND: usize = 500;

/// A file to stage or unstage, as the working copy's status names it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagingTarget {
    pub path: String,
    /// For a staged rename or copy, the path it came from: unstaging the
    /// rename puts both paths back.
    pub old_path: Option<String>,
}

/// Stages the file's changes, a deletion included. An unmerged file is
/// refused: marking a conflict resolved is the integration's step.
pub fn stage(git: &Git, dir: &Path, target: &StagingTarget) -> Result<(), GitError> {
    if is_unmerged(git, dir, &target.path)? {
        return Err(GitError::new(
            GitErrorKind::UnmergedFiles,
            format!("{} is unmerged", target.path),
        ));
    }
    add(git, dir, &[target.path.as_str()])
}

/// Puts the file's index entry back to HEAD's, leaving the work tree as is.
pub fn unstage(git: &Git, dir: &Path, target: &StagingTarget) -> Result<(), GitError> {
    let mut paths = vec![target.path.as_str()];
    paths.extend(target.old_path.as_deref());
    reset_index(git, dir, &paths)
}

/// Stages every unstaged change and untracked file, leaving unmerged files
/// alone: `git add -A` alone would mark them resolved.
pub fn stage_all(git: &Git, dir: &Path) -> Result<(), GitError> {
    let status = status::read(git, dir)?;
    let paths: Vec<&str> = status
        .unstaged
        .iter()
        .map(|change| change.path.as_str())
        .collect();
    for chunk in paths.chunks(PATHS_PER_COMMAND) {
        add(git, dir, chunk)?;
    }
    Ok(())
}

/// Unstages every staged change. Unmerged files keep their conflict: `git
/// reset` would drop it.
pub fn unstage_all(git: &Git, dir: &Path) -> Result<(), GitError> {
    let status = status::read(git, dir)?;
    let paths: Vec<&str> = status.staged.iter().flat_map(paths_of).collect();
    for chunk in paths.chunks(PATHS_PER_COMMAND) {
        reset_index(git, dir, chunk)?;
    }
    Ok(())
}

fn paths_of(change: &FileChange) -> impl Iterator<Item = &str> {
    std::iter::once(change.path.as_str()).chain(change.old_path.as_deref())
}

/// `add -A` stages a deleted path's removal along with the other changes.
fn add(git: &Git, dir: &Path, paths: &[&str]) -> Result<(), GitError> {
    let mut args = vec!["add", "-A", "--"];
    args.extend(paths);
    git.run(dir, args, Reach::Local)?;
    Ok(())
}

/// The index entries of `paths` as HEAD has them. On a branch with no
/// commit yet there is no HEAD to restore from: the entries are removed,
/// the files kept.
fn reset_index(git: &Git, dir: &Path, paths: &[&str]) -> Result<(), GitError> {
    let mut args = if commit::verify(git, dir, "HEAD")?.is_some() {
        vec!["restore", "--staged", "--"]
    } else {
        // `-f`: a file added then changed differs from both the index and
        // the work tree, which `rm --cached` otherwise refuses; the work
        // tree is never touched.
        vec!["rm", "--cached", "-f", "-q", "--ignore-unmatch", "--"]
    };
    args.extend(paths);
    git.run(dir, args, Reach::Local)?;
    Ok(())
}

pub(super) fn is_unmerged(git: &Git, dir: &Path, path: &str) -> Result<bool, GitError> {
    let stdout = git.run(dir, ["ls-files", "-u", "-z", "--", path], Reach::Local)?;
    Ok(!stdout.is_empty())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::super::status::ChangeStatus;
    use super::super::testing::{commit_file, git_in};
    use super::*;

    fn git() -> Git {
        Git::locate().unwrap()
    }

    fn target(path: &str, old_path: Option<&str>) -> StagingTarget {
        StagingTarget {
            path: path.to_owned(),
            old_path: old_path.map(str::to_owned),
        }
    }

    fn paths(changes: &[FileChange]) -> Vec<(ChangeStatus, &str)> {
        changes
            .iter()
            .map(|change| (change.status, change.path.as_str()))
            .collect()
    }

    #[test]
    fn stages_and_unstages_a_modified_and_a_deleted_file() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        commit_file(dir.path(), "a b.txt", "one\n", "first");
        commit_file(dir.path(), "gone.txt", "bye\n", "second");
        fs::write(dir.path().join("a b.txt"), "two\n").unwrap();
        fs::remove_file(dir.path().join("gone.txt")).unwrap();

        stage(&git(), dir.path(), &target("a b.txt", None)).unwrap();
        stage(&git(), dir.path(), &target("gone.txt", None)).unwrap();
        let staged = status::read(&git(), dir.path()).unwrap();
        unstage(&git(), dir.path(), &target("gone.txt", None)).unwrap();
        let after = status::read(&git(), dir.path()).unwrap();

        assert_eq!(
            paths(&staged.staged),
            [
                (ChangeStatus::Modified, "a b.txt"),
                (ChangeStatus::Deleted, "gone.txt")
            ]
        );
        assert!(staged.unstaged.is_empty());
        assert_eq!(paths(&after.staged), [(ChangeStatus::Modified, "a b.txt")]);
        assert_eq!(
            paths(&after.unstaged),
            [(ChangeStatus::Deleted, "gone.txt")]
        );
    }

    #[test]
    fn unstages_a_rename_back_to_both_paths() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        commit_file(dir.path(), "before.txt", &"line\n".repeat(10), "first");
        git_in(dir.path(), &["mv", "before.txt", "after.txt"]);

        unstage(&git(), dir.path(), &target("after.txt", Some("before.txt"))).unwrap();

        let status = status::read(&git(), dir.path()).unwrap();
        assert!(status.staged.is_empty());
        assert_eq!(
            paths(&status.unstaged),
            [
                (ChangeStatus::Deleted, "before.txt"),
                (ChangeStatus::Untracked, "after.txt"),
            ]
        );
    }

    #[test]
    fn unstages_in_a_repository_with_no_commit() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        fs::write(dir.path().join("new.txt"), "x").unwrap();
        git_in(dir.path(), &["add", "new.txt"]);
        fs::write(dir.path().join("new.txt"), "changed since").unwrap();

        unstage(&git(), dir.path(), &target("new.txt", None)).unwrap();

        let status = status::read(&git(), dir.path()).unwrap();
        assert!(status.staged.is_empty());
        assert_eq!(
            paths(&status.unstaged),
            [(ChangeStatus::Untracked, "new.txt")]
        );
        assert_eq!(
            fs::read_to_string(dir.path().join("new.txt")).unwrap(),
            "changed since"
        );
    }

    #[test]
    fn stages_a_path_git_would_read_as_a_pattern_as_that_one_file() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        fs::write(dir.path().join("*.c"), "x").unwrap();
        fs::write(dir.path().join("other.c"), "y").unwrap();

        stage(&git(), dir.path(), &target("*.c", None)).unwrap();

        let status = status::read(&git(), dir.path()).unwrap();
        assert_eq!(paths(&status.staged), [(ChangeStatus::Added, "*.c")]);
    }

    #[test]
    fn stages_and_unstages_everything_but_unmerged_files() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        commit_file(dir.path(), "a.txt", "base\n", "base");
        commit_file(dir.path(), "b.txt", "b\n", "b");
        git_in(dir.path(), &["switch", "-q", "-c", "other"]);
        commit_file(dir.path(), "a.txt", "theirs\n", "theirs");
        git_in(dir.path(), &["switch", "-q", "main"]);
        commit_file(dir.path(), "a.txt", "ours\n", "ours");
        let merge = std::process::Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(["-c", "user.name=T", "-c", "user.email=t@t.invalid"])
            .args(["merge", "-q", "other"])
            .output()
            .unwrap();
        assert!(!merge.status.success());
        fs::write(dir.path().join("b.txt"), "changed\n").unwrap();
        fs::write(dir.path().join("new.txt"), "new\n").unwrap();

        stage_all(&git(), dir.path()).unwrap();
        let staged = status::read(&git(), dir.path()).unwrap();
        unstage_all(&git(), dir.path()).unwrap();
        let unstaged = status::read(&git(), dir.path()).unwrap();
        let refused = stage(&git(), dir.path(), &target("a.txt", None)).unwrap_err();

        assert_eq!(
            paths(&staged.staged),
            [
                (ChangeStatus::Modified, "b.txt"),
                (ChangeStatus::Added, "new.txt")
            ]
        );
        assert_eq!(staged.conflicted.len(), 1);
        assert!(unstaged.staged.is_empty());
        assert_eq!(unstaged.conflicted.len(), 1);
        assert_eq!(refused.kind, GitErrorKind::UnmergedFiles);
    }

    #[test]
    fn unstages_everything_in_a_repository_with_no_commit() {
        let dir = tempfile::tempdir().unwrap();
        git_in(dir.path(), &["init", "-q"]);
        fs::write(dir.path().join("a.txt"), "a").unwrap();
        fs::write(dir.path().join("b.txt"), "b").unwrap();

        stage_all(&git(), dir.path()).unwrap();
        let staged = status::read(&git(), dir.path()).unwrap();
        unstage_all(&git(), dir.path()).unwrap();
        let unstaged = status::read(&git(), dir.path()).unwrap();

        assert_eq!(staged.staged.len(), 2);
        assert!(unstaged.staged.is_empty());
        assert_eq!(unstaged.unstaged.len(), 2);
    }
}
