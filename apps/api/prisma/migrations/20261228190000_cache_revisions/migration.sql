-- Cache revisions change in the same transaction as the data they describe.
-- This covers API writes, seeds, scripts, migrations and direct SQL.
CREATE TABLE "cache_revisions" (
    "domain" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    CONSTRAINT "cache_revisions_pkey" PRIMARY KEY ("domain")
);

INSERT INTO "cache_revisions" ("domain", "revision")
SELECT d, gen_random_uuid()::text
FROM unnest(ARRAY['org', 'settings', 'billing', 'medicines', 'presets', 'layouts', 'doctor-layouts']) AS d;

CREATE OR REPLACE FUNCTION "cos_cache_bump"(d TEXT) RETURNS void AS $$
BEGIN
  INSERT INTO "cache_revisions" ("domain", "revision")
  VALUES (d, gen_random_uuid()::text)
  ON CONFLICT ("domain") DO UPDATE SET "revision" = EXCLUDED."revision";
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "cos_cache_statement"() RETURNS trigger AS $$
BEGIN
  PERFORM "cos_cache_bump"(TG_ARGV[0]);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Shared catalogue and billing tables: once per statement, also for bulk imports.
DO $$
DECLARE
  item RECORD;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('subscriptions', 'billing'),
      ('subscription_plans', 'billing'),
      ('medicines', 'medicines'),
      ('clinical_terms', 'presets'),
      ('preset_groups', 'presets'),
      ('print_profiles', 'layouts')
    ) AS t(table_name, domain)
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION cos_cache_statement(%L)',
      item.table_name || '_cache_revision', item.table_name, item.domain
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION "cos_cache_org_settings"() RETURNS trigger AS $$
DECLARE
  k TEXT;
  keys TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    PERFORM "cos_cache_bump"('org');
    PERFORM "cos_cache_bump"('settings');
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN keys := array_append(keys, OLD."key"); END IF;
  IF TG_OP <> 'DELETE' THEN keys := array_append(keys, NEW."key"); END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."key" IS NOT DISTINCT FROM NEW."key" AND OLD."value"::text IS NOT DISTINCT FROM NEW."value"::text THEN
      RETURN NULL;
    END IF;
  END IF;
  FOREACH k IN ARRAY ARRAY(SELECT DISTINCT unnest(keys) ORDER BY 1) LOOP
    IF k = 'org.controls.v1' THEN
      PERFORM "cos_cache_bump"('org');
    ELSIF k IN ('clinical.dose_rules.v1', 'clinical.settings.v1') THEN
      PERFORM "cos_cache_bump"('settings');
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "org_settings_cache_revision"
AFTER INSERT OR UPDATE OR DELETE ON "org_settings"
FOR EACH ROW EXECUTE FUNCTION "cos_cache_org_settings"();

CREATE TRIGGER "org_settings_cache_truncate"
AFTER TRUNCATE ON "org_settings"
FOR EACH STATEMENT EXECUTE FUNCTION "cos_cache_org_settings"();

-- Per-doctor editor and pad layouts. Only notifications; layouts are not stored in Redis.
CREATE OR REPLACE FUNCTION "cos_cache_doctor_layout"() RETURNS trigger AS $$
DECLARE
  before_id TEXT;
  after_id TEXT;
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    IF OLD."pad_layout"::text IS DISTINCT FROM NEW."pad_layout"::text THEN
      PERFORM "cos_cache_bump"('doctor-layouts');
      PERFORM "cos_cache_bump"('layout:' || NEW."id");
    END IF;
    RETURN NULL;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    IF OLD."kind" = 'prefs' AND OLD."key" = 'editor' THEN before_id := OLD."doctor_id"; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW."kind" = 'prefs' AND NEW."key" = 'editor' THEN after_id := NEW."doctor_id"; END IF;
  END IF;
  IF before_id IS NOT NULL OR after_id IS NOT NULL THEN
    PERFORM "cos_cache_bump"('doctor-layouts');
  END IF;
  IF before_id IS NOT NULL THEN PERFORM "cos_cache_bump"('layout:' || before_id); END IF;
  IF after_id IS NOT NULL AND after_id IS DISTINCT FROM before_id THEN
    PERFORM "cos_cache_bump"('layout:' || after_id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_layout_cache_revision"
AFTER UPDATE OF "pad_layout" ON "users"
FOR EACH ROW EXECUTE FUNCTION "cos_cache_doctor_layout"();

CREATE TRIGGER "doctor_items_layout_cache_revision"
AFTER INSERT OR UPDATE OR DELETE ON "doctor_items"
FOR EACH ROW EXECUTE FUNCTION "cos_cache_doctor_layout"();
