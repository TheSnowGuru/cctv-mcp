import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildWsSecurityHeader,
  buildContinuousMoveBody,
  buildGotoPresetBody,
  buildSoapEnvelope,
} from '../src/onvif.js';

describe('buildWsSecurityHeader', () => {
  test('produces valid WS-Security header structure', () => {
    const header = buildWsSecurityHeader('admin', 'password123');
    assert.ok(header.includes('wsse:Security'), 'should contain wsse:Security');
    assert.ok(header.includes('wsse:UsernameToken'), 'should contain UsernameToken');
    assert.ok(header.includes('<wsse:Username>admin</wsse:Username>'), 'should contain username');
    assert.ok(header.includes('PasswordDigest'), 'should use PasswordDigest');
    assert.ok(header.includes('wsse:Nonce'), 'should contain Nonce');
    assert.ok(header.includes('wsu:Created'), 'should contain Created timestamp');
  });

  test('digest is base64-encoded SHA1', () => {
    const header = buildWsSecurityHeader('user', 'pass');
    // Extract the Password element value
    const match = header.match(/<wsse:Password[^>]+>([^<]+)<\/wsse:Password>/);
    assert.ok(match, 'should find Password element');
    const digest = match![1];
    // Should be a valid base64 string of length 28 (SHA1 = 20 bytes = 28 base64 chars)
    assert.strictEqual(Buffer.from(digest, 'base64').length, 20, 'SHA1 digest is 20 bytes');
  });

  test('nonce is base64-encoded 16 bytes', () => {
    const header = buildWsSecurityHeader('user', 'pass');
    const match = header.match(/<wsse:Nonce[^>]+>([^<]+)<\/wsse:Nonce>/);
    assert.ok(match, 'should find Nonce element');
    const nonce = match![1];
    assert.strictEqual(Buffer.from(nonce, 'base64').length, 16, 'nonce is 16 bytes');
  });

  test('created timestamp is valid ISO date', () => {
    const header = buildWsSecurityHeader('user', 'pass');
    const match = header.match(/<wsu:Created>([^<]+)<\/wsu:Created>/);
    assert.ok(match, 'should find Created element');
    const created = match![1];
    assert.ok(!isNaN(new Date(created).getTime()), 'Created should be valid ISO date');
  });

  test('digest follows WS-Security UsernameToken Profile spec', () => {
    // PasswordDigest = Base64(SHA1(nonce + created + password))
    const header = buildWsSecurityHeader('user', 'secret');
    const nonceMatch = header.match(/<wsse:Nonce[^>]+>([^<]+)<\/wsse:Nonce>/);
    const createdMatch = header.match(/<wsu:Created>([^<]+)<\/wsu:Created>/);
    const digestMatch = header.match(/<wsse:Password[^>]+>([^<]+)<\/wsse:Password>/);

    assert.ok(nonceMatch && createdMatch && digestMatch, 'should have all elements');

    const nonce = Buffer.from(nonceMatch![1], 'base64');
    const created = Buffer.from(createdMatch![1], 'utf8');
    const password = Buffer.from('secret', 'utf8');

    const expectedDigest = createHash('sha1')
      .update(Buffer.concat([nonce, created, password]))
      .digest('base64');

    assert.strictEqual(digestMatch![1], expectedDigest, 'digest should match WS-Security spec');
  });

  test('does not include plaintext password', () => {
    const header = buildWsSecurityHeader('admin', 'mySuperSecretPassword');
    assert.ok(!header.includes('mySuperSecretPassword'), 'plaintext password must not appear in header');
  });
});

describe('buildContinuousMoveBody', () => {
  test('includes profile token and velocity values', () => {
    const body = buildContinuousMoveBody('Profile_1', 0.5, -0.3, 0.1);
    assert.ok(body.includes('Profile_1'), 'should include profile token');
    assert.ok(body.includes('ContinuousMove'), 'should use ContinuousMove');
    assert.ok(body.includes('x="0.5"'), 'should include pan value');
    assert.ok(body.includes('y="-0.3"'), 'should include tilt value');
    assert.ok(body.includes('x="0.1"'), 'should include zoom value');
  });
});

describe('buildGotoPresetBody', () => {
  test('includes profile token and preset token', () => {
    const body = buildGotoPresetBody('Profile_1', 'Preset_1');
    assert.ok(body.includes('Profile_1'), 'should include profile token');
    assert.ok(body.includes('Preset_1'), 'should include preset token');
    assert.ok(body.includes('GotoPreset'), 'should use GotoPreset');
  });
});

describe('buildSoapEnvelope', () => {
  test('wraps header and body in SOAP envelope', () => {
    const body = buildContinuousMoveBody('Profile_1', 0, 0, 0);
    const envelope = buildSoapEnvelope('<header/>', body);
    assert.ok(envelope.includes('s:Envelope'), 'should wrap in Envelope');
    assert.ok(envelope.includes('s:Header'), 'should include Header');
    assert.ok(envelope.includes('s:Body'), 'body from buildContinuousMoveBody includes s:Body');
    assert.ok(envelope.includes('<header/>'), 'should include header content');
    assert.ok(envelope.includes('Profile_1'), 'should include body content');
  });
});
