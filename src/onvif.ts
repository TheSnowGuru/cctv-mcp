import { createHash, randomBytes } from 'node:crypto';
import { redactCredentials } from './sanitize.js';
import type { OnvifConfig } from './config.js';

export interface PtzMove {
  pan?: number;
  tilt?: number;
  zoom?: number;
}

export interface OnvifResult {
  success: boolean;
  message: string;
}

function base64(buf: Buffer): string {
  return buf.toString('base64');
}

function sha1(data: Buffer): Buffer {
  return createHash('sha1').update(data).digest();
}

export function buildWsSecurityHeader(username: string, password: string): string {
  const nonce = randomBytes(16);
  const created = new Date().toISOString();
  // PasswordDigest = Base64(SHA1(nonce + created + password))
  const digest = sha1(Buffer.concat([
    nonce,
    Buffer.from(created, 'utf8'),
    Buffer.from(password, 'utf8'),
  ]));
  const nonceB64 = base64(nonce);
  const digestB64 = base64(digest);

  return `<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
  <wsse:UsernameToken>
    <wsse:Username>${username}</wsse:Username>
    <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digestB64}</wsse:Password>
    <wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonceB64}</wsse:Nonce>
    <wsu:Created>${created}</wsu:Created>
  </wsse:UsernameToken>
</wsse:Security>`;
}

export function buildContinuousMoveBody(
  profileToken: string,
  pan: number,
  tilt: number,
  zoom: number
): string {
  return `<s:Body>
  <tptz:ContinuousMove xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl">
    <tptz:ProfileToken>${profileToken}</tptz:ProfileToken>
    <tptz:Velocity>
      <tt:PanTilt xmlns:tt="http://www.onvif.org/ver10/schema" x="${pan}" y="${tilt}"/>
      <tt:Zoom xmlns:tt="http://www.onvif.org/ver10/schema" x="${zoom}"/>
    </tptz:Velocity>
  </tptz:ContinuousMove>
</s:Body>`;
}

export function buildGotoPresetBody(profileToken: string, presetToken: string): string {
  return `<s:Body>
  <tptz:GotoPreset xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl">
    <tptz:ProfileToken>${profileToken}</tptz:ProfileToken>
    <tptz:PresetToken>${presetToken}</tptz:PresetToken>
  </tptz:GotoPreset>
</s:Body>`;
}

export function buildSoapEnvelope(securityHeader: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Header>
    ${securityHeader}
  </s:Header>
  ${body}
</s:Envelope>`;
}

async function sendSoapRequest(
  serviceUrl: string,
  envelope: string,
  password: string,
  timeoutMs = 10000
): Promise<OnvifResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(serviceUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
      body: envelope,
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      return {
        success: false,
        message: redactCredentials(`ONVIF request failed HTTP ${res.status}`, [password]),
      };
    }

    if (text.includes('Fault') || text.includes('fault')) {
      return {
        success: false,
        message: redactCredentials(`ONVIF SOAP fault: ${text.substring(0, 200)}`, [password]),
      };
    }

    return { success: true, message: 'PTZ command sent successfully' };
  } catch (err) {
    return {
      success: false,
      message: redactCredentials(
        String(err instanceof Error ? err.message : err),
        [password]
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function moveCameraPtz(
  config: OnvifConfig,
  move: PtzMove
): Promise<OnvifResult> {
  const profileToken = config.profileToken ?? 'Profile_1';
  const pan = move.pan ?? 0;
  const tilt = move.tilt ?? 0;
  const zoom = move.zoom ?? 0;

  const secHeader = buildWsSecurityHeader(config.username, config.password);
  const body = buildContinuousMoveBody(profileToken, pan, tilt, zoom);
  const envelope = buildSoapEnvelope(secHeader, body);

  return sendSoapRequest(config.url, envelope, config.password);
}

export async function gotoPreset(
  config: OnvifConfig,
  presetToken: string
): Promise<OnvifResult> {
  const profileToken = config.profileToken ?? 'Profile_1';

  const secHeader = buildWsSecurityHeader(config.username, config.password);
  const body = buildGotoPresetBody(profileToken, presetToken);
  const envelope = buildSoapEnvelope(secHeader, body);

  return sendSoapRequest(config.url, envelope, config.password);
}
