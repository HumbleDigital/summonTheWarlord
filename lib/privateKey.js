import bs58 from "bs58";
import {
  createKeyPairFromBytes,
  createKeyPairFromPrivateKeyBytes,
  createKeyPairSignerFromBytes,
} from "@solana/kit";
import { AppError } from "./errors.js";

export class PrivateKeyFormatError extends AppError {}

const EMPTY_KEY_MSG =
  "No private key provided. Paste a Base58 string or JSON byte array.";

export function normalizePrivateKeyInput(secret) {
  return String(secret ?? "").trim();
}

function isValidByteArray(arr) {
  return Array.isArray(arr)
    && (arr.length === 32 || arr.length === 64)
    && arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

/**
 * Expand a 32-byte seed or verify a 64-byte secret (public half must match the
 * seed half), always returning a 64-byte secretKey. Uses WebCrypto Ed25519 via
 * @solana/kit. Wraps crypto failures as PrivateKeyFormatError.
 * @param {Uint8Array} bytes temporary buffer owned by the caller of this module
 * @returns {Promise<Uint8Array>}
 */
async function secretKeyFromBytes(bytes) {
  try {
    if (bytes.length === 32) {
      const { publicKey } = await createKeyPairFromPrivateKeyBytes(bytes);
      const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
      const secretKey = new Uint8Array(64);
      secretKey.set(bytes, 0);
      secretKey.set(publicBytes, 32);
      wipeBytes(bytes);
      return secretKey;
    }
    // Throws when the public-key half does not match the seed half.
    await createKeyPairFromBytes(bytes);
    return bytes;
  } catch (err) {
    wipeBytes(bytes);
    throw new PrivateKeyFormatError("Invalid private key material.", { cause: err });
  }
}

/**
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function validatePrivateKeyInput(secret) {
  const normalized = normalizePrivateKeyInput(secret);
  if (!normalized) {
    return { ok: false, error: EMPTY_KEY_MSG };
  }
  let parsed;
  try {
    parsed = await parsePrivateKeyToSecretKey(normalized);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Invalid private key format. Expected Base58 secret key or JSON array of 32 or 64 bytes.",
    };
  } finally {
    if (parsed) wipeBytes(parsed);
  }
}

/**
 * Returns a fresh 64-byte secretKey (seed || public key). The caller owns the
 * buffer and should wipe it once done; createSignerFromSecretKey does that.
 * @returns {Promise<Uint8Array>}
 */
export async function parsePrivateKeyToSecretKey(secret) {
  const normalized = normalizePrivateKeyInput(secret);
  if (!normalized) {
    throw new PrivateKeyFormatError(EMPTY_KEY_MSG);
  }

  if (normalized.startsWith("[")) {
    let arr;
    try {
      arr = JSON.parse(normalized);
    } catch (err) {
      throw new PrivateKeyFormatError("Invalid private key JSON array.", { cause: err });
    }
    if (!isValidByteArray(arr)) {
      throw new PrivateKeyFormatError("Invalid private key byte array length or values.");
    }
    const bytes = Uint8Array.from(arr);
    arr.fill(0);
    return secretKeyFromBytes(bytes);
  }

  let decoded;
  try {
    decoded = bs58.decode(normalized);
  } catch (err) {
    throw new PrivateKeyFormatError("Invalid Base58 private key.", { cause: err });
  }
  if (decoded.length === 32 || decoded.length === 64) {
    const bytes = Uint8Array.from(decoded);
    wipeBytes(decoded);
    return secretKeyFromBytes(bytes);
  }
  wipeBytes(decoded);
  throw new PrivateKeyFormatError("Invalid private key length after Base58 decode.");
}

/**
 * Build a Kit KeyPairSigner from a 64-byte secretKey, then wipe the input.
 * WebCrypto copies the key into a non-extractable CryptoKey, so the raw bytes
 * are not needed after this call.
 * @param {Uint8Array} secretKey
 */
export async function createSignerFromSecretKey(secretKey) {
  try {
    return await createKeyPairSignerFromBytes(secretKey);
  } catch (err) {
    throw new PrivateKeyFormatError("Invalid private key material.", { cause: err });
  } finally {
    wipeBytes(secretKey);
  }
}

/** Parse a stored private key string into a Kit KeyPairSigner. */
export async function loadKeyPairSigner(secret) {
  return createSignerFromSecretKey(await parsePrivateKeyToSecretKey(secret));
}

/** Base58 wallet address for a stored private key string. */
export async function deriveAddress(secret) {
  const signer = await loadKeyPairSigner(secret);
  return signer.address;
}

/** Best-effort wipe of a Uint8Array holding key material. */
export function wipeBytes(bytes) {
  if (bytes && bytes.fill) {
    bytes.fill(0);
  }
}
