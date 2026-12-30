import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const globalForS3 = globalThis as unknown as { s3Client?: S3Client };

function getMinioConfig() {
  const endpoint = process.env.MINIO_ENDPOINT || process.env.STORAGE_ENDPOINT;
  const accessKeyId =
    process.env.MINIO_ACCESS_KEY || process.env.STORAGE_ACCESS_KEY;
  const secretAccessKey =
    process.env.MINIO_SECRET_KEY || process.env.STORAGE_SECRET_KEY;
  const bucket =
    process.env.MINIO_BUCKET || process.env.STORAGE_BUCKET || "craftlife";
  const publicUrl = (
    process.env.MINIO_PUBLIC_URL ||
    process.env.CDN_URL ||
    endpoint ||
    ""
  ).replace(/\/+$/, "");

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return { endpoint, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function isMinioConfigured(): boolean {
  return getMinioConfig() !== null;
}

function getS3Client(): {
  client: S3Client;
  bucket: string;
  publicUrl: string;
} | null {
  const cfg = getMinioConfig();
  if (!cfg) return null;

  if (!globalForS3.s3Client) {
    globalForS3.s3Client = new S3Client({
      endpoint: cfg.endpoint,
      region:
        process.env.MINIO_REGION || process.env.STORAGE_REGION || "us-east-1",
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }

  return {
    client: globalForS3.s3Client,
    bucket: cfg.bucket,
    publicUrl: cfg.publicUrl,
  };
}

let bucketChecked = false;

async function ensureBucket(client: S3Client, bucket: string): Promise<void> {
  if (bucketChecked) return;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
  bucketChecked = true;
}

export async function uploadToMinio(
  key: string,
  body: Buffer,
  contentType: string
): Promise<string> {
  const s3 = getS3Client();
  if (!s3) {
    throw new Error("MinIO is not configured.");
  }

  await ensureBucket(s3.client, s3.bucket);
  await s3.client.send(
    new PutObjectCommand({
      Bucket: s3.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );

  return `${s3.publicUrl}/${s3.bucket}/${key}`;
}
