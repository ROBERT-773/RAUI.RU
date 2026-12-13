export type SmsDeliveryError =
  'invalid_number' | 'insufficient_balance' | 'temporarily_unavailable';

export type SmsDeliveryReceipt = {
  delivery: 'unknown' | 'accepted' | 'unavailable';
  deliveryError?: SmsDeliveryError;
};

export function smsDeliveryFailure(
  reason: SmsDeliveryError | undefined,
  fallback: string,
) {
  switch (reason) {
    case 'invalid_number':
      return 'Не удалось отправить СМС на этот номер. Проверьте номер и попробуйте снова.';
    case 'insufficient_balance':
      return 'Отправка СМС временно приостановлена. Попробуйте позже.';
    case 'temporarily_unavailable':
      return 'Сервис доставки СМС временно недоступен. Попробуйте позже.';
    default:
      return fallback;
  }
}

export function pollSmsDelivery(
  read: () => Promise<SmsDeliveryReceipt>,
  onSettled: (receipt: SmsDeliveryReceipt) => void,
) {
  const interval = 2000;
  const deadline = Date.now() + 40_000;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;

  async function check() {
    if (stopped || Date.now() > deadline) return;
    try {
      const { delivery, deliveryError } = await read();
      if (stopped || Date.now() > deadline) return;
      if (delivery === 'accepted' || delivery === 'unavailable') {
        onSettled({ delivery, ...(deliveryError && { deliveryError }) });
        return;
      }
    } catch (error) {
      if (
        error instanceof Error &&
        'status' in error &&
        typeof error.status === 'number' &&
        error.status >= 400 &&
        error.status < 500
      )
        return;
    }
    if (!stopped && Date.now() + interval <= deadline)
      timer = setTimeout(() => void check(), interval);
  }

  timer = setTimeout(() => void check(), interval);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
