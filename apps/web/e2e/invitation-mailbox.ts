import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function invitationLink(email: string, organizationName: string) {
  if (process.env.NODE_ENV !== 'test' || !process.env.LOCAL_PRIVATE_DIR)
    throw new Error('Invitations E2E requires a private test mailbox');
  const file = join(
    process.env.LOCAL_PRIVATE_DIR,
    'verification',
    'messages.jsonl',
  );
  const messages = (await readFile(file, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const message = messages
    .reverse()
    .find(
      (item) =>
        item.purpose === 'organization_email_invitation' &&
        item.destination === email &&
        item.organizationName === organizationName,
    );
  if (!message || !/^[\w-]{43}$/.test(message.token))
    throw new Error('Expected a test organization invitation');
  return '/account/accept-invitation#token=' + message.token;
}
