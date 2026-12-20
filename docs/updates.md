# Release Manager for Windows x64

Manager uses a separate Ed25519 key pair for application updates.
The Registry keys sign the addon catalog. Do not use them for Manager.

## Prepare the first public key

Use a trusted Windows computer. Open PowerShell in the repository root.
Use an interactive terminal. Do not put a passphrase on the command line.

```powershell
$key = Join-Path $HOME "AOA-Keys\manager.key"
npm run update:key -- "$key"
```

1. Enter a new passphrase with at least 16 characters. Enter it again.
2. Keep the encrypted PKCS#8 file outside the repository. Keep a separate
   copy on encrypted storage. Store its passphrase separately.
3. Check the change to `trust/manager.pub`. The file must contain the
   Base64 representation of the 32-byte public key.
4. Commit only the public key. Include it in the revision that you build.

The command stops if a public key is already present. To get the public
key again from the encrypted private key, use this command.

```powershell
node tools/release.cjs public "$key"
```

Distribute the first build with the public key manually. A build with an
empty key cannot verify a Manager update.

## Configure the publication environment

In the Manager repository, open **Settings** and select **Environments**.
Create the `publication` environment. Restrict deployments to the
`main` branch. Set a required reviewer. Disable administrator bypass.
If you are the only reviewer, permit the person who starts a run to
approve the deployment.

Add these environment secrets to the Manager repository.

| Name | Value |
| --- | --- |
| `MANAGER_SIGNING_KEY` | Complete encrypted PEM file, including the first and last lines |
| `MANAGER_SIGNING_PASSPHRASE` | Passphrase for this file |

The signing step receives both values. A person who can change the
approved signing code can use both secrets. Review changes to the
workflow and `tools/release.cjs` before approval. Keep the build job
separate from the signing job. Do not upload the private key as an artifact.

## Configure release preparation

1. Register a private GitHub App for the organization. Disable the webhook.
   Grant read and write access to Contents and Pull requests. Add write access
   to Workflows only to include changes to workflow files.
2. Install the app only on `Allods-Open-Addons/manager`.
3. Create the `release-preparation` environment. Allow only the branch `main`.
   Add the numeric App ID as the environment variable `MANAGER_APP_ID`.
   Generate a private key. Put the complete PEM file in the environment
   secret `MANAGER_APP_KEY`. Keep the signing keys in `publication`.
4. Require a pull request, a current base and the GitHub Actions check
   `Release entry` for `main`. Block tag updates and deletions for `v*`.
   Keep merge commits enabled. Use **Create a merge commit** for release PRs.

## Select changes

Create a branch from main. Keep all version fields unchanged. Open a PR to
main. Add the `release` label when it is ready. The CI workflow runs the UI
and Rust tests in parallel. A source PR gets the `Source entry` check.
The missing `Release entry` check prevents a direct merge. The selection
uses the CI workflow result at the head SHA, not the branch protection state.

| Branch | Automatic change |
| --- | --- |
| `feature/*` | Minor |
| `fix/*`, `performance/*`, `refactor/*`, `ci/*` | Patch |
| `docs/*`, `test/*`, `tests/*` | None |

1. Open **Actions → Prepare Release**. Use main and keep Preview enabled.
2. Review selected PRs, exclusions, conflicts and the proposed version.
   The largest bump applies once. Select major explicitly for a major release.
   Only open, non-draft PRs in this repository with successful CI qualify.
3. Run again with Preview disabled. Each run takes a new snapshot.
   Inspect the list and commit IDs in `.github/release.json` on the new PR.
   The bot merges the selected heads in PR number order, runs npm version
   without scripts or a tag, updates Cargo and Tauri, and adds release notes.
   Resolve conflicts on the source branches and repeat preparation.
4. For a fast-track patch enter one green `fix/*` PR number in Hotfix.
   This selects only that fix and creates `hotfix/X.Y.Z` without a label.
5. Check the integrated PR. Do not add other changes to it. If main moves,
   close the obsolete PR and remove its temporary branch after review.
   Prepare a new selection from main. New commits on a source branch are
   excluded unless you prepare again. If a branch was pushed but the PR
   could not open, inspect it and open the PR from that branch.
6. For a stable release, merge the integrated PR into main. GitHub can mark
   the source PRs merged when their commits reach main. Check linked issues.
   A change without a version bump does not build a release.

## Test a release candidate

Before merging the release PR, wait for its CI checks. Run **Actions →
Release** from main with the release PR number in `rc_pr`. The workflow
creates a separate `rc/X.Y.Z-rc.N` commit with the next unused number.
The release branch keeps its stable version. After approval the workflow
publishes the candidate as a prerelease. It does not change Latest.
Use a separate copy of the executable to test it. Stable clients reject
prerelease versions. The final build has a different version and signature.

## Sign and publish

The Release workflow runs automatically on a version change in main.
It skips an existing tag or draft. To retry a missed stable run, dispatch
Release on main and leave `rc_pr` blank. For a failed signing job use
**Re-run failed jobs** while the seven-day artifact is available.
A new RC dispatch allocates a new number.

1. Check the source revision, changes, release notes and Windows smoke test.
   Approve `publication` once. This authorizes signing and public release.
2. The job checks the tested EXE digest, signs the metadata and verifies
   the signature. It stages both files in a draft and checks their GitHub
   SHA-256 digests, the version, the channel and the source revision.
   It publishes stable versions as Latest. GitHub creates the tag.
   If verification fails, inspect the run and any remaining draft.
   Do not publish a failed draft or move a published tag.
3. Test the update from the previous version. Confirm the path and settings.

| File | Contents |
| --- | --- |
| `manager-windows-x64.exe` | Tested portable executable |
| `manager-windows-x64.json` | Version, SHA-256 hash and Ed25519 signature |

## Prepare the files locally

Use the same source revision and key. On Windows, run these commands.

```powershell
npm ci
npm run check
npm run update:sign -- "$key"
```

Enter the passphrase. The command writes both files to
`dist/release/vX.Y.Z/`. It does not publish them.

## Verify an update

The signed message consists of three UTF-8 lines. End each line with one
LF byte. Use the version without the initial `v`. Use lowercase hexadecimal
digits for the hash.

```text
aoa-manager/windows-x64/v1
X.Y.Z
SHA256
```

Manager checks the signature with the public key in the running executable.
It accepts only a newer stable version. After confirmation, it downloads
the executable from the version tag. It checks the hash before replacement.
The update signature is independent of Windows Authenticode.

Use a previous signed release to test the update. Start it from a writable
folder. Select **Settings**, **System**, and **Check for updates**.
Select **Update app**. Restart the application. Check the version, path,
and settings.

Start the new version to complete the update. Manager keeps one previous
version in `%LOCALAPPDATA%\Allods Open Addons\updates\previous.exe`.
If the executable is on a different volume, a temporary file with the
suffix `.aoa-pending.exe` stays beside it until the next start.

To restore the previous version, close Manager. Rename the current
executable. Copy `previous.exe` to the original folder and give the copy
the original name. Do not run the copy in the updates folder.

## Replace a key

For a planned change, retain the old private key until users can verify
the transition. The current signing tool requires the private key to
match the public key in the source tree. To change keys, distribute a
verified build with the new public key manually. Update both environment
secrets for subsequent releases.

If you lose the private key, restore it from the encrypted copy. Verify
the public key before use. If you cannot restore it, use the manual
transition procedure. If you suspect key theft, stop publication, remove
the affected secrets, and warn users. Use an independent trusted channel
to distribute the replacement build.
