"""Offer a safe fast-forward update from the configured Git upstream."""

import os
import shutil
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
GIT = shutil.which("git")
GIT_TIMEOUT_SECONDS = 12


def run_git(*args):
    environment = os.environ.copy()
    environment["GIT_TERMINAL_PROMPT"] = "0"
    try:
        return subprocess.run(
            [GIT, *args],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=GIT_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        return error


def output(result):
    if isinstance(result, subprocess.CompletedProcess):
        return result.stdout.strip()
    return ""


def update_check():
    print("Checking for Beam updates...")
    if not GIT:
        print("Git was not found; skipping the update check.\n")
        return

    repo = run_git("rev-parse", "--is-inside-work-tree")
    if not isinstance(repo, subprocess.CompletedProcess) or repo.returncode != 0:
        print("This copy is not a Git checkout; skipping the update check.\n")
        return

    upstream_result = run_git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
    upstream = output(upstream_result)
    if not isinstance(upstream_result, subprocess.CompletedProcess) or upstream_result.returncode != 0 or "/" not in upstream:
        print("No Git upstream is configured; skipping the update check.\n")
        return

    remote = upstream.split("/", 1)[0]
    fetched = run_git("fetch", "--quiet", "--no-tags", remote)
    if not isinstance(fetched, subprocess.CompletedProcess) or fetched.returncode != 0:
        print("Could not check the remote (network or Git access unavailable); continuing without updating.\n")
        return

    upstream_result = run_git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
    upstream = output(upstream_result)
    if not isinstance(upstream_result, subprocess.CompletedProcess) or upstream_result.returncode != 0:
        print("Could not identify the upstream branch; continuing without updating.\n")
        return

    ancestry = run_git("merge-base", "--is-ancestor", "HEAD", upstream)
    if not isinstance(ancestry, subprocess.CompletedProcess) or ancestry.returncode != 0:
        print("The local branch has commits that are not on the upstream. Skipping automatic update.\n")
        return

    behind_result = run_git("rev-list", "--count", f"HEAD..{upstream}")
    behind_text = output(behind_result)
    if not isinstance(behind_result, subprocess.CompletedProcess) or behind_result.returncode != 0:
        print("Could not compare commits; continuing without updating.\n")
        return

    try:
        commits_behind = int(behind_text)
    except ValueError:
        print("Could not compare commits; continuing without updating.\n")
        return

    if commits_behind == 0:
        print("Beam is up to date.\n")
        return

    latest = run_git("log", "-1", "--format=%h %s", upstream)
    latest_commit = output(latest) if isinstance(latest, subprocess.CompletedProcess) and latest.returncode == 0 else "new commit"
    print(f"Found {commits_behind} new commit(s): {latest_commit}")

    status = run_git("status", "--porcelain")
    if not isinstance(status, subprocess.CompletedProcess) or status.returncode != 0:
        print("Could not check local changes; skipping automatic update.\n")
        return
    if output(status):
        print("Local changes are present. Skipping the update to protect them.\n")
        return

    if not sys.stdin.isatty():
        print("No interactive terminal is available; skipping the update.\n")
        return

    try:
        answer = input("Update Beam now? (y/N): ").strip().lower()
    except (EOFError, KeyboardInterrupt):
        print("Skipping the update.\n")
        return

    if answer != "y":
        print("Keeping the current version.\n")
        return

    updated = run_git("merge", "--ff-only", upstream)
    if not isinstance(updated, subprocess.CompletedProcess) or updated.returncode != 0:
        message = output(updated) if isinstance(updated, subprocess.CompletedProcess) else str(updated)
        print(f"Update could not be applied safely. Continuing with the current version.\n{message}\n")
        return

    print("Beam updated successfully.\n")


if __name__ == "__main__":
    update_check()
