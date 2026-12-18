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

## Prepare a release on GitHub

1. For a new version, set the same stable version in `package.json`,
   `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
   Update `package-lock.json` and `src-tauri/Cargo.lock`.
2. Run `npm run check`. Review the changes. Merge them into `main`.
3. In **Actions**, select **Windows** and **Run workflow**.
   Select `main`. Select **Sign the Windows build and create a draft release**.
4. Wait for the Windows checks and build. Verify the commit and approve
   the deployment. The signing job stops if the branch has changed or
   the key does not match. Start a new run if necessary.
5. Open the draft release. Check the tag `vX.Y.Z`, target commit,
   release notes, and both files in the table below.
6. Check the SHA-256 hash of the downloaded executable against the JSON
   file. Publish the release as the latest stable release only after review.

| File | Contents |
| --- | --- |
| `manager-windows-x64.exe` | Portable executable |
| `manager-windows-x64.json` | Version, SHA-256 hash, and Ed25519 signature |

A push or a pull request runs the checks and the Windows build. It cannot
start the signing job. The manual run creates a draft. Users cannot get an
update from this draft.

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

To restore the previous executable, close Manager. Rename the new
executable. Give the file with the suffix `.vX.Y.Z.previous.exe` the
original name. If a previous file already has the required backup name,
Manager stops the replacement.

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
