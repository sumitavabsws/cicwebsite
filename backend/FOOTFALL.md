# Website footfall

Counting starts on 30 October 2026 (Asia/Kolkata). Each browser's anonymous
local-storage UUID counts once per IST calendar day. Total visits is the sum
of daily visits, not a count of distinct people. Clearing storage or using
another browser can count again. Automated clients can also submit visits;
this is an indicative counter, not audited analytics.

GET /api/footfall reads totals; POST /api/footfall accepts a visitor_id UUID.
The frontend counts public routes, excludes /admin, and refreshes once a
minute while visible. Browsers without storage can view totals but are not counted.

SQLite transactions deduplicate concurrent requests across server workers.
The counts live in backend/data/footfall.sqlite3, outside content/, so
uploading content/, main.py or other code never replaces them. Never upload
backend/data/ to the server; it is excluded from Git. Keep it on persistent
storage and include it in backups. All backend workers must use the same file.
Multiple hosts need shared database infrastructure instead.
Set CIC_FOOTFALL_DB (server environment or backend/.env; relative paths are
resolved against backend/) to override the path.
Old visitor tokens are removed on the next day's visit; daily totals remain.

Earlier releases stored the file at backend/content/footfall.sqlite3. On the
first start after upgrading, the backend copies it to the new path once, only
if no database exists there yet, and renames the old file to
footfall.sqlite3.migrated. An existing database is never overwritten, so a
content/footfall.sqlite3 uploaded later is ignored. When changing
CIC_FOOTFALL_DB to a new location, copy the current database there first.

Deploy both frontend and backend to begin recording real visits. No earlier
visits are backfilled and no starting count is invented.
