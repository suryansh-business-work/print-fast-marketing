import crypto from 'node:crypto';

/**
 * Micro-level access for AI connections. A connection (OAuth app or personal token) is either
 * full access (no list stored: everything its admin may do) or limited to a list of ACCESS GROUPS.
 * Each group is a handful of MCP tools; a tool outside the allowed groups is not even offered to
 * the AI app. The admin's own permissions (blogs / pages / ...) still apply on top.
 */
export interface AccessGroup {
  key: string;
  area: string;
  label: string;
  description: string;
  /** Can change or remove things (shown with a warning colour in the admin). */
  risky?: boolean;
  tools: string[];
}

export const ACCESS_GROUPS: AccessGroup[] = [
  { key: 'pages.read', area: 'Pages', label: 'Read pages', description: 'List and read pages, section reference, previews, JSON export.', tools: ['list_pages', 'list_site_pages', 'get_page', 'section_reference', 'section_preview_url', 'export_page_json'] },
  { key: 'pages.write', area: 'Pages', label: 'Create and edit pages', description: 'Create, import, duplicate and edit pages and their sections (drafts stay drafts).', tools: ['import_site_page', 'create_page', 'update_page', 'add_section', 'update_section', 'set_section_hidden', 'move_section', 'remove_section', 'duplicate_page', 'import_page_json'] },
  { key: 'pages.publish', area: 'Pages', label: 'Publish pages', description: 'Make a page live or take it back to draft.', risky: true, tools: ['publish_page'] },
  { key: 'pages.delete', area: 'Pages', label: 'Delete pages', description: 'Delete a page for good.', risky: true, tools: ['delete_page'] },
  { key: 'pages.history', area: 'Pages', label: 'Page version history', description: 'Read and restore earlier versions of a page.', tools: ['list_page_revisions', 'get_page_revision', 'restore_page_revision'] },

  { key: 'posts.read', area: 'Blog', label: 'Read blog posts', description: 'List and read posts, and the names of categories, tags and authors.', tools: ['list_posts', 'get_post', 'blog_meta'] },
  { key: 'posts.write', area: 'Blog', label: 'Write blog posts', description: 'Create and edit posts (drafts stay drafts).', tools: ['create_post', 'update_post'] },
  { key: 'posts.publish', area: 'Blog', label: 'Publish blog posts', description: 'Publish a post, schedule it or take it back to draft.', risky: true, tools: ['publish_post'] },
  { key: 'posts.delete', area: 'Blog', label: 'Delete blog posts', description: 'Delete a post for good.', risky: true, tools: ['delete_post'] },
  { key: 'posts.history', area: 'Blog', label: 'Post version history', description: 'Read and restore earlier versions of a post.', tools: ['list_post_revisions', 'get_post_revision', 'restore_post_revision'] },
  { key: 'taxonomy.read', area: 'Blog', label: 'Read categories & tags', description: 'List categories and tags.', tools: ['list_terms'] },
  { key: 'taxonomy.write', area: 'Blog', label: 'Create and rename categories & tags', description: 'Add and rename categories and tags.', tools: ['create_term', 'update_term'] },
  { key: 'taxonomy.delete', area: 'Blog', label: 'Delete categories & tags', description: 'Remove a category or tag from every post.', risky: true, tools: ['delete_term'] },
  { key: 'authors.read', area: 'Blog', label: 'Read authors', description: 'List author profiles.', tools: ['list_authors'] },
  { key: 'authors.write', area: 'Blog', label: 'Create and edit authors', description: 'Add and edit author profiles.', tools: ['create_author', 'update_author'] },
  { key: 'authors.delete', area: 'Blog', label: 'Delete authors', description: 'Delete an author and remove them from their posts.', risky: true, tools: ['delete_author'] },

  { key: 'media.read', area: 'Media', label: 'Read the media library', description: 'List files and see storage use.', tools: ['list_media', 'media_storage'] },
  { key: 'media.upload', area: 'Media', label: 'Upload images and files', description: 'Upload from a link, or straight from a chat attachment, into the media library (VPS or ImageKit).', tools: ['upload_media_from_url', 'upload_media'] },

  { key: 'seo.read', area: 'SEO', label: 'Read SEO', description: 'Read page SEO, overrides and site-wide SEO settings.', tools: ['get_url_seo', 'list_url_seo', 'get_seo_settings'] },
  { key: 'seo.write', area: 'SEO', label: 'Change SEO', description: 'Override the SEO of any address, change site-wide SEO settings.', risky: true, tools: ['set_url_seo', 'reset_url_seo', 'update_seo_settings'] },
  { key: 'navigation.read', area: 'Site', label: 'Read menus', description: 'Read header and footer menus.', tools: ['get_navigation', 'import_navigation'] },
  { key: 'navigation.write', area: 'Site', label: 'Change menus', description: 'Save website menus.', risky: true, tools: ['update_navigation'] },
  { key: 'redirects.read', area: 'Site', label: 'Read redirects', description: 'List and test redirects.', tools: ['list_redirects', 'test_redirect'] },
  { key: 'redirects.write', area: 'Site', label: 'Change redirects', description: 'Add, change and delete redirects.', risky: true, tools: ['create_redirect', 'update_redirect', 'delete_redirect'] },
  { key: 'sitefiles.read', area: 'Site', label: 'Read robots.txt & sitemap', description: 'Read and preview robots.txt and the sitemap.', tools: ['get_site_files', 'preview_robots_txt', 'preview_sitemap'] },
  { key: 'sitefiles.write', area: 'Site', label: 'Change robots.txt & sitemap', description: 'Edit robots.txt and sitemap settings.', risky: true, tools: ['update_site_files'] },
  { key: 'submissions.read', area: 'Site', label: 'Read form submissions', description: 'List and read form submissions (they contain visitors\' contact details).', tools: ['list_submissions', 'get_submission'] },
  { key: 'ai.use', area: 'Site', label: 'Use the OpenAI connection', description: 'Write posts or edit pages with the site\'s OpenAI key (costs money).', risky: true, tools: ['ai_status', 'ai_write_blog_post', 'ai_edit_page'] },
  { key: 'preferences', area: 'Site', label: 'Site preferences', description: 'Read and change language, time zone, media limits and maintenance mode.', risky: true, tools: ['get_preferences', 'update_preferences'] },

  { key: 'domains.read', area: 'Server', label: 'Read domains, DNS & SSL', description: 'See domains, DNS checks, certificates and the server agent.', tools: ['list_domains', 'check_domain_dns', 'list_dns_records', 'domain_sync_status'] },
  { key: 'domains.write', area: 'Server', label: 'Change domains, DNS & SSL', description: 'Add or remove domains, edit DNS records, renew certificates. Changes live traffic.', risky: true, tools: ['add_domain', 'add_subdomain', 'update_domain', 'remove_domain', 'set_domain_a_record', 'add_dns_record', 'delete_dns_record', 'renew_certificate', 'check_certificates_now', 'set_ssl_renew_window'] },
];

/** Offered to every connection, whatever its groups. */
export const ALWAYS_ALLOWED = ['whoami', 'my_access', 'feature_switches'];

export interface AccessPreset {
  key: string;
  label: string;
  description: string;
  /** null = full access. */
  groups: string[] | null;
}

const READ_GROUPS = ACCESS_GROUPS.filter((g) => /\.read$/.test(g.key)).map((g) => g.key);

export const ACCESS_PRESETS: AccessPreset[] = [
  { key: 'full', label: 'Full access', description: 'Everything your account may do.', groups: null },
  {
    key: 'editor',
    label: 'Content editor',
    description: 'Write posts and pages as drafts, manage categories, tags, authors and upload images. Cannot publish or delete.',
    groups: ['pages.read', 'pages.write', 'pages.history', 'posts.read', 'posts.write', 'posts.history', 'taxonomy.read', 'taxonomy.write', 'authors.read', 'authors.write', 'media.read', 'media.upload'],
  },
  { key: 'publisher', label: 'Content editor + publish', description: 'The editor, and may publish pages and posts.', groups: ['pages.read', 'pages.write', 'pages.history', 'pages.publish', 'posts.read', 'posts.write', 'posts.history', 'posts.publish', 'taxonomy.read', 'taxonomy.write', 'authors.read', 'authors.write', 'media.read', 'media.upload'] },
  { key: 'readonly', label: 'Read only', description: 'Look at everything, change nothing.', groups: READ_GROUPS },
];

const KNOWN = new Set(ACCESS_GROUPS.map((g) => g.key));
export const sanitizeAccess = (groups: unknown): string[] | null => {
  if (groups == null) return null;
  if (!Array.isArray(groups)) return null;
  return Array.from(new Set(groups.map(String).filter((k) => KNOWN.has(k))));
};

const TOOL_GROUP = new Map(ACCESS_GROUPS.flatMap((g) => g.tools.map((t) => [t, g.key] as const)));

/** Whether a tool is offered to a connection limited to `groups` (null = full access). */
export function toolAllowed(tool: string, groups: string[] | null | undefined): boolean {
  if (!groups) return true;
  if (ALWAYS_ALLOWED.includes(tool)) return true;
  const g = TOOL_GROUP.get(tool);
  return !!g && groups.includes(g);
}

/**
 * Secret that lib/mcp.ts adds to its loopback API calls. A connection limited to some groups is only
 * accepted on the API with it, so the limit cannot be bypassed by calling the REST API directly.
 */
export const INTERNAL_SECRET = crypto.randomBytes(24).toString('hex');
export const INTERNAL_HEADER = 'x-pf-internal';
