# Packet Runner easter egg

A hidden runner game. Visitors open it by typing `ping` anywhere outside a form
field, by adding `#ping` to any address (useful on phones), or by calling `ping()` in
the browser console. The footer's faint binary line, 01110000 01101001 01101110
01100111, decodes to "ping". The trigger is turned off on /admin pages.

## Leaderboard

GET /api/packet-runner returns the top five connections. A connection is one IPv4
address, or one IPv6 /64 network. POST /api/packet-runner/runs opens a game, and
POST /api/packet-runner/runs/{id}/score submits its score once.

To limit cheating, a score is refused if it is higher than the game's top speed could
reach in the time since its run was opened. Each run scores once, and only from the
address that opened it. Each connection can open 30 runs per 10 minutes. A patient
cheater can still submit a fake score within those limits, so treat the board as a
bit of fun, not a record.

Addresses are shown with the third octet masked, for example 10.3.*.57. To show
full addresses, set `CIC_PACKET_RUNNER_FULL_IP=1`.

## Storage

Scores live in backend/data/packet_runner.sqlite3, which is excluded from Git like
the footfall database. To use another file, set `CIC_PACKET_RUNNER_DB`. Only the
five board entries and runs opened in the last two hours are stored. Deleting the
file clears the board.
