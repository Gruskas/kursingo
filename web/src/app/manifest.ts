import type { MetadataRoute } from 'next';

import { SITE_DESCRIPTION, SITE_TITLE } from '@/lib/i18n';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_TITLE,
    short_name: 'Kursingo',
    description: SITE_DESCRIPTION,
    start_url: '/',
    display: 'standalone',
    background_color: '#f8f7ff',
    theme_color: '#6d4aff',
    icons: [
      {
        src: '/favicon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
