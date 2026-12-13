import type { Config } from 'tailwindcss';

const config = {
  theme: {
    extend: {
      colors: {
        premium: {
          ink: 'var(--cabinet-ink, #18213d)',
          muted: 'var(--cabinet-muted, #526279)',
          surface: 'var(--cabinet-surface, #ffffff)',
          canvas: 'var(--raui-editor-canvas, #f8fafc)',
          border: 'var(--raui-editor-border, #dbe3ef)',
          indigo: 'var(--raui-editor-indigo, #342a73)',
          accent: 'var(--raui-editor-accent, #5045be)',
          tint: 'var(--raui-editor-tint, #eeedff)',
          danger: 'var(--cabinet-danger-ink, #ae3347)',
          'danger-tint': 'var(--cabinet-danger-bg, #fff3f4)',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      boxShadow: {
        soft: '0 1px 3px rgb(24 33 61 / 6%), 0 12px 32px rgb(24 33 61 / 8%)',
        lift: '0 4px 10px rgb(24 33 61 / 8%), 0 20px 48px rgb(24 33 61 / 12%)',
      },
      borderRadius: {
        'premium-control': '0.75rem',
        'premium-card': '1rem',
        'premium-panel': '1.5rem',
      },
    },
  },
} satisfies Config;

module.exports = config;
