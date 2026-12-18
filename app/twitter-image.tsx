import OpenGraphImage from './opengraph-image';

export const runtime = 'edge';
export const alt = 'Free Invoice — Private No-Signup PDF Invoice Generator & Cloud Billing';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function TwitterImage() {
  return OpenGraphImage();
}
