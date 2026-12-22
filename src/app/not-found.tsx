import { NotFoundClient } from '../components/NotFoundClient';
import { buildFallbackPublicSettings } from '../lib/publicStore';

export default function NotFoundPage() {
  return <NotFoundClient settings={buildFallbackPublicSettings()} />;
}
