import { portalCounter } from './metrika';

export function analyticsConfig() {
  const counter = process.env.ANALYTICS_METRIKA_ID?.trim() ?? '';
  const ga = process.env.ANALYTICS_GA4_ID?.trim() ?? '';
  const vk = process.env.ANALYTICS_VK_PIXEL_ID?.trim() ?? '';
  return {
    metrika:
      /^\d{1,12}$/.test(counter) && Number(counter) > 0
        ? Number(counter)
        : portalCounter,
    ga: /^G-[A-Z0-9]{4,24}$/.test(ga) ? ga : '',
    vk: /^\d{1,20}$/.test(vk) && !/^0+$/.test(vk) ? vk : '',
  };
}
