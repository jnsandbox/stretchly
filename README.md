# Stretchly [![Awesome Humane Tech](https://raw.githubusercontent.com/humanetech-community/awesome-humane-tech/main/humane-tech-badge.svg?sanitize=true)](https://github.com/humanetech-community/awesome-humane-tech) [![Build Status](https://travis-ci.org/hovancik/stretchly.svg?branch=master)](https://travis-ci.org/hovancik/stretchly) [![JavaScript Style Guide](https://img.shields.io/badge/code%20style-standard-brightgreen.svg)](http://standardjs.com/) [![codecov](https://codecov.io/gh/hovancik/stretchly/graph/badge.svg?token=eOjky4kr2j)](https://codecov.io/gh/hovancik/stretchly) [![Translation status](https://hosted.weblate.org/widgets/stretchly/-/stretchly/svg-badge.svg)](https://hosted.weblate.org/engage/stretchly/)

<img src="stretchly_128x128.png" align="right" alt="Stretchly logo">

> **The break time reminder app**

*Stretchly* is a cross-platform [Electron](https://www.electronjs.org/) app that reminds you to take breaks when working on your computer.

[![Become a Sponsor!](https://img.shields.io/static/v1?label=Sponsor&message=%E2%9D%A4&logo=GitHub&color=success)](https://github.com/sponsors/hovancik) [![Become a Patron!](https://img.shields.io/static/v1?label=Sponsor&message=%E2%9D%A4&logo=Patreon&color=success)](https://www.patreon.com/hovancik)

## Table of contents
- [Install](#install--)
- [Default behavior](#default-behavior)
- [Preferences](#preferences)
- [Advanced Preferences](#advanced-preferences)
- [Contributor Preferences](#contributor-preferences)
- [Development](#development)
- [Known issues](#known-issues)
- [Contributors](#contributors)
- [Humans and Tools](#humans-and-tools)
- [License](#license)

## Install [![GitHub All Releases](https://img.shields.io/github/downloads/hovancik/stretchly/total)](https://github.com/hovancik/stretchly/releases) [![Packaging status](https://repology.org/badge/tiny-repos/stretchly.svg)](https://repology.org/project/stretchly/versions)

The latest official **installers** and **portable versions** for macOS, Windows and Linux can be found at [Github Releases](https://github.com/hovancik/stretchly/releases) page. For supported versions of your OS check [Electron's supported versions](https://github.com/electron/electron/blob/main/README.md#platform-support). Read on for details of specific OSes.

### macOS

Requires macOS Monterey (12) or later.

It is recommended to install *Stretchly* with [Homebrew tap](https://github.com/hovancik/homebrew-stretchly) by running the following command.
See [Application Signing](#application-signing) for details.
```zsh
brew install --cask hovancik/stretchly/stretchly
```

> Note for macOS users: Homebrew recently disabled the `--no-quarantine` flag. As a result, macOS Gatekeeper may block the app on its first launch, showing an "unidentified developer" warning. To bypass this, go to `System Settings > Privacy & Security`, scroll down, and click Open Anyway next to the Stretchly alert. Alternatively, locate the app in Finder, Control-click (or Right-click) its icon, and select Open.

When upgrading, run the following command.
Don't forget to Quit Stretchly, first.
```zsh
brew upgrade --cask hovancik/stretchly/stretchly
```

To uninstall:
```zsh
brew uninstall --cask hovancik/stretchly/stretchly
brew untap hovancik/stretchly
```

> **Note:** A `stretchly` cask also exists in the default `homebrew/cask` tap. It is deprecated and [scheduled to be disabled on September 1, 2026](https://github.com/Homebrew/homebrew-cask/blob/main/Casks/s/stretchly.rb) because the app is unsigned and fails Homebrew's Gatekeeper check. Until then, the bare name `stretchly` is ambiguous — always use the fully qualified `hovancik/stretchly/stretchly` to get this tap's version.

If you're using [Alfred](https://www.alfredapp.com) or [Raycast](https://www.raycast.com/) on macOS you can use this [Alfred Workflow](https://github.com/KingOfSpades/stretchFred) or [Raycast Extension](https://www.raycast.com/u-ran/stretchly) to interact with Stretchly.

#### Application Signing

*Stretchly* is not signed (due to its costs and me not owning supported Apple device) so you will need to use a workaround for the first run. The workaround
depends on if you're running an Intel or Apple Silicon chip.

- **Intel Chips**: [Open a Mac app from an unidentified developer](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unidentified-developer-mh40616/mac).
- **Apple Chips**: Open a terminal and run this command:

```bash
sudo xattr -r -d com.apple.quarantine /Applications/Stretchly.app
```

Not sure which chip your computer has? [Here's how to tell](https://support.apple.com/en-us/HT211814).

### Windows

You can also install *Stretchly* with [Chocolatey](https://chocolatey.org) by running the following command from the command line or from PowerShell:
```powershell
choco install stretchly
```

To update:
```powershell
choco upgrade stretchly
```

Stretchly is also available in Microsoft's [winget](https://docs.microsoft.com/en-us/windows/package-manager/winget/).
You can install it by running:
```powershell
winget install -e --id Stretchly.Stretchly
```

Stretchly can be also found at official [Microsoft Store](https://apps.microsoft.com/store/detail/stretchly/9PP2B76LQQBN?hl=en-us&gl=us).

You can install *Stretchly* for all users silently by running this as administrator:
```cmd
installer.exe /S /allusers
```

### Linux / Portable

For portable versions and for Linux installers, head to [Github Releases page](https://github.com/hovancik/stretchly/releases). The most widely used distributions should be covered.

Stretchly is also available in some of the Linux stores:
- [Flathub](https://flathub.org/apps/details/net.hovancik.Stretchly)
- [Snap Store](https://snapcraft.io/stretchly)

For Debian/Ubuntu and derivates you could also try this `apt` repository: `deb [trusted=yes] https://apt.fury.io/hovancik/ /`.

#### Linux note

Please see [http://electron.atom.io/docs/api/tray/](http://electron.atom.io/docs/api/tray/) for Electron's Tray Linux specifics.

For Natural breaks, you might need some packages too (`libxss-dev`).

If *Stretchly* is not starting, you might need to run:
```sh
sudo sysctl kernel.unprivileged_userns_clone=1
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```
Read more [here](https://github.com/electron/electron/issues/17972). Depending on your distro, you probably want to do something similar to this, so the preferences are kept after reboot: Add `kernel.unprivileged_userns_clone=1` and `kernel.apparmor_restrict_unprivileged_userns=0` to `/etc/sysctl.d/00-local-userns.conf` and reboot.

If you're on Wayland and you would like to be able to monitor idle time, you'll need to add your user to `input` group, with `sudo gpasswd --add $USER input` (depending on your distro) and logout/login to take an effect.

### Running from source

To run *Stretchly* from source you will need [Node.js](https://nodejs.org/), ideally the one specified in `package.json`. Clone the repo, run `npm install` and then simply run `npm start` to start *Stretchly*.

### Custom installer

You can create a custom installer by running `npm run pack` or `npm run dist` after `npm install --no-save`.

## Default behavior

When you run *Stretchly* for the first time, you are presented with a Welcome window that allows you to change the language, review the preferences, view the online tutorial or simply continue with the default preferences.

<img src="welcome.png" height="340">

*Stretchly* itself lives in your tray, only displaying a reminder window from time to time, which contains an idea for a break.

A Long break shows no idea. Its window says how long since your last real break, such as `52 minutes since your last break`, counted as in the Long break notification. Below that, three centred lines with space between them tell you about your day: `Today since 06:00`, then `10h 12m so far · 9h 5m without breaks >= 30min`, then `3 breaks taken · 1 postponed` in smaller type. The day counts from the Start typed in `Tasks and time`. Without one it counts from the focus log's first input today, and the first line says `Today since 06:01 (first input)`. The second time leaves out what `Tasks and time` leaves out of the working day: the left-out stretches, or the Breaks amount when one is typed. Shorter breaks and time on `Not work` stay in. Without a Start or a first input, only the line with the breaks shows. The breaks are every real break and every press of Postpone since midnight, read from the break log so a restart of Stretchly keeps them.

The usage list in `Tasks and time` comes from the focus log that the GNOME focus-log extension writes to `~/.local/state/break-timer/focus.jsonl`. Focus time is time a window had focus while you were not idle, locked or suspended. The list shows up to 15 entries with 10 minutes or more of focus time today, and the rest as one `Other` line once it reaches a minute. Time in Stretchly's own windows, such as a break or the `Tasks and time` view, counts toward no entry and no task, and stays out of every focus time. An app is one entry, named as in its desktop file, except that VS Code is split by workspace and Brave by site and page. A VS Code workspace is named by its folder (`VS Code · break_timer`), a dev container by its container and folder (`VS Code · perception / autonomy-engine`, or the folder alone when the two match), and an SSH session by its host and folder (`VS Code · SSH: orin1 / autonomy-engine`). Mattermost, GitLab and Jitsi are one entry each, split into the chats, projects and rooms with a minute or more. Any other page with 10 minutes or more today is its own entry, and the rest is `Brave · other tabs`. When the focus log has nothing since the point the Long break headline counts from, or does not exist, the Long break window says so in place of its task table. It says `No window data today. Is the focus-log extension running?` when the log has nothing since midnight or does not exist, and `No window data since 09:12. Is the focus-log extension running?` when it stopped after midnight but before that point. That point is your last real break since work started, or else the start of your working day, so a restart of Stretchly does not bring up the warning.

The tray item `Tasks and time` opens a view of today that holds this list, with a task picker beside every entry, chat and site part. It is drawn in the Long break window's colour, the theme picked in Preferences, and takes up a new theme when you next bring it forward. A VS Code workspace lists its Claude chats with a minute or more of focus, folded until you click the workspace. `Brave · Mattermost`, `Brave · GitLab` and `Brave · Jitsi` fold the same way. Unfolded, they list each chat, project or room with a minute or more of focus, and the rest on `other chats`, `other projects` or `other rooms`. `Brave · other tabs` folds too, and unfolded lists each page title with a minute or more of focus, and the rest on `shorter tabs`. The Terminal entry folds too once one of its windows has 5 minutes or more of focus that day, and stays a plain row until then. Unfolded, it lists each window with 5 minutes or more, and the rest on `other windows`. A terminal's title follows its working folder or running command, so a row stands for one window and is named by the title that window had longest. Two windows with the same title are two rows, the later one numbered, as in `jelmer@orin1: ~/notes (2)`. A task picked for a window stays with it when its title changes. `Other` folds the same way and unfolds into the entries it sums with a minute or more, each with its focus time and its own picker but no chats or parts. `Other` has a picker of its own, and an entry under it with no task of its own follows that one, as do the shorter entries. A folded or unfolded entry stays so while the window is open. A title's last part is a chat when it holds a space, ends with `…` or is `Claude Code`. Time on a file tab counts toward the chat last focused in the same window, or toward the workspace when that window has had no chat yet today. A task picked for a chat, site part, page or terminal window overrides the one picked for its entry. Each day has its own tasks. You add them in the Tasks section with the `Add task` field, and the pickers offer only that day's tasks and `Not work`. While you type, the field suggests the 15 most recently used descriptions from earlier days, the most recently used first. A suggestion only fills the field, and Enter adds it. Typing a description the day already has adds nothing new. The same description added on two days makes two separate tasks, so renaming or removing one leaves the other. The Tasks section shows each task's focus time with a field to rename it and a `Remove` button. A rename to a description another task of the day has is refused, and the error shows at the top. Removing a task sends the entries, chats, site parts, pages under `Brave · other tabs`, terminal windows and entries under `Other` assigned to it that day back to no task, and drops its typed booked hours. A file from before tasks belonged to a day is converted the first time it is read. Each day then holds the tasks it assigned or had typed hours for, under their old names, so its booked hours stay the same. Before converting, the file is copied to `~/.local/share/Stretchly/task-hours-backups/task-hours-before-per-day-tasks.json`, and an existing copy there is never overwritten. Tasks and choices are kept in `task-hours.json` in Stretchly's config folder. Every change is written to that file as you make it, and a line under the view's heading names the file. Before the first change of each day, the file as it was is copied to `~/.local/share/Stretchly/task-hours-backups/task-hours-YYYY-MM-DD.json`, named for that day. The day's first copy is kept as it is, and copies are never removed. A copy that fails is noted in Stretchly's log and the change is still written. A small `Saved` shows in the view's lower right corner for a moment after each write. When a write fails, that corner shows `Not saved` until a later write succeeds, and the error shows at the top. Above the tasks is a Start field for the time your working day began. You type it yourself, and the log's first input today shows beside it as a hint. While it is empty today, a button beside it such as `Use 08:01` stores that first input as Start, as if you had typed it. Start and End take `08:30`, `8:30` or `8.30`, a bare hour like `8` or `17`, or digits only like `830` or `1730`. A short form is stored when you press Enter or leave the field, and the field then shows it as `08:00`. A full time or four digits is stored as soon as it is typed, so it is kept even when the window closes with the cursor still in its Start field.

Under the three lines about your day, the Long break window shows a table of each task's focus time and booked hours so far. `Not work` follows when it has time, then `No task` with the focus time of entries without a task. The last row, `Total`, has all of the day's focus time and the booked day total. On a day without tasks the window says `No tasks today.` The hours are booked as `Tasks and time` books today: until End is typed, as if the day ended now. The break window takes no input, so that it shows on every screen: nothing in it can be typed, picked or clicked. Start, End, tasks and choices are all made in the `Tasks and time` view. The break window reads the same file, so a change made in the view shows there when the next break opens. Nothing in the window can be scrolled, so when the window is too short for everything, the task table loses its last lines.

At the bottom of `Tasks and time`, `Export for the hours tracker` writes the booked hours over a date range to a CSV file, through a save dialog. From and To default to the whole previous month. The file has the columns of Clockify's English Detailed report, which the hours tracker this was built for imports: one row per task per day with booked hours, oldest day first, with the task's description, the User and Email typed beside the button, and the day as `DD/MM/YYYY`. Each row runs from `00:00:00` to its booked length, since the tracker reads only hours per day. Project, Client, Task, Group and Tags are empty, Billable is `No`, and rate and amount are `0.00`. Not work is never exported. A day without both Start and End books nothing, so it is left out, and the line under the button names each such day that has window data. Days after today are skipped. User and Email are kept in the settings `hoursExportUser` and `hoursExportEmail`.

The view also takes the day's End, typed like Start, and lists the stretches left out of the working day. Until you edit that list, it proposes every spell between Start and End in which you were idle, locked or suspended for 30 minutes or more; spells that overlap or follow each other count as one, and an idle spell starts 20 seconds before the focus log marks it, at your last input. You can change, remove and add stretches, and the edited list is kept for that day in place of the proposal. If you only remember roughly how long your breaks took, type the amount into `Breaks` instead, like `1h`, `1.25h` or `1,25` (decimal hours), `45` (minutes), `1:15` or `1h30`. It then takes the stretches' place: they take nothing off, and the list shows only how long the log saw you away in spells of 30 minutes or more. Empty the field and the stretches count again, as they were. The working time is End minus Start, minus the left-out stretches or the breaks amount, minus the time between them on anything picked as `Not work`. It is split over the tasks in proportion to their focus time between Start and End, so time on unassigned entries, on entries under `Other` when neither they nor `Other` have a task, and with no window in focus is spread over the tasks too. Booked hours are whole quarter hours: the working time rounds to the nearest quarter, each task gets its whole quarters, and the quarters left go to the tasks with the largest remainders, so the tasks add up to the day total. The view shows each task's focus time and booked hours, and the day total with its parts. The `Not work` line under the tasks is the whole day's focus on `Not work`; the day total takes off only the part within working time. You can type a task's booked hours for the day into its field: a bare number is hours, like `0.5` or `1,5`, and you can also type minutes like `33m`, or hours and minutes like `1h30`, `1h 30m` or `1h`. It is kept as the nearest whole quarter hour, so `33m` books 0.50 h, and other text is refused. The field shows its value, and the task's share while empty, with the unit, as `1.25 h`. The rest of the day total is then split over the other tasks by their focus time, so the day total stays the same. Empty the field to give the task its proportional share again. When typed hours and calls add up to more than the day total, the other tasks get nothing and the view warns `Typed hours and calls add up to more than the day total, so the other tasks get nothing.` The Long break window marks a typed value with `set`. Today an empty End counts as now and an empty Start as the log's first input, so the view books the day so far. The empty field shows its estimate as a hint, and the day total says it is an estimate. A typed time always wins, and the export books only typed times. In the Long break window the booked column is headed `Booked so far` while End is estimated, and `Booked, Start estimated` while only Start is. A day still without Start or End, or with End before Start, books nothing. The view says so in place of the day total, and the Long break window leaves its booked total empty. When no task picked for an entry had focus outside calls between Start and End, the view warns how much of the day that leaves on no task, as in `1.50 h of the day is not booked to any task, because no task picked for an entry had focus outside calls. Pick a task for an entry, or type the hours into Booked.`, naming `no task without typed hours` instead when the day has typed hours.

The `Previous day` and `Next day` buttons step the view through earlier days, and never past today. The date field beside them shows the day in view, and picking a date there, up to today, goes straight to that day. An earlier day shows the same as today, read from the focus log up to that day's midnight, and everything on it can be changed: Start, End, the left-out stretches, the day's tasks, and the task picked for each entry, chat, site part, page under `Brave · other tabs`, terminal window and entry under `Other`. Focus or an away spell still open at midnight ends there. A day missing Start or End is marked incomplete beside its date.

Each Jitsi room seen on a day is a call. The view lists the calls with their start and end, proposed from the first to the last time the room shows in the focus log that day, including the time its tab has focus. A call still open at an earlier day's midnight ends there. A call shorter than a minute, such as a room name half typed into the address bar, is not proposed, and its time counts by focus like any other window. The minute is measured from the call's start to its end, less time locked or suspended; a later call overlapping it does not shorten it for this. A call whose times you edited keeps its row whatever its length, so the edit can be undone. You can change either time, and the edited times are kept for that day. A start after the end is refused, whether the other time was edited or proposed. A call is booked in full: every second of it counts as focus time for the call's task, whichever window had focus, and focus on other windows during the call counts for nothing. Idle time during a call is call time, because a meeting you listen to is booked in full. An idle spell inside a call is never proposed as a left-out stretch. Time locked or suspended during a call still comes off it. When two calls overlap, the overlap counts for the call that started later. A call books its length to its task, rounded to the nearest quarter hour, as typed hours would, so a half-hour meeting books 0.50 h however the rest of the day went. Several calls on one task are added up before rounding. The rest of the day total is split over the tasks by their focus outside calls, the call's task's other focus included. Hours typed for the task replace its calls' time. A call's task is the one picked for its room under `Brave · Jitsi`, whatever the case the room was picked in, or else the one picked for the site. The call's own task picker sets the room's choice. Rooms listed in `focusOnlyJitsiRooms` in the preferences file are not calls. They count by focus like any other window. The setting holds `["Sprint"]` by default, and room names match whatever their case.

<img src="minibreak.png" height="340">

By default, there is a 20 second Mini break every 10 minutes and a 5 minute Long break every 30 minutes (after 2 Mini breaks).

<img src="longbreak.png" height="340">

You'll be notified 10 seconds before a Mini break (and 30 seconds before a Long break) so that you can prepare to pause your work.

<img src="notification.png" height="90">

When a break starts, you can postpone it once for 2 minutes (Mini breaks) or 5 minutes (Long breaks). Then, after a specific time interval passes, you can skip the break. Both actions are available by clicking on the link at the bottom of window or by using the `Ctrl/Cmd + X` keyboard shortcut.

<img src="skip.png" height="340">

Clicking the *Stretchly* icon in your tray area will display the current status of breaks, provide menu items with extra functionality, and link to the Preferences.

<img src="tray.png" height="140">

*Stretchly* is monitoring your idle time, so when you are idle for 5 minutes, breaks will be paused until you return.

*Stretchly* is also monitoring Do Not Disturb mode, so breaks are paused when DnD mode is On.

*Stretchly* follows the theme of your system and is also available in dark mode.

<img src="dark.png" height="340">

### Interact with stretchly from command line

When a Stretchly instance is running, the `stretchly` command can be use to interact with it from the command line.

The regular Windows installer adds `stretchly` to PATH, so commands can be run from a new terminal without specifying the full executable path.

Type `stretchly help` to get a list of all commands and options available as well as some examples.

## Preferences

Most of the preferences can be customized by clicking on the "Preferences" item in the tray menu. (On Windows, to open Preferences, you can also double-click on the tray icon.)

<img src="preferences.png" height="340">

Preferences are divided into multiple categories and you are encouraged to take some time to make *Stretchly* your own by customizing them.

You can also Restore the defaults to return to the default preferences state.

## Advanced Preferences

While the most of the preferences can be edited via the app, some options and values are not available to make the app easy to understand and setup.

All preferences are saved in a JSON file, so you can set Stretchly in the way you need. Use the `Ctrl/Cmd + D` shortcut while viewing the About section of Preferences, to show debug info and display a clickable link to the preferences file.

It's recommended to Quit *Stretchly* before editing the preferences file.

To make sure that all works as expected, it's always good idea to check that format of the preferences file is correct, ie. by using [jsonformatter](https://jsonformatter.curiousconcept.com/).

After you make changes to preferences files, some of the values being shown in Preferences or elsewhere might show incorrect value, as the UI is expecting specific values and is not handling cases where user makes manual changes to preferences file.

Some of the extra preferences are available in Contributor Preferences for [Contributors](#contributor-preferences). Those are marked by [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences) badge.

Preferences marked with ![Not Reliable](https://img.shields.io/badge/Not_Reliable-β-yellow) might not work correctly and might break *Stretchly*. Use at own risk.

**Note:** Before 1.0, Mini breaks and Long breaks were called Microbreaks and Breaks, respectively. To keep the upgrade smooth they still use that name in preferences file and in code.

#### Preferences editable in the app

Here are the preferences editable via the app. If values in the app does not suite your style, you could edit them maually:

- `microbreakDuration` - duration of Mini break (ms)
- `microbreakInterval` - interval of Mini break (ms)
- `breakDuration` - duration of Long break (ms)
- `breakInterval` - interval of Long break (Mini breaks)
- `breakNotification` - show notification before Mini break
- `microbreakNotification` - show notification before Long break
- `microbreak` - enable Mini breaks
- `break` - enable Long breaks
- `microbreakStrictMode` - enable strict mode for Mini breaks
- `breakStrictMode` - enable strict mode for Long breaks
- `mainColor` - theme color code (for Long breaks),
- `miniBreakColor` - theme color code (for Mini breaks),
- `transparentMode` - show break windows as transparent
- `longBreakAudio` - sound theme name (for Long breaks)
- `miniBreakAudio` - sound theme name (for Mini breaks)
- `fullscreen` - show breaks in fullscreen mode
- `ideas` - show break ideas (Mini breaks only)
- `naturalBreaks` - monitor idle time
- `allScreens` - show breaks on all screens
- `language` - language
- `useMonochromeTrayIcon` - use monochrome icon
- `trayIconStyle` - icon style for menubar: default, time to break, or progress to break
- `silentNotifications` - enable sounds
- `monitorDnd` - monitor DND mode
- `checkNewVersion` - check for new versions

#### Editing break ideas
In the preferences file, change `useIdeasFromSettings: false,` to `useIdeasFromSettings: true,` and edit `breakIdeas` and `microbreakIdeas`. Long breaks show no ideas, so `breakIdeas` is not used.

Note that when a new *Stretchly* version with new break ideas is out, your custom ideas will not be overwritten. You can reset break ideas to the latest defaults when you "Restore defaults" from Preferences window.

##### Using HTML in break ideas
You can use simple HTML formatting in custom break ideas to enhance their appearance:

**Allowed HTML elements:**
- `<a>` - links (only `https://` and `mailto:` URLs are allowed)
- `<b>` - bold text
- `<i>` - italic text
- `<br>` - line breaks
- `<p>` - paragraphs
- `<h1>`, `<h2>`, `<h3>` - headings
- `<img>` - local images (filenames only, see below)

**Using links:**
```json
"breakIdeas": [
  {
    "data": ["<b>Stretch Time!</b>", "Try this <a href=\"https://example.com/stretch\">stretching routine</a>"],
    "enabled": true
  }
]
```

**Using local images:**

Place your images in the `images` folder inside Stretchly's user data directory (see Preferences → About → Debug info for the exact location). Then reference them by filename only:

```json
"breakIdeas": [
  {
    "data": ["<b>Desk Yoga</b>", "Try this pose: <img src=\"yoga-pose.png\" width=\"200\">"],
    "enabled": true
  }
]
```
Supported image formats: PNG, JPEG, WebP, GIF. Only images from the local `images` folder are allowed - remote URLs will be blocked for security.

Stretchly sanitizes all HTML to keep break windows secure by removing any unsupported tags or unsafe content.

#### Editing break notification interval [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, change `breakNotificationInterval: 30000,` to whatever value you want. 30000 is 30 seconds. Same goes for Mini breaks.

The Long break notification also says how long since your last real break, such as `Long break in 2 minutes. 53 minutes since your last break.` A Long break run to its full length, a natural break and a long enough Suspend/Lock count as real breaks. It counts from the last real break that ended after your working day started. With none, it counts from the start of your working day and says `since you started`: the Start typed for today in `Tasks and time`, or without one the focus log's first input today. A Start later than the current time is passed over as if none were typed, so the count never goes below zero. A restart of Stretchly does not reset the count. Only when neither Start nor a first input is known does it fall back to the last real break or Stretchly's start. A notification interval of whole minutes is said in minutes.

#### Editing postpone functionality [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, you can edit `microbreakPostpone` and `breakPostpone` to enable or disable the ability to postpone breaks, `microbreakPostponeTime` and `breakPostponeTime` to change the postpone time in milliseconds, `microbreakPostponesLimit` and `breakPostponesLimit` to change the number of allowed postpones per break, and finally, `microbreakPostponableDurationPercent` and `breakPostponableDurationPercent` to change the percentage of the break during which the user can postpone it.

#### New version notification [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, set `notifyNewVersion: false,` to disable new version notification.

#### Sounds at the start of breaks [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To configure the sound when a break starts, set for example `"miniBreakStartSound": "crystal-glass"`. Same for `longBreakStartSound`. Accepted values: `silence`, `crystal-glass`, `wind-chime`, `tic-toc`, `reverie`. Setting the value to `silence` means no sound will be played.

#### Different sound for Mini and Long breaks
To play different sound for Mini breaks, set `miniBreakAudio` to desired value (`crystal-glass`, `silence`, `tic-toc`, `wind-chime`).

#### Different color theme for Mini and Long breaks
To have different theme for Mini breaks, set `miniBreakColor` to desired value, ie `#123456`.

#### Natural breaks inactivity time [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, set `naturalBreaksInactivityResetTime` to your preferred value (in milliseconds greater than than 20000ms). This is an idle time length, after which *Stretchly* breaks will be paused until the user resumes activity.

You can also set `naturalBreaksCheckInterval` in milliseconds: how often idle time is checked. A higher number means lower CPU and energy usage, but slightly less responsive detection. Default value is `2000` which is 2 seconds.

#### Do Not Disturb check interval
In the preferences file, set `monitorDndCheckInterval` in milliseconds: how often Do Not Disturb status is checked. A higher number means lower CPU and energy usage, but slightly less responsive detection. On macOS and Linux this check can be relatively expensive, so increasing it can noticeably lower energy usage. Default value is `2000` which is 2 seconds.

#### Volume for break sounds [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, set `volume` to your preferred value. Default value is `1`, which is 100% volume. Set it, for example, to `0.61` for 61% volume. This applies to both start and end break sounds.

#### Postpone/finish break shortcut
In the preferences file, set `endBreakShortcut` to your preferred value. We do not validate this input, so please check [Electron's documentation](https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts#accelerators) for available values for key and modifier. When a given accelerator is already taken by other applications, this call will silently fail. This behavior is intended by operating systems, since they don't want applications to fight for global shortcuts.

If you'd like to disable the shortcut, set value to empty string `""`.

Default value is `CmdOrCtrl+X`.

#### Manual finish break mode
If you want breaks to wait for you to finish them manually instead of automatically when the countdown reaches zero, set:

```
"miniBreakManualFinish": true,
"longBreakManualFinish": true
```

Once enabled, the break behaves normally until it reaches 100%, then the window switches to showing elapsed time since the break started. You must press the Finish button or use the `endBreakShortcut` to close the break.

#### Pause breaks for 30 minutes shortcut

You can set a shortcut to pause breaks for 30 minutes by setting `pauseBreaksFor30MinutesShortcut` in the preferences file. Breaks cannot be paused for longer, so there is no shortcut for a longer or an indefinite pause. A pause only delays the break that was coming: when it ends, the countdown picks up where it stood, and a break that was showing shows again.

If you'd like to disable the shortcut, set value to empty string `""`. That's the default value as well.

#### Skip to the next break shortcut

In the preferences file, set `skipToNextScheduledBreakShortcut`, `skipToNextMiniBreakShortcut`, `skipToNextLongBreakShortcut` to your preferred value. We do not validate this input, so please check [Electron's documentation](https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts#accelerators) for available values for key and modifier. When a given accelerator is already taken by other applications, this call will silently fail. This behavior is intended by operating systems, since they don't want applications to fight for global shortcuts.

If you'd like to disable the shortcut, set value to empty string `""`. That's the default value as well.

#### Appearance [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
In the preferences file, change `themeSource: 'system'` to either `'light'` or `'dark'` to always use the specified theme.

In the preferences file, change `trayIconThemeSource: 'system'` to either `'light'` or `'dark'` to force the tray icon's light or dark variant instead of following the system theme. On Windows, `'system'` follows the Windows mode used by the taskbar. On macOS and Linux, it follows the same light/dark theme as the rest of Stretchly (the OS theme, or whatever `themeSource` is set to). On macOS this affects colour icons only; monochrome icons are tinted by the system.

#### Break window color
In the preferences file, change `mainColor` to whatever color you like.

#### Welcome window [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To show the Welcome window again on the next start, change `"isFirstRun"` to `true`.

#### Theme transparency [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To specify how solid the break window should be when Theme transparency is enabled, set the value of `opacity` from `0` to `1` (which is in turn 0 to 100%). If you want the break window to have a blurred background, set the value of `blurredBackground` to `true` (for macOS only).

#### Break window size [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To specify the size of the break window, set the value of `breakWindowHeight` and `breakWindowWidth` from `0` to `0.99` (which is in turn 0 to 99% of the size of the screen). Don't set 100% as that's fullscreen.

#### Make Stretchly show breaks as regular windows [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences) ![Not Reliable](https://img.shields.io/badge/Not_Reliable-β-yellow)

If you want Stretchly breaks to act as regular windows (have a titlebar, turn off always on top, be minimizable and focusable) set `showBreaksAsRegularWindows` to `true`.

#### Show break countdown only on one screen

By default, when breaks are shown on all screens (`allScreens: true`), the countdown and break idea are shown on every screen. If you'd rather keep the other screens blanked and show the countdown and idea on a single screen only, set `breakContentScreen` in the preferences file to one of:

- `"all"` - show the content on all screens (default)
- `"primary"` - show the content only on the primary screen
- `"cursor"` - show the content only on the screen where the cursor is when the break starts
- a screen index (e.g. `0`, `1`) - show the content only on that screen

This option has no effect when `allScreens` is `false` or when `showBreaksAsRegularWindows` is `true`. Invalid values fall back to `"all"`.

#### Pause/resume breaks only when specific command is running

By editing `appExclusions` in preferences file, you can automatically control when Stretchly breaks are paused.

If you want Stretchly to be paused when specific apps are running, you could have this value (breaks are paused when Skype or Atom are running):

Linux
```
"appExclusions": [
    {
        "rule": "pause",
        "active": true,
        "commands": [
            "/usr/share/skypeforlinux/skypeforlinux",
            "atom"
        ]
    }
]
```

Windows
```
"appExclusions": [
    {
        "rule": "pause",
        "active": true,
        "commands": [
            "librewolf.exe",
            "masseffectlauncher.exe"
        ]
    }
]
```

If you want Stretchly to be running when specific apps are as well, you could have this value (breaks are paused when Skype or Atom are not running):

Linux
```
"appExclusions": [
    {
        "rule": "resume",
        "active": true,
        "commands": [
            "/usr/share/skypeforlinux/skypeforlinux",
            "atom"
        ]
    }
]
```

Windows
```
"appExclusions": [
    {
        "rule": "resume",
        "active": true,
        "commands": [
            "librewolf.exe",
            "masseffectlauncher.exe"
        ]
    }
]
```

You can specify multiple values, (as `appExclusions` is array) and Stretchly will take the first one that is marked as `"active": true`. Multiple `commands` can be specified as well. Commands should be case sensitive, but seems like this is not consistent across platforms. Therefore, sometimes, going all lowercase might be needed (this was noticed on Windows). Commands can also be substrings, meaning a rule containing "exe" will trigger when there's any running processes that contains "exe" in its name or cmd properties.

For Windows, note that paths not specified. This is because on Windows, the API we're using only checks the names of processes being run, which in the vast majority of cases is "process_name.exe". If you try to specify paths, it will not work.

You can also specify `appExclusionsCheckInterval` in milliseconds: lower number means more often checks, but also higher CPU usage. Default value is `2000` which is 2 seconds.

#### Count a long Suspend/Lock as a break ![Not Reliable](https://img.shields.io/badge/Not_Reliable-β-yellow)
A screen lock or suspend lasting `naturalBreaksInactivityResetTime` or longer counts as a break: breaks start over once the screen is unlocked and the system awake. During a pause, such a lock or suspend makes breaks start over when the pause ends. A shorter one leaves breaks running. If you don't want a lock or suspend to affect breaks at all, set `pauseForSuspendOrLock` to `false`.

#### Monitor to show breaks on ![Not Reliable](https://img.shields.io/badge/Not_Reliable-β-yellow)
In case you have disabled showing of breaks on all monitors, you can specify which one should contain the break window. Set `screen` value to one of the following:
- `"primary"` - primary monitor as given by OS
- `"cursor"` - monitor where there is cursor
- `"0"` (or `0`), `"1"`, `"2"` etc, where `"0"` is the first monitor returned by OS and so forth

#### Show current time in breaks [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To show current time in breaks, set the value of `currentTimeInBreaks` from `false` to `true`.

#### Break Health Mode
Inspired by the screen-edge vignette used in video games to indicate low health, this mode adds a visual indicator around the edges of your break screen. The effect starts subtle and grows more intense each time you skip or postpone a break, and fades back down when you let breaks complete naturally. To enable it, set `breakHealthMode` to `true`.

#### Hide menubar/tray icon [![Contributor Preferences](https://img.shields.io/badge/Contributor_Preferences-✔-success)](#contributor-preferences)
To hide Stretchly icon in menubar/tray, set the value of `showTrayIcon` from `true` to `false`.

Note that this will disable graphical way of opening Stretchly Preferences. To access Preferences, you will have to use command line options (ie: `stretchly preferences` on Linux).

#### Show tray menu in Strict Mode
If you want to show tray menu even while in Strict mode, set `showTrayMenuInStrictMode` to `true`.

#### Show custom message in Preferences
If you want to show custom message in Preferences, set `customPreferencesMessage` to string of your liking.

This might be useful for corporate installations.

#### Disable app update functionality
If you want to disable functionality around app updates, set `disableAppUpdateFeatures` to `true`. This will make Stretchly not to check for new versions and hide related elements from the app. This value takes preference over `checkNewVersion` and `notifyNewVersion`.

This might be useful for corporate installations.

#### Hide location of preferences file in Debug info
If you want to hide location of preferences file in Debug info, set `hidePreferencesFileLocation` to `true`.

This might be useful for corporate installations.

#### Hide Strict Mode preferences
If you want to hide Strict Mode preferences section from the Preferences window, set `hideStrictModePreferences` to `true`.

This might be useful for corporate installations.

#### Set automatic start from congfig file
If you want autostart to work based on the value from config file, set `openAtLogin`.

This might be useful for corporate installations.

## Contributor Preferences

*Stretchly* is free but you can support it by contributing code, translations or money. You will be rewarded by getting access to **Contributor Preferences**, ability to **Sync Preferences**, chat on **Discord** and more!

You can access contributor features after authenticating with  Github or Patreon in the "Love Stretchly" section of Preferences.

<img src="contributors.png" height="340"/>

### [Sponsoring on Github](https://github.com/sponsors/hovancik) [![Become a Sponsor!](https://img.shields.io/static/v1?label=Sponsor&message=%E2%9D%A4&logo=GitHub&color=success)](https://github.com/sponsors/hovancik)

GitHub Sponsors **does not charge any fees** for sponsorships from user accounts, so 100% of these sponsorships go to the sponsored developer or organization. [Github Sponsors Matching Fund](https://docs.github.com/en/free-pro-team@latest/github/supporting-the-open-source-community-with-github-sponsors/about-github-sponsors#about-the-github-sponsors-matching-fund) will also **match every donation**.

*You will be able to access Contributor Preferences, Sync Preferences.
You won't be able to chat on Discord.*

### [Sponsoring on Patreon](https://www.patreon.com/hovancik) [![Become a Patron!](https://img.shields.io/static/v1?label=Sponsor&message=%E2%9D%A4&logo=Patreon&color=success)](https://www.patreon.com/hovancik)

Patreon [has fees](https://support.patreon.com/hc/en-us/articles/360027674431-Creator-fees-breakdown) plus it uses PayPal, which has its fees as well.

*You will be able to access Contributor Preferences, Sync Preferences and Discord chat.*

### Donating with Crypto currencies

#### Bitcoin
<img src="bitcoin.png" height="80"/> `3EyJNtJPuQjfqP5czN88kPySwxVjv7h42y`

#### Ethereum

<img src="ethereum.png" height="80"/> `0x377f05E76e96EC4C19fF225e767FeD77b1750294`

#### Zcash

<img src="zcash.png" height="80"/> `t1XyjwJtViEqATUnPKG6mdUwN4TkoCfxzcM`

Let me know if you would like to use some other currency.

*Currently, there are no rewards for donating with Crypto currencies, as we can't programmatically match them.*


### [Donating with PayPal](https://paypal.me/JanHovancik) [![Donate with PayPal](https://img.shields.io/static/v1?label=Donate&message=%E2%9D%A4&logo=Paypal&color=success)](https://paypal.me/JanHovancik)
PayPal has fees.

*Currently, there are no rewards for donating via PayPal, as we can't programmatically match them.*

### [Contributing code](#development)

*By contributing code (or translations), you will be able to access Contributor Preferences, Sync Preferences.
You won't be able to chat on Discord.*

## Development
Feel free to join in the [development](https://github.com/hovancik/stretchly/blob/master/CONTRIBUTING.md) of this app via Issues and Pull Requests.

**Before implementing a feature, please open an Issue first, so we can be sure that no one else is working on it and that the changes will be accepted. It is important do discuss changes before implementing them (Why should we add it? How should it work? How should it look? Where will it be? ...).**

### Pre-requisites
- [Node.js](https://nodejs.org/) (please use version specified in `package.json`)
  - Linux/MacOS - you might want to use [Node Version Manager](https://github.com/nvm-sh/nvm) to install specific version
  - Windows - download [installer](https://nodejs.org/en/download/) for specific version; during installation *check* “Install Additional Tools for Node.js”
- [git](https://git-scm.com/)
- [Github account](https://github.com/), if you'd like to upstream your changes

Now you can clone the repo with `git clone https://github.com/hovancik/stretchly.git`. Change to the new created directory and run `npm i` to install node packages needed. If your system is running Python 3.12 and newer, you also need to install `setuptools`, for example with `pip install setuptools`, as `distutils` have been [deprecated](https://docs.python.org/3/library/distutils.html).

Read on.

### Debugging

You can use Stretchly's built-in debug shortcut by pressing `Ctrl/Cmd + D` in the About section to show information such as:
  - Location of the Preferences and Log file (Clicking on file location will open it),
  - Debug information for break planner

You can copy debug information to the clipboard.

If you start *Stretchly* in development mode with the `npm run dev` command, it makes it possible to debug the application in your browser on `http://localhost:9222`.

### Logging

*Stretchly* uses `[log](https://github.com/megahertz/electron-log)` package for some extra logging.
Format as following:
- `System: my message` for messages regarding Operating System, ie: `System: resume or unlock`
- `Stretchly: my message` for messages regarding *Stretchly*

### Translations

You can help to translate Stretchly on [Weblate](https://hosted.weblate.org/engage/stretchly). Consider joining with your Github account to be correctly credited.
[![Translation status](https://hosted.weblate.org/widgets/stretchly/-/stretchly/horizontal-auto.svg)](https://hosted.weblate.org/engage/stretchly/)


## Known issues
- The end break shortcut is disabled on native Wayland because temporary global shortcuts cannot be reliably released. Use the break controls or start Stretchly with the X11 backend (`stretchly --ozone-platform=x11`). On KDE, remove any assignment created by an earlier Stretchly version once in System Settings > Keyboard > Shortcuts.
- Windows Store build's autostart is not working, so was disabled. To use autostart, install Stretchly with the [regular installer](https://github.com/hovancik/stretchly/releases), or create a shortcut to Stretchly from `shell:AppsFolder` (Win+R) and move it to the `shell:startup` folder (Win+R).
- The Snap build may fail to start on native Wayland. Start it with the X11 backend (`stretchly --ozone-platform=x11`) as a workaround. See [#1693](https://github.com/hovancik/stretchly/issues/1693).
- Wayland multi-display window placement issue puts all break windows on one monitor; start with X11 backend (`stretchly --ozone-platform=x11`) if needed. See [electron/electron#48749](https://github.com/electron/electron/issues/48749).

### MacOS
- users experiencing their Dock hiding after a break, requiring command + tab or a mouse click to get focus back, check System Preferences > Users & Groups > {User} > Login Items. If Hide is checked for Stretchly, uncheck it, it should solve the issue.

### Windows
- users who upgraded to Windows 10 from previous Windows versions might be in "Do Not Disturb mode" all the time so they need to check "Show breaks even in Do Not Disturb mode"
- users with Chromium-based browser (Chrome, Edge, etc...) [might need to set some flags](https://github.com/hovancik/stretchly/issues/783#issuecomment-762819646) when browser is non-responsive after break

## Contributors

- Jan Hovancik, @hovancik, [hovancik.net](https://hovancik.net)
- Martina Mocinecova, (pre-1.0 *Stretchly* logo), color schemes
- Jason Barry, @JCBarry, [jcbarry.com](http://jcbarry.com)
- Alex Alekseyenko, @alexalekseyenko
- Sean Manton, @sxmanton
- Yuriy Gromchenko, @gromchen
- Mael, @laem
- Marian Dolinský, @bramborman
- midpoint, @midpoint
- stothew, @stothew
- Zhivko Kabaivanov, @unholyHub
- sergiopjf, @sergiopjf
- William Chang, @wilicw
- Purva, @purva98
- Riddhi, @riddhi99
- Fahim Dalvi, @fdalvi, [fdalvi.github.io](https://fdalvi.github.io)
- Nic Desjardins, @nicdesjardins
- Vladislav Kuznecov, @fizvlad
- Oleg V., @neooleg
- Manuel Jesús Aguilera Castro, @manueljaguilera
- Ciprian Rusen, [www.digitalcitizen.life](https://www.digitalcitizen.life)
- Carlo Gandolfi, @cgand
- Kavya Jain, @kavya-jain
- Denys Otrishko, @lundibundi
- p-bo, @p-bo
- Alina Leuca, @alinaleuca
- Sabine van der Eijk, @Sabin_E
- JavaScript Joe, [@jsjoeio](https://github.com/jsjoeio)
- Ismail Demirbilek, [@dbtek](https://github.com/dbtek)
- Giacomo Rossetto, [@jackymancs4](https://github.com/jackymancs4)
- Hum4n01d, [@hum4n01d](https://github.com/hum4n01d)
- Ary Borenszweig, [@asterite](https://github.com/asterite)
- Jonatan Nyberg, @jony0008
- Gowee [@Gowee](https://github.com/Gowee)
- William Lin, [@FanciestW](https://github.com/FanciestW)
- Hisman Yosika, [@dnjstlr555](https://github.com/dnjstlr555)
- Mehmet Fatih Yıldız, [@mfyz](https://github.com/mfyz)
- Sunny Dhoke, [@sunn-e](https://github.com/sunn-e)
- Przemysław Rząd, [@rzadp](https://github.com/rzadp)
- Artūras Stifanovičius, [@troyanas](https://github.com/troyanas)
- pan93412, [@pan93412](https://github.com/pan93412)
- robot-5, [robot-5](https://github.com/robot-5)
- mfyz, [mfyz](https://github.com/mfyz)
- ValarMarkhulis [ValarMarkhulis](https://github.com/ValarMarkhulis)
- Lucas Costi, [@lucascosti](https://github.com/lucascosti)
- Luke Arms, [lkrms](https://github.com/lkrms)
- Chris Heyer, [@cheyer](https://github.com/cheyer)
- Sheri Richardson, [@sheriallis](https://github.com/sheriallis/)
- Florine W. Dekker, [@FWDekker](https://github.com/FWDekker)
- Balazs Nasz, [@balazsnasz](https://github.com/balazsnasz)
- Daniel Bankmann, [@dbankmann](https://github.com/dbankmann)
- Aziks, [@Aziks0](https://github.com/Aziks0)
- mwoz123, [@mwoz123](https://github.com/mwoz123)
- pramit-marattha, [@pramit-marattha](https://github.com/pramit-marattha)
- Benedikt Allendorf, [@BenediktAllendorf](https://github.com/BenediktAllendorf)
- Haechan Song, [@hcsong213](https://github.com/hcsong213)
- Will, [@qubist](https://github.com/qubist)
- Abhilash Mandaliya, [@abhilashmandaliya](https://github.com/abhilashmandaliya)
- Masi, [@The-Coding-Classroom](https://github.com/The-Coding-Classroom)
- Saksham Sharma, [@ssaksham](https://github.com/ssaksham)
- Jared Wood, [@jwood13](https://github.com/jwood13)
- Febin Jose, [@JoeNibe](https://github.com/JoeNibe)
- João Barreiros, [@unstablectrl](https://github.com/unstablectrl)
- Vova Babii, [@JARVIS-VOVA](https://github.com/JARVIS-VOVA)
- Ben Hammond, [@benhamondmusic](https://github.com/benhammondmusic)
- Jordan Williams, [@jwillikers](https://github.com/jwillikers)
- Nai You-Ran, [@skyran1278](https://github.com/skyran1278)
- Lorenzo García Rivera, @lorenzogrv, [lorenzogrv.tech](https://lorenzogrv.tech)
- Aleh, [@alehpa](https://github.com/alehpa)
- Philip Wintersteiner, [@Wikiwix](https://github.com/wikiwix)
- Steven Cai, [@stevencaiOR](https://github.com/stevencaiOR)
- Zhekai Jiang, [@zhekai-jiang](https://github.com/zhekai-jiang)
- Bence Kovács, [@githappens](https://github.com/githappens)

Also see Github's list of [contributors](https://github.com/hovancik/stretchly/graphs/contributors).

1.0 Icon and UI design by Colin Shanley ([www.colinshanley.com](http://www.colinshanley.com/)).

## Humans and Tools
 - https://github.com/HatScripts/circle-flags
 - https://www.icoconverter.com/ to generate .ico
 - http://www.img2icnsapp.com/ to create .icns
 - https://developer.microsoft.com/en-us/microsoft-edge/tools/vms/
 - http://web.stanford.edu/dept/EHS/prod/general/ergo/microbreaks.html
 - https://www.spineuniverse.com/wellness/ergonomics/workstation-ergonomics-take-break
 - http://www.lifehack.org/articles/productivity/21-counter-intuitive-break-ideas-to-boost-your-productivity-at-work.html
 - http://www.huffingtonpost.com/2012/07/24/sitting-at-work-why-its-dangerous-alternatives_n_1695618.html
 - http://www.unm.edu/~lkravitz/Article%20folder/sittingUNM.html
 - https://www.ninds.nih.gov/News-Events/News-and-Press-Releases/Press-Releases/Want-learn-new-skill-Take-some-short-breaks
 - https://www.painscience.com/articles/chair-trouble.php
 - https://www.painscience.com/articles/microbreaking.php
 - https://github.com/CognirelTech/Quillpad-Server
 - https://www.webmd.com/fitness-exercise/a-z/seven-minute-workout
 - https://www.poetryfoundation.org/poems/57243/how-to-be-perfect
 - https://justworks.com/blog/improve-mental-health-work-midday-break-ideas
 - https://www.nutritiousmovement.com/dynamic-at-home-work-and-school-spaces/
 - https://www.onhealth.com/content/1/eye_exercises_and_stretches
 - https://www.webmd.com/pain-management/exercises-carpal-tunnel-syndrome

#### Sounds credits
Sounds used in this application are listed [here](http://freesound.org/people/hovancik/bookmarks/category/58865/).
- `crystal glass` by [mlteenie](http://freesound.org/people/mlteenie/), available under the [Attribution License](http://creativecommons.org/licenses/by/3.0/).
- `wind chime` by [GnoteSoundz](http://freesound.org/people/GnoteSoundz/), available under the [Creative Commons 0 License](http://creativecommons.org/publicdomain/zero/1.0/).
- `tic toc` by [magundah14](http://freesound.org/people/magundah14/), available under the [Creative Commons 0 License](http://creativecommons.org/publicdomain/zero/1.0/).
- `silence` by [parcodeisuoni](http://freesound.org/people/parcodeisuoni/), available under the [Attribution License](http://creativecommons.org/licenses/by/3.0/).
- `reverie` by Seemant Chandra (instagram: piyush.x_x)

#### Fonts credits
This app uses [Noto Sans](https://fonts.google.com/specimen/Noto+Sans) fonts licensed under the [Apache License, Version 2.0](http://www.apache.org/licenses/LICENSE-2.0).

## License
See [LICENSE](https://github.com/hovancik/stretchly/blob/master/LICENSE) file.
