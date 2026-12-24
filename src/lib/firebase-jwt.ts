import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseTokenUser {
  uid: string;
  email: string;
  name: string;
}

interface CertCacheEntry {
  certs: Record<string, string>;
  expiresAtMs: number;
}

const SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache: CertCacheEntry | null = null;

export function resolveFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID.trim();
  if (process.env.VITE_FIREBASE_PROJECT_ID) return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId.trim();
  } catch {
    // ignore missing config file in serverless containers
  }
  return 'utopian-scarab-t4flp';
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

function decodeBase64UrlBytes(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

export function verifyFirebaseIdTokenWithCerts(
  token: string,
  certsByKid: Record<string, string>,
  projectId: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): VerifiedFirebaseTokenUser {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('INVALID_TOKEN:Format token Firebase tidak valid.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    name?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
  };

  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    throw new Error('INVALID_TOKEN:Payload JWT tidak dapat dibaca.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('INVALID_TOKEN:Algoritma atau key ID token tidak valid.');
  }

  const certPem = certsByKid[header.kid];
  if (!certPem) {
    throw new Error('UNKNOWN_KID:Sertifikat penanda tangan token tidak ditemukan.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBytes = decodeBase64UrlBytes(signatureB64);
  const signatureValid = verifier.verify(certPem, signatureBytes);
  if (!signatureValid) {
    throw new Error('INVALID_TOKEN:Tanda tangan kriptografis token tidak valid.');
  }

  if (payload.aud !== projectId) {
    throw new Error('INVALID_TOKEN:Audience token tidak sesuai dengan proyek Firebase.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('INVALID_TOKEN:Issuer token tidak sesuai dengan proyek Firebase.');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid || uid.length > 128) {
    throw new Error('INVALID_TOKEN:Subject (uid) token tidak valid.');
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('INVALID_TOKEN:Token autentikasi telah kedaluwarsa.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('INVALID_TOKEN:Waktu penerbitan token (iat) tidak valid.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('INVALID_TOKEN:Waktu autentikasi token tidak valid.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : '',
    name: typeof payload.name === 'string' ? payload.name : '',
  };
}

async function fetchGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const nowMs = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > nowMs) {
    return certCache.certs;
  }

  const resp = await fetch(SECURE_TOKEN_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`CERT_FETCH_FAILED:Gagal mengambil sertifikat publik Google (HTTP ${resp.status}).`);
  }

  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 300;
  certCache = {
    certs,
    expiresAtMs: nowMs + maxAgeSec * 1000,
  };
  return certs;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseTokenUser> {
  const projectId = resolveFirebaseProjectId();
  const certs = await fetchGoogleSecureTokenCerts(false);
  try {
    return verifyFirebaseIdTokenWithCerts(token, certs, projectId);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('UNKNOWN_KID:')) {
      const freshCerts = await fetchGoogleSecureTokenCerts(true);
      return verifyFirebaseIdTokenWithCerts(token, freshCerts, projectId);
    }
    throw err;
  }
}
