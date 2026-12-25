import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Local-only AES-256-GCM vault for broker credentials.
 * Keys never leave this machine: the master 32-byte key is stored in
 * `<dataDir>/.vault-key` (chmod 0600 on POSIX, excluded from git & backups).
 */
export class LocalSecretVault {
  private readonly key: Buffer;

  constructor(dataDir: string) {
    const keyPath = join(dataDir, ".vault-key");
    if (existsSync(keyPath)) {
      const hex = readFileSync(keyPath, "utf8").trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        this.key = Buffer.from(hex, "hex");
        return;
      }
    }
    this.key = randomBytes(32);
    writeFileSync(keyPath, this.key.toString("hex"), { encoding: "utf8", mode: 0o600 });
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      // chmod may be a no-op on Windows
    }
  }

  encryptJson(payload: Record<string, string>): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
  }

  decryptJson(blob: string): Record<string, string> {
    const parts = blob.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") {
      throw new Error("Invalid encrypted credential envelope");
    }
    const iv = Buffer.from(parts[1]!, "base64");
    const tag = Buffer.from(parts[2]!, "base64");
    const ciphertext = Buffer.from(parts[3]!, "base64");
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(plaintext) as Record<string, string>;
  }
}

export function maskSecret(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (trimmed.length <= 4) return "****";
  return `${trimmed.slice(0, 2)}${"*".repeat(Math.min(8, Math.max(4, trimmed.length - 6)))}${trimmed.slice(-4)}`;
}

export function maskCredentialRecord(creds: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(creds)) {
    const lower = k.toLowerCase();
    const isPublic = lower.includes("wallet") || lower.includes("address") || lower.includes("accountid") || lower.includes("environment") || lower.includes("username");
    out[k] = isPublic ? v : maskSecret(v);
  }
  return out;
}
