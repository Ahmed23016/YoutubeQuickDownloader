# Windows installation

The local development version is 0.1.0. Build checks compare the package, Firefox, Chromium and native versions. A historical Git subject is not a release number.

Install Python 3.11 with the Windows py launcher, Node.js 22 or newer, FFmpeg and ffprobe 7.1 or newer on PATH. Use a release build with both executables in the same directory on PATH. On Windows, PATH must select ffmpeg.exe and ffprobe.exe directly. Remove higher-priority batch wrappers or entries from another FFmpeg installation. Close active jobs and browser processes before changing a companion. From the project root run npm ci, npm run build and then:

~~~powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-windows.ps1
~~~

For Firefox load dist/firefox/manifest.json using about:debugging. Restarting Firefox removes temporary extensions. Load it after restarting. For Chromium load dist/chromium unpacked in developer mode, copy its 32-character ID and run:

~~~powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-windows.ps1 -RegisterChromium -ChromiumExtensionId YOUR_ID
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-installation.ps1 -ChromiumExtensionId YOUR_ID
~~~

The installer registers the current Firefox ID and optionally the supplied Chromium ID under HKCU. Reuse the same arguments on upgrade. Setup checks the media tools before writing installation files or registrations. The native companion runs the same check before accepting media work. The check verifies the release versions and exercises FFmpeg decoding and stream timing and FFprobe JSON stream inspection with a small local fixture. If it fails, install a compatible release and restart the browser. The checker validates the actual registry targets, manifest allowlists, Python dependencies and launcher PONG. A successful launcher check does not imply browser access. Confirm Downloads and metadata in each browser. Chrome-family registrations share one ID. Only the tested Chromium build is covered. No store signing or persistent distribution is included.

The Python dependency set is pinned in native/requirements.txt. Review changes there and rerun installation to refresh the environment and its installed requirements. The checker reads the installed pins and runs pip check. A failed pip run is not an atomic rollback. Correct the cause and reinstall before using the companion. Installation creates config.json only when absent. Correct invalid JSON before retrying. Use absolute output paths outside the installation directory. The default configuration lives in %USERPROFILE%\.youtube-quick-downloader. Restart the browser after editing it.

Use scripts/uninstall-windows.ps1 -KeepConfiguration to retain settings, or omit the flag to remove the companion JSON. Media outside installation components is preserved. Remove browser extensions separately. No installer fetches FFmpeg or a browser.

Before uninstall, keep the Python 3.11 launcher available. Both the default configuration and any absolute YQD_CONFIG override are checked using the companion's path expansion. Move configured media out of the installation tree and update settings first. Resolve malformed configurations or linked components before retrying. Custom configuration files outside the installation are left in place.
