import { UserProfile } from '../types';

export interface FaceIdCredentialRecord {
  credentialId: string; // base64url
  publicKeySpki?: string; // base64url DER SPKI public key (when exposed by browser)
  coseAlg?: number; // -7 (ES256) or -257 (RS256)
  rpId: string;
  userId: string;
  email: string;
  userName: string;
  deviceLabel: string;
  registeredAt: string;
}

export interface FaceIdVerifyResult {
  ok: boolean;
  credential?: FaceIdCredentialRecord;
  errorCode?:
    | 'unsupported'
    | 'no_enrollment'
    | 'cancelled'
    | 'iframe_blocked'
    | 'verification_failed'
    | 'unknown';
  message?: string;
}

const STORAGE_KEY = 'wingi_faceid_credentials_v1';

// --- Base64URL helpers ---
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (b64.length % 4)) % 4;
  const padded = b64 + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// Convert ASN.1 DER ECDSA signature (SEQUENCE { INTEGER r, INTEGER s }) to IEEE P1363 raw (r || s, 64 bytes) for WebCrypto
function derToRawEcdsaSignature(der: Uint8Array, componentSize = 32): Uint8Array | null {
  try {
    if (der.length < 8 || der[0] !== 0x30) return null;
    let offset = 2;
    if (der[1] & 0x80) {
      const lenBytes = der[1] & 0x7f;
      offset = 2 + lenBytes;
    }
    if (der[offset] !== 0x02) return null;
    const rLen = der[offset + 1];
    const rStart = offset + 2;
    const rEnd = rStart + rLen;
    if (rEnd > der.length) return null;
    let r = der.slice(rStart, rEnd);

    offset = rEnd;
    if (der[offset] !== 0x02) return null;
    const sLen = der[offset + 1];
    const sStart = offset + 2;
    const sEnd = sStart + sLen;
    if (sEnd > der.length) return null;
    let s = der.slice(sStart, sEnd);

    // Strip leading zero padding byte if present
    while (r.length > componentSize && r[0] === 0x00) r = r.slice(1);
    while (s.length > componentSize && s[0] === 0x00) s = s.slice(1);
    if (r.length > componentSize || s.length > componentSize) return null;

    const raw = new Uint8Array(componentSize * 2);
    raw.set(r, componentSize - r.length);
    raw.set(s, componentSize * 2 - s.length);
    return raw;
  } catch {
    return null;
  }
}

function getCurrentRpId(): string {
  if (typeof window === 'undefined') return 'localhost';
  return window.location.hostname;
}

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This Device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone (Face ID)';
  if (/iPad/i.test(ua)) return 'iPad (Face ID)';
  if (/Macintosh/i.test(ua)) return 'Mac (Touch ID / Face ID)';
  if (/Android/i.test(ua)) return 'Android (Biometrics)';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  return 'This Device';
}

export function getBiometricLabel(language: 'en' | 'ar'): string {
  if (typeof navigator === 'undefined') {
    return language === 'ar' ? 'Face ID' : 'Face ID';
  }
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad/i.test(ua)) {
    return language === 'ar' ? 'بصمة الوجه (Face ID)' : 'Face ID';
  }
  if (/Android/i.test(ua)) {
    return language === 'ar' ? 'بصمة الوجه / الإصبع' : 'Face ID / Biometrics';
  }
  return language === 'ar' ? 'بصمة الوجه (Face ID)' : 'Face ID';
}

export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!window.isSecureContext) return false;
  if (typeof window.PublicKeyCredential === 'undefined') return false;
  if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

// --- Device-local public credential metadata storage (NO passwords, NO private keys) ---
export function getEnrolledFaceIdCredentials(): FaceIdCredentialRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const rpId = getCurrentRpId();
    return parsed.filter(
      (item): item is FaceIdCredentialRecord =>
        Boolean(
          item &&
            typeof item.credentialId === 'string' &&
            typeof item.email === 'string' &&
            typeof item.rpId === 'string' &&
            item.rpId === rpId
        )
    );
  } catch {
    return [];
  }
}

function saveEnrolledFaceIdCredentials(records: FaceIdCredentialRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage errors
  }
}

export function getEnrolledFaceIdForEmail(email?: string | null): FaceIdCredentialRecord | null {
  const norm = (email || '').trim().toLowerCase();
  if (!norm) return null;
  return getEnrolledFaceIdCredentials().find((r) => r.email.toLowerCase() === norm) || null;
}

export function removeFaceIdForEmail(email?: string | null): void {
  const norm = (email || '').trim().toLowerCase();
  if (!norm) return;
  const remaining = getEnrolledFaceIdCredentials().filter((r) => r.email.toLowerCase() !== norm);
  saveEnrolledFaceIdCredentials(remaining);
}

export function clearAllFaceIdCredentials(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

// --- WebAuthn Registration (Enroll Face ID on this device) ---
export async function registerFaceIdCredential(
  profile: UserProfile,
  language: 'en' | 'ar' = 'en'
): Promise<FaceIdVerifyResult> {
  if (typeof window === 'undefined' || !window.isSecureContext || typeof window.PublicKeyCredential === 'undefined') {
    return {
      ok: false,
      errorCode: 'unsupported',
      message:
        language === 'ar'
          ? 'هذا المتصفح لا يدعم تسجيل الدخول عبر Face ID. استخدم Safari أو Chrome على جهاز يدعم البصمة.'
          : 'This browser does not support Face ID / Passkeys. Please use Safari or Chrome on a biometric-capable device.',
    };
  }

  const available = await isPlatformAuthenticatorAvailable();
  if (!available) {
    return {
      ok: false,
      errorCode: 'unsupported',
      message:
        language === 'ar'
          ? 'Face ID غير مفعّل أو غير متوفر على هذا الجهاز.'
          : 'Face ID / device biometrics are not available or not set up on this device.',
    };
  }

  const rpId = getCurrentRpId();
  const normEmail = (profile.email || '').trim().toLowerCase();
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userIdBytes = new TextEncoder().encode((profile.id || normEmail || 'wingi_staff').slice(0, 64));

  const existing = getEnrolledFaceIdCredentials();
  const excludeCredentials: PublicKeyCredentialDescriptor[] = existing
    .filter((r) => r.email.toLowerCase() === normEmail)
    .map((r) => ({
      type: 'public-key' as const,
      id: base64UrlToBytes(r.credentialId).buffer as ArrayBuffer,
      transports: ['internal'],
    }));

  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        rp: {
          name: 'Wingi Connect',
          id: rpId,
        },
        user: {
          id: userIdBytes.buffer as ArrayBuffer,
          name: normEmail,
          displayName: profile.name || normEmail,
        },
        challenge: challenge.buffer as ArrayBuffer,
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256 (ECDSA P-256)
          { type: 'public-key', alg: -257 }, // RS256 (RSASSA-PKCS1-v1_5)
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
        excludeCredentials,
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      return {
        ok: false,
        errorCode: 'cancelled',
        message:
          language === 'ar'
            ? 'تم إلغاء إعداد Face ID.'
            : 'Face ID setup was cancelled.',
      };
    }

    const response = credential.response as AuthenticatorAttestationResponse;
    // Validate clientDataJSON matches our enrollment challenge & origin
    const clientData = JSON.parse(new TextDecoder().decode(new Uint8Array(response.clientDataJSON)));
    if (
      clientData?.type !== 'webauthn.create' ||
      clientData?.origin !== window.location.origin ||
      !timingSafeEqualBytes(base64UrlToBytes(clientData.challenge || ''), challenge)
    ) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'تعذر التحقق من استجابة Face ID. يرجى المحاولة مرة أخرى.'
            : 'Could not verify the Face ID registration response. Please try again.',
      };
    }

    const credentialId = bytesToBase64Url(new Uint8Array(credential.rawId));
    let publicKeySpki: string | undefined;
    let coseAlg: number | undefined;

    if (typeof response.getPublicKey === 'function') {
      const spkiBuffer = response.getPublicKey();
      if (spkiBuffer) {
        publicKeySpki = bytesToBase64Url(new Uint8Array(spkiBuffer));
      }
    }
    if (typeof response.getPublicKeyAlgorithm === 'function') {
      coseAlg = response.getPublicKeyAlgorithm();
    }

    const record: FaceIdCredentialRecord = {
      credentialId,
      ...(publicKeySpki ? { publicKeySpki } : {}),
      ...(typeof coseAlg === 'number' ? { coseAlg } : {}),
      rpId,
      userId: profile.id,
      email: normEmail,
      userName: profile.name || normEmail,
      deviceLabel: detectDeviceLabel(),
      registeredAt: new Date().toISOString(),
    };

    const next = [...existing.filter((r) => r.email.toLowerCase() !== normEmail), record];
    saveEnrolledFaceIdCredentials(next);

    return { ok: true, credential: record };
  } catch (err: any) {
    return mapWebAuthnError(err, language, 'enroll');
  }
}

// --- WebAuthn Assertion (Sign In with Face ID & cryptographically verify) ---
export async function authenticateWithFaceId(
  preferredEmail?: string,
  language: 'en' | 'ar' = 'en'
): Promise<FaceIdVerifyResult> {
  if (typeof window === 'undefined' || !window.isSecureContext || typeof window.PublicKeyCredential === 'undefined') {
    return {
      ok: false,
      errorCode: 'unsupported',
      message:
        language === 'ar'
          ? 'هذا المتصفح لا يدعم تسجيل الدخول عبر Face ID.'
          : 'This browser does not support Face ID / Passkey sign-in.',
    };
  }

  const allEnrolled = getEnrolledFaceIdCredentials();
  if (allEnrolled.length === 0) {
    return {
      ok: false,
      errorCode: 'no_enrollment',
      message:
        language === 'ar'
          ? 'لم يتم تفعيل Face ID على هذا الجهاز بعد. سجّل الدخول بكلمة المرور مرة واحدة مع تفعيل خيار Face ID.'
          : 'Face ID is not set up on this device yet. Sign in once with your password and enable Face ID.',
    };
  }

  const normPreferred = (preferredEmail || '').trim().toLowerCase();
  const matchingList = normPreferred
    ? allEnrolled.filter((r) => r.email.toLowerCase() === normPreferred)
    : allEnrolled;
  const candidates = matchingList.length > 0 ? matchingList : allEnrolled;

  const rpId = getCurrentRpId();
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  try {
    const publicKeyOptions: PublicKeyCredentialRequestOptions & { hints?: string[] } = {
      challenge: challenge.buffer as ArrayBuffer,
      rpId,
      allowCredentials: candidates.map((rec) => ({
        type: 'public-key' as const,
        id: base64UrlToBytes(rec.credentialId).buffer as ArrayBuffer,
        transports: ['internal'],
      })),
      userVerification: 'required',
      hints: ['client-device'],
      timeout: 30000,
    };

    const assertion = (await navigator.credentials.get({
      publicKey: publicKeyOptions,
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return {
        ok: false,
        errorCode: 'cancelled',
        message:
          language === 'ar'
            ? 'تم إلغاء التحقق عبر Face ID.'
            : 'Face ID verification was cancelled.',
      };
    }

    const returnedId = bytesToBase64Url(new Uint8Array(assertion.rawId));
    const enrolled = candidates.find((c) => c.credentialId === returnedId);
    if (!enrolled) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'بيانات Face ID غير مطابقة لأي حساب مسجل على هذا الجهاز.'
            : 'The verified Face ID credential does not match any enrolled staff profile on this device.',
      };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const clientDataBytes = new Uint8Array(response.clientDataJSON);
    const authenticatorDataBytes = new Uint8Array(response.authenticatorData);
    const signatureBytes = new Uint8Array(response.signature);

    // 1. Validate clientDataJSON (type, origin, exact single-use challenge)
    const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
    if (
      clientData?.type !== 'webauthn.get' ||
      clientData?.origin !== window.location.origin ||
      !timingSafeEqualBytes(base64UrlToBytes(clientData.challenge || ''), challenge)
    ) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'فشل التحقق الأمني من تحدي Face ID.'
            : 'Face ID security challenge verification failed.',
      };
    }

    // 2. Validate authenticatorData: rpIdHash (bytes 0..31) + flags (byte 32)
    if (authenticatorDataBytes.length < 37) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'بيانات المصادقة الحيوية غير مكتملة.'
            : 'Authenticator verification data is incomplete.',
      };
    }

    const expectedRpIdHash = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId))
    );
    const actualRpIdHash = authenticatorDataBytes.slice(0, 32);
    if (!timingSafeEqualBytes(expectedRpIdHash, actualRpIdHash)) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'معرف النطاق لا يطابق بيانات Face ID المسجلة.'
            : 'Domain verification mismatch for this Face ID credential.',
      };
    }

    const flags = authenticatorDataBytes[32];
    const userPresent = (flags & 0x01) !== 0;
    const userVerified = (flags & 0x04) !== 0;
    if (!userPresent || !userVerified) {
      return {
        ok: false,
        errorCode: 'verification_failed',
        message:
          language === 'ar'
            ? 'يجب إتمام التحقق الحيوي (Face ID) للمتابعة.'
            : 'Biometric user verification is required to sign in.',
      };
    }

    // 3. Cryptographically verify assertion signature with stored SPKI public key (when available)
    if (enrolled.publicKeySpki && window.crypto?.subtle) {
      const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes));
      const signedPayload = new Uint8Array(authenticatorDataBytes.length + clientDataHash.length);
      signedPayload.set(authenticatorDataBytes, 0);
      signedPayload.set(clientDataHash, authenticatorDataBytes.length);

      const spkiBytes = base64UrlToBytes(enrolled.publicKeySpki);
      const alg = enrolled.coseAlg ?? -7;

      let verified = false;
      if (alg === -7) {
        // ES256 (ECDSA P-256 with SHA-256)
        const key = await crypto.subtle.importKey(
          'spki',
          spkiBytes.buffer as ArrayBuffer,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify']
        );
        const rawSig = derToRawEcdsaSignature(signatureBytes, 32);
        if (!rawSig) {
          return {
            ok: false,
            errorCode: 'verification_failed',
            message:
              language === 'ar'
                ? 'تنسيق توقيع Face ID غير صالح.'
                : 'Invalid Face ID signature format.',
          };
        }
        verified = await crypto.subtle.verify(
          { name: 'ECDSA', hash: { name: 'SHA-256' } },
          key,
          rawSig.buffer as ArrayBuffer,
          signedPayload.buffer as ArrayBuffer
        );
      } else if (alg === -257) {
        // RS256 (RSASSA-PKCS1-v1_5 with SHA-256)
        const key = await crypto.subtle.importKey(
          'spki',
          spkiBytes.buffer as ArrayBuffer,
          { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
          false,
          ['verify']
        );
        verified = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          signatureBytes.buffer as ArrayBuffer,
          signedPayload.buffer as ArrayBuffer
        );
      }

      if (!verified) {
        return {
          ok: false,
          errorCode: 'verification_failed',
          message:
            language === 'ar'
              ? 'فشل التحقق التشفيري من توقيع Face ID.'
              : 'Face ID cryptographic signature verification failed.',
        };
      }
    }

    return { ok: true, credential: enrolled };
  } catch (err: any) {
    return mapWebAuthnError(err, language, 'signin');
  }
}

function mapWebAuthnError(
  err: any,
  language: 'en' | 'ar',
  mode: 'enroll' | 'signin'
): FaceIdVerifyResult {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');

  if (name === 'SecurityError' || /permissions policy|publickey-credentials/i.test(msg)) {
    return {
      ok: false,
      errorCode: 'iframe_blocked',
      message:
        language === 'ar'
          ? 'تم حظر Face ID داخل نافذة المعاينة. افتح التطبيق في علامة تبويب مستقلة أو من الشاشة الرئيسية.'
          : 'Face ID is blocked inside this preview frame. Open Wingi in a standalone browser tab or from your Home Screen.',
    };
  }

  if (name === 'NotAllowedError' || name === 'AbortError') {
    return {
      ok: false,
      errorCode: 'cancelled',
      message:
        mode === 'enroll'
          ? language === 'ar'
            ? 'تم إلغاء إعداد Face ID أو انتهت المهلة.'
            : 'Face ID setup was cancelled or timed out.'
          : language === 'ar'
          ? 'تم إلغاء التحقق عبر Face ID أو لم يتطابق الوجه.'
          : 'Face ID verification was cancelled or did not match.',
    };
  }

  if (name === 'InvalidStateError') {
    return {
      ok: false,
      errorCode: 'verification_failed',
      message:
        language === 'ar'
          ? 'تم تسجيل Face ID لهذا الحساب مسبقاً على هذا الجهاز.'
          : 'Face ID is already registered for this account on this device.',
    };
  }

  if (name === 'NotSupportedError') {
    return {
      ok: false,
      errorCode: 'unsupported',
      message:
        language === 'ar'
          ? 'هذا الجهاز أو المتصفح لا يدعم Face ID.'
          : 'This device or browser does not support Face ID.',
    };
  }

  return {
    ok: false,
    errorCode: 'unknown',
    message:
      language === 'ar'
        ? `تعذر استخدام Face ID: ${msg || 'خطأ غير معروف'}`
        : `Could not complete Face ID: ${msg || 'Unknown error'}`,
  };
}
