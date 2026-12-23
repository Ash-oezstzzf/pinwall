// Random identifiers from the Web Crypto API. Base58 (no 0/O/I/l) so they read well in links.
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const LIMIT = 256 - (256 % ALPHABET.length); // reject bytes above this to avoid modulo bias

export function randomId(length = 12): string {
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < LIMIT && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** Board ids appear in the path; the encryption key lives in the URL fragment and never reaches a server. */
export const BOARD_ID_LENGTH = 12;
export const BOARD_KEY_LENGTH = 22; // about 128 bits

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

export function isBoardId(value: string | null | undefined): value is string {
  return !!value && value.length === BOARD_ID_LENGTH && BASE58.test(value);
}

export function isBoardKey(value: string | null | undefined): value is string {
  return !!value && value.length === BOARD_KEY_LENGTH && BASE58.test(value);
}

/**
 * Column, note and presence ids are short base58 strings this app makes with randomId. Anything
 * else in those places came from a peer that does not run this code, and is skipped.
 */
export function isItemId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 16 && BASE58.test(value);
}
