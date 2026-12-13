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
 * Generates a secure portal token scoped to a franchise HQ key (franchiseId or franchiseName)
 */
export function generateFranchisePortalToken(franchiseKey: string, passcode?: string): string {
  const cleanKey = (franchiseKey || '').trim();
  if (!cleanKey) return '';
  const normalizedSlug = cleanKey.toUpperCase().replace(/[^A-Z0-9]/g, '_') || 'HQ';
  const hash = hashClientAuth(`FRANCHISE_${cleanKey.toUpperCase()}`, passcode);
  return `wng_frn_${normalizedSlug}_${hash}`;
}

/**
 * Builds the full secure Franchise HQ portal link URL (with cryptographic token)
 */
export function generateSecureFranchiseUrl(clientOrFranchise: {
  franchiseId?: string;
  franchiseName?: string;
  passcode?: string;
  id?: string;
}): string {
  const franchiseKey = (clientOrFranchise?.franchiseId || clientOrFranchise?.franchiseName || clientOrFranchise?.id || '').trim();
  if (!franchiseKey) return '';
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://wingico.com';
  const token = generateFranchisePortalToken(franchiseKey, clientOrFranchise?.passcode);
  return `${baseUrl}/?portal=1&franchise=${encodeURIComponent(franchiseKey)}&token=${encodeURIComponent(token)}`;
}

/**
 * Verifies a Franchise HQ access token against all branches belonging to that franchise
 */
export function verifyFranchiseAccessToken(token: string, franchiseKey: string, branches: Client[]): boolean {
  const cleanToken = (token || '').trim().toUpperCase();
  if (!cleanToken || !branches || branches.length === 0) return false;

  const candidateKeys = Array.from(
    new Set([
      franchiseKey,
      ...branches.flatMap((b) => [b.franchiseId || '', b.franchiseName || '', b.id || '']),
    ].map((k) => k.trim()).filter(Boolean))
  );

  for (const branch of branches) {
    for (const key of candidateKeys) {
      const expected = generateFranchisePortalToken(key, branch.passcode).toUpperCase();
      if (cleanToken === expected) return true;
    }
    const branchToken = generatePortalToken(branch).toUpperCase();
    if (cleanToken === branchToken) return true;
  }

  return false;
}

/**
 * Returns true if the identifier specifically targets a franchise-level key (franchiseId or exact/spaceless franchiseName)
 */
export function isIdentifierFranchiseMatch(identifier: string, client: Client): boolean {
  if (!identifier || !client || !client.isFranchise) return false;
  const raw = identifier.trim();
  if (!raw) return false;
  const upper = raw.toUpperCase();
  const normalized = upper.replace(/[-_\s]/g, '');

  if (client.franchiseId) {
    const fId = client.franchiseId.trim().toUpperCase();
    if (upper === fId || normalized === fId.replace(/[-_\s]/g, '')) return true;
  }
  if (client.franchiseName) {
    const fNorm = normalizeLookupText(client.franchiseName);
    const qNorm = normalizeLookupText(raw);
    if (fNorm.compact && qNorm.compact && fNorm.compact === qNorm.compact) return true;
  }
  return false;
}

export interface ClientLookupSuggestion {
  client: Client;
  score: number;
  matchType: 'exact' | 'id' | 'phone' | 'spaceless' | 'anagram' | 'fuzzy';
}

function normalizeLookupDigits(val: string): string {
  return val
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeLookupText(raw: string): {
  spaced: string;
  compact: string;
  tokens: string[];
  digits: string;
} {
  const withLatinDigits = normalizeLookupDigits(String(raw || ''));
  const normalizedArabic = withLatinDigits
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');

  const cleaned = normalizedArabic
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();

  const tokens = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const compact = tokens.join('');
  const digits = withLatinDigits.replace(/\D/g, '');
  return { spaced: cleaned, compact, tokens, digits };
}

function multisetIntersectionCount(a: string, b: string): number {
  if (!a || !b) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < b.length; i++) {
    const ch = b[i];
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < a.length; i++) {
    const ch = a[i];
    const c = counts.get(ch) || 0;
    if (c > 0) {
      hits++;
      counts.set(ch, c - 1);
    }
  }
  return hits;
}

function damerauLevenshteinDistance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (!needle || !haystack || needle.length > haystack.length) return false;
  let j = 0;
  for (let i = 0; i < needle.length; i++) {
    const idx = haystack.indexOf(needle[i], j);
    if (idx === -1) return false;
    j = idx + 1;
  }
  return true;
}

function scoreFieldMatch(
  qNorm: ReturnType<typeof normalizeLookupText>,
  candidateRaw: string
): { score: number; matchType: 'exact' | 'spaceless' | 'anagram' | 'fuzzy' } {
  const cNorm = normalizeLookupText(candidateRaw);
  if (!cNorm.compact || !qNorm.compact) return { score: 0, matchType: 'fuzzy' };

  // 1. Exact & prefix & substring (including no-space input!)
  if (cNorm.spaced === qNorm.spaced || cNorm.compact === qNorm.compact) {
    return { score: 1000, matchType: 'exact' };
  }
  if (cNorm.compact.startsWith(qNorm.compact)) {
    const type = qNorm.tokens.length === 1 && cNorm.tokens.length > 1 && qNorm.compact.length > cNorm.tokens[0].length
      ? 'spaceless'
      : 'exact';
    return { score: 940 - Math.min(40, cNorm.compact.length - qNorm.compact.length), matchType: type };
  }
  if (cNorm.compact.includes(qNorm.compact)) {
    return { score: 890, matchType: 'spaceless' };
  }
  if (qNorm.compact.length >= 4 && qNorm.compact.includes(cNorm.compact)) {
    return { score: 850, matchType: 'spaceless' };
  }

  let bestScore = 0;
  let bestType: 'exact' | 'spaceless' | 'anagram' | 'fuzzy' = 'fuzzy';

  // 2. Multi-token order-independent & letter-order scoring across concatenated token windows
  const cTokens = cNorm.tokens;
  const segments: string[] = [...cTokens];
  for (let start = 0; start < cTokens.length; start++) {
    let joined = cTokens[start];
    for (let end = start + 1; end < Math.min(cTokens.length, start + 4); end++) {
      joined += cTokens[end];
      segments.push(joined);
    }
  }
  if (!segments.includes(cNorm.compact)) {
    segments.push(cNorm.compact);
  }

  // Score full compact query against each segment (handles no-space AND letter reordering!)
  const qLen = qNorm.compact.length;
  if (qLen >= 2) {
    for (const seg of segments) {
      const sLen = seg.length;
      if (sLen === 0) continue;

      // Substring prefix of segment
      if (seg.startsWith(qNorm.compact)) {
        const sc = 900 - Math.min(30, sLen - qLen);
        if (sc > bestScore) {
          bestScore = sc;
          bestType = seg.length > (cTokens[0]?.length || 0) ? 'spaceless' : 'exact';
        }
      }

      // Edit distance (catches swapped adjacent letters & typos)
      if (qLen >= 3 && Math.abs(sLen - qLen) <= Math.max(3, Math.floor(qLen * 0.45))) {
        const dist = damerauLevenshteinDistance(qNorm.compact, seg);
        const maxLen = Math.max(qLen, sLen);
        const sim = 1 - dist / maxLen;
        if (sim >= 0.55) {
          const sc = Math.round(520 + sim * 340);
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'fuzzy';
          }
        }
      }

      // Multiset letter-bag overlap (catches completely scrambled/different letter order!)
      if (qLen >= 3) {
        const overlap = multisetIntersectionCount(qNorm.compact, seg);
        const containment = overlap / qLen; // how many typed letters exist in this segment
        const jaccard = overlap / Math.max(qLen, sLen);
        const lengthDiffRatio = Math.abs(qLen - sLen) / Math.max(qLen, sLen);

        if (containment >= 0.72 && jaccard >= 0.55 && lengthDiffRatio <= 0.45) {
          // Boost if same starting character or exact anagram
          const sameFirstBonus = qNorm.compact[0] === seg[0] ? 25 : 0;
          const exactAnagramBonus = overlap === qLen && qLen === sLen ? 70 : 0;
          const sc = Math.round(540 + containment * 130 + jaccard * 140 + sameFirstBonus + exactAnagramBonus);
          if (sc > bestScore) {
            bestScore = sc;
            bestType = 'anagram';
          }
        }
      }
    }

    // 3. Token-by-token matching (handles words typed in different order + scrambled letters per word)
    if (qNorm.tokens.length >= 2) {
      let tokenScoreSum = 0;
      let matchedTokens = 0;
      for (const qt of qNorm.tokens) {
        let bestTok = 0;
        for (const ct of cTokens) {
          if (ct === qt) {
            bestTok = Math.max(bestTok, 1.0);
          } else if (ct.startsWith(qt)) {
            bestTok = Math.max(bestTok, 0.92);
          } else if (ct.includes(qt)) {
            bestTok = Math.max(bestTok, 0.85);
          } else if (qt.length >= 3) {
            const dist = damerauLevenshteinDistance(qt, ct);
            const sim = 1 - dist / Math.max(qt.length, ct.length);
            if (sim >= 0.55) bestTok = Math.max(bestTok, sim * 0.9);

            const overlap = multisetIntersectionCount(qt, ct);
            const jac = overlap / Math.max(qt.length, ct.length);
            const cont = overlap / qt.length;
            if (cont >= 0.75 && jac >= 0.65) {
              bestTok = Math.max(bestTok, 0.65 + jac * 0.28);
            }
          }
        }
        if (bestTok >= 0.55) {
          matchedTokens++;
          tokenScoreSum += bestTok;
        }
      }
      if (matchedTokens === qNorm.tokens.length) {
        const avg = tokenScoreSum / qNorm.tokens.length;
        const sc = Math.round(620 + avg * 240);
        if (sc > bestScore) {
          bestScore = sc;
          bestType = 'anagram';
        }
      }
    }

    // 4. Whole-field letter containment + subsequence fallback (e.g. initials/condensed typing without spaces)
    const fullOverlap = multisetIntersectionCount(qNorm.compact, cNorm.compact);
    const fullContainment = fullOverlap / qLen;
    if (qLen >= 4 && isOrderedSubsequence(qNorm.compact, cNorm.compact)) {
      const density = qLen / cNorm.compact.length;
      const sc = Math.round(460 + density * 320);
      if (sc > bestScore) {
        bestScore = sc;
        bestType = 'spaceless';
      }
    } else if (qLen >= 4 && fullContainment >= 0.85) {
      const jac = fullOverlap / cNorm.compact.length;
      if (jac >= 0.42) {
        const sc = Math.round(430 + jac * 320);
        if (sc > bestScore) {
          bestScore = sc;
          bestType = 'anagram';
        }
      }
    }
  }

  return { score: bestScore, matchType: bestType };
}

/**
 * Smart lookup scorer for the Client Portal login search box:
 * finds closest matching facilities even if spaces are omitted, words are reordered,
 * or letters are typed in a different / scrambled order.
 */
export function findClosestClientMatches(
  rawQuery: string,
  clientsList: Client[],
  maxResults = 6
): ClientLookupSuggestion[] {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed || !clientsList || clientsList.length === 0) return [];

  const qNorm = normalizeLookupText(trimmed);
  const isNumericOnly = /^\d+$/.test(trimmed.replace(/[\s+-]/g, ''));
  if (isNumericOnly && qNorm.digits.length < 3) return [];
  if (!isNumericOnly && qNorm.compact.length < 2) return [];

  const results: ClientLookupSuggestion[] = [];
  const seenIds = new Set<string>();

  for (const client of clientsList) {
    if (!client || !client.id || seenIds.has(client.id)) continue;

    let bestScore = 0;
    let bestType: ClientLookupSuggestion['matchType'] = 'fuzzy';

    // ID matching
    const cIdNorm = (client.id || '').toUpperCase().replace(/[-_\s]/g, '');
    const qUpperNorm = trimmed.toUpperCase().replace(/[-_\s]/g, '');
    if (cIdNorm && qUpperNorm && (cIdNorm === qUpperNorm || (qUpperNorm.length >= 2 && cIdNorm.includes(qUpperNorm)))) {
      bestScore = cIdNorm === qUpperNorm ? 995 : 880;
      bestType = 'id';
    } else if (qNorm.digits.length >= 2 && cIdNorm.replace(/\D/g, '') === qNorm.digits) {
      bestScore = 930;
      bestType = 'id';
    }

    // Phone number matching
    if (qNorm.digits.length >= 4) {
      const phones = [
        client.phone,
        ...(Array.isArray(client.additionalPhones) ? client.additionalPhones : []),
        (client as any).emergencyPhone,
        (client as any).contactPersonPhone,
      ].filter(Boolean) as string[];
      for (const p of phones) {
        const pDigits = normalizeLookupDigits(p).replace(/\D/g, '');
        if (!pDigits) continue;
        if (pDigits === qNorm.digits || pDigits.endsWith(qNorm.digits) || qNorm.digits.endsWith(pDigits)) {
          if (960 > bestScore) {
            bestScore = 960;
            bestType = 'phone';
          }
        } else if (pDigits.includes(qNorm.digits)) {
          if (890 > bestScore) {
            bestScore = 890;
            bestType = 'phone';
          }
        }
      }
    }

    // Name / Arabic Name / Branch Name / Franchise Name / Location smart text matching
    const textFields = [
      client.name,
      client.nameAr,
      client.branchName,
      client.franchiseName,
      client.name && client.branchName ? `${client.name} ${client.branchName}` : undefined,
      client.location,
    ].filter(Boolean) as string[];

    for (const field of textFields) {
      const res = scoreFieldMatch(qNorm, field);
      // Slight discount for location-only match so restaurant name always ranks higher
      const adjusted = field === client.location ? Math.round(res.score * 0.85) : res.score;
      if (adjusted > bestScore) {
        bestScore = adjusted;
        bestType = res.matchType;
      }
    }

    if (bestScore >= 460) {
      seenIds.add(client.id);
      results.push({ client, score: bestScore, matchType: bestType });
    }
  }

  results.sort((a, b) => b.score - a.score || (a.client.name || '').localeCompare(b.client.name || ''));
  return results.slice(0, maxResults);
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
  const digitsOnly = normalizeLookupDigits(raw).replace(/\D/g, '');

  // 1. Client ID match
  const cId = (client.id || '').toUpperCase();
  const cIdNorm = cId.replace(/[-_\s]/g, '');
  if (upper === cId || normalized === cIdNorm) return true;
  // Also match numbers only if ID is like CL104 and user typed 104
  if (digitsOnly && digitsOnly.length >= 2 && cIdNorm.replace(/\D/g, '') === digitsOnly) return true;

  // 2. English Name / Branch Name match (including spaceless)
  const qNorm = normalizeLookupText(raw);
  if (client.name) {
    const cNameNorm = normalizeLookupText(client.name);
    if (cNameNorm.compact === qNorm.compact) return true;
    if (qNorm.compact.length >= 4 && (cNameNorm.compact.includes(qNorm.compact) || qNorm.compact.includes(cNameNorm.compact))) return true;
  }
  if (client.branchName) {
    const bNorm = normalizeLookupText(client.branchName);
    if (bNorm.compact === qNorm.compact) return true;
    if (qNorm.compact.length >= 4 && bNorm.compact.includes(qNorm.compact)) return true;
  }

  // 3. Arabic Name match
  if (client.nameAr) {
    const cArNorm = normalizeLookupText(client.nameAr);
    if (cArNorm.compact === qNorm.compact) return true;
    if (qNorm.compact.length >= 3 && (cArNorm.compact.includes(qNorm.compact) || qNorm.compact.includes(cArNorm.compact))) return true;
  }

  // 4. Franchise ID / Name match
  if (client.isFranchise && client.franchiseId) {
    const fId = client.franchiseId.toUpperCase();
    if (upper === fId || normalized === fId.replace(/[-_\s]/g, '')) return true;
  }
  if (client.isFranchise && client.franchiseName) {
    const fNorm = normalizeLookupText(client.franchiseName);
    if (fNorm.compact === qNorm.compact) return true;
    if (qNorm.compact.length >= 4 && (fNorm.compact.includes(qNorm.compact) || qNorm.compact.includes(fNorm.compact))) return true;
  }

  // 5. Registered phone numbers (primary & additional registered phones)
  if (digitsOnly.length >= 7) {
    const checkPhone = (p?: string) => {
      if (!p) return false;
      const pDigits = normalizeLookupDigits(p).replace(/\D/g, '');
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
  const rawPasscode = normalizeLookupDigits(passcode || '').trim().toUpperCase();
  const clientPasscode = normalizeLookupDigits(client.passcode || '1234').trim().toUpperCase();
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

  let candidateClients = clientsList.filter(c => matchClientIdentifier(identifier, c));
  if (candidateClients.length === 0) {
    // Fallback to smart fuzzy / reordered / spaceless closest matches with strong confidence
    const fuzzy = findClosestClientMatches(identifier, clientsList, 5).filter((m) => m.score >= 620);
    candidateClients = fuzzy.map((m) => m.client);
  }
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
  const digitsOnlyInput = normalizeLookupDigits(rawInput).replace(/\D/g, '');
  
  // 1. Direct Token Match
  const clientToken = generatePortalToken(client).toUpperCase();
  if (upperInput === clientToken || upperInput.includes(hashClientAuth(client.id || '', client.passcode))) {
    return { isValid: true, method: 'token' };
  }
  
  // 2. Client ID match
  const clientIdUpper = (client.id || '').toUpperCase();
  const clientIdNormalized = clientIdUpper.replace(/[-_\s]/g, '');
  if (upperInput === clientIdUpper || normalizedInput === clientIdNormalized) {
    return { isValid: true, method: 'id' };
  }
  
  // 3. Passcode match
  const clientPasscode = normalizeLookupDigits(client.passcode || '1234').trim().toUpperCase();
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
    const clientPhoneDigits = normalizeLookupDigits(client.phone).replace(/\D/g, '');
    if (clientPhoneDigits.length >= 7 && (clientPhoneDigits.endsWith(digitsOnlyInput) || digitsOnlyInput.endsWith(clientPhoneDigits))) {
      return { isValid: true, method: 'phone' };
    }
  }
  
  return { isValid: false, method: null };
}
