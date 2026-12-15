import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Card, Tab, Tabs } from '@mui/material';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../auth/AuthContext';
import type { Permission } from '../../types';
import GeneralTab from './GeneralTab';
import SmtpTab from './SmtpTab';
import AdminsTab from './AdminsTab';
import ServerTab from './ServerTab';
import ProfileTab from './ProfileTab';
import AiConnectionsTab from './AiConnectionsTab';

interface TabDef {
  key: string;
  label: string;
  perm?: Permission;
  element: React.ReactNode;
}

const TABS: TabDef[] = [
  { key: 'general', label: 'General', perm: 'settings', element: <GeneralTab /> },
  { key: 'smtp', label: 'Email (SMTP)', perm: 'settings', element: <SmtpTab /> },
  { key: 'admins', label: 'Admins', perm: 'admins', element: <AdminsTab /> },
  { key: 'server', label: 'Server', perm: 'settings', element: <ServerTab /> },
  { key: 'ai', label: 'AI connections', element: <AiConnectionsTab /> },
  { key: 'profile', label: 'Profile', element: <ProfileTab /> },
];

/** /settings and /settings?tab=ai → /settings/<tab> (deep links). */
// eslint-disable-next-line react-refresh/only-export-components
export function SettingsIndex() {
  const [params] = useSearchParams();
  const { can } = useAuth();
  const wanted = params.get('tab');
  const tabs = TABS.filter((t) => !t.perm || can(t.perm));
  const tab = tabs.find((t) => t.key === wanted) ?? tabs[0];
  return <Navigate to={`/settings/${tab.key}`} replace />;
}

export default function SettingsPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const tabs = TABS.filter((t) => !t.perm || can(t.perm));
  const current = tabs.find((t) => t.key === tab);

  if (!current) return <Navigate to={`/settings/${tabs[0].key}`} replace />;
  const title = current.key === 'profile' ? 'Your profile' : current.key === 'ai' ? 'AI connections' : 'Settings';
  const subtitle =
    current.key === 'ai'
      ? 'Connect AI assistants such as Claude or ChatGPT to the CMS, and manage what is connected.'
      : 'Site configuration, email delivery, admin users and server health.';

  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Card sx={{ mb: 3 }}>
        <Tabs value={current.key} onChange={(_, v) => navigate(`/settings/${v}`)} variant="scrollable" scrollButtons="auto" aria-label="Settings sections" sx={{ px: 1 }}>
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} />
          ))}
        </Tabs>
      </Card>
      <Box>{current.element}</Box>
    </>
  );
}
