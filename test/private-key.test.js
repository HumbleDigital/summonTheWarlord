// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, test } from "@jest/globals";
import bs58 from "bs58";
import {
  createSignerFromSecretKey,
  deriveAddress,
  loadKeyPairSigner,
  normalizePrivateKeyInput,
  parsePrivateKeyToSecretKey,
  validatePrivateKeyInput,
  wipeBytes,
  PrivateKeyFormatError,
} from "../lib/privateKey.js";
import { generateTestKey } from "./helpers/keys.js";

/** Build a 64-byte secret whose pubkey half does not match the seed half. */
function invalid64ByteKeypairBytes() {
  const a = generateTestKey().secretKey;
  const b = generateTestKey().secretKey;
  const bad = new Uint8Array(64);
  bad.set(a.slice(0, 32), 0);
  bad.set(b.slice(32), 32);
  return bad;
}

describe("validatePrivateKeyInput", () => {
  test("accepts base58 64-byte secret key", async () => {
    const encoded = bs58.encode(generateTestKey().secretKey);
    expect((await validatePrivateKeyInput(encoded)).ok).toBe(true);
  });

  test("accepts Base58 32-byte seed", async () => {
    const encoded = bs58.encode(generateTestKey().seed);
    expect((await validatePrivateKeyInput(encoded)).ok).toBe(true);
  });

  test("accepts JSON array of 64 bytes", async () => {
    const json = JSON.stringify(Array.from(generateTestKey().secretKey));
    expect((await validatePrivateKeyInput(json)).ok).toBe(true);
  });

  test("accepts JSON array of 32-byte seed", async () => {
    const json = JSON.stringify(Array.from(generateTestKey().seed));
    expect((await validatePrivateKeyInput(json)).ok).toBe(true);
  });

  test("rejects empty / whitespace", async () => {
    expect((await validatePrivateKeyInput("")).ok).toBe(false);
    expect((await validatePrivateKeyInput("   ")).ok).toBe(false);
  });

  test("rejects random strings and wrong-length arrays", async () => {
    expect((await validatePrivateKeyInput("not-a-key")).ok).toBe(false);
    expect((await validatePrivateKeyInput("[1,2,3]")).ok).toBe(false);
  });

  test("rejects invalid 64-byte keypair (JSON and Base58)", async () => {
    const bad = invalid64ByteKeypairBytes();
    expect((await validatePrivateKeyInput(JSON.stringify(Array.from(bad)))).ok).toBe(false);
    expect((await validatePrivateKeyInput(bs58.encode(bad))).ok).toBe(false);
  });

  test("error messages never echo the secret material", async () => {
    const secret = bs58.encode(generateTestKey().secretKey);
    const bad = `${secret.slice(0, 10)}!!!`;
    const result = await validatePrivateKeyInput(bad);
    expect(result.ok).toBe(false);
    expect(result.error).not.toContain(bad);
    expect(result.error).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{40,}/);
  });
});

describe("parsePrivateKeyToSecretKey", () => {
  test("round-trips base58 64-byte secretKey", async () => {
    const key = generateTestKey();
    const bytes = await parsePrivateKeyToSecretKey(bs58.encode(key.secretKey));
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(64);
    expect(Buffer.from(bytes).equals(Buffer.from(key.secretKey))).toBe(true);
  });

  test("round-trips JSON 64-byte secretKey", async () => {
    const key = generateTestKey();
    const bytes = await parsePrivateKeyToSecretKey(JSON.stringify(Array.from(key.secretKey)));
    expect(bytes.length).toBe(64);
    expect(Buffer.from(bytes).equals(Buffer.from(key.secretKey))).toBe(true);
  });

  test("expands Base58 32-byte seed to the matching 64-byte secretKey", async () => {
    const key = generateTestKey();
    const bytes = await parsePrivateKeyToSecretKey(bs58.encode(key.seed));
    expect(bytes.length).toBe(64);
    expect(Buffer.from(bytes).equals(Buffer.from(key.secretKey))).toBe(true);
  });

  test("expands JSON 32-byte seed to the matching 64-byte secretKey", async () => {
    const key = generateTestKey();
    const bytes = await parsePrivateKeyToSecretKey(JSON.stringify(Array.from(key.seed)));
    expect(Buffer.from(bytes).equals(Buffer.from(key.secretKey))).toBe(true);
  });

  test("rejects invalid 64-byte keypair for JSON encoding", async () => {
    const json = JSON.stringify(Array.from(invalid64ByteKeypairBytes()));
    await expect(parsePrivateKeyToSecretKey(json)).rejects.toThrow(PrivateKeyFormatError);
  });

  test("rejects invalid 64-byte keypair for Base58 encoding", async () => {
    const encoded = bs58.encode(invalid64ByteKeypairBytes());
    await expect(parsePrivateKeyToSecretKey(encoded)).rejects.toThrow(PrivateKeyFormatError);
  });

  test("throws PrivateKeyFormatError for invalid input", async () => {
    await expect(parsePrivateKeyToSecretKey("nope")).rejects.toThrow(PrivateKeyFormatError);
  });

  test("throws PrivateKeyFormatError for empty input", async () => {
    await expect(parsePrivateKeyToSecretKey("")).rejects.toThrow(PrivateKeyFormatError);
    await expect(parsePrivateKeyToSecretKey("   ")).rejects.toThrow(PrivateKeyFormatError);
  });
});

describe("Kit signer", () => {
  test("loadKeyPairSigner derives the wallet address", async () => {
    const key = generateTestKey();
    const signer = await loadKeyPairSigner(bs58.encode(key.secretKey));
    expect(signer.address).toBe(key.address);
    expect(await deriveAddress(JSON.stringify(Array.from(key.seed)))).toBe(key.address);
  });

  test("createSignerFromSecretKey wipes the raw bytes and can still sign", async () => {
    const key = generateTestKey();
    const secretBytes = Uint8Array.from(key.secretKey);
    const signer = await createSignerFromSecretKey(secretBytes);
    expect(secretBytes.every((b) => b === 0)).toBe(true);

    const message = new TextEncoder().encode("summon");
    const signature = new Uint8Array(
      await crypto.subtle.sign("Ed25519", signer.keyPair.privateKey, message)
    );
    const publicKey = await crypto.subtle.importKey("raw", key.publicKey, "Ed25519", false, ["verify"]);
    expect(await crypto.subtle.verify("Ed25519", publicKey, signature, message)).toBe(true);
  });

  test("createSignerFromSecretKey rejects mismatched halves and still wipes", async () => {
    const bad = invalid64ByteKeypairBytes();
    await expect(createSignerFromSecretKey(bad)).rejects.toThrow(PrivateKeyFormatError);
    expect(bad.every((b) => b === 0)).toBe(true);
  });
});

describe("wipeBytes", () => {
  test("zeros the buffer", () => {
    const buf = new Uint8Array([1, 2, 3, 4, 5]);
    wipeBytes(buf);
    expect(Array.from(buf)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("normalizePrivateKeyInput", () => {
  test("trims whitespace only", () => {
    expect(normalizePrivateKeyInput("  abc  ")).toBe("abc");
  });
});
