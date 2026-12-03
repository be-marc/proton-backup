# proton-backup

Daily one-way backup of local folders to Proton Drive on Linux, using the official
[Proton Drive CLI](https://proton.me/download/drive/cli/index.html).
It comes with a small status page on http://localhost:8765.

- A systemd user timer runs the backup once a day and catches up at the next login if the machine was off.
- Unchanged files are skipped. A changed file is uploaded as a new revision, so Drive's version history keeps the older versions.
- The status page shows each folder's upload progress, the last run, and the log. Its buttons start a backup or a Proton sign-in.

## Limits

- **One-way upload.** Deleting a file locally does not delete it in Drive, so files you delete or rename stay there until you remove them yourself.
- File names that contain `[ ] { } * ?` are skipped and reported, because the CLI treats them as glob patterns.
- The Proton Drive CLI is still before 1.0, so its behaviour can change between versions. `install.sh` pins version 0.9.0.

## Requirements

- Linux on x86-64. Proton publishes the CLI only for `linux-x64`.
- A desktop session with a Secret Service keyring, such as GNOME Keyring. The CLI keeps its session there, so this does not work on a headless server. It is tested on Ubuntu with GNOME. KDE Wallet may work but is untested.
- systemd user sessions.
- `curl`, `jq`, `python3`, `flock` (util-linux) and `numfmt` (coreutils). On Debian or Ubuntu:

  ```sh
  sudo apt install curl jq python3
  ```

## Install

```sh
git clone https://github.com/be-marc/proton-backup.git
cd proton-backup
./install.sh
```

The script installs to your home directory and does not need `sudo`:

| What | Where |
| --- | --- |
| Proton Drive CLI (SHA-512 checked) | `~/.local/bin/proton-drive` |
| Backup script and `proton-backup-status` | `~/.local/bin/` |
| Status page server and files | `~/.local/bin/backup-status-server`, `~/.local/share/backup-status/` |
| systemd user units | `~/.config/systemd/user/` |
| Folder list | `~/.config/proton-backup/folders.conf` |

Files are copied, so you can delete the clone afterwards.
Make sure `~/.local/bin` is on your `PATH`.

### 1. Sign in

```sh
proton-drive auth login
```

Open the printed link in the browser and sign in. Check that it worked:

```sh
proton-drive filesystem list /my-files
```

When the session expires, the backup fails with an authentication error. Sign in again with the same command or with the "Sign in" button on the status page.

### 2. Choose the folders

On the first run `install.sh` creates `~/.config/proton-backup/folders.conf` from [the example](folders.conf.example).
Replace the example lines with your own:

```
# <local folder> -> <remote parent folder>
/home/alice/Pictures -> /my-files/Backups/laptop
exclude /home/alice/Pictures/tmp
```

Each local folder is uploaded into the remote parent and keeps its name.
`exclude` takes an absolute path without wildcards.

### 3. Enable the daily backup

```sh
./install.sh
```

The second run sees the edited config and enables `proton-backup.timer`.
The timer stays off while the config is still the unedited example.

Start the first backup right away instead of waiting for the timer:

```sh
systemctl --user start --no-block proton-backup.service
```

The first upload can take many hours. If it gets interrupted, the next run continues where it stopped, because files that are already uploaded are skipped.

## Use

- Status page: http://localhost:8765, or "Backup Status" in the app menu.
- Progress in the terminal: `proton-backup-status`
- Log: `journalctl --user -u proton-backup`
- Next run: `systemctl --user list-timers proton-backup.timer`

Environment variables that change the defaults:

| Variable | Default | Used by |
| --- | --- | --- |
| `PROTON_BACKUP_CONFIG` | `~/.config/proton-backup/folders.conf` | all |
| `PROTON_DRIVE` | `~/.local/bin/proton-drive` | all |
| `BACKUP_STATUS_PORT` | `8765` | status page |

The status page listens on 127.0.0.1 only. It rejects requests from other web sites, so a page you visit cannot start a backup.

## Update and uninstall

To update, run `git pull` and then `./install.sh`. The script replaces only the files that changed.

To uninstall, run `./install.sh --uninstall`. This keeps your folder list and the Proton session. Run `proton-drive auth logout` first if you want to sign out.

## License

[MIT](LICENSE)
