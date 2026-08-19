#!/usr/bin/env bash
set -euo pipefail

umask 077
backup_dir=/var/backups/narxploit
stamp=$(date -u +%Y%m%dT%H%M%SZ)
db_tmp="$backup_dir/.postgres-$stamp.dump"
db_final="$backup_dir/postgres-$stamp.dump"
files_tmp="$backup_dir/.files-$stamp.tar.gz"
files_final="$backup_dir/files-$stamp.tar.gz"

install -d -m 0700 "$backup_dir"

runuser -u postgres -- pg_dump --format=custom --no-owner --no-privileges narxploit > "$db_tmp"
mv "$db_tmp" "$db_final"

tar -C / -czf "$files_tmp" \
    srv/narxploit/app/data/content.json \
    srv/narxploit/app/data/content.js \
    srv/narxploit/app/admin-config.json
mv "$files_tmp" "$files_final"

sha256sum "$db_final" "$files_final" > "$backup_dir/checksums-$stamp.sha256"

find "$backup_dir" -type f -mtime +14 -delete
