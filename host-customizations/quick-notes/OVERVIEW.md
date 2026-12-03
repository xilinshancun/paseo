# Quick Notes

Quick Notes adds a notes screen to Paseo and a sidebar row that opens it. You
write a note, press add, and it appears in the list; delete removes it.

Notes are stored by the Paseo daemon in a JSON file under the daemon home, so
every client connected to that daemon sees the same list and the notes survive
app restarts. The file is `plugin-data/paseo-quick-notes/notes.json` inside the
daemon home (`~/.paseo` by default). Deleting the plugin leaves that file in
place.

The screen uses the active Paseo theme and stacks its composer on compact
windows and phones. It requires Paseo 0.13.2 or later on the daemon and on any
client that shows the screen.
