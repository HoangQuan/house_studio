export interface PageSEOConfig {
  title: string;
  description: string;
  canonicalPath?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  jsonLd?: Record<string, unknown>;
}

function setMetaTag(attr: 'name' | 'property', key: string, value: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
}

export function applyPageSEO(cfg: PageSEOConfig): void {
  document.title = cfg.title;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://aihomestudio.vn';
  const fullUrl = cfg.canonicalPath ? `${origin}${cfg.canonicalPath}` : window.location.href;
  const fullImage = cfg.ogImage
    ? cfg.ogImage.startsWith('http') || cfg.ogImage.startsWith('data:')
      ? cfg.ogImage
      : `${origin}${cfg.ogImage}`
    : `${origin}/static/previews/templates/tropical-curved-3f.svg`;

  setMetaTag('name', 'description', cfg.description);
  setMetaTag('property', 'og:title', cfg.title);
  setMetaTag('property', 'og:description', cfg.description);
  setMetaTag('property', 'og:type', cfg.ogType || 'website');
  setMetaTag('property', 'og:url', fullUrl);
  setMetaTag('property', 'og:image', fullImage);

  setMetaTag('name', 'twitter:title', cfg.title);
  setMetaTag('name', 'twitter:description', cfg.description);
  setMetaTag('name', 'twitter:image', fullImage);

  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', fullUrl);

  const scriptId = 'dynamic-page-jsonld';
  const existingScript = document.getElementById(scriptId);
  if (cfg.jsonLd) {
    const script = existingScript || document.createElement('script');
    script.id = scriptId;
    script.setAttribute('type', 'application/ld+json');
    script.textContent = JSON.stringify(cfg.jsonLd);
    if (!existingScript) {
      document.head.appendChild(script);
    }
  } else if (existingScript) {
    existingScript.remove();
  }
}
