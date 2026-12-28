import { safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { ensureDataDirs } from "./paths";

/** Tokens of this run. Also all there is when the computer cannot encrypt: then sign in again after a restart. */
const memory = new Map<string, string | null>();

function file(app: string): string {
  if (!/^[a-z]{1,20}$/.test(app)) throw new Error("Unknown app");
  return path.join(ensureDataDirs().root, `session-${app}.bin`);
}

export async function getSessionToken(app: string): Promise<string | null> {
  const name = file(app);
  const known = memory.get(app);
  if (known !== undefined) return known;
  try {
    return safeStorage.decryptString(await fs.readFile(name));
  } catch {
    return null; // never signed in, or the file is from another computer or user
  }
}

export async function setSessionToken(app: string, token: string | null): Promise<void> {
  const name = file(app);
  memory.set(app, token);
  if (!token || !safeStorage.isEncryptionAvailable()) return fs.rm(name, { force: true });
  // Written beside and renamed, so a power cut never leaves half a file.
  await fs.writeFile(`${name}.tmp`, safeStorage.encryptString(token));
  await fs.rename(`${name}.tmp`, name);
}
