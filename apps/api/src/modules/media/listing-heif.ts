import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { execFile } from 'node:child_process';
import { join } from 'node:path';

const maxBytes = 10 * 1024 * 1024;
const invalid = () =>
  new BadRequestException({
    code: 'HEIC_CONVERSION_FAILED',
    message:
      'Не удалось прочитать фото HEIC/HEIF. Выберите другой снимок или сохраните его в JPEG.',
  });
const busy = () =>
  new ServiceUnavailableException({
    code: 'HEIC_CONVERSION_BUSY',
    message:
      'Обработка фотографий занята. Повторите загрузку через несколько секунд.',
  });

function stillHeif(bytes: Buffer) {
  if (
    bytes.length < 20 ||
    bytes.length > maxBytes ||
    bytes.toString('latin1', 4, 8) !== 'ftyp'
  )
    return false;
  const end = bytes.readUInt32BE();
  if (end < 16 || end > Math.min(4096, bytes.length) || end % 4 !== 0)
    return false;
  const brand = bytes.toString('latin1', 8, 12);
  if (brand === 'heic' || brand === 'heix') return true;
  if (brand !== 'mif1') return false;
  for (let i = 16; i < end; i += 4)
    if (['heic', 'heix'].includes(bytes.toString('latin1', i, i + 4)))
      return true;
  return false;
}

// A process boundary lets us stop a stalled native codec and reclaim its entire
// WASM heap. No server credentials, user arguments or file paths cross stdin.
function decode(bytes: Buffer, deadline: number) {
  return new Promise<{ jpeg: Buffer; offTopic: boolean }>((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining < 1000) return reject(busy());
    const child = execFile(
      process.execPath,
      [
        '--max-old-space-size=64',
        '--max-semi-space-size=4',
        '--wasm-max-mem-pages=6144',
        join(__dirname, 'heif-decoder.js'),
      ],
      {
        env: {
          UV_THREADPOOL_SIZE: '1',
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        },
        encoding: 'buffer',
        windowsHide: true,
        timeout: Math.min(15_000, remaining),
        killSignal: 'SIGKILL',
        maxBuffer: maxBytes + 1,
      },
      (err, output) => {
        if (err)
          return reject(err.code === 1 && !err.killed ? invalid() : busy());
        if (
          output.length < 4 ||
          output[0]! > 1 ||
          output[1] !== 0xff ||
          output[2] !== 0xd8
        )
          return reject(invalid());
        resolve({ jpeg: output.subarray(1), offTopic: output[0] === 1 });
      },
    );
    // The exit callback reports errors, including a decoder closing stdin early.
    child.stdin?.on('error', () => {}).end(bytes);
  });
}

// Bound both concurrent WASM memory and the number of buffered uploads.
let tail = Promise.resolve();
let pending = 0;
export async function convertListingHeif(bytes: Buffer, filename: string) {
  if (!/\.hei[cf]$/i.test(filename) || !stillHeif(bytes)) throw invalid();
  if (pending >= 4) throw busy();
  const deadline = Date.now() + 25_000;
  pending++;
  const result = tail.then(() => decode(bytes, deadline));
  tail = result.then(
    () => {},
    () => {},
  );
  try {
    return await result;
  } finally {
    pending--;
  }
}
