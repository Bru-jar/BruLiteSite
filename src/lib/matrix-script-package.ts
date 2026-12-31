import { createHash, createPublicKey, verify } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";

export const jarLimit = 2_000_000;
export const manifestLimit = 16_384;
export const uploadLimit = 3_000_000;
export const scriptEntries = {
  mining: "example.matrix.MiningScript",
  "motherlode-mine": "example.matrix.MotherlodeMineScript",
  woodcutting: "example.matrix.WoodcuttingScript",
  thieving: "example.matrix.ThievingScript",
  "account-builder": "example.matrix.AccountBuilderScript",
  wintertodt: "example.matrix.WintertodtScript",
} as const;
export const candidateScripts = ["account-builder", "woodcutting", "mining"] as const;
export function isCandidateScript(value: unknown) {
  return candidateScripts.some(id => id === value);
}

export type QuestId = `quest-${number}`;
export type ScriptId = keyof typeof scriptEntries | QuestId;
export function isQuest(value: unknown): value is QuestId {
  return typeof value === "string" && /^quest-(0|[1-9][0-9]{0,8})$/.test(value);
}
export const sdkCompatibility = "matrix-script-sdk-1";
export const versionPattern = /^[0-9]{1,6}(\.[0-9]{1,6}){2}$/;
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function isScript(value: unknown): value is ScriptId {
  return typeof value === "string" && (Object.hasOwn(scriptEntries, value) || isQuest(value));
}

export function packagePath(namespace: string, script: ScriptId, version: string, digest: string) {
  if (!/^[a-z0-9-]{1,40}$/.test(namespace) || !isScript(script) || !versionPattern.test(version) ||
      !/^[0-9a-f]{64}$/.test(digest)) throw new Error("Invalid script object identity.");
  return `matrix/script-market/${namespace}/${script}/${version}/${digest}/script.jar`;
}

export function compatible(launcher: string, minimum: string) {
  if (!versionPattern.test(launcher) || !versionPattern.test(minimum)) return false;
  const actual = launcher.split(".").map(Number);
  const required = minimum.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== required[i]) return actual[i] > required[i];
  }
  return true;
}

export function readScriptManifest(bytes: Buffer, signature: string, publicKey: string) {
  if (bytes.length > manifestLimit || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) throw new Error("Invalid signature.");
  const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, bytes, key, Buffer.from(signature, "base64"))) {
    throw new Error("Script publisher signature did not verify.");
  }
  const raw = bytes.toString("utf8");
  const match = /^MATRIX-SCRIPT-PACKAGE-1\nkeyId=matrix-script-1\nscript=([a-z]+(?:-[a-z0-9]+)*)\nversion=([0-9.]+)\nsize=([1-9][0-9]{0,6})\nsha256=([0-9a-f]{64})\nentry=([A-Za-z.]+)\njava=24\nlauncher=([0-9.]+)\nsdk=matrix-script-sdk-1\n$/.exec(raw);
  if (!match || match[0] !== raw) throw new Error("Invalid script manifest.");
  const [, script, version, sizeText, digest, entry, launcher] = match;
  const size = Number(sizeText);
  if (!isScript(script) || entry !== (isQuest(script) ? "example.matrix.QuestScript" : scriptEntries[script]) || !versionPattern.test(version) ||
      !versionPattern.test(launcher) || size > jarLimit) throw new Error("Unsupported script package.");
  return { raw, script, version, size, digest, entry, launcher, manifestDigest: sha256(bytes) };
}

export function verifyScriptJar(jar: Buffer, manifest: ReturnType<typeof readScriptManifest>) {
  if (jar.length !== manifest.size || sha256(jar) !== manifest.digest) throw new Error("Script size or digest differs.");
  // The release builder emits ordinary single-disk JARs with no archive comment.
  const end = jar.length - 22;
  const invalid = () => new Error("Unsupported or unsafe script archive.");
  if (end < 0 || jar.readUInt32LE(end) !== 0x06054b50 || jar.readUInt32LE(end + 4) !== 0 ||
      jar.readUInt16LE(end + 20) !== 0) throw invalid();
  const count = jar.readUInt16LE(end + 10);
  const central = jar.readUInt32LE(end + 16);
  if (count < 1 || count > 256 || count !== jar.readUInt16LE(end + 8) ||
      central + jar.readUInt32LE(end + 12) !== end) throw invalid();
  const names = new Set<string>();
  let expanded = 0;
  let offset = central;
  let localEnd = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || jar.readUInt32LE(offset) !== 0x02014b50) throw invalid();
    const flags = jar.readUInt16LE(offset + 8);
    const method = jar.readUInt16LE(offset + 10);
    const checksum = jar.readUInt32LE(offset + 16);
    const packed = jar.readUInt32LE(offset + 20);
    const size = jar.readUInt32LE(offset + 24);
    const length = jar.readUInt16LE(offset + 28);
    const next = offset + 46 + length + jar.readUInt16LE(offset + 30) + jar.readUInt16LE(offset + 32);
    const local = jar.readUInt32LE(offset + 42);
    expanded += size;
    if (next > end || expanded > 8_000_000 || local !== localEnd || local + 30 > central ||
        (flags & ~0x808) !== 0 || ![0, 8].includes(method) || jar.readUInt32LE(local) !== 0x04034b50 ||
        jar.readUInt16LE(local + 6) !== flags || jar.readUInt16LE(local + 8) !== method ||
        jar.readUInt16LE(local + 26) !== length) throw invalid();
    const name = jar.toString("ascii", offset + 46, offset + 46 + length);
    if (!/^(?:META-INF\/(?:MANIFEST\.MF)?|example\/(?:matrix\/(?:[A-Za-z0-9_$]+\.class)?)?)$/.test(name) ||
        names.has(name) || !jar.subarray(offset + 46, offset + 46 + length)
          .equals(jar.subarray(local + 30, local + 30 + length))) throw invalid();
    names.add(name);
    const start = local + 30 + length + jar.readUInt16LE(local + 28);
    const dataEnd = start + packed;
    localEnd = dataEnd + ((flags & 8) === 0 ? 0 : 16);
    if (localEnd > central || ((flags & 8) !== 0 && (jar.readUInt32LE(dataEnd) !== 0x08074b50 ||
        jar.readUInt32LE(dataEnd + 4) !== checksum || jar.readUInt32LE(dataEnd + 8) !== packed ||
        jar.readUInt32LE(dataEnd + 12) !== size))) throw invalid();
    if ((flags & 8) === 0 && (jar.readUInt32LE(local + 14) !== checksum ||
        jar.readUInt32LE(local + 18) !== packed || jar.readUInt32LE(local + 22) !== size)) throw invalid();
    const compressed = jar.subarray(start, dataEnd);
    const contents = method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.max(1, size) });
    if (contents.length !== size || crc32(contents) !== checksum || (name.endsWith("/") && size !== 0)) throw invalid();
    if (name === "META-INF/MANIFEST.MF" &&
        !/^Manifest-Version: 1\.0\r?\n(?:Created-By: [^\r\n]+\r?\n)?\r?\n$/.test(contents.toString("utf8"))) throw invalid();
    if (name.endsWith(".class") && (size < 8 || contents.readUInt32BE(0) !== 0xcafebabe ||
        contents.readUInt32BE(4) !== 68)) throw invalid();
    offset = next;
  }
  if (offset !== end || localEnd !== central || !names.has(manifest.entry.replaceAll(".", "/") + ".class")) throw invalid();
}
