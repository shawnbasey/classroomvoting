/** Room code generator/validator and SHA-256 host token derivation helpers. */
import { ROOM_ALPHABET, ROOM_CODE_RE } from './constants.mjs';

export function normalizeRoomCode(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

export function isValidRoomCode(raw) {
  return ROOM_CODE_RE.test(normalizeRoomCode(raw));
}

export function generateRoomCode(len = 4) {
  const length = Math.max(4, Math.min(8, Number(len) || 4));
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return out;
}

async function sha256Hex(payload) {
  const encoded = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveHostToken(roomCode, instructorPin) {
  const code = normalizeRoomCode(roomCode);
  const pin = String(instructorPin ?? '').trim();
  return sha256Hex(`classpulse-host-v1|${code}|${pin}`);
}

export async function deriveOwnerPinHash(instructorPin) {
  const pin = String(instructorPin ?? '').trim();
  return sha256Hex(`classpulse-owner-pin-v1|${pin}`);
}
