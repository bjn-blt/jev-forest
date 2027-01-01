# Jev Forest for Windows

The Windows x64 portable app bundles the Studio, Python backend and required runtimes. You can run it without installing Node.js, Python or Docker. **Mock** inference works offline. Real Jev inference requires your own API key and an internet connection. Live Jev calls have not been tested.

## Start and use the app

Use the executable and `SHA256SUMS.txt` from the same GitHub release or [build them from source](#build-from-source). The application is unsigned. Windows may display a warning. Only run a copy obtained from a source you trust.

To verify a download, open PowerShell in the folder containing both files. The command should return `True`. If it returns `False`, do not run the file.

```powershell
$file = 'Jev-Forest-0.1.1-Windows-x64.exe'
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash
(Get-Content -LiteralPath .\SHA256SUMS.txt) -contains "$hash  $file"
```

1. Double-click `Jev-Forest-0.1.1-Windows-x64.exe`.
2. Select a sample forest, keep **Mock** selected and click **Run forest**.
3. Inspect graph nodes or trace rows, edit a configuration, or open **Experiments** to compare architectures against labeled inputs. Save configuration changes before executing them.
4. Close the app normally when finished. It owns and stops its bundled local service.

The build also produces an unpacked application in `artifacts/desktop/win-unpacked/`. To use that version, keep the complete folder together and open its `Jev Forest.exe`.

To add Desktop and Start menu shortcuts for the built portable executable, run `scripts/install-shortcuts.ps1`. If you move the executable, recreate those shortcuts with `scripts/install-shortcuts.ps1 -Executable 'C:\new location\Jev Forest.exe'`.

The **Help** menu includes the MIT license and third-party notices.

## Enable Jev

1. Choose **Application → Configure Jev API key…**. This opens `%APPDATA%\Jev Forest\library\.env` in Notepad.
2. Set `TYPESAFE_API_KEY` to your own key. Optionally set `JEV_MODEL`; the default is `jev-latest`.
3. Save the file, then choose **Application → Restart Jev Forest**.
4. Select **Jev** in the execution playground. Jev sends the supplied input and decision context to TypeSafe.

Desktop settings are separate from the source checkout's `.env`. Keep credentials out of forest JSON and execution inputs.

## Find, back up and migrate data

Choose **Application → Open data folder** to open the library. The default locations are:

| Location | Contents |
|---|---|
| `%APPDATA%\Jev Forest\library\forests` | Saved forest definitions |
| `%APPDATA%\Jev Forest\library\runs` | Execution snapshots |
| `%APPDATA%\Jev Forest\library\traces` | Redacted JSONL traces |
| `%APPDATA%\Jev Forest\library\evaluations` | Experiment reports |
| `%APPDATA%\Jev Forest\library\.env` | Desktop provider settings |
| `%APPDATA%\Jev Forest\browser` | Browser state and recoverable configuration drafts |

Close the app before backing up the `library` and `browser` folders. Replacing or moving the executable preserves this data because it is stored under your Windows profile. The portable executable does not keep user data beside itself.

The source checkout's `data/` remains a separate workspace. To migrate a forest, use **Edit configuration → Export JSON** in the source Studio, then **Edit configuration → Import JSON** in the desktop app. Review the forest ID and click **Save forest**. An existing definition file from `data/forests/` can also be imported. This transfers the definition; execution history and browser drafts are not included in a forest export.

Raw execution inputs are redacted from saved runs by default. Recent inputs remain in process memory until the service restarts. The optional `JEV_PERSIST_INPUTS=true` setting retains them on disk. Forest sample inputs and model outputs are saved as part of normal records.

## Recover from a problem

- If the app reports that the local service stopped, choose **Application → Restart Jev Forest**.
- If startup fails, verify that your data folder is writable. For the unpacked build, preserve its entire application folder.
- If Jev remains unavailable after editing settings, confirm the key was saved in the desktop `.env` and restart the app. Mock remains available without a key.

## Build from source

On a Windows x64 build machine, install the [development tools](../README.md#source-development-requirements). From the repository root, create the backend environment if needed and start the build.

```powershell
py -3.12 -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.lock.txt -e './backend[dev]'
.\scripts\build-desktop.ps1
```

The script installs the desktop build dependencies, installs locked frontend/desktop npm dependencies, exports the frontend, collects dependency notices, freezes the backend with PyInstaller, verifies the frozen home screen/assets/API and a Mock execution, runs desktop policy tests and packages the Windows x64 app. It writes the portable executable and unpacked folder under `artifacts/desktop/`. It never publishes a release. `-SkipInstall` reuses already installed build dependencies.

The build also writes `artifacts/desktop/SHA256SUMS.txt`. The app uses the checked-in icons. If you are changing the artwork, `desktop/make_icon.py` regenerates both icons with Pillow in a separate development environment.

## Verification

Release checks on Windows x64 used Python 3.12.14, Node 24.20.0, Electron 45.8.3 and Next.js 16.4.5.

| Check | Result |
|---|---|
| Backend pytest | 69 passed |
| Backend Ruff lint and formatting | Passed |
| Frontend Vitest | 32 passed |
| Frontend ESLint and TypeScript | Passed |
| Playwright browser workflows | 8 passed |
| Desktop security policy | 4 passed |
| Frozen backend gate | Home/assets/API, Mock inference and shutdown passed |
| Packaged desktop workflows | 11 checks passed, including JSON export, experiments, persistence, single instance, sandbox and failure cleanup |
| Portable single-file application | 4 checks passed: relocated launch, both demos, shutdown and save/draft recovery after extraction and relaunch |

Both executable checks launch with Python and Node removed from `PATH`, use an arbitrary working directory and isolate test data. The portable test also copies the executable to a path containing spaces and Unicode characters. Reports are saved in `artifacts/desktop-smoke.json` and `artifacts/desktop-portable-smoke.json`.

To repeat packaged checks after building:

```powershell
node desktop/smoke.cjs
node desktop/portable-smoke.cjs
```

The frontend and desktop npm audits reported zero findings at release verification time. The desktop runtime serves a static export without running a Next.js server. Real Jev inference remains untested.

Earlier source-workflow checks are recorded in [practical-improvements.md](practical-improvements.md) and the original [verification.md](verification.md).
