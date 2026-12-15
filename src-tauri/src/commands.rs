//! The commands the front end invokes. Each one is thin: it runs a `git/`,
//! `github/` or `web_page` function off the main thread and returns its
//! result.

use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use tauri_plugin_opener::OpenerExt;

use crate::git::branches::{self, BranchList, BranchStart, CheckedOut, CheckoutTarget};
use crate::git::changes::ChangedFile;
use crate::git::cherry_picking;
use crate::git::commit::{self, CommitDetail};
use crate::git::committing::{self, CommitMessage, Committed, LastCommit};
use crate::git::diff::{self, DiffTarget, FileDiff, WorkingDiffTarget};
use crate::git::discarding;
use crate::git::error::{GitError, GitErrorKind};
use crate::git::history::{self, HistoryFilter, HistoryPage};
use crate::git::integration::Outcome;
use crate::git::merging::{self, MergeMode, MergePreview, MergeSource};
use crate::git::opening;
use crate::git::operation::{self, OperationStatus};
use crate::git::pulling::{self, PullMode};
use crate::git::rebasing;
use crate::git::refs::{self, RepositoryRefs};
use crate::git::remote::{self, Pushed};
use crate::git::renaming;
use crate::git::repository::{self, Repository};
use crate::git::resetting::{self, ResetMode};
use crate::git::reverting;
use crate::git::rewriting::{self, RewriteTarget};
use crate::git::runner::Git;
use crate::git::staging::{self, StagingTarget};
use crate::git::stash::{self, Applied, Stash};
use crate::git::status::{self, WorkingCopyStatus};
use crate::git::tags::{self, Tag, TagPlace};
use crate::git::tracking::{self, UpstreamTarget};
use crate::git::worktree::{self, Worktree, WorktreeStart};
use crate::github::error::{GitHubError, GitHubErrorKind};
use crate::github::keychain::Keychain;
use crate::github::token::{self, GitHubToken};
use crate::watcher::Watchers;
use crate::web_page::{self, WebPageError, WebPageErrorKind};

/// The event a watched repository's change sends the front end.
const REPOSITORY_CHANGED: &str = "repository-changed";

/// The payload of `repository-changed`: the repository as the front end
/// named it when it asked to watch it.
#[derive(Debug, Clone, Serialize)]
struct RepositoryChanged {
    path: String,
}

/// The repository that holds `path`.
#[tauri::command]
pub async fn inspect_repository(path: String) -> Result<Repository, GitError> {
    off_main_thread(move || repository::inspect(&Git::locate()?, &PathBuf::from(path))).await
}

/// Clones `url` into `destination`, an absolute path that does not exist yet
/// or is an empty folder.
#[tauri::command]
pub async fn clone_repository(url: String, destination: String) -> Result<Repository, GitError> {
    off_main_thread(move || repository::clone(&Git::locate()?, &url, &PathBuf::from(destination)))
        .await
}

/// Every work tree of the repository at `path`, the main one first.
#[tauri::command]
pub async fn list_worktrees(path: String) -> Result<Vec<Worktree>, GitError> {
    off_main_thread(move || worktree::list(&Git::locate()?, &PathBuf::from(path))).await
}

/// Adds a work tree of the repository at `path` in `destination`, an
/// absolute path that does not exist yet or is an empty folder, checking
/// out `start`; answers the new work tree as a repository to open.
#[tauri::command]
pub async fn add_worktree(
    path: String,
    destination: String,
    start: WorktreeStart,
) -> Result<Repository, GitError> {
    off_main_thread(move || {
        worktree::add(
            &Git::locate()?,
            &PathBuf::from(path),
            &PathBuf::from(destination),
            &start,
        )
    })
    .await
}

/// Removes the work tree at `worktree`, linked to the repository at `path`;
/// a work tree with modified or untracked files only when `force`, which
/// also removes a locked one, or one git will not remove, by deleting its
/// folder.
#[tauri::command]
pub async fn remove_worktree(path: String, worktree: String, force: bool) -> Result<(), GitError> {
    off_main_thread(move || {
        worktree::remove(
            &Git::locate()?,
            &PathBuf::from(path),
            &PathBuf::from(worktree),
            force,
        )
    })
    .await
}

/// The page of the history of the repository at `path` that starts `skip`
/// commits in.
#[tauri::command]
pub async fn history_page(
    path: String,
    filter: HistoryFilter,
    skip: usize,
) -> Result<HistoryPage, GitError> {
    off_main_thread(move || history::page(&Git::locate()?, &PathBuf::from(path), &filter, skip))
        .await
}

/// HEAD, the branches and the tags of the repository at `path`.
#[tauri::command]
pub async fn history_refs(path: String) -> Result<RepositoryRefs, GitError> {
    off_main_thread(move || refs::read(&Git::locate()?, &PathBuf::from(path))).await
}

/// The commit `sha` (a full id or a unique prefix) with its message and
/// changed files.
#[tauri::command]
pub async fn commit_detail(path: String, sha: String) -> Result<CommitDetail, GitError> {
    off_main_thread(move || commit::detail(&Git::locate()?, &PathBuf::from(path), &sha)).await
}

/// The diff of one file of the commit `sha`.
#[tauri::command]
pub async fn file_diff(path: String, sha: String, file: DiffTarget) -> Result<FileDiff, GitError> {
    off_main_thread(move || diff::read(&Git::locate()?, &PathBuf::from(path), &sha, &file)).await
}

/// The local and remote branches of the repository at `path`.
#[tauri::command]
pub async fn list_branches(path: String) -> Result<BranchList, GitError> {
    off_main_thread(move || branches::list(&Git::locate()?, &PathBuf::from(path))).await
}

/// Checks out a local branch, or a remote one through its tracking branch.
#[tauri::command]
pub async fn checkout_branch(path: String, target: CheckoutTarget) -> Result<CheckedOut, GitError> {
    off_main_thread(move || branches::checkout(&Git::locate()?, &PathBuf::from(path), &target))
        .await
}

/// Checks out the commit `sha` as a detached HEAD; answers its full id.
#[tauri::command]
pub async fn checkout_commit(path: String, sha: String) -> Result<String, GitError> {
    off_main_thread(move || branches::checkout_commit(&Git::locate()?, &PathBuf::from(path), &sha))
        .await
}

/// Makes the branch `name` at `start`, checking it out when `checkout`.
#[tauri::command]
pub async fn create_branch(
    path: String,
    name: String,
    start: BranchStart,
    checkout: bool,
) -> Result<(), GitError> {
    off_main_thread(move || {
        branches::create(
            &Git::locate()?,
            &PathBuf::from(path),
            &name,
            &start,
            checkout,
        )
    })
    .await
}

/// Deletes the local branch `name`; `force` even when it is not merged.
#[tauri::command]
pub async fn delete_branch(path: String, name: String, force: bool) -> Result<(), GitError> {
    off_main_thread(move || branches::delete(&Git::locate()?, &PathBuf::from(path), &name, force))
        .await
}

/// Renames the local branch `name` to `new_name`, keeping its upstream.
#[tauri::command]
pub async fn rename_branch(path: String, name: String, new_name: String) -> Result<(), GitError> {
    off_main_thread(move || {
        renaming::rename(&Git::locate()?, &PathBuf::from(path), &name, &new_name)
    })
    .await
}

/// Makes the local branch `name` track `upstream`, or nothing when null.
#[tauri::command]
pub async fn set_upstream(
    path: String,
    name: String,
    upstream: Option<UpstreamTarget>,
) -> Result<(), GitError> {
    off_main_thread(move || {
        tracking::set_upstream(
            &Git::locate()?,
            &PathBuf::from(path),
            &name,
            upstream.as_ref(),
        )
    })
    .await
}

/// Moves `branch`, the branch checked out, to the commit `sha`; answers its
/// full id.
#[tauri::command]
pub async fn reset_branch(
    path: String,
    branch: String,
    sha: String,
    mode: ResetMode,
) -> Result<String, GitError> {
    off_main_thread(move || {
        resetting::reset(&Git::locate()?, &PathBuf::from(path), &branch, &sha, mode)
    })
    .await
}

/// Fetches every remote, pruning the branches deleted there.
#[tauri::command]
pub async fn fetch_all(path: String) -> Result<(), GitError> {
    off_main_thread(move || remote::fetch_all(&Git::locate()?, &PathBuf::from(path))).await
}

/// Pushes the local branch `name` to its upstream, or to `origin`.
#[tauri::command]
pub async fn push_branch(path: String, name: String) -> Result<Pushed, GitError> {
    off_main_thread(move || remote::push(&Git::locate()?, &PathBuf::from(path), &name)).await
}

/// Deletes the branch `name` on the remote `remote`.
#[tauri::command]
pub async fn delete_remote_branch(
    path: String,
    remote: String,
    name: String,
) -> Result<(), GitError> {
    off_main_thread(move || {
        remote::delete_remote_branch(&Git::locate()?, &PathBuf::from(path), &remote, &name)
    })
    .await
}

/// The local tags of the repository at `path`.
#[tauri::command]
pub async fn list_tags(path: String) -> Result<Vec<Tag>, GitError> {
    off_main_thread(move || tags::list(&Git::locate()?, &PathBuf::from(path))).await
}

/// Deletes the tag `name` locally, on `origin`, or both.
#[tauri::command]
pub async fn delete_tag(path: String, name: String, place: TagPlace) -> Result<(), GitError> {
    off_main_thread(move || tags::delete(&Git::locate()?, &PathBuf::from(path), &name, place)).await
}

/// Force-pushes `name` provided the remote branch is still at `expected`.
#[tauri::command]
pub async fn force_push_branch(
    path: String,
    name: String,
    expected: String,
) -> Result<Pushed, GitError> {
    off_main_thread(move || {
        remote::force_push(&Git::locate()?, &PathBuf::from(path), &name, &expected)
    })
    .await
}

/// The stashes of the repository at `path`, newest first.
#[tauri::command]
pub async fn list_stashes(path: String) -> Result<Vec<Stash>, GitError> {
    off_main_thread(move || stash::list(&Git::locate()?, &PathBuf::from(path))).await
}

/// Stashes every change of the working copy, untracked files included.
#[tauri::command]
pub async fn stash_push(path: String) -> Result<(), GitError> {
    off_main_thread(move || stash::push(&Git::locate()?, &PathBuf::from(path))).await
}

/// Applies the stash `sha` and keeps it.
#[tauri::command]
pub async fn stash_apply(path: String, sha: String) -> Result<Applied, GitError> {
    off_main_thread(move || stash::apply(&Git::locate()?, &PathBuf::from(path), &sha)).await
}

/// Applies the stash `sha` and drops it unless it conflicted.
#[tauri::command]
pub async fn stash_pop(path: String, sha: String) -> Result<Applied, GitError> {
    off_main_thread(move || stash::pop(&Git::locate()?, &PathBuf::from(path), &sha)).await
}

/// Deletes the stash `sha`.
#[tauri::command]
pub async fn stash_drop(path: String, sha: String) -> Result<(), GitError> {
    off_main_thread(move || stash::drop(&Git::locate()?, &PathBuf::from(path), &sha)).await
}

/// The files the stash `sha` holds, its untracked ones included.
#[tauri::command]
pub async fn stash_files(path: String, sha: String) -> Result<Vec<ChangedFile>, GitError> {
    off_main_thread(move || stash::files(&Git::locate()?, &PathBuf::from(path), &sha)).await
}

/// The diff of one file of the stash `sha`.
#[tauri::command]
pub async fn stash_file_diff(
    path: String,
    sha: String,
    file: DiffTarget,
) -> Result<FileDiff, GitError> {
    off_main_thread(move || stash::file_diff(&Git::locate()?, &PathBuf::from(path), &sha, &file))
        .await
}

/// The staged, unstaged and conflicted files of the working copy.
#[tauri::command]
pub async fn working_copy_status(path: String) -> Result<WorkingCopyStatus, GitError> {
    off_main_thread(move || status::read(&Git::locate()?, &PathBuf::from(path))).await
}

/// Stages one file's changes.
#[tauri::command]
pub async fn stage_file(path: String, file: StagingTarget) -> Result<(), GitError> {
    off_main_thread(move || staging::stage(&Git::locate()?, &PathBuf::from(path), &file)).await
}

/// Unstages one file's changes.
#[tauri::command]
pub async fn unstage_file(path: String, file: StagingTarget) -> Result<(), GitError> {
    off_main_thread(move || staging::unstage(&Git::locate()?, &PathBuf::from(path), &file)).await
}

/// Stages every change but the unmerged files.
#[tauri::command]
pub async fn stage_all(path: String) -> Result<(), GitError> {
    off_main_thread(move || staging::stage_all(&Git::locate()?, &PathBuf::from(path))).await
}

/// Unstages every staged change.
#[tauri::command]
pub async fn unstage_all(path: String) -> Result<(), GitError> {
    off_main_thread(move || staging::unstage_all(&Git::locate()?, &PathBuf::from(path))).await
}

/// Discards every uncommitted change, untracked files included.
#[tauri::command]
pub async fn discard_all_changes(path: String) -> Result<(), GitError> {
    off_main_thread(move || discarding::discard_all(&Git::locate()?, &PathBuf::from(path))).await
}

/// Discards one file's unstaged change; an untracked file is deleted.
#[tauri::command]
pub async fn discard_file_changes(path: String, file: String) -> Result<(), GitError> {
    off_main_thread(move || discarding::discard_file(&Git::locate()?, &PathBuf::from(path), &file))
        .await
}

/// The diff of one file of the working copy, staged, unstaged or untracked.
#[tauri::command]
pub async fn working_file_diff(
    path: String,
    file: WorkingDiffTarget,
) -> Result<FileDiff, GitError> {
    off_main_thread(move || diff::read_working(&Git::locate()?, &PathBuf::from(path), &file)).await
}

/// Commits the staged changes, or amends the last commit.
#[tauri::command]
pub async fn commit_changes(
    path: String,
    message: CommitMessage,
    amend: bool,
) -> Result<Committed, GitError> {
    off_main_thread(move || {
        committing::commit(&Git::locate()?, &PathBuf::from(path), &message, amend)
    })
    .await
}

/// HEAD's commit, for an amend, or nothing on an unborn branch.
#[tauri::command]
pub async fn last_commit(path: String) -> Result<Option<LastCommit>, GitError> {
    off_main_thread(move || committing::last_commit(&Git::locate()?, &PathBuf::from(path))).await
}

/// What merging `source` into the branch checked out would bring in.
#[tauri::command]
pub async fn merge_preview(path: String, source: MergeSource) -> Result<MergePreview, GitError> {
    off_main_thread(move || merging::preview(&Git::locate()?, &PathBuf::from(path), &source)).await
}

/// Merges `source` into the branch checked out, as `mode` says.
#[tauri::command]
pub async fn merge_branch(
    path: String,
    source: MergeSource,
    mode: MergeMode,
) -> Result<Outcome, GitError> {
    off_main_thread(move || merging::merge(&Git::locate()?, &PathBuf::from(path), &source, &mode))
        .await
}

/// Pulls the branch checked out from its upstream.
#[tauri::command]
pub async fn pull_current(path: String, mode: PullMode) -> Result<Outcome, GitError> {
    off_main_thread(move || pulling::pull_current(&Git::locate()?, &PathBuf::from(path), mode))
        .await
}

/// Pulls `remote`'s branch `name` into the local branch `into`.
#[tauri::command]
pub async fn pull_branch(
    path: String,
    remote: String,
    name: String,
    into: String,
    mode: PullMode,
) -> Result<Outcome, GitError> {
    off_main_thread(move || {
        pulling::pull_branch(
            &Git::locate()?,
            &PathBuf::from(path),
            &remote,
            &name,
            &into,
            mode,
        )
    })
    .await
}

/// Cherry-picks `commits` onto the branch checked out, oldest first.
#[tauri::command]
pub async fn cherry_pick(
    path: String,
    commits: Vec<String>,
    record_origin: bool,
) -> Result<Outcome, GitError> {
    off_main_thread(move || {
        cherry_picking::cherry_pick(
            &Git::locate()?,
            &PathBuf::from(path),
            &commits,
            record_origin,
        )
    })
    .await
}

/// Reverts `commit` on HEAD, a merge commit against its first parent.
#[tauri::command]
pub async fn revert_commit(path: String, commit: String) -> Result<Outcome, GitError> {
    off_main_thread(move || reverting::revert(&Git::locate()?, &PathBuf::from(path), &commit)).await
}

/// The message of `commit`, when it may be reworded on the branch checked
/// out, and whether a remote branch holds it.
#[tauri::command]
pub async fn rewrite_target(path: String, commit: String) -> Result<RewriteTarget, GitError> {
    off_main_thread(move || {
        rewriting::rewrite_target(&Git::locate()?, &PathBuf::from(path), &commit)
    })
    .await
}

/// Gives `commit` of `branch`, the branch checked out, a new message, and
/// answers the branch's new tip.
#[tauri::command]
pub async fn reword_commit(
    path: String,
    branch: String,
    commit: String,
    message: CommitMessage,
) -> Result<String, GitError> {
    off_main_thread(move || {
        rewriting::reword(
            &Git::locate()?,
            &PathBuf::from(path),
            &branch,
            &commit,
            &message,
        )
    })
    .await
}

/// Drops `commit` from `branch`, the branch checked out, rebasing the
/// commits after it onto its parent.
#[tauri::command]
pub async fn drop_commit(
    path: String,
    branch: String,
    commit: String,
) -> Result<Outcome, GitError> {
    off_main_thread(move || {
        rebasing::drop_commit(&Git::locate()?, &PathBuf::from(path), &branch, &commit)
    })
    .await
}

/// Moves `commit` of `branch`, the branch checked out, below its parent.
#[tauri::command]
pub async fn move_commit_down(
    path: String,
    branch: String,
    commit: String,
) -> Result<Outcome, GitError> {
    off_main_thread(move || {
        rebasing::move_down(&Git::locate()?, &PathBuf::from(path), &branch, &commit)
    })
    .await
}

/// The operation stopped in progress, if any, and its unmerged files.
#[tauri::command]
pub async fn operation_status(path: String) -> Result<OperationStatus, GitError> {
    off_main_thread(move || operation::status(&Git::locate()?, &PathBuf::from(path))).await
}

/// Marks the unmerged `file` resolved.
#[tauri::command]
pub async fn mark_resolved(path: String, file: String) -> Result<(), GitError> {
    off_main_thread(move || operation::mark_resolved(&Git::locate()?, &PathBuf::from(path), &file))
        .await
}

/// Continues the operation stopped in progress.
#[tauri::command]
pub async fn continue_operation(path: String) -> Result<Outcome, GitError> {
    off_main_thread(move || operation::continue_operation(&Git::locate()?, &PathBuf::from(path)))
        .await
}

/// Aborts the operation stopped in progress.
#[tauri::command]
pub async fn abort_operation(path: String) -> Result<(), GitError> {
    off_main_thread(move || operation::abort_operation(&Git::locate()?, &PathBuf::from(path))).await
}

/// Opens `file` of the work tree with the system's default app. The path
/// is checked here, so the webview needs no opener permission of its own.
#[tauri::command]
pub async fn open_file(app: AppHandle, path: String, file: String) -> Result<(), GitError> {
    off_main_thread(move || {
        let target = opening::work_tree_file(&Git::locate()?, &PathBuf::from(path), &file)?;
        let target = target.into_os_string().into_string().map_err(|_| {
            GitError::new(GitErrorKind::Failed, format!("{file} is not a UTF-8 path"))
        })?;
        app.opener()
            .open_path(target, None::<&str>)
            .map_err(|error| {
                GitError::new(
                    GitErrorKind::Failed,
                    format!("{file} could not be opened: {error}"),
                )
            })
    })
    .await
}

/// Opens `url` in the default browser. Only an `https://` URL to a host is
/// opened, checked here, so the webview needs no opener permission of its
/// own.
#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> Result<(), WebPageError> {
    off_main_thread(move || {
        let target = web_page::https_url(&url)?;
        app.opener()
            .open_url(target, None::<&str>)
            .map_err(|error| {
                WebPageError::new(
                    WebPageErrorKind::Failed,
                    format!("the browser could not be opened: {error}"),
                )
            })
    })
    .await
}

/// Starts reporting the changes of the repository at `path` as
/// `repository-changed` events. Watching it again changes nothing.
#[tauri::command]
pub async fn watch_repository(app: AppHandle, path: String) -> Result<(), GitError> {
    off_main_thread(move || {
        let emitter = app.clone();
        let changed = path.clone();
        app.state::<Watchers>()
            .watch(&Git::locate()?, &path, move || {
                // A window gone while the app quits has nobody to tell.
                let _ = emitter.emit(
                    REPOSITORY_CHANGED,
                    RepositoryChanged {
                        path: changed.clone(),
                    },
                );
            })
    })
    .await
}

/// Stops reporting the changes of the repository at `path`.
#[tauri::command]
pub fn unwatch_repository(app: AppHandle, path: String) {
    app.state::<Watchers>().unwatch(&path);
}

/// The URL of the repository's `origin` remote, or `None` when it has none.
#[tauri::command]
pub async fn origin_url(path: String) -> Result<Option<String>, GitError> {
    off_main_thread(move || remote::origin_url(&Git::locate()?, &PathBuf::from(path))).await
}

/// The GitHub token: `gh`'s, else the one pasted into the Keychain, else
/// `None`.
#[tauri::command]
pub async fn github_token() -> Result<Option<GitHubToken>, GitHubError> {
    off_main_thread(|| token::lookup(token::locate_gh().as_deref(), &Keychain)).await
}

/// Stores a token the user pasted in the Keychain.
#[tauri::command]
pub async fn save_github_token(token: String) -> Result<(), GitHubError> {
    off_main_thread(move || token::save(&Keychain, &token)).await
}

/// Removes the pasted token from the Keychain.
#[tauri::command]
pub async fn forget_github_token() -> Result<(), GitHubError> {
    off_main_thread(|| token::forget(&Keychain)).await
}

/// The error a command returns when its blocking task could not finish.
trait TaskError {
    fn stopped(reason: &tauri::Error) -> Self;
}

impl TaskError for GitError {
    fn stopped(reason: &tauri::Error) -> Self {
        GitError::new(GitErrorKind::Failed, format!("git task stopped: {reason}"))
    }
}

impl TaskError for GitHubError {
    fn stopped(reason: &tauri::Error) -> Self {
        GitHubError::new(
            GitHubErrorKind::Failed,
            format!("GitHub task stopped: {reason}"),
        )
    }
}

impl TaskError for WebPageError {
    fn stopped(reason: &tauri::Error) -> Self {
        WebPageError::new(
            WebPageErrorKind::Failed,
            format!("browser task stopped: {reason}"),
        )
    }
}

/// Git may run for minutes (a clone over a slow network), and `gh` or the
/// Keychain may wait on the user: on a blocking thread, the window stays
/// responsive meanwhile.
async fn off_main_thread<T, E, F>(work: F) -> Result<T, E>
where
    F: FnOnce() -> Result<T, E> + Send + 'static,
    T: Send + 'static,
    E: TaskError + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| E::stopped(&error))?
}
