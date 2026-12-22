import type { LegalRoutePath } from '../data/legal-documents';

const LEGAL_PATHS = new Set<string>([
  '/syarat-ketentuan',
  '/kebijakan-refund',
  '/kebijakan-privasi',
  '/legal',
]);

export function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function getLegalRouteFromPath(pathname: string): LegalRoutePath | null {
  const normalized = normalizePathname(pathname);
  if (LEGAL_PATHS.has(normalized)) {
    return normalized as LegalRoutePath;
  }
  return null;
}

export function navigateToPath(path: string) {
  if (typeof window === 'undefined') return;
  const target = normalizePathname(path);
  if (normalizePathname(window.location.pathname) !== target) {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
