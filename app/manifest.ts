import type { MetadataRoute } from 'next';

/** Charter §14 PWA installability checklist. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TradeVector',
    short_name: 'TradeVector',
    description: 'Cost-honest paper trading for NSE and BSE equity.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#101114',
    theme_color: '#101114',
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
