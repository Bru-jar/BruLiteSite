import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { get, put } from "@vercel/blob";

// The marketplace deals only in private, immutable packages. Installer management
// runs outside the website with a separate bucket and a separate credential.
export interface PackageStore {
  read(path: string, signal?: AbortSignal): Promise<ReadableStream<Uint8Array> | null>;
  create(path: string, bytes: Buffer): Promise<void>;
}

function blobStore(): PackageStore {
  const token = process.env.MATRIX_PACKAGE_READ_WRITE_TOKEN?.trim();
  const storeId = (value?: string) => /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(value?.trim() ?? "")?.[1].toLowerCase();
  if (!token || !storeId(token) || storeId(token) === storeId(process.env.BLOB_READ_WRITE_TOKEN))
    throw new Error("Missing private package store.");
  return {
    async read(path, signal) {
      const object = await get(path, { token, access: "private", useCache: false, abortSignal: signal });
      return object?.statusCode === 200 ? object.stream : null;
    },
    async create(path, bytes) {
      await put(path, bytes, { token, access: "private", addRandomSuffix: false,
        allowOverwrite: false, contentType: "application/octet-stream" });
    },
  };
}

const bucket = "matrix-packages";
let client: S3Client | undefined;

function r2Store(): PackageStore {
  const account = process.env.MATRIX_R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.MATRIX_R2_PACKAGES_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.MATRIX_R2_PACKAGES_SECRET_ACCESS_KEY?.trim();
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !accessKeyId || !secretAccessKey)
    throw new Error("Missing R2 package configuration.");
  const s3 = () => client ??= new S3Client({
    region: "auto", endpoint: `https://${account}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: "WHEN_REQUIRED",
  });
  return {
    async read(path, signal) {
      const object = await s3().send(new GetObjectCommand({ Bucket: bucket, Key: path }), { abortSignal: signal });
      return object.Body?.transformToWebStream() ?? null;
    },
    async create(path, bytes) {
      await s3().send(new PutObjectCommand({
        Bucket: bucket, Key: path, Body: bytes, IfNoneMatch: "*",
        ContentType: "application/octet-stream", CacheControl: "private, no-store",
      }));
    },
  };
}

export function packageStore(): PackageStore {
  switch (process.env.MATRIX_SCRIPT_STORAGE?.trim()) {
    case "r2": return r2Store();
    case undefined: case "": case "blob": return blobStore();
    default: throw new Error("Unknown Matrix package store.");
  }
}
