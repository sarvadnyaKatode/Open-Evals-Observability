import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { loadStorageEnv } from "./env.js";

export interface MinioConfig {
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucket?: string;
  region?: string;
}

export function createS3Client(config: MinioConfig = {}): S3Client {
  const env = loadStorageEnv();
  return new S3Client({
    region: config.region ?? "us-east-1",
    endpoint: config.endpoint ?? env.MINIO_ENDPOINT,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId ?? env.MINIO_ROOT_USER,
      secretAccessKey: config.secretAccessKey ?? env.MINIO_ROOT_PASSWORD,
    },
  });
}

export class MinioBlobStore {
  readonly client: S3Client;
  readonly bucket: string;

  constructor(config: MinioConfig = {}) {
    const env = loadStorageEnv();
    this.client = createS3Client(config);
    this.bucket = config.bucket ?? env.MINIO_BUCKET;
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType = "application/octet-stream",
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async putJson(key: string, payload: unknown): Promise<void> {
    await this.putObject(key, JSON.stringify(payload), "application/json");
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
    if (!response.Body) {
      throw new Error(`Empty S3 body for key "${key}"`);
    }
    const bytes = await response.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async getObjectJson<T>(key: string): Promise<T> {
    const buf = await this.getObjectBuffer(key);
    return JSON.parse(buf.toString("utf8")) as T;
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  async close(): Promise<void> {
    this.client.destroy();
  }
}
