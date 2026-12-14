import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Le Collection', short_name: 'Le Collection', start_url: '/vi', display: 'standalone',
    background_color: '#F8F7F4', theme_color: '#134E4A',
    icons: [{ src: '/brand/lc-favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
