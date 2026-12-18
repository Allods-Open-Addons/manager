# Build and test Manager

Use a Windows x64 computer. Install these tools.

- Git with SHA-256 repository support
- Visual Studio Build Tools with C++ desktop tools and the Windows SDK
- CMake, Rust stable for MSVC, rustfmt, and Clippy
- Node.js 26 with npm
- Microsoft Edge WebView2 Runtime

Run these commands in PowerShell from the repository root.

```powershell
rustup component add rustfmt clippy
npm ci
npm run check
npm run pack
```

Open `dist/tauri/Allods Open Addons.exe`. The first catalog request needs
access to GitHub. No private key is necessary to build the application.

## Commands

| Command | Function |
| --- | --- |
| `npm start` | Build the interface and start the native application. |
| `npm run build` | Check TypeScript and write the interface to `dist/ui`. |
| `npm test` | Build the interface and run the JavaScript and Rust tests. |
| `npm run lint` | Check JavaScript, TypeScript, formatting, and Rust. Build the interface first. |
| `npm run check` | Run the tests and the code checks. |
| `npm run smoke` | Build the portable executable and verify the live catalog in WebView2. |

Use this command to compare the scan times with one and two workers.
The test uses 400 temporary packages.

```powershell
cargo test --release --manifest-path src-tauri/Cargo.toml compare_scanners -- --ignored --nocapture
```

## Source files

| Path | Contents |
| --- | --- |
| `src/` | React interface, Fluent UI components, and Tauri calls |
| `src-tauri/` | Rust code and the Windows application configuration |
| `tools/` | Build, package, and release scripts |
| `tests/` | Interface tests, signing tests, and fixed test data |
| `tests/demo/` | Demo catalog generator |
| `tests/load/` | Load test and report scripts |
| `trust/` | Public verification data for Registry and Manager |

The application verifies Registry metadata with TUF. It checks each
package and its files against the verified release data. Download counts
are unsigned. Use them only for display and sorting.

## Demo and load test

The demo is optional. It uses a separate profile. It simulates changes
to addons and the Windows startup setting.

Install PowerShell 7. Put at least 25 local PNG images in
`../Addons/*/release/promo/`. The image script also needs small PNG icons
under `../Addons/`. These images are not part of this repository.

Run `npm run demo`. Open `dist/demo/AOA-Demo.exe`. Keep the `data` folder
next to this file. Close the demo before you run the load test.

```powershell
pwsh -NoProfile -File tests/load/measure.ps1 cached
node tests/demo/demo.cjs --full
pwsh -NoProfile -File tests/load/measure.ps1 full-cache
node tests/load/report.cjs
```

The test scrolls through 400 entries, opens 20 galleries twice, and
minimizes the window for 20 seconds. The second test uses five original
PNG images repeatedly. The test excludes network requests and catalog
signature checks. Open `dist/load/report-cache.html` to compare the runs.
The CSV files contain samples of private working set and private bytes.
Short peaks can occur between samples.

Before you remove build output, save any addon copies in the `backups`
folder next to the executable.
