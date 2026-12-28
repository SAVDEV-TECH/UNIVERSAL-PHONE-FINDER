-- Universal Phone Finder — PostgreSQL Schema (Product Plan Section 10)
-- Privacy invariant: Raw microphone audio or voiceprints are NEVER stored on the server.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. User: Account identity and lifecycle
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_or_phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Device: Registered phone or companion device
CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL CHECK (char_length(device_name) BETWEEN 1 AND 80),
  platform TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  os_version TEXT NOT NULL DEFAULT '',
  push_token_ref TEXT,
  device_secret_hash TEXT NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);

-- 3. TrustedDeviceLink: Defines which devices may send Find commands
CREATE TABLE IF NOT EXISTS trusted_device_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  linked_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT chk_distinct_devices CHECK (device_id <> linked_device_id)
);

CREATE INDEX IF NOT EXISTS idx_trusted_links_owner ON trusted_device_links(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_trusted_links_pair ON trusted_device_links(device_id, linked_device_id, status);

-- Short-lived, one-time pairing codes with brute-force attempt tracking (Section 11 & 12)
CREATE TABLE IF NOT EXISTS pairing_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pairing_codes_target ON pairing_codes(target_device_id, expires_at);

-- 4. TriggerProfile: Stores trigger configuration (local-first; no voiceprints on server)
CREATE TABLE IF NOT EXISTS trigger_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('clap', 'whistle', 'snap')),
  pattern_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  sensitivity TEXT NOT NULL DEFAULT 'medium' CHECK (sensitivity IN ('low', 'medium', 'high')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id, trigger_type)
);

-- 5. FindCommand: Tracks remote Find requests with strict server-side expiry
CREATE TABLE IF NOT EXISTS find_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  target_device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  requested_actions JSONB NOT NULL DEFAULT '["ring","vibrate"]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'acknowledged', 'expired', 'failed')),
  failure_reason TEXT,
  acknowledged_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_find_commands_sender ON find_commands(sender_device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_find_commands_target ON find_commands(target_device_id, created_at DESC);

-- 6. ConsentRecord: Records relevant consent and permission/settings state
CREATE TABLE IF NOT EXISTS consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  permission_type TEXT NOT NULL
    CHECK (permission_type IN ('microphone', 'notifications', 'battery_guidance', 'torch', 'remote_find')),
  status TEXT NOT NULL CHECK (status IN ('granted', 'denied', 'revoked', 'not_requested')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_id, permission_type)
);

-- 7. DeviceEvent: Privacy-safe diagnostics (NEVER store raw audio payloads)
CREATE TABLE IF NOT EXISTS device_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 64),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata_minimal JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_device_events_device_ts ON device_events(device_id, timestamp DESC);
