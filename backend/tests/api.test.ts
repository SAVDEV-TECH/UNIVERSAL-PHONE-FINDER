import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { StubPushProvider } from '../src/push/pushProvider.js';

function createTestHarness(initialNowMs = Date.parse('2026-12-28T10:00:00.000Z')) {
  let currentNow = initialNowMs;
  const config = loadConfig({
    nodeEnv: 'test',
    jwtSecret: 'test-jwt-secret-with-at-least-thirty-two-bytes-0001',
    deviceHmacSecret: 'test-hmac-secret-with-at-least-thirty-two-bytes-0001',
    maxCommandExpirySeconds: 90,
    defaultCommandExpirySeconds: 45,
    pairingCodeTtlSeconds: 120,
    pairingMaxAttempts: 3,
    pairingLockoutSeconds: 300,
    findCommandCooldownSeconds: 15,
    findCommandRateLimitPerHour: 3,
  });
  const pushProvider = new StubPushProvider();
  const { app } = createApp({
    config,
    pushProvider,
    now: () => currentNow,
  });

  return {
    app,
    pushProvider,
    advanceSeconds(sec: number) {
      currentNow += sec * 1000;
    },
  };
}

async function registerUser(app: Express, email: string, password = 'StrongPassword123!') {
  const res = await request(app).post('/v1/auth/register').send({ email_or_phone: email, password });
  assert.equal(res.status, 201);
  return res.body as { access_token: string; refresh_token: string; user: { id: string } };
}

async function registerDevice(
  app: Express,
  token: string,
  name: string,
  pushTokenRef: string | null = 'fcm-token-valid',
) {
  const res = await request(app)
    .post('/v1/devices/register')
    .set('Authorization', `Bearer ${token}`)
    .send({
      device_name: name,
      platform: 'android',
      os_version: '15',
      push_token_ref: pushTokenRef,
    });
  assert.equal(res.status, 201);
  return res.body as { device: { id: string; device_name: string }; device_secret: string };
}

describe('Universal Phone Tracker Companion API', () => {
  it('enforces auth, device ownership isolation, and device updates (FR-07)', async () => {
    const { app } = createTestHarness();

    const health = await request(app).get('/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.privacy_mode, 'no-ambient-audio-storage');

    const alice = await registerUser(app, 'alice@example.com');
    const bob = await registerUser(app, 'bob@example.com');

    const alicePhone = await registerDevice(app, alice.access_token, 'Alice Pixel 8');
    await registerDevice(app, bob.access_token, 'Bob Tecno Camon');

    const aliceList = await request(app).get('/v1/devices').set('Authorization', `Bearer ${alice.access_token}`);
    assert.equal(aliceList.status, 200);
    assert.equal(aliceList.body.devices.length, 1);
    assert.equal(aliceList.body.devices[0].device_name, 'Alice Pixel 8');

    // Bob cannot patch Alice's device
    const hijackPatch = await request(app)
      .patch(`/v1/devices/${alicePhone.device.id}`)
      .set('Authorization', `Bearer ${bob.access_token}`)
      .send({ device_name: 'Hacked Name' });
    assert.equal(hijackPatch.status, 404);

    // Alice can rename her own device
    const rename = await request(app)
      .patch(`/v1/devices/${alicePhone.device.id}`)
      .set('Authorization', `Bearer ${alice.access_token}`)
      .send({ device_name: 'Alice Primary Phone', heartbeat: true });
    assert.equal(rename.status, 200);
    assert.equal(rename.body.device.device_name, 'Alice Primary Phone');
  });

  it('enforces explicit approval, one-time expiry, and brute-force lockout on pairing codes (FR-08 & Section 12)', async () => {
    const harness = createTestHarness();
    const { app } = harness;

    const user = await registerUser(app, 'pair@example.com');
    const phone = await registerDevice(app, user.access_token, 'Target Phone');
    const tablet = await registerDevice(app, user.access_token, 'Companion Tablet');

    const codeRes = await request(app)
      .post(`/v1/devices/${phone.device.id}/pairing-codes`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send();
    assert.equal(codeRes.status, 201);
    const pairingCode: string = codeRes.body.pairing_code;

    // Rejects silent enrolment (explicit_approval must be true)
    const noApproval = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: tablet.device.id,
        pairing_code: pairingCode,
        explicit_approval: false,
      });
    assert.equal(noApproval.status, 400);

    // 3 wrong guesses trigger brute-force lockout
    for (let i = 0; i < 3; i++) {
      const bad = await request(app)
        .post('/v1/device-links/accept')
        .set('Authorization', `Bearer ${user.access_token}`)
        .send({
          target_device_id: phone.device.id,
          companion_device_id: tablet.device.id,
          pairing_code: 'WRONG-CODE',
          explicit_approval: true,
        });
      assert.equal(bad.status, 401);
    }

    // Even the real code is blocked while locked out
    const locked = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: tablet.device.id,
        pairing_code: pairingCode,
        explicit_approval: true,
      });
    assert.equal(locked.status, 429);

    // Issue fresh code, let it expire, verify 410 Gone
    const codeRes2 = await request(app)
      .post(`/v1/devices/${phone.device.id}/pairing-codes`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send();
    harness.advanceSeconds(121);
    const expired = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: tablet.device.id,
        pairing_code: codeRes2.body.pairing_code,
        explicit_approval: true,
      });
    assert.equal(expired.status, 410);

    // Issue fresh code, accept once, then verify replay fails
    const codeRes3 = await request(app)
      .post(`/v1/devices/${phone.device.id}/pairing-codes`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send();
    const ok = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: tablet.device.id,
        pairing_code: codeRes3.body.pairing_code,
        explicit_approval: true,
      });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.link.status, 'active');

    const replay = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: tablet.device.id,
        pairing_code: codeRes3.body.pairing_code,
        explicit_approval: true,
      });
    assert.equal(replay.status, 400);
  });

  it('handles remote Find lifecycle: trust check, server expiry cap, honest offline failure, rate limits, ack, and immediate revocation (FR-09)', async () => {
    const harness = createTestHarness();
    const { app, pushProvider } = harness;

    const user = await registerUser(app, 'finder@example.com');
    const phone = await registerDevice(app, user.access_token, 'Lost Phone', 'fcm-live-token');
    const offlinePhone = await registerDevice(app, user.access_token, 'Offline Phone', null);
    const companion = await registerDevice(app, user.access_token, 'Companion Phone', 'fcm-comp');

    // Unpaired device cannot send Find command
    const denied = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring', 'vibrate', 'torch'],
      });
    assert.equal(denied.status, 403);

    // Pair companion -> phone and companion -> offlinePhone
    for (const target of [phone, offlinePhone]) {
      const pc = await request(app)
        .post(`/v1/devices/${target.device.id}/pairing-codes`)
        .set('Authorization', `Bearer ${user.access_token}`)
        .send();
      const accept = await request(app)
        .post('/v1/device-links/accept')
        .set('Authorization', `Bearer ${user.access_token}`)
        .send({
          target_device_id: target.device.id,
          companion_device_id: companion.device.id,
          pairing_code: pc.body.pairing_code,
          explicit_approval: true,
        });
      assert.equal(accept.status, 201);
    }

    // Honest offline handling: missing push token returns status=failed with last_seen_at
    const offlineCmd = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: offlinePhone.device.id,
        requested_actions: ['ring'],
      });
    assert.equal(offlineCmd.status, 201);
    assert.equal(offlineCmd.body.command.status, 'failed');
    assert.ok(offlineCmd.body.target_last_seen_at);

    // Send Find command with oversized expiry -> server clamps to maxCommandExpirySeconds (90s)
    const cmdRes = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring', 'vibrate', 'torch'],
        expires_in_seconds: 500,
      });
    assert.equal(cmdRes.status, 201);
    assert.equal(cmdRes.body.command.status, 'delivered');
    assert.equal(pushProvider.dispatched.length, 1);
    const createdMs = Date.parse(cmdRes.body.command.created_at);
    const expiresMs = Date.parse(cmdRes.body.command.expires_at);
    assert.equal((expiresMs - createdMs) / 1000, 90);

    // Immediate second command blocked by cooldown (429)
    const cooldownRes = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring'],
      });
    assert.equal(cooldownRes.status, 429);
    assert.equal(cooldownRes.body.reason, 'cooldown');

    // Wrong device secret cannot acknowledge
    const badAck = await request(app)
      .post(`/v1/find-commands/${cmdRes.body.command.id}/ack`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        device_secret: 'wrong-secret-value-123456',
      });
    assert.equal(badAck.status, 401);

    // Valid target device acknowledges
    const goodAck = await request(app)
      .post(`/v1/find-commands/${cmdRes.body.command.id}/ack`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        device_secret: phone.device_secret,
        alert_started: true,
      });
    assert.equal(goodAck.status, 200);
    assert.equal(goodAck.body.command.status, 'acknowledged');
    assert.ok(goodAck.body.command.acknowledged_at);

    // Advance past cooldown, send a command that expires without ack
    harness.advanceSeconds(20);
    const expCmd = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring'],
        expires_in_seconds: 30,
      });
    assert.equal(expCmd.status, 201);

    harness.advanceSeconds(35);
    const statusAfterExpiry = await request(app)
      .get(`/v1/find-commands/${expCmd.body.command.id}`)
      .set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(statusAfterExpiry.status, 200);
    assert.equal(statusAfterExpiry.body.command.status, 'expired');

    // Revoke link immediately and verify subsequent Find command is rejected
    const linksRes = await request(app).get('/v1/device-links').set('Authorization', `Bearer ${user.access_token}`);
    const phoneLink = linksRes.body.links.find(
      (l: { device_id: string }) => l.device_id === phone.device.id,
    );
    const revokeRes = await request(app)
      .delete(`/v1/device-links/${phoneLink.id}`)
      .set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.link.status, 'revoked');

    harness.advanceSeconds(20);
    const blockedAfterRevoke = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring'],
      });
    assert.equal(blockedAfterRevoke.status, 403);
  });

  it('enforces zero-audio privacy rules, consents, data export, and permanent account deletion (FR-10)', async () => {
    const { app } = createTestHarness();
    const user = await registerUser(app, 'privacy@example.com');
    const phone = await registerDevice(app, user.access_token, 'Privacy Phone');

    // Rejects raw audio in DeviceEvent diagnostics
    const badEvent = await request(app)
      .post('/v1/events')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        device_id: phone.device.id,
        event_type: 'clap_detected',
        metadata_minimal: { raw_audio: 'base64-not-allowed' },
      });
    assert.equal(badEvent.status, 400);

    // Records consent and minimal non-audio event
    const consent = await request(app)
      .post('/v1/consents')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        device_id: phone.device.id,
        permission_type: 'microphone',
        status: 'granted',
      });
    assert.equal(consent.status, 200);

    const exportRes = await request(app)
      .get('/v1/privacy/export')
      .set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.body.devices.length, 1);
    assert.equal(exportRes.body.consent_records.length, 1);

    // Delete account and verify token is immediately rejected
    const delRes = await request(app)
      .delete('/v1/account')
      .set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.deleted, true);

    const afterDelete = await request(app)
      .get('/v1/devices')
      .set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(afterDelete.status, 401);
  });

  it('supports 6-digit pairing codes, telemetry, opt-in last-known info, Lost Phone Mode, Remote Ring alarm options & stop, and security audit history', async () => {
    const { app } = createTestHarness();
    const user = await registerUser(app, 'lematinho@example.com');
    const phone = await registerDevice(app, user.access_token, 'Tecno Spark 20', 'fcm-spark-20');
    const companion = await registerDevice(app, user.access_token, 'Infinix Hot 40', 'fcm-hot-40');

    // 1. Six-digit numeric pairing code
    const pc = await request(app)
      .post(`/v1/devices/${phone.device.id}/pairing-codes`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send();
    assert.equal(pc.status, 201);
    assert.match(pc.body.pairing_code, /^\d{6}$/);

    const accept = await request(app)
      .post('/v1/device-links/accept')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        target_device_id: phone.device.id,
        companion_device_id: companion.device.id,
        pairing_code: pc.body.pairing_code,
        explicit_approval: true,
      });
    assert.equal(accept.status, 201);

    // 2. Real-time telemetry + opt-in last-known location + Lost Phone Mode
    const patch = await request(app)
      .patch(`/v1/devices/${phone.device.id}`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        device_model: 'Tecno Spark 20 (KJ5)',
        battery_percent: 42,
        network_status: 'Wi-Fi',
        app_install_status: 'Installed v1.2',
        permissions_ready: true,
        location_sharing_enabled: true,
        last_known_location: 'Ikeja, Lagos',
        lost_mode_enabled: true,
        recovery_message: 'This phone is lost. Please help give it back.',
        owner_contact_phone: '+234 800 000 0000',
        notify_on_reconnect: true,
        heartbeat: true,
      });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.device.device_model, 'Tecno Spark 20 (KJ5)');
    assert.equal(patch.body.device.battery_percent, 42);
    assert.equal(patch.body.device.last_known_location, 'Ikeja, Lagos');
    assert.equal(patch.body.device.lost_mode_enabled, true);

    // 3. Remote Ring with custom alarm options + Stop Alarm command
    const ring = await request(app)
      .post('/v1/find-commands')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({
        sender_device_id: companion.device.id,
        target_device_id: phone.device.id,
        requested_actions: ['ring', 'vibrate', 'torch'],
        alarm_options: {
          loud_alarm: true,
          repeating: true,
          alarm_sound: 'Sonar Beacon',
          flashlight_blink: true,
          volume: 100,
          duration_seconds: 60,
          vibrate: true,
        },
      });
    assert.equal(ring.status, 201);
    assert.equal(ring.body.command.alarm_options.alarm_sound, 'Sonar Beacon');

    const stop = await request(app)
      .post(`/v1/find-commands/${ring.body.command.id}/stop`)
      .set('Authorization', `Bearer ${user.access_token}`)
      .send();
    assert.equal(stop.status, 200);
    assert.equal(stop.body.command.status, 'cancelled');

    // 4. Security Activity History contains pairing, alert, permission, lost mode, and stop events
    const evs = await request(app).get('/v1/events').set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(evs.status, 200);
    const types = new Set((evs.body.events as Array<{ event_type: string }>).map((e) => e.event_type));
    assert.ok(types.has('trusted_device_linked'));
    assert.ok(types.has('permission_changed'));
    assert.ok(types.has('lost_mode_updated'));
    assert.ok(types.has('alarm_stopped'));

    // 5. Permanent profile avatar persistence via GET/PUT /v1/profile
    const sampleAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
    const saveProf = await request(app)
      .put('/v1/profile')
      .set('Authorization', `Bearer ${user.access_token}`)
      .send({ display_name: 'Lematinho', avatar_data_url: sampleAvatar });
    assert.equal(saveProf.status, 200);
    assert.equal(saveProf.body.display_name, 'Lematinho');
    assert.equal(saveProf.body.avatar_data_url, sampleAvatar);

    const getProf = await request(app).get('/v1/profile').set('Authorization', `Bearer ${user.access_token}`);
    assert.equal(getProf.status, 200);
    assert.equal(getProf.body.avatar_data_url, sampleAvatar);
  });

  it('supports cloud Trusted Zones, Trusted People, Smart Automations, and Maps config (v5 & v6)', async () => {
    const { app } = createTestHarness();
    const alice = await registerUser(app, 'v6alice@example.com');
    const bob = await registerUser(app, 'v6bob@example.com');

    // Maps config endpoint
    const mapsCfg = await request(app).get('/api/maps-config');
    assert.equal(mapsCfg.status, 200);
    assert.equal(typeof mapsCfg.body.apiKey, 'string');
    assert.equal(mapsCfg.body.mapId, 'DEMO_MAP_ID');

    // Cloud Trusted Zones + ownership isolation
    const zCreate = await request(app)
      .post('/v1/zones')
      .set('Authorization', `Bearer ${alice.access_token}`)
      .send({ name: 'Home Base', latitude: 6.5244, longitude: 3.3792, radius_meters: 250 });
    assert.equal(zCreate.status, 201);
    const zoneId = zCreate.body.zone.id as string;

    const bobDeleteZone = await request(app)
      .delete(`/v1/zones/${zoneId}`)
      .set('Authorization', `Bearer ${bob.access_token}`);
    assert.equal(bobDeleteZone.status, 404);

    // Cloud Trusted People
    const pCreate = await request(app)
      .post('/v1/trusted-people')
      .set('Authorization', `Bearer ${alice.access_token}`)
      .send({ name: 'Ada', relationship: 'Sister', contact: '+2348001234567', can_ring: true });
    assert.equal(pCreate.status, 201);
    const personId = pCreate.body.person.id as string;

    const pList = await request(app)
      .get('/v1/trusted-people')
      .set('Authorization', `Bearer ${alice.access_token}`);
    assert.equal(pList.status, 200);
    assert.equal(pList.body.people.length, 1);

    // Cloud Smart Automations
    const aCreate = await request(app)
      .post('/v1/automations')
      .set('Authorization', `Bearer ${alice.access_token}`)
      .send({
        name: 'Low Battery Auto Snapshot',
        when_trigger: 'battery_below_15',
        then_action: 'save_gps_snapshot',
        enabled: true,
      });
    assert.equal(aCreate.status, 201);
    const ruleId = aCreate.body.rule.id as string;

    const aPatch = await request(app)
      .patch(`/v1/automations/${ruleId}`)
      .set('Authorization', `Bearer ${alice.access_token}`)
      .send({ enabled: false });
    assert.equal(aPatch.status, 200);
    assert.equal(aPatch.body.rule.enabled, false);

    // Clean deletes
    assert.equal((await request(app).delete(`/v1/zones/${zoneId}`).set('Authorization', `Bearer ${alice.access_token}`)).status, 200);
    assert.equal((await request(app).delete(`/v1/trusted-people/${personId}`).set('Authorization', `Bearer ${alice.access_token}`)).status, 200);
    assert.equal((await request(app).delete(`/v1/automations/${ruleId}`).set('Authorization', `Bearer ${alice.access_token}`)).status, 200);
  });

  it('supports consent-based Live Friend / Moving-Vehicle Trip tracking and Maps proxy validation (v8.0)', async () => {
    const { app } = createTestHarness();
    const owner = await registerUser(app, 'travel@example.com');

    // 1. Create a live friend tracking session
    const created = await request(app)
      .post('/v1/live-trips')
      .set('Authorization', `Bearer ${owner.access_token}`)
      .send({
        friend_name: 'Chidi',
        trip_label: 'Driving on Third Mainland Bridge',
        owner_name: 'Lematinho',
        expires_in_minutes: 120,
      });
    assert.equal(created.status, 201);
    const trip = created.body.trip as { id: string; share_token: string; status: string };
    assert.equal(trip.status, 'pending_consent');

    // 2. Reject ping without explicit consent
    const noConsent = await request(app)
      .post(`/v1/live-trips/public/${trip.share_token}/ping`)
      .send({ latitude: 6.5244, longitude: 3.3792, speed_kmh: 64 });
    assert.equal(noConsent.status, 400);

    // 3. Accept ping with explicit consent & classify moving vehicle
    const ping1 = await request(app)
      .post(`/v1/live-trips/public/${trip.share_token}/ping`)
      .send({
        consent_granted: true,
        latitude: 6.5244,
        longitude: 3.3792,
        accuracy_meters: 10,
        speed_kmh: 64,
        battery_percent: 82,
        place_note: 'In car heading to Eko Hotel',
      });
    assert.equal(ping1.status, 200);
    assert.ok(String(ping1.body.motion_state).includes('Moving in Vehicle'));

    // 4. Owner lists trips and sees live coordinates + trail
    const list = await request(app).get('/v1/live-trips').set('Authorization', `Bearer ${owner.access_token}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.trips.length, 1);
    assert.equal(list.body.trips[0].status, 'sharing');
    assert.equal(list.body.trips[0].trail.length, 1);

    // 5. Friend stops sharing immediately
    const stop = await request(app).post(`/v1/live-trips/public/${trip.share_token}/stop`).send();
    assert.equal(stop.status, 200);
    assert.equal(stop.body.status, 'stopped');

    // 6. Maps proxy input validation (reject empty query / missing origin)
    const badPlace = await request(app).post('/api/places/search').send({ query: '' });
    assert.equal(badPlace.status, 400);
    const badRoute = await request(app).post('/api/routes').send({ origin: null, destination: null });
    assert.equal(badRoute.status, 400);
  });

  it('supports Tracker ID (UPT-XXXX-XX), instant lookup by ID/phone/name, and Firebase Google Auth endpoints (v9.0)', async () => {
    const { app } = createTestHarness();
    const owner = await registerUser(app, 'v90owner@example.com');
    const stranger = await registerUser(app, 'v90stranger@example.com');

    // 1. Register a real phone and verify deterministic Tracker ID
    const reg = await request(app)
      .post('/v1/devices/register')
      .set('Authorization', `Bearer ${owner.access_token}`)
      .send({
        device_name: 'Infinix Note 40 Pro',
        device_model: 'Infinix X6851',
        platform: 'android',
        os_version: 'Android 14',
        battery_percent: 78,
        network_status: '4G LTE',
      });
    assert.equal(reg.status, 201);
    const dev = reg.body.device as { id: string; tracker_code: string };
    assert.match(dev.tracker_code, /^UPT-[A-Z0-9]{4}-[A-Z0-9]{2}$/);

    // 2. Save phone number & last-known GPS (supports both online live & offline last-known lookup)
    const patched = await request(app)
      .patch(`/v1/devices/${dev.id}`)
      .set('Authorization', `Bearer ${owner.access_token}`)
      .send({
        owner_contact_phone: '+234 803 555 1234',
        location_sharing_enabled: true,
        last_known_location: '6.52440, 3.37920 (±8m)',
      });
    assert.equal(patched.status, 200);

    // 3. Lookup by Tracker ID
    const byId = await request(app)
      .get(`/v1/devices/lookup?q=${encodeURIComponent(dev.tracker_code)}`)
      .set('Authorization', `Bearer ${owner.access_token}`);
    assert.equal(byId.status, 200);
    assert.equal(byId.body.devices.length, 1);
    assert.equal(byId.body.devices[0].id, dev.id);

    // 4. Lookup by Phone Number (digits match even without spaces/+ sign)
    const byPhone = await request(app)
      .get('/v1/devices/lookup?q=8035551234')
      .set('Authorization', `Bearer ${owner.access_token}`);
    assert.equal(byPhone.status, 200);
    assert.equal(byPhone.body.devices.length, 1);
    assert.equal(byPhone.body.devices[0].last_known_location, '6.52440, 3.37920 (±8m)');

    // 5. Lookup by Name and enforce strict account isolation
    const byName = await request(app)
      .get('/v1/devices/lookup?q=Infinix')
      .set('Authorization', `Bearer ${owner.access_token}`);
    assert.equal(byName.status, 200);
    assert.equal(byName.body.devices.length, 1);

    const strangerLookup = await request(app)
      .get(`/v1/devices/lookup?q=${encodeURIComponent(dev.tracker_code)}`)
      .set('Authorization', `Bearer ${stranger.access_token}`);
    assert.equal(strangerLookup.status, 200);
    assert.equal(strangerLookup.body.devices.length, 0);

    // 6. Firebase config & Google ID token verification guardrails
    const fbCfg = await request(app).get('/api/firebase-config');
    assert.equal(fbCfg.status, 200);
    assert.equal(fbCfg.body.projectId, 'witty-gauge-8skhn');

    const badGoogle = await request(app)
      .post('/v1/auth/google')
      .send({ id_token: 'not-a-valid-firebase-google-id-token-string' });
    assert.equal(badGoogle.status, 401);
  });
});
