const PREFIX = "enc:";

function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const text = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(text.length));
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}

async function importKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", base64ToBytes(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function sealSecret(plain: string, keyRaw: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await importKey(keyRaw);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)),
  );
  return `${PREFIX}${bytesToBase64(iv)}.${bytesToBase64(cipher)}`;
}

export async function openSecret(stored: string, keyRaw: string): Promise<string> {
  if (!stored.startsWith(PREFIX)) return stored;
  const [ivText, cipherText] = stored.slice(PREFIX.length).split(".");
  if (!ivText || !cipherText) return "";
  const key = await importKey(keyRaw);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivText) },
    key,
    base64ToBytes(cipherText),
  );
  return new TextDecoder().decode(plain);
}

export function freshDataKey(): string {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
}

export function isSealed(stored: string): boolean {
  return stored.startsWith(PREFIX);
}
