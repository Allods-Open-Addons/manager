# Allods Open Addons Manager

Manager is a portable application for Allods Online on Windows 10 and later
(x64). It shows the [addon catalog](https://github.com/Allods-Open-Addons/registry)
and can update installed addons.

## Start Manager

1. Install Microsoft Edge WebView2 Runtime if it is missing.
2. Download `manager-windows-x64.exe` from
   [the latest stable release](https://github.com/Allods-Open-Addons/manager/releases/latest).
   If no release is available, [build Manager](docs/development.md).
3. Put the executable in a folder where you can write files. Keep it in
   that folder if you use a shortcut or start Manager when you sign in.
4. Close the game. Start Manager.
5. Open **Settings**. Select **Choose folder**. Select the game folder
   that contains the `data` folder.
6. Open **My addons**.

Manager scans `data/Mods/Addons` only when the game is closed. If Manager
cannot determine the state of the game, it stops the scan. The list
refreshes after you close the game. While the game runs, **My addons**
shows the last saved list in read-only mode, even after restarting Manager.

In **Settings**, enable **Minimize to the system tray on close** to keep
Manager running in the background. Otherwise closing the window exits
Manager. Click the tray icon or start Manager again to restore its window.
Right-click the icon and choose **Exit** to quit.

## Find an addon

Open **Catalog**. Enter a name or select an author or tags. You can sort
the results by popularity, update date, or date of entry in the catalog.
Open a card to see the description and images.

Manager verifies the catalog before it shows the entries. Download counts
come from a separate file. Manager keeps the counts for 24 hours. If the
file is unavailable, Manager uses the last counts that it has. A dash
means that no count is available.

An empty catalog can mean that the registry has no published addons.
**My addons** shows only installed packages that match a verified release.
Manager checks the manifest, file list, and SHA-256 hashes. It also checks
approved previous releases. It excludes revoked packages and modified
files. Manager can read a folder or a `.pak` file.

## Update installed addons

Open **Settings** and turn on **Update addons automatically**. This option
is off by default. Manager checks for updates when you enable the option,
start Manager, close the game, select a game folder, or refresh the list.
Manager refreshes the catalog every 15 minutes even when automatic
installation is off. Installation waits until the game closes.

Manager updates one addon at a time. It keeps the installation format.
Before replacement, it copies the installed addon and its existing
configuration folders to `%LOCALAPPDATA%\Allods Open Addons\backups`. The manifest
specifies the configuration folders. Each copy has a `backup.json` file
with the old version, new version, and list of saved folders.

If the copy fails, Manager does not replace the addon. This version does
not install new addons or restore copies from the user interface.

## Update Manager

Manager checks at startup and hourly until it finds an update. Choose
**Update** to confirm installation or **Later** to defer it.
To check manually, in **Settings**, go to **System**. Select **Check for updates**.
If an update is available, select **Update app**. Restart Manager after
the update. Manager keeps the same executable path and saves the previous
version in `%LOCALAPPDATA%\Allods Open Addons\updates\previous.exe` after restart. A local build with no public update key
cannot verify an update. See [Manager releases](docs/updates.md).

## Settings and logs

- Select a language and an interface scale in **Settings**.
- Set the cache limit in MB or GB. You can clear the cache.
- To start Manager at sign-in, enable **Start when I sign in to Windows**.
  If you move the executable, enable this option again at its new location.
- To save a text file with recent events, select **Export app logs**.
  Review the file before you share it.

Manager stores data for the current Windows account in
`%LOCALAPPDATA%\Allods Open Addons`. The folder contains `settings.json`,
`registry/trusted.json`, and `cache/resources.sqlite`. Keep
`registry/trusted.json` when you reset preferences. Manager uses this
file to reject older catalog revisions. WebView2 keeps up to 500 log
events. Keep the `backups` folder when you move or remove Manager.

## Development

See the [build and test instructions](docs/development.md).
To add an addon, follow the [Registry instructions](https://github.com/Allods-Open-Addons/registry#readme).

[MIT license](LICENSE)
