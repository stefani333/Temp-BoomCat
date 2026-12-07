#!/usr/bin/env bash
# 每日全量备份：pg_dump 自定义格式，保留 14 天，记录校验和。
set -euo pipefail

DIR=/var/backups/bombcat
DB=${BOMBCAT_BACKUP_DB:-bombcat_prod}
STAMP=$(date +%Y%m%d_%H%M)
OUT="$DIR/${DB}_${STAMP}.dump"

install -d -m 700 "$DIR"
sudo -u postgres pg_dump -Fc "$DB" > "$OUT"
chmod 600 "$OUT"
sha256sum "$OUT" >> "$DIR/checksums.txt"
find "$DIR" -name "${DB}_*.dump" -mtime +14 -delete
echo "$(date -Is) backup ok $OUT $(du -h "$OUT" | cut -f1)"
