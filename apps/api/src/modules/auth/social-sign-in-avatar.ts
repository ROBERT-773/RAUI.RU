import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import sharp from 'sharp';
import { publicIPv4 } from '../../common/outbound-policy';
import { socialPicture, type SocialProvider } from './social-sign-in-providers';

const maximumBytes = 1_000_000;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

async function publicAddress(host: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = await Promise.race([
      lookup(host, { all: true, family: 4 }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('avatar_dns_timeout')), 1000);
      }),
    ]);
    if (
      !addresses.length ||
      addresses.some(({ address }) => !publicIPv4(address))
    )
      throw new Error('avatar_host_rejected');
    return addresses[0]!.address;
  } finally {
    clearTimeout(timer);
  }
}

async function download(url: URL, address: string) {
  return new Promise<Buffer>((resolve, reject) => {
    const signal = AbortSignal.timeout(3500);
    const transport = request(
      url,
      {
        family: 4,
        agent: false,
        servername: url.hostname,
        rejectUnauthorized: true,
        signal,
        lookup: (_host, _options, callback) => callback(null, address, 4),
        headers: { Accept: imageTypes.join(', ') },
      },
      (response) => {
        const type = response.headers['content-type']
          ?.split(';', 1)[0]
          ?.trim()
          .toLowerCase();
        if (
          response.statusCode !== 200 ||
          !type ||
          !imageTypes.includes(type) ||
          Number(response.headers['content-length'] ?? 0) > maximumBytes
        ) {
          response.destroy();
          reject(new Error('avatar_response_rejected'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maximumBytes) {
            response.destroy(new Error('avatar_size_exceeded'));
            return;
          }
          chunks.push(chunk);
        });
        response.once('error', reject);
        response.once('end', () => resolve(Buffer.concat(chunks)));
      },
    );
    transport.once('error', reject);
    transport.end();
  });
}

export async function socialAvatar(
  provider: SocialProvider,
  picture: string | null,
) {
  const allowed = socialPicture(provider, picture);
  if (!allowed) return null;
  try {
    const url = new URL(allowed);
    // HTTPS request keeps the trusted hostname for SNI and pins the screened address.
    const bytes = await download(url, await publicAddress(url.hostname));
    const image = sharp(bytes, { limitInputPixels: 4_000_000 });
    const { format, pages } = await image.metadata();
    if (
      !format ||
      !['jpeg', 'png', 'webp'].includes(format) ||
      (pages ?? 1) > 1
    )
      return null;
    return await image
      .autoOrient()
      .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}
