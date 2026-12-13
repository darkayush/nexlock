// Where encrypted file contents live. Two backends:
//   db: Postgres (FileBlob.data). Zero setup; fine for small vaults and demos.
//   s3: any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO, ...). The browser
//       uploads and downloads directly with short-lived pre-signed URLs, so file
//       bytes never pass through this server.
// Either way, only ciphertext is stored: files are encrypted in the browser.
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';

const URL_TTL_SECONDS = 5 * 60;

const s3Config = config.files.s3;
const client = s3Config
  ? new S3Client({
      region: s3Config.region,
      ...(s3Config.endpoint ? { endpoint: s3Config.endpoint, forcePathStyle: true } : {}),
      credentials: { accessKeyId: s3Config.accessKeyId, secretAccessKey: s3Config.secretAccessKey },
    })
  : null;

export const storageKind: 'db' | 's3' = client ? 's3' : 'db';

const objectKey = (blobId: string) => `nexlock-files/${blobId}`;

export async function presignUpload(blobId: string, size: number): Promise<string> {
  return getSignedUrl(
    client!,
    new PutObjectCommand({
      Bucket: s3Config!.bucket,
      Key: objectKey(blobId),
      ContentLength: size,
      ContentType: 'application/octet-stream',
    }),
    { expiresIn: URL_TTL_SECONDS }
  );
}

export async function presignDownload(blobId: string): Promise<string> {
  return getSignedUrl(client!, new GetObjectCommand({ Bucket: s3Config!.bucket, Key: objectKey(blobId) }), {
    expiresIn: URL_TTL_SECONDS,
  });
}

/** Size of the uploaded object, or null if it isn't there. */
export async function uploadedSize(blobId: string): Promise<number | null> {
  try {
    const head = await client!.send(new HeadObjectCommand({ Bucket: s3Config!.bucket, Key: objectKey(blobId) }));
    return head.ContentLength ?? null;
  } catch {
    return null;
  }
}

export async function deleteObject(blobId: string): Promise<void> {
  if (!client) return;
  await client.send(new DeleteObjectCommand({ Bucket: s3Config!.bucket, Key: objectKey(blobId) })).catch(err => {
    console.error('S3 delete failed for', blobId, err?.name || err);
  });
}
