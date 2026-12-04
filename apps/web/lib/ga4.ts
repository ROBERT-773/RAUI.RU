export const googleStatisticsFramePath = '/visitor-statistics/google-frame';

export function googleMeasurementId(value: string | undefined) {
  return value && /^G-[A-Z0-9]{1,24}$/.test(value) ? value : undefined;
}
