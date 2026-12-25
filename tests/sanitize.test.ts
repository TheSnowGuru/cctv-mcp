import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { redactCredentials, redactUrl } from '../src/sanitize.js';

describe('redactCredentials', () => {
  test('redacts RTSP credentials', () => {
    const input = 'rtsp://admin:secret123@192.168.1.100:554/stream';
    const result = redactCredentials(input);
    assert.ok(!result.includes('secret123'), 'password should be redacted');
    assert.ok(!result.includes('admin:secret'), 'user:pass should be redacted');
    assert.ok(result.includes('192.168.1.100'), 'host should remain');
  });

  test('redacts RTSPS credentials', () => {
    const input = 'rtsps://user:pass@host:554/stream';
    const result = redactCredentials(input);
    assert.ok(!result.includes('pass'), 'password should be redacted');
    assert.ok(result.includes('[REDACTED]'), 'should contain redact marker');
  });

  test('redacts HTTP credentials', () => {
    const input = 'http://admin:password@192.168.1.1/snapshot.jpg';
    const result = redactCredentials(input);
    assert.ok(!result.includes('password'), 'password should be redacted');
    assert.ok(result.includes('[REDACTED]'), 'should contain redact marker');
  });

  test('redacts HTTPS credentials', () => {
    const input = 'https://user:mysecret@camera.example.com/stream';
    const result = redactCredentials(input);
    assert.ok(!result.includes('mysecret'), 'secret should be redacted');
  });

  test('redacts password= field', () => {
    const input = 'connect password=supersecret host=example.com';
    const result = redactCredentials(input);
    assert.ok(!result.includes('supersecret'), 'password value should be redacted');
    assert.ok(result.includes('[REDACTED]'), 'should contain redact marker');
  });

  test('redacts JSON password field', () => {
    const input = '{"username":"admin","password":"topsecret"}';
    const result = redactCredentials(input);
    assert.ok(!result.includes('topsecret'), 'JSON password value should be redacted');
  });

  test('redacts extra secrets', () => {
    const input = 'token=abc123xyz some other text';
    const result = redactCredentials(input, ['abc123xyz']);
    assert.ok(!result.includes('abc123xyz'), 'extra secret should be redacted');
  });

  test('leaves non-credential content intact', () => {
    const input = 'rtsp://192.168.1.100:554/stream1';
    const result = redactCredentials(input);
    assert.strictEqual(result, input, 'URL without credentials should be unchanged');
  });

  test('handles empty string', () => {
    assert.strictEqual(redactCredentials(''), '');
  });
});

describe('redactUrl', () => {
  test('redacts credentials from URL', () => {
    const url = 'rtsp://admin:secret@192.168.1.1:554/ch0';
    const result = redactUrl(url);
    assert.ok(!result.includes('secret'), 'password should be redacted');
    assert.ok(result.includes('192.168.1.1'), 'host should remain');
  });

  test('leaves URL without credentials unchanged', () => {
    const url = 'rtsp://192.168.1.1:554/ch0';
    const result = redactUrl(url);
    assert.strictEqual(result, url);
  });

  test('falls back for non-parseable strings', () => {
    const input = 'rtsp://user:pass@bad url with spaces';
    const result = redactUrl(input);
    // Should not throw, should return something
    assert.ok(typeof result === 'string');
  });
});
