#!/usr/bin/env bash
# Apply the hand-run migrations 0027-0042 to a database that is not tracked by
# drizzle-kit (no rows in drizzle.__drizzle_migrations), skipping any that are
# already in place. Each migration runs in its own transaction, so a failure
# leaves that migration fully unapplied.
#
#   scripts/apply-migrations.sh            # dry run: show what is missing
#   scripts/apply-migrations.sh --apply    # apply the missing ones
#
# Uses DATABASE_URL from the environment, else from .env in the project root.
#
# Use this rather than `drizzle-kit push` (yarn db:push): push adds new tables
# and columns but does not update a CHECK rule whose definition changed under
# the same name (e.g. 0038's campaigns_status_values), so it can leave the
# database half-updated. Running this afterwards repairs that.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' .env | tail -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/')"
fi
: "${DATABASE_URL:?DATABASE_URL is not set}"

apply=false
[ "${1:-}" = "--apply" ] && apply=true

q() { psql "$DATABASE_URL" -Atqc "$1"; }
has_table() { [ "$(q "select to_regclass('public.$1') is not null")" = "t" ]; }
has_column() { [ "$(q "select count(*) from information_schema.columns where table_schema='public' and table_name='$1' and column_name='$2'")" = "1" ]; }
# check constraint $1 mentions the text $2
check_has() { [ "$(q "select count(*) from pg_constraint where conname='$1' and pg_get_constraintdef(oid) like '%$2%'")" = "1" ]; }
# no timestamp column without a time zone is left
all_utc() { [ "$(q "select count(*) from information_schema.columns where table_schema='public' and data_type='timestamp without time zone'")" = "0" ]; }

# migration file | check that it is already applied
checks=(
  "0027_blog_posts.sql|has_table blog_posts"
  "0028_event_types.sql|has_column events event_type"
  "0029_activity_logs.sql|has_table activity_logs"
  "0030_ai_flyers.sql|has_table event_flyers"
  "0031_flyer_templates.sql|has_column event_flyers template_id"
  "0032_bulk_sms.sql|has_table sms_accounts"
  "0033_event_visibility.sql|has_column events is_public"
  "0034_campaigns.sql|has_table campaigns"
  "0035_campaign_targets.sql|has_column campaigns event_ids"
  "0036_transaction_and_election_states.sql|has_column event_transactions held_reason"
  "0037_campaign_contact_groups.sql|has_column campaigns contact_group_ids"
  "0038_campaign_drafts.sql|check_has campaigns_status_values draft"
  "0039_campaign_portions.sql|has_column campaigns portions"
  "0040_utc_timestamps.sql|all_utc"
  "0041_sms_portions.sql|has_column sms_broadcasts portions"
  "0042_category_switch.sql|has_column categories is_enabled"
)

echo "database: $(q "select current_database() || ' on ' || coalesce(inet_server_addr()::text, 'local socket')")"
missing=0
for entry in "${checks[@]}"; do
  file="${entry%%|*}"; check="${entry#*|}"
  if $check; then
    echo "  ok       $file (already applied)"
    continue
  fi
  missing=$((missing + 1))
  if $apply; then
    echo "  applying $file"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -q -f "drizzle/$file"
    $check || { echo "  $file ran but its check still fails; stopping" >&2; exit 1; }
    echo "  done     $file"
  else
    echo "  MISSING  $file"
  fi
done

if [ "$missing" = 0 ]; then echo "nothing to do"
elif ! $apply; then echo "$missing missing; run again with --apply to apply them"
fi
