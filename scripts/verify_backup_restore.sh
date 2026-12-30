#!/usr/bin/env bash
set -euo pipefail

# Non-destructive restore verification drill into a disposable PostgreSQL 17 database.
# Safety: refuses to target uvpilot_db or uvpilot_test_db.
# Requires:
#   BACKUP_ENC_FILE (local encrypted .dump.age archive) OR BACKUP_REMOTE_OBJECT
#   BACKUP_AGE_IDENTITY_FILE (private age key mounted temporarily offline/CI; chmod 600)
#   RESTORE_PGHOST, RESTORE_PGPORT, RESTORE_PGUSER, RESTORE_PGPASSWORD, RESTORE_PGDATABASE

umask 077

for required_var in BACKUP_AGE_IDENTITY_FILE RESTORE_PGHOST RESTORE_PGUSER RESTORE_PGDATABASE; do
  if [[ -z "${!required_var:-}" ]]; then
    echo "ERROR: Required environment variable ${required_var} is not set." >&2
    exit 1
  fi
done

case "${RESTORE_PGDATABASE}" in
  uvpilot_db|uvpilot_test_db|postgres|template0|template1)
    echo "ERROR: Refusing to restore over protected database '${RESTORE_PGDATABASE}'." >&2
    exit 1
    ;;
esac

if [[ ! -f "${BACKUP_AGE_IDENTITY_FILE}" ]]; then
  echo "ERROR: BACKUP_AGE_IDENTITY_FILE does not exist." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
cleanup() {
  if [[ -d "${WORK_DIR}" ]]; then
    find "${WORK_DIR}" -type f -exec sh -c 'command -v shred >/dev/null 2>&1 && shred -u "$1" || rm -f "$1"' _ {} \;
    rm -rf "${WORK_DIR}"
  fi
}
trap cleanup EXIT

ENC_LOCAL="${BACKUP_ENC_FILE:-}"
if [[ -z "${ENC_LOCAL}" ]]; then
  if [[ -z "${BACKUP_REMOTE_OBJECT:-}" ]]; then
    echo "ERROR: Set BACKUP_ENC_FILE or BACKUP_REMOTE_OBJECT." >&2
    exit 1
  fi
  ENC_LOCAL="${WORK_DIR}/restore_target.dump.age"
  rclone copyto "${BACKUP_REMOTE_OBJECT}" "${ENC_LOCAL}"
fi

if [[ ! -s "${ENC_LOCAL}" ]]; then
  echo "ERROR: Encrypted archive is missing or empty." >&2
  exit 1
fi

RAW_DUMP="${WORK_DIR}/restore_target.dump"
echo "Decrypting archive with age identity file."
age --decrypt --identity "${BACKUP_AGE_IDENTITY_FILE}" --output "${RAW_DUMP}" "${ENC_LOCAL}"

echo "Validating archive table of contents."
pg_restore --list "${RAW_DUMP}" >/dev/null

export PGPASSWORD="${RESTORE_PGPASSWORD:-}"
echo "Restoring into disposable database '${RESTORE_PGDATABASE}'."
pg_restore \
  --host="${RESTORE_PGHOST}" \
  --port="${RESTORE_PGPORT:-5432}" \
  --username="${RESTORE_PGUSER}" \
  --dbname="${RESTORE_PGDATABASE}" \
  --clean --if-exists --no-owner --no-privileges \
  "${RAW_DUMP}"

echo "Verifying Alembic migration state and tables."
ACTUAL_DB="$(psql -h "${RESTORE_PGHOST}" -p "${RESTORE_PGPORT:-5432}" -U "${RESTORE_PGUSER}" -d "${RESTORE_PGDATABASE}" -t -A -c "SELECT current_database();")"
if [[ "${ACTUAL_DB}" != "${RESTORE_PGDATABASE}" ]]; then
  echo "ERROR: Connected database mismatch (${ACTUAL_DB})." >&2
  exit 1
fi

VERSION_NUM="$(psql -h "${RESTORE_PGHOST}" -p "${RESTORE_PGPORT:-5432}" -U "${RESTORE_PGUSER}" -d "${RESTORE_PGDATABASE}" -t -A -c "SELECT version_num FROM alembic_version LIMIT 1;")"
TABLE_COUNT="$(psql -h "${RESTORE_PGHOST}" -p "${RESTORE_PGPORT:-5432}" -U "${RESTORE_PGUSER}" -d "${RESTORE_PGDATABASE}" -t -A -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';")"

if [[ -z "${VERSION_NUM}" || "${TABLE_COUNT}" -lt 1 ]]; then
  echo "ERROR: Restored schema verification failed." >&2
  exit 1
fi

echo "Restore verification passed (alembic_version=${VERSION_NUM}, public_tables=${TABLE_COUNT})."
