import type { State } from "./payroll";
const enc = new TextEncoder();
const prefix = (user: string) => "wms:v1:" + user + ":";
export function list(user: string) {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix(user)))
    .sort()
    .reverse();
}
async function derive(pass: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function save(
  user: string,
  pass: string,
  state: State,
  label: string,
) {
  if (pass.length < 8) throw Error("Нужно минимум 8 символов");
  const id = prefix(user) + new Date().toISOString() + " / " + label;
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(id) },
    await derive(pass, salt),
    enc.encode(JSON.stringify(state)),
  );
  const base = await new Promise<string>((ok, bad) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(",")[1]);
    reader.onerror = bad;
    reader.readAsDataURL(new Blob([salt, iv, buf]));
  });
  localStorage.setItem(id, base);
}
export async function restore(id: string, pass: string) {
  const bytes = Uint8Array.from(atob(localStorage.getItem(id) || ""), (c) =>
    c.charCodeAt(0),
  );
  const raw = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.slice(16, 28),
      additionalData: enc.encode(id),
    },
    await derive(pass, bytes.slice(0, 16)),
    bytes.slice(28),
  );
  return JSON.parse(new TextDecoder().decode(raw)) as State;
}
