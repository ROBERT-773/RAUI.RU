import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base =
  'https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/';
const target = new URL('../.cache/coco-ssd/', import.meta.url);
const checksums = {
  'model.json':
    '3770B2528339B1E3340CB74360E1E40401816B009779AEB8D0CCE3A4353EA3A9',
  'group1-shard1of5':
    '0E7AF0F713E98521252321F7F84892C31CEFCCCCEC3AC64C84E5065B75ED5646',
  'group1-shard2of5':
    '74CC6CFC2C4510C9CD81B8AD4CEBF6F6A8F305119BB365CE0EB96276DA38519A',
  'group1-shard3of5':
    '50383033F893EAE136392A403E8F70ADE5EFD90867DF5695C4CA5AC640E14F38',
  'group1-shard4of5':
    'D856DC534C780068BBF6C666CE1516DF2C8433D87578AA31FCDF197DE7058CC2',
  'group1-shard5of5':
    '3D356F1FB6DFCA6AF78C56DB34D9326706D0196E303F9DE6B04F236CA79ED309',
};
const digest = (bytes) =>
  createHash('sha256').update(bytes).digest('hex').toUpperCase();
await mkdir(target, { recursive: true });
for (const [file, expected] of Object.entries(checksums)) {
  const destination = new URL(file, target);
  const local = await readFile(destination).catch(() => undefined);
  if (local && digest(local) === expected) continue;
  const response = await fetch(base + file, {
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error('Failed to download ' + file);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (digest(bytes) !== expected) throw Error('Unverified model file ' + file);
  await writeFile(destination, bytes);
}
console.log('COCO-SSD verified, ready for offline inference.');
