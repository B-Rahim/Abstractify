# A Windows installer

A zip with two programs in it left the user to find a place for them, make a shortcut and edit the `PATH`. They asked for an installer instead of a loose exe.

- **Inno Setup 6**, the usual free tool, with its own standard window. GitHub's Windows machines have it. Version 7 is out but not there yet.
- **For the current user only**, in `%LOCALAPPDATA%\Programs`, so Windows asks for no administrator.
- **It adds** a Start menu entry and one in the list of installed apps, and as ticked choices **Open with Abstractify** on folders and the `abstract` command (the user's `PATH`). A desktop shortcut is there unticked.
- **A newer version installs over the older one.** If Abstractify is running from the installed folder, the installer and the uninstaller ask to close it; Windows' own way needs a window, which it doesn't have. Copies running from elsewhere are left alone.
- **Uninstalling** removes all of this and nothing else: projects stay, and so does the list of recent ones.
- **It is tried for real:** `try-installer.mjs` installs, checks what Windows shows, installs again over a running program, uninstalls, and compares the `PATH` with the one before. A release is only published if that passes.

## Consequences

- The zip stays, for those who can't or don't want to install.
- The installer is not signed either (ADR-0035), so Windows may warn about an unknown publisher.
- On Windows 11 the folder entry is under **Show more options**. The short menu needs a signed app package.
- The icon is drawn by `scripts/icon.ps1` from the logo, `docs/logo/abstractify.svg`. The user picked its shape (2026-12-24); it has the green of the app, and the menu bar and the browser icon show the same drawing.
- `AppId` in `launcher/Abstractify.iss` must never change, or a new version would install beside the old one.
