import { describe, expect, it } from "vitest";
import {
  generateApiKeyPair,
  isValidPublicKeyFormat,
  isValidSecretKeyFormat,
  maskSecretKey,
  parseAuthorizationHeader,
  sha256Hex,
  verifySecretKeyHash,
} from "../auth/api-keys.js";

describe("API key helpers", () => {
  it("generates valid pk-rea-* and sk-rea-* pairs with SHA-256 verification", () => {
    const pair = generateApiKeyPair();
    expect(isValidPublicKeyFormat(pair.publicKey)).toBe(true);
    expect(isValidSecretKeyFormat(pair.secretKey)).toBe(true);
    expect(pair.secretKeySha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pair.displaySecretKey).toBe(maskSecretKey(pair.secretKey));
    expect(pair.displaySecretKey.startsWith("sk-rea-...")).toBe(true);

    expect(verifySecretKeyHash(pair.secretKey, pair.secretKeySha256)).toBe(true);
    expect(verifySecretKeyHash(`${pair.secretKey}x`, pair.secretKeySha256)).toBe(false);
    expect(verifySecretKeyHash(pair.secretKey, "not-a-sha256")).toBe(false);
  });

  it("parses Bearer and Basic Authorization headers", () => {
    const pair = generateApiKeyPair();

    const bearer = parseAuthorizationHeader(`Bearer ${pair.secretKey}`);
    expect(bearer).toEqual({
      scheme: "bearer",
      secretKey: pair.secretKey,
    });

    const basicEncoded = Buffer.from(`${pair.publicKey}:${pair.secretKey}`).toString("base64");
    const basic = parseAuthorizationHeader(`Basic ${basicEncoded}`);
    expect(basic).toEqual({
      scheme: "basic",
      publicKey: pair.publicKey,
      secretKey: pair.secretKey,
    });

    expect(parseAuthorizationHeader("Bearer invalid-key")).toBeNull();
    expect(parseAuthorizationHeader("Digest abc")).toBeNull();
    expect(parseAuthorizationHeader(undefined)).toBeNull();
  });

  it("produces deterministic SHA-256 hex digests", () => {
    expect(sha256Hex("sk-rea-test-key")).toBe(sha256Hex("sk-rea-test-key"));
    expect(sha256Hex("sk-rea-test-key")).not.toBe(sha256Hex("sk-rea-other-key"));
  });
});
