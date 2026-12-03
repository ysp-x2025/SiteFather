-- SITE FATHER — PostgreSQL Production Schema
-- Use this schema when deploying with PostgreSQL instead of SQLite.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  telegram_id TEXT NOT NULL UNIQUE,
  username TEXT,
  first_name TEXT NOT NULL DEFAULT 'User',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS websites (
  id BIGSERIAL PRIMARY KEY,
  owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  pages_id TEXT NOT NULL DEFAULT '',
  cf_project_name TEXT,
  cf_deployment_id TEXT,
  icon_url TEXT,
  hosting_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'paused', 'draft')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_websites_owner_id ON websites(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_websites_slug ON websites(slug);

CREATE TABLE IF NOT EXISTS website_files (
  id BIGSERIAL PRIMARY KEY,
  website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (website_id, file_path)
);

CREATE INDEX IF NOT EXISTS idx_website_files_website_id ON website_files(website_id);

CREATE TABLE IF NOT EXISTS website_versions (
  id BIGSERIAL PRIMARY KEY,
  website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  storage_location TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (website_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_website_versions_website_id ON website_versions(website_id);

CREATE TABLE IF NOT EXISTS website_settings (
  id BIGSERIAL PRIMARY KEY,
  website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  setting_value TEXT NOT NULL DEFAULT '',
  UNIQUE (website_id, setting_key)
);

CREATE INDEX IF NOT EXISTS idx_website_settings_website_id ON website_settings(website_id);
