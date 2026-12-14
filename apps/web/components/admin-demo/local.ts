export function previewOrigin(host: string | null) {
  const configured = process.env.RAUI_ADMIN_DEMO_ORIGIN;
  if (
    !configured ||
    !/^http:\/\/127\.0\.0\.1:[0-9]{4,5}$/.test(configured) ||
    process.env.DEPLOYMENT_ENV !== 'local' ||
    configured !== 'http://' + host ||
    (process.env.RAUI_ADMIN_DEMO_KEY?.length ?? 0) < 32
  )
    return null;
  return configured;
}
