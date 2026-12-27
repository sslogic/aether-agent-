# Isolated Writable Install Directory

Aether defaults to installing in `C:\Program Files\Aether\` (or any user-chosen folder) and grants the Windows `Users` group Modify permissions on that folder during elevated installation, storing its isolated runtime dependencies, configs, and user data inside the same directory.

This lets Aether run as a normal non-administrator app while guaranteeing that uninstalling system-wide software never breaks Aether and uninstalling Aether removes all of its downloaded dependencies cleanly.

## Considered Options

- **Split `Program Files` + `%LOCALAPPDATA%`**: Standard Windows convention, but leaves runtime dependencies and configs scattered across multiple directories and harder for non-technical users to locate or wipe cleanly.
- **Default to `%LOCALAPPDATA%\Aether`**: Avoids UAC during install, but diverges from where non-technical Windows users expect installed programs to live.

## Consequences

- The installer must run elevated once (standard UAC prompt) to create the folder and set ACLs.
- Aether itself runs non-elevated and prompts for UAC only when a specific user action requires administrator privileges.
