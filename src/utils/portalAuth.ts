import { Client } from '../types';

/**
 * Utility functions for robust token-based Client Portal Authentication
 */

// Simple robust hashing for client tokens without external dependencies
export function hashClientAuth(clientId: string, passcode?: string): string {
  const secretSalt = 'wingi_portal_salt_2026';
  const cleanId = (clientId || '').trim().toUpperCase();
  const cleanCode = (passcode || '1234').trim();
  const input = `${cleanId}_${cleanCode}_${secretSalt}`;
  
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36).toUpperCase();
}

/**
 * Generates a standard secure portal token string
 */
export function generatePortalToken(client: Client): string {
  if (!client || !client.id) return '';
  const hash = hashClientAuth(client.id, client.passcode);
  const cleanId = client.id.trim().toUpperCase().replace(/[^A-Z0-9]/g, '_');
  return `wng_tok_${cleanId}_${hash}`;
}

/**
 * Generates human-friendly portal access key (e.g. Passcode)
 */
export function getPortalAccessKey(client: Client): string {
  if (!client) return '1234';
  if (client.passcode && client.passcode.trim()) {
    return client.passcode.trim();
  }
  return '1234';
}

/**
 * Builds the full secure portal link URL dedicated exclusively to this specific client
 */
export function generateSecurePortalUrl(client: Client): string {
  if (!client || !client.id) return '';
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://wingico.com';
  const token = generatePortalToken(client);
  const clientId = client.id;
  
  return `${baseUrl}/?portal=1&client=${encodeURIComponent(clientId)}&token=${encodeURIComponent(token)}`;
}

/**
 * Checks if a candidate identifier matches a client's Name (EN/AR), Client ID, or Phone numbers
 */
export function matchClientIdentifier(identifier: string, client: Client): boolean {
  if (!identifier || !client) return false;
  const raw = identifier.trim();
  if (!raw) return false;

  const upper = raw.toUpperCase();
  const normalized = upper.replace(/[-_\s]/g, '');
  const digitsOnly = raw.replace(/\D/g, '');

  // 1. Client ID match
  const cId = (client.id || '').toUpperCase();
  const cIdNorm = cId.replace(/[-_\s]/g, '');
  if (upper === cId || normalized === cIdNorm) return true;
  // Also match numbers only if ID is like CL104 and user typed 104
  if (digitsOnly && digitsOnly.length >= 2 && cIdNorm.replace(/\D/g, '') === digitsOnly) return true;

  // 2. English Name match
  if (client.name) {
    const cName = client.name.trim().toUpperCase();
    if (cName === upper || cName.replace(/[-_\s]/g, '') === normalized) return true;
    if (upper.length >= 4 && (cName.includes(upper) || upper.includes(cName))) return true;
  }

  // 3. Arabic Name match
  if (client.nameAr) {
    const cNameAr = client.nameAr.trim();
    if (cNameAr === raw) return true;
    if (raw.length >= 3 && (cNameAr.includes(raw) || raw.includes(cNameAr))) return true;
  }

  // 4. Franchise ID / Name match
  if (client.isFranchise && client.franchiseId) {
    const fId = client.franchiseId.toUpperCase();
    if (upper === fId || normalized === fId.replace(/[-_\s]/g, '')) return true;
  }

  // 5. Registered phone numbers (primary & additional registered phones)
  if (digitsOnly.length >= 7) {
    const checkPhone = (p?: string) => {
      if (!p) return false;
      const pDigits = p.replace(/\D/g, '');
      return pDigits.length >= 7 && (pDigits.endsWith(digitsOnly) || digitsOnly.endsWith(pDigits));
    };

    if (checkPhone(client.phone)) return true;
    if (client.additionalPhones && Array.isArray(client.additionalPhones)) {
      if (client.additionalPhones.some(p => checkPhone(p))) return true;
    }
    const anyClient = client as any;
    if (checkPhone(anyClient.emergencyPhone)) return true;
    if (checkPhone(anyClient.contactPersonPhone)) return true;
  }

  return false;
}

/**
 * Checks if a passcode matches the client's registered passcode (default 1234)
 */
export function matchClientPasscode(passcode: string, client: Client): boolean {
  if (!client) return false;
  const rawPasscode = (passcode || '').trim().toUpperCase();
  const clientPasscode = (client.passcode || '1234').trim().toUpperCase();
  return rawPasscode === clientPasscode;
}

/**
 * Verifies two-factor login credentials (Name in English/Arabic, Client ID, or Phone) + (Passcode)
 */
export function verifyClientCredentials(
  identifier: string,
  passcode: string,
  clientsList: Client[]
): { isValid: boolean; matchedClient?: Client; errorReason?: 'CLIENT_NOT_FOUND' | 'INCORRECT_PASSCODE' | 'EMPTY_INPUT' } {
  if (!identifier || !identifier.trim() || !passcode || !passcode.trim()) {
    return { isValid: false, errorReason: 'EMPTY_INPUT' };
  }

  const candidateClients = clientsList.filter(c => matchClientIdentifier(identifier, c));
  if (candidateClients.length === 0) {
    return { isValid: false, errorReason: 'CLIENT_NOT_FOUND' };
  }

  // Check passcode among candidate matches
  const verifiedClient = candidateClients.find(c => matchClientPasscode(passcode, c));
  if (!verifiedClient) {
    return { isValid: false, errorReason: 'INCORRECT_PASSCODE' };
  }

  return { isValid: true, matchedClient: verifiedClient };
}

/**
 * Verifies if a given input candidate (token, passcode, phone, client ID) matches a client
 */
export function verifyClientAccessCandidate(
  candidate: string, 
  client: Client
): { isValid: boolean; method: 'token' | 'passcode' | 'id' | 'phone' | 'franchise' | null } {
  if (!candidate || !client) return { isValid: false, method: null };
  
  const rawInput = candidate.trim();
  const upperInput = rawInput.toUpperCase();
  const normalizedInput = upperInput.replace(/[-_\s]/g, '');
  const digitsOnlyInput = rawInput.replace(/\D/g, '');
  
  // 1. Direct Token Match
  const clientToken = generatePortalToken(client).toUpperCase();
  if (upperInput === clientToken || upperInput.includes(hashClientAuth(client.id, client.passcode))) {
    return { isValid: true, method: 'token' };
  }
  
  // 2. Client ID match
  const clientIdUpper = (client.id || '').toUpperCase();
  const clientIdNormalized = clientIdUpper.replace(/[-_\s]/g, '');
  if (upperInput === clientIdUpper || normalizedInput === clientIdNormalized) {
    return { isValid: true, method: 'id' };
  }
  
  // 3. Passcode match
  const clientPasscode = (client.passcode || '1234').trim().toUpperCase();
  if (upperInput === clientPasscode || rawInput === client.passcode) {
    return { isValid: true, method: 'passcode' };
  }
  
  // 4. Franchise ID / Name match
  if (client.isFranchise && client.franchiseId) {
    const fId = client.franchiseId.toUpperCase();
    if (upperInput === fId || normalizedInput === fId.replace(/[-_\s]/g, '')) {
      return { isValid: true, method: 'franchise' };
    }
  }
  
  // 5. Phone number match (last 7+ digits)
  if (digitsOnlyInput.length >= 7 && client.phone) {
    const clientPhoneDigits = client.phone.replace(/\D/g, '');
    if (clientPhoneDigits.length >= 7 && (clientPhoneDigits.endsWith(digitsOnlyInput) || digitsOnlyInput.endsWith(clientPhoneDigits))) {
      return { isValid: true, method: 'phone' };
    }
  }
  
  return { isValid: false, method: null };
}
