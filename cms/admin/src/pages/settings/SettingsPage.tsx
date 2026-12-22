import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Card, Tab, Tabs } from '@mui/material';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../features/FeaturesContext';
import type { Permission } from '../../types';
import GeneralTab from './GeneralTab';
import PreferencesTab from './PreferencesTab';
import SmtpTab from './SmtpTab';
import BlogTab from './BlogTab';
import SslTab from './SslTab';
import FormsTab from './FormsTab';
import AdminsTab from './AdminsTab';
import ServerTab from './ServerTab';
import ProfileTab from './ProfileTab';
import AiConnectionsTab from './AiConnectionsTab';
import OpenAiTab from './OpenAiTab';
import SeoTab from './seo/SeoTab';
import SiteFilesTab from './SiteFilesTab';
import TrackingTab from './TrackingTab';
import DomainsTab from './DomainsTab';
import RedirectsTab from './RedirectsTab';
import AdvancedTab from './AdvancedTab';

interface TabDef {
  key: string;
  label: string;
  title?: string;
  subtitle?: string;
  perm?: Permission;
  /** Hidden when this feature switch (Settings → Advanced) is off. */
  feature?: string;
  /** Only listed when the URL carries ?af=1. */
  hidden?: boolean;
  element: React.ReactNode;
}

const TABS: TabDef[] = [
  { key: 'general', label: 'General', perm: 'settings', element: <GeneralTab /> },
  {
    key: 'preferences',
    label: 'Site preferences',
    title: 'Site preferences',
    subtitle: 'Language, time zone, blog reading options, media uploads, maintenance mode and security.',
    perm: 'settings',
    element: <PreferencesTab />,
  },
  {
    key: 'blog',
    label: 'Blog',
    title: 'Blog',
    subtitle: 'Switch the blog on or off for visitors, and set how it lists posts and its RSS feed.',
    perm: 'settings',
    feature: 'blog.settings',
    element: <BlogTab />,
  },
  { key: 'smtp', label: 'Email (SMTP)', perm: 'settings', element: <SmtpTab /> },
  {
    key: 'forms',
    label: 'Form submissions',
    title: 'Form submissions',
    subtitle: 'Who is emailed when someone fills in a form on the website, and whether the visitor gets a confirmation.',
    perm: 'settings',
    feature: 'forms.notifications',
    element: <FormsTab />,
  },
  { key: 'seo', label: 'SEO & GEO', title: 'SEO & GEO', subtitle: 'How print-fast.com, the shop and the blog appear in Google, social shares and AI search.', perm: 'settings', feature: 'seo', element: <SeoTab /> },
  {
    key: 'files',
    label: 'robots.txt & sitemap',
    title: 'robots.txt & sitemap',
    subtitle: 'What search engines may crawl, and where your sitemap lives.',
    perm: 'settings',
    feature: 'seo',
    element: <SiteFilesTab />,
  },
  { key: 'redirects', label: 'Redirects', title: 'Redirects', subtitle: 'Send old or short addresses to the right page (301 / 302).', perm: 'settings', feature: 'redirects', element: <RedirectsTab /> },
  { key: 'tracking', label: 'Tracking & pixels', title: 'Tracking & pixels', subtitle: "Analytics, ad pixels and other tags, loaded only with the visitor's cookie consent.", perm: 'settings', feature: 'tracking', element: <TrackingTab /> },
  {
    key: 'ssl',
    label: 'SSL certificates',
    title: 'SSL certificates',
    subtitle: 'When each HTTPS certificate expires, renew one now, and the schedule that renews them automatically.',
    perm: 'settings',
    feature: 'domains.ssl',
    element: <SslTab />,
  },
  { key: 'domains', label: 'Domains & DNS', title: 'Domains & DNS', subtitle: 'The domains the websites answer on, their A records and DNS checks.', perm: 'settings', feature: 'domains', element: <DomainsTab /> },
  { key: 'openai', label: 'OpenAI', title: 'OpenAI', subtitle: 'Your OpenAI key, for writing blog posts and editing pages from a prompt.', perm: 'settings', feature: 'openai', element: <OpenAiTab /> },
  { key: 'admins', label: 'Admins', perm: 'admins', element: <AdminsTab /> },
  { key: 'server', label: 'Server', perm: 'settings', feature: 'server', element: <ServerTab /> },
  { key: 'ai', label: 'AI connections', title: 'AI connections', subtitle: 'Connect AI assistants such as Claude or ChatGPT to the CMS, and manage what is connected.', feature: 'mcp', element: <AiConnectionsTab /> },
  { key: 'profile', label: 'Profile', title: 'Your profile', element: <ProfileTab /> },
  {
    key: 'advanced',
    label: 'Advanced',
    title: 'Advanced features',
    subtitle: 'Switch whole features of the CMS on or off. Protected by the advanced password.',
    perm: 'settings',
    hidden: true,
    element: <AdvancedTab />,
  },
];

/** ?af=1 reveals the Advanced tab; links between tabs keep it. */
const useAf = () => {
  const [params] = useSearchParams();
  return params.get('af') === '1';
};

function useTabs() {
  const { can } = useAuth();
  const { on } = useFeatures();
  const af = useAf();
  return TABS.filter((t) => (!t.perm || can(t.perm)) && (!t.feature || on(t.feature)) && (!t.hidden || af));
}

/** /settings and /settings?tab=ai → /settings/<tab> (deep links). */
// eslint-disable-next-line react-refresh/only-export-components
export function SettingsIndex() {
  const [params] = useSearchParams();
  const tabs = useTabs();
  const af = useAf();
  const wanted = params.get('tab');
  const tab = tabs.find((t) => t.key === wanted) ?? tabs[0];
  return <Navigate to={`/settings/${tab.key}${af ? '?af=1' : ''}`} replace />;
}

export default function SettingsPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const af = useAf();
  const tabs = useTabs();
  const current = tabs.find((t) => t.key === tab);
  const suffix = af ? '?af=1' : '';

  if (!current) return <Navigate to={`/settings/${tabs[0].key}${suffix}`} replace />;

  return (
    <>
      <PageHeader title={current.title ?? 'Settings'} subtitle={current.subtitle ?? 'Site configuration, email delivery, admin users and server health.'} />
      <Card sx={{ mb: 3 }}>
        <Tabs value={current.key} onChange={(_, v) => navigate(`/settings/${v}${suffix}`)} variant="scrollable" scrollButtons="auto" aria-label="Settings sections" sx={{ px: 1 }}>
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} />
          ))}
        </Tabs>
      </Card>
      <Box>{current.element}</Box>
    </>
  );
}
