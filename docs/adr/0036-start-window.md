# Abstractify starts as an app: open or create a project

The program had to be told what to do in a terminal; a double-click only flashed a black window. Someone who installs an app expects its icon to open it.

- **No start page.** A first mockup with cards was turned down as a generic web page. As in Altium, the icon opens the normal window, empty, with the **Open project** window on it: the recent projects on the left, a picture and details of the chosen one on the right. The picture is the canvas itself, laid out by the server and not written to the project.
- **New project is the New page window** (the user's choice), with the project's name and folder added. The folder follows the name until it is typed or chosen. A project is only made in a new or empty folder; if there is one already, it offers to open it.
- Both are in the **File menu**, with **Recent projects** beside them. A project takes the tab it is opened in, after the changes in it are saved.

## How

- **One server, several projects.** The address names the project (`/?p=<id>`, from its folder), and every request says which one it is about. A server that switched its single project would let an old tab write into the new one. A project no tab shows is let go of after 30 seconds, as Windows can't rename or delete a watched folder.
- **The system's own folder window**, opened by the program (`choose-folder.ts`): a browser can't tell a page the path of a folder. On Windows through PowerShell, on Linux through zenity or kdialog; without them the path is typed.
- **`abstract start`** is the app: it opens the browser, and stops 5 minutes after its last tab is closed (a tab the browser put to sleep may still come back). A second start opens the one already running. `abstract` alone runs it apart from the terminal.
- **`Abstractify.exe`** (Windows, a few KB) runs `abstract.exe start` without a terminal window: a program is either a terminal one or not, and `abstract.exe` has to be one. It also shows a start error in a message.
- The recent projects are in `%APPDATA%\Abstractify\recent.json` (Linux: `~/.config/abstractify`). `abstract serve`, meant for scripts, keeps none.

## Consequences

- A page with the server's token can open any project folder of the user and ask for a folder. It could already write the project's files; other sites still can't reach any of it (ADR-0012's checks).
- `abstract` without a command no longer prints the help; `abstract --help` does.
