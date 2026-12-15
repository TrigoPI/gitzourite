mod commands;
mod executable;
mod git;
mod github;
mod watcher;
mod web_page;

/// Starts the GitZourite window. Commands and plugins are registered here as
/// the modules that need them land.
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        // The folder pickers of "Open a repository" and "Clone".
        .plugin(tauri_plugin_dialog::init())
        // Open tabs and recent repositories.
        .plugin(tauri_plugin_store::Builder::default().build())
        // Opens a conflicted file in the system's default app, and a web
        // page in the default browser, for the `open_file` and `open_url`
        // commands only: the first checks the path stays in the work tree,
        // the second that the URL is https, so the webview is granted no
        // opener permission in `capabilities/default.json` and cannot open
        // anything itself. For the same reason the plugin injects no script
        // that opens links.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        // The repositories watched for changes made outside the app.
        .manage(watcher::Watchers::default())
        .invoke_handler(tauri::generate_handler![
            commands::inspect_repository,
            commands::clone_repository,
            commands::list_worktrees,
            commands::add_worktree,
            commands::remove_worktree,
            commands::history_page,
            commands::history_refs,
            commands::commit_detail,
            commands::file_diff,
            commands::list_branches,
            commands::checkout_branch,
            commands::checkout_commit,
            commands::create_branch,
            commands::delete_branch,
            commands::rename_branch,
            commands::set_upstream,
            commands::reset_branch,
            commands::fetch_all,
            commands::origin_url,
            commands::push_branch,
            commands::force_push_branch,
            commands::delete_remote_branch,
            commands::list_tags,
            commands::delete_tag,
            commands::list_stashes,
            commands::stash_push,
            commands::stash_apply,
            commands::stash_pop,
            commands::stash_drop,
            commands::stash_files,
            commands::stash_file_diff,
            commands::working_copy_status,
            commands::stage_file,
            commands::unstage_file,
            commands::stage_all,
            commands::unstage_all,
            commands::discard_all_changes,
            commands::discard_file_changes,
            commands::working_file_diff,
            commands::commit_changes,
            commands::last_commit,
            commands::merge_preview,
            commands::merge_branch,
            commands::pull_current,
            commands::pull_branch,
            commands::cherry_pick,
            commands::revert_commit,
            commands::rewrite_target,
            commands::reword_commit,
            commands::drop_commit,
            commands::move_commit_down,
            commands::operation_status,
            commands::mark_resolved,
            commands::continue_operation,
            commands::abort_operation,
            commands::open_file,
            commands::open_url,
            commands::watch_repository,
            commands::unwatch_repository,
            commands::github_token,
            commands::save_github_token,
            commands::forget_github_token,
        ])
        .run(tauri::generate_context!())
}
