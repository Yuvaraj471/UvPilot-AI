#!/usr/bin/env bash
set -euo pipefail

# Automated encrypted off-host PostgreSQL backup workflow (provider-neutral S3-compatible).
# Requires:
#   PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD (or PGPASSFILE)
#   BACKUP_AGE_RECIPIENT or BACKUP_AGE_RECIPIENT_FILE (public key ONLY; never private key)
#   BACKUP_REMOTE_URI (e.g. s3remote:bucket-name/uvpilot-backups)
# Optional:
#   BACKUP_RETENTION_DAILY (default 7)
#   BACKUP_RETENTION_WEEKLY (default 4)
#   BACKUP_RETENTION_MONTHLY (default 6)
#   RCLONE_CONFIG (path to secret rclone config file; chmod 600)

umask 077

for required_var in PGHOST PGDATABASE PGUSER BACKUP_REMOTE_URI; do
  if [[ -z "${!required_var:-}" ]]; then
    echo "ERROR: Required environment variable ${required_var} is not set." >&2
    exit 1
  fi
done

if [[ -n "${BACKUP_AGE_RECIPIENT_FILE:-}" ]]; then
  if [[ ! -f "${BACKUP_AGE_RECIPIENT_FILE}" ]]; then
    echo "ERROR: BACKUP_AGE_RECIPIENT_FILE does not exist." >&2
    exit 1
  fi
  AGE_RECIPIENT="$(tr -d '[:space:]' < "${BACKUP_AGE_RECIPIENT_FILE}")"
else
  AGE_RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
fi

if [[ -z "${AGE_RECIPIENT}" || ! "${AGE_RECIPIENT}" =~ ^age1[0-9a-z]+$ ]]; then
  echo "ERROR: A valid age public recipient key (age1...) is required." >&2
  exit 1
fi

RETENTION_DAILY="${BACKUP_RETENTION_DAILY:-7}"
RETENTION_WEEKLY="${BACKUP_RETENTION_WEEKLY:-4}"
RETENTION_MONTHLY="${BACKUP_RETENTION_MONTHLY:-6}"

WORK_DIR="$(mktemp -d)"
cleanup() {
  if [[ -d "${WORK_DIR}" ]]; then
    find "${WORK_DIR}" -type f -exec sh -c 'command -v shred >/dev/null 2>&1 && shred -u "$1" || rm -f "$1"' _ {} \;
    rm -rf "${WORK_DIR}"
  fi
}
trap cleanup EXIT

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DAY_OF_WEEK="$(date -u +%u)"
DAY_OF_MONTH="$(date -u +%d)"

RAW_DUMP="${WORK_DIR}/uvpilot_${TIMESTAMP}.dump"
ENC_NAME="uvpilot_${TIMESTAMP}.dump.age"
ENC_FILE="${WORK_DIR}/${ENC_NAME}"

echo "Starting PostgreSQL backup (timestamp=${TIMESTAMP}, database=${PGDATABASE})."
pg_dump \
  --host="${PGHOST}" \
  --port="${PGPORT:-5432}" \
  --username="${PGUSER}" \
  --dbname="${PGDATABASE}" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="${RAW_DUMP}"

if [[ ! -s "${RAW_DUMP}" ]]; then
  echo "ERROR: pg_dump produced an empty archive." >&2
  exit 1
fi

echo "Encrypting archive with age asymmetric public key."
age --recipient "${AGE_RECIPIENT}" --output "${ENC_FILE}" "${RAW_DUMP}"

if [[ ! -s "${ENC_FILE}" ]]; then
  echo "ERROR: Encrypted backup archive is missing or empty." >&2
  exit 1
fi

# Remove plaintext immediately once encrypted output is verified non-empty.
if command -v shred >/dev/null 2>&1; then
  shred -u "${RAW_DUMP}"
else
  rm -f "${RAW_DUMP}"
fi

REMOTE_BASE="${BACKUP_REMOTE_URI%/}"
DAILY_DEST="${REMOTE_BASE}/daily/${ENC_NAME}"

echo "Uploading encrypted backup to off-host destination."
rclone copyto --checksum "${ENC_FILE}" "${DAILY_DEST}"

# Verify remote object exists and matches local byte size before pruning anything.
LOCAL_SIZE="$(stat -c %s "${ENC_FILE}")"
REMOTE_SIZE="$(rclone size --json "${DAILY_DEST}" | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')"
if [[ -z "${REMOTE_SIZE}" || "${REMOTE_SIZE}" != "${LOCAL_SIZE}" ]]; then
  echo "ERROR: Off-host upload verification failed (size mismatch)." >&2
  exit 1
fi

# Promote copies for weekly (Sunday) and monthly (1st of month) retention tiers.
if [[ "${DAY_OF_WEEK}" == "7" ]]; then
  rclone copyto --checksum "${DAILY_DEST}" "${REMOTE_BASE}/weekly/${ENC_NAME}"
fi
if [[ "${DAY_OF_MONTH}" == "01" ]]; then
  rclone copyto --checksum "${DAILY_DEST}" "${REMOTE_BASE}/monthly/${ENC_NAME}"
fi

# Retention pruning runs ONLY after new upload verification succeeded,
# and always excludes the newly verified archive from deletion.
prune_tier() {
  local tier="$1"
  local min_age="$2"
  local tier_path="${REMOTE_BASE}/${tier}"
  if rclone lsf --max-depth 1 "${tier_path}" >/dev/null 2>&1; then
    rclone delete --min-age "${min_age}" --exclude "${ENC_NAME}" "${tier_path}"
  fi
}

if [[ "${RETENTION_DAILY}" =~ ^[0-9]+$ && "${RETENTION_DAILY}" -gt 0 ]]; then
  prune_tier "daily" "${RETENTION_DAILY}d"
fi
if [[ "${RETENTION_WEEKLY}" =~ ^[0-9]+$ && "${RETENTION_WEEKLY}" -gt 0 ]]; then
  prune_tier "weekly" "$((RETENTION_WEEKLY * 7))d"
fi
if [[ "${RETENTION_MONTHLY}" =~ ^[0-9]+$ && "${RETENTION_MONTHLY}" -gt 0 ]]; then
  prune_tier "monthly" "$((RETENTION_MONTHLY * 31))d"
fi

echo "Encrypted backup completed and verified (archive=${ENC_NAME}, bytes=${LOCAL_SIZE})."
