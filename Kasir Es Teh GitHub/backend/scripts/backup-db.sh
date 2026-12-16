#!/usr/bin/env sh
# Backup harian database Kasir Es Teh (spec 8.16).
#
# Cara pakai dari root proyek (yang ada docker-compose.yml):
#   sh backend/scripts/backup-db.sh
# Variabel opsional:
#   BACKUP_DIR       folder tujuan (default: ./backups)
#   RETENTION_DAYS   simpan backup berapa hari (default: 14)
#   POSTGRES_USER / POSTGRES_DB  sesuaikan dengan .env (default kasir / kasir_esteh)
#
# PENTING: salin file .sql.gz ke luar server ini (mis. rclone ke cloud
# storage / unduh berkala) dan uji pemulihannya sekali di mesin lain:
#   gunzip -c kasir-esteh-YYYYmmdd-HHMMSS.sql.gz | \
#     docker compose exec -T postgres psql -U kasir -d kasir_esteh
set -eu

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
POSTGRES_USER="${POSTGRES_USER:-kasir}"
POSTGRES_DB="${POSTGRES_DB:-kasir_esteh}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/kasir-esteh-$STAMP.sql.gz"
TMP="$FILE.tmp"

# --clean --if-exists: hasil dump bisa dipulihkan menimpa database kosong
# maupun yang sudah berisi skema lama.
docker compose exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists \
  | gzip > "$TMP"
mv "$TMP" "$FILE"
echo "Backup selesai: $FILE ($(du -h "$FILE" | cut -f1))"

# Retensi: hapus backup lebih tua dari RETENTION_DAYS.
find "$BACKUP_DIR" -name 'kasir-esteh-*.sql.gz' -type f -mtime "+$RETENTION_DAYS" -delete
echo "Retensi $RETENTION_DAYS hari diterapkan di $BACKUP_DIR"
