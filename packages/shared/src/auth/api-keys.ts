import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const PUBLIC_KEY_PREFIX = "pk-rea-";
export const SECRET_KEY_PREFIX = "sk-rea-";

const PUBLIC_KEY_REGEX = /^pk-rea-[a-zA-Z0-9_-]{8,}$/;
const SECRET_KEY_REGEX = /^sk-rea-[a-zA-Z0-9_-]{12,}$/;

export interface GeneratedApiKeyPair {
  publicKey: string;
  secretKey: string;
  secretKeySha256: string;
  displaySecretKey: string;
}

export interface ParsedAuthorization {
  scheme: "bearer" | "basic";
  publicKey?: string;
  secretKey: string;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function isValidPublicKeyFormat(key: string): boolean {
  return PUBLIC_KEY_REGEX.test(key);
}

export function isValidSecretKeyFormat(key: string): boolean {
  return SECRET_KEY_REGEX.test(key);
}

export function maskSecretKey(secretKey: string): string {
  const suffix = secretKey.slice(-4);
  return `${SECRET_KEY_PREFIX}...${suffix}`;
}

export function generateApiKeyPair(): GeneratedApiKeyPair {
  const publicKey = `${PUBLIC_KEY_PREFIX}${randomBytes(12).toString("hex")}`;
  const secretKey = `${SECRET_KEY_PREFIX}${randomBytes(16).toString("hex")}`;
  return {
    publicKey,
    secretKey,
    secretKeySha256: sha256Hex(secretKey),
    displaySecretKey: maskSecretKey(secretKey),
  };
}

/**
 * Constant-time comparison of a raw secret key against its stored SHA-256 hex digest.
 */
export function verifySecretKeyHash(secretKey: string, expectedSha256Hex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expectedSha256Hex)) {
    return false;
  }
  const actualBuf = Buffer.from(sha256Hex(secretKey), "hex");
  const expectedBuf = Buffer.from(expectedSha256Hex.toLowerCase(), "hex");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Parses `Authorization: Bearer <sk-rea-...>` or `Authorization: Basic base64(pk-rea-...:sk-rea-...)`.
 */
export function parseAuthorizationHeader(headerValue: string | undefined | null): ParsedAuthorization | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx <= 0) return null;

  const scheme = trimmed.slice(0, spaceIdx).toLowerCase();
  const credentials = trimmed.slice(spaceIdx + 1).trim();
  if (!credentials) return null;

  if (scheme === "bearer") {
    if (!isValidSecretKeyFormat(credentials)) {
      return null;
    }
    return {
      scheme: "bearer",
      secretKey: credentials,
    };
  }

  if (scheme === "basic") {
    let decoded: string;
    try {
      decoded = Buffer.from(credentials, "base64").toString("utf8");
    } catch {
      return null;
    }
    const colonIdx = decoded.indexOf(":");
    if (colonIdx === -1) {
      return isValidSecretKeyFormat(decoded)
        ? { scheme: "basic", secretKey: decoded }
        : null;
    }
    const publicPart = decoded.slice(0, colonIdx);
    const secretPart = decoded.slice(colonIdx + 1);
    if (!isValidSecretKeyFormat(secretPart)) {
      return null;
    }
    if (publicPart.length > 0 && !isValidPublicKeyFormat(publicPart)) {
      return null;
    }
    return publicPart.length > 0
      ? { scheme: "basic", publicKey: publicPart, secretKey: secretPart }
      : { scheme: "basic", secretKey: secretPart };
  }

  return null;
}
