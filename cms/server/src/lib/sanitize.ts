import sanitizeHtml from 'sanitize-html';

const COLOR = [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i, /^var\(--[\w-]+\)$/i];

/**
 * Rich text from the editor is rendered with set:html on the public blog, so it
 * is whitelisted here on every save and import — never trusted as-is.
 */
export const sanitizePostHtml = (html: string): string =>
  sanitizeHtml(html ?? '', {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code',
      'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'mark', 'sub', 'sup', 'span', 'small',
      'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'div',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'caption', 'iframe',
    ],
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'title'],
      div: ['data-youtube-video'],
      code: ['class'],
      pre: ['class'],
      th: ['colspan', 'rowspan', 'colwidth', 'style'],
      td: ['colspan', 'rowspan', 'colwidth', 'style'],
      col: ['span', 'style'],
      mark: ['data-color', 'style'],
      span: ['style'],
      p: ['style'],
      h1: ['style'], h2: ['style'], h3: ['style'], h4: ['style'], h5: ['style'], h6: ['style'],
    },
    allowedClasses: { code: [/^language-[\w-]+$/], pre: [/^language-[\w-]+$/] },
    allowedStyles: {
      '*': {
        color: COLOR,
        'background-color': COLOR,
        'text-align': [/^(left|right|center|justify)$/],
        width: [/^\d+(px|%)$/],
        'min-width': [/^\d+(px|%)$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'youtube.com', 'player.vimeo.com'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const out = { ...attribs };
        if (out.target === '_blank') out.rel = 'noopener noreferrer';
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => ({ tagName, attribs: { loading: 'lazy', ...attribs } }),
    },
  });

export const plainText = (s: string, max = 5000) =>
  sanitizeHtml(String(s ?? ''), { allowedTags: [], allowedAttributes: {} }).slice(0, max);

/**
 * Markup imported from the hand-built pages (Tailwind classes, inline SVG icons,
 * data-* hooks) edited in the page builder. Keeps every tag and presentational
 * attribute; drops scripts, styles, forms, event handlers and javascript: URLs.
 */
const PAGE_BLOCKED = new Set(['script', 'style', 'noscript', 'object', 'embed', 'form', 'input', 'textarea', 'select', 'button-form', 'base', 'meta', 'link', 'frame', 'frameset', 'astro-island', 'template']);
export const sanitizePageHtml = (html: string): string =>
  sanitizeHtml(html ?? '', {
    allowedTags: false,
    allowVulnerableTags: false,
    exclusiveFilter: (frame) => PAGE_BLOCKED.has(frame.tag),
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript'],
    allowedAttributes: {
      '*': [
        'class', 'id', 'style', 'title', 'role', 'lang', 'dir', 'hidden', 'tabindex', 'aria-*', 'data-*',
        'href', 'target', 'rel', 'src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding', 'fetchpriority',
        'media', 'type', 'datetime', 'colspan', 'rowspan', 'open', 'name', 'allow', 'allowfullscreen', 'frameborder',
        // inline SVG icons
        'viewbox', 'viewBox', 'xmlns', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'd', 'cx', 'cy', 'r', 'rx', 'ry',
        'x', 'y', 'x1', 'x2', 'y1', 'y2', 'points', 'transform', 'opacity', 'fill-rule', 'clip-rule', 'preserveAspectRatio', 'focusable',
        'gradientUnits', 'offset', 'stop-color', 'stop-opacity', 'xlink:href',
      ],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'], source: ['http', 'https'] },
    allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'youtube.com', 'player.vimeo.com', 'www.google.com', 'maps.google.com'],
    allowProtocolRelative: false,
    parser: { lowerCaseAttributeNames: false },
  });
