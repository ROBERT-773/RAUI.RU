import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../lib/client';
import RecoveryWizard from './recovery-wizard';

vi.mock('../lib/client', async (original) => ({
  ...(await original<object>()),
  api: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.sessionStorage.clear();
});

function openRecovery() {
  vi.mocked(api).mockRejectedValue(new Error('Offline test'));
  render(<RecoveryWizard smsAvailable emailAvailable resetLinkAvailable />);
  const phone = screen.getByLabelText<HTMLInputElement>('Телефон');
  const send = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Получить код',
  });
  return { phone, send };
}

function append(field: HTMLInputElement, digits: string) {
  for (const digit of digits) {
    fireEvent.change(field, { target: { value: field.value + digit } });
  }
}

async function checkRequest(
  send: HTMLButtonElement,
  destination: string,
  channel = 'phone',
) {
  expect(send.disabled).toBe(false);
  expect(api).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(send);
  });
  expect(api).toHaveBeenCalledOnce();
  expect(api).toHaveBeenCalledWith(
    'v1/auth/password-reset/code',
    'POST',
    expect.objectContaining({ channel, destination }),
    expect.anything(),
  );
}

test('does not request a code for a different number one digit before completion', async () => {
  const { phone, send } = openRecovery();
  expect(phone.value).toBe('+7');
  append(phone, '8');
  expect(phone.value).toBe('+7');
  append(phone, '900000000');
  expect(send.disabled).toBe(true);
  fireEvent.submit(phone.form!);
  expect(api).not.toHaveBeenCalled();
  append(phone, '0');
  expect(phone.value).toBe('+79000000000');
  await checkRequest(send, '+79000000000');
});

test.each([
  ['+7', '9000000000', '+79000000000'],
  ['+7', '88000000000', '+78000000000'],
  ['+7', '+78000000000', '+78000000000'],
  ['8', '9000000000', '+79000000000'],
  ['7', '9000000000', '+79000000000'],
  ['+', '78000000000', '+78000000000'],
])(
  'accepts manual entry from %s with %s',
  async (initial, digits, expected) => {
    const { phone, send } = openRecovery();
    fireEvent.change(phone, { target: { value: initial } });
    append(phone, digits);
    await checkRequest(send, expected);
  },
);

test.each([
  ['8 (900) 000-00-00', 0],
  ['+7 (900) 000-00-00', 0],
  ['8 (900) 000-00-00', 2],
  ['+7 (900) 000-00-00', 2],
  ['79000000000', 2],
  ['9000000000', 2],
] as const)(
  'pastes %s at offset %i without doubling the prefix',
  async (number, start) => {
    const { phone, send } = openRecovery();
    phone.setSelectionRange(start, phone.value.length);
    fireEvent.paste(phone, { clipboardData: { getData: () => number } });
    expect(phone.value).toBe('+79000000000');
    await checkRequest(send, '+79000000000');
  },
);

test('preserves local edits and allows starting over after removing subscriber digits', async () => {
  const { phone, send } = openRecovery();
  append(phone, '900');
  phone.setSelectionRange(3, 4);
  expect(
    fireEvent.paste(phone, { clipboardData: { getData: () => '89000000000' } }),
  ).toBe(true);
  fireEvent.change(phone, { target: { value: '+7' } });
  append(phone, '89000000000');
  await checkRequest(send, '+79000000000');
});

test('does not enable the SMS request for a non-Russian number', () => {
  const { phone, send } = openRecovery();
  fireEvent.change(phone, { target: { value: '+12025550123' } });
  expect(send.disabled).toBe(true);
  fireEvent.submit(phone.form!);
  expect(api).not.toHaveBeenCalled();
});

test('keeps the email destination independent of the phone prefix', async () => {
  const { phone, send } = openRecovery();
  append(phone, '8900');
  fireEvent.click(screen.getByRole('button', { name: 'Код на почту' }));
  const email = screen.getByLabelText<HTMLInputElement>('Email');
  expect(email.value).toBe('');
  fireEvent.change(email, { target: { value: '8User@example.test' } });
  await checkRequest(send, '8user@example.test', 'email');
});
