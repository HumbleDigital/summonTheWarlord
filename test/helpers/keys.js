// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { generateKeyPairSync } from "node:crypto";
import bs58 from "bs58";

/**
 * Independent Ed25519 key fixture (node:crypto, not @solana/kit) so tests can
 * check our Kit-based parsing against a second implementation.
 */
export function generateTestKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = Buffer.from(privateKey.export({ format: "jwk" }).d, "base64url");
  const pub = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url");
  const secretKey = new Uint8Array(64);
  secretKey.set(seed, 0);
  secretKey.set(pub, 32);
  return {
    seed: Uint8Array.from(seed),
    publicKey: Uint8Array.from(pub),
    secretKey,
    address: bs58.encode(pub),
  };
}
