import { Injectable, Logger } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname, resolve, normalize } from 'node:path';
import { env } from '../env';

const LOCAL_ROOT = resolve(__dirname, '../../../../.uploads');

/**
 * Files go straight to Cloudflare R2 through signed URLs; keys are prefixed org/<orgId>/.
 * Without R2 credentials (local dev) the API stores files under .uploads/ with HMAC-signed URLs.
 */
@Injectable()
export class StorageService {
  private readonly log = new Logger('Storage');
  private readonly s3 =
    env.r2.accountId && env.r2.accessKeyId
      ? new S3Client({
          region: 'auto',
          endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
          credentials: { accessKeyId: env.r2.accessKeyId, secretAccessKey: env.r2.secretAccessKey },
        })
      : null;

  get mode() {
    return this.s3 ? 'r2' : 'local';
  }

  newKey(orgId: string, fileName: string): string {
    const ext = (fileName.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    return `org/${orgId}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${ext}`;
  }

  async uploadUrl(key: string, mime: string): Promise<{ url: string; method: 'PUT'; headers: Record<string, string> }> {
    if (this.s3) {
      const url = await getSignedUrl(this.s3, new PutObjectCommand({ Bucket: env.r2.bucket, Key: key, ContentType: mime }), { expiresIn: 600 });
      return { url, method: 'PUT', headers: { 'Content-Type': mime } };
    }
    const exp = Date.now() + 600_000;
    return { url: `/api/v1/files/local-upload?key=${encodeURIComponent(key)}&exp=${exp}&sig=${this.sign('put', key, exp)}`, method: 'PUT', headers: { 'Content-Type': mime } };
  }

  async downloadUrl(key: string | null | undefined, expiresIn = 3600): Promise<string | null> {
    if (!key) return null;
    if (/^https?:\/\//.test(key)) return key;
    if (this.s3) {
      return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: env.r2.bucket, Key: key }), { expiresIn });
    }
    const exp = Date.now() + expiresIn * 1000;
    return `/api/v1/files/local?key=${encodeURIComponent(key)}&exp=${exp}&sig=${this.sign('get', key, exp)}`;
  }

  async signMany<T extends { key: string }>(rows: T[]): Promise<(T & { url: string | null })[]> {
    return Promise.all(rows.map(async (r) => ({ ...r, url: await this.downloadUrl(r.key) })));
  }

  async getBytes(key: string): Promise<Buffer | null> {
    try {
      if (this.s3) {
        const out = await this.s3.send(new GetObjectCommand({ Bucket: env.r2.bucket, Key: key }));
        return Buffer.from(await out.Body!.transformToByteArray());
      }
      return await readFile(this.localPath(key));
    } catch {
      return null;
    }
  }

  // ---- local fallback ----
  sign(op: string, key: string, exp: number): string {
    return createHmac('sha256', env.authSecret).update(`${op}:${key}:${exp}`).digest('hex');
  }

  verify(op: string, key: string, exp: number, sig: string): boolean {
    if (!key || !sig || Date.now() > exp) return false;
    const expected = Buffer.from(this.sign(op, key, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  localPath(key: string): string {
    const p = normalize(resolve(LOCAL_ROOT, key));
    if (!p.startsWith(LOCAL_ROOT)) throw new Error('bad key');
    return p;
  }

  async writeLocal(key: string, data: Buffer) {
    const p = this.localPath(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data);
    this.log.debug(`stored ${key} (${data.length} bytes)`);
  }
}
