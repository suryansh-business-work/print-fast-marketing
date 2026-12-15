import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useAuth } from './AuthContext';
import LoadingScreen from '../components/LoadingScreen';
import type { Permission } from '../types';

/** An in-app path to return to after signing in; anything else (other sites, //host) falls back to '/'. */
// eslint-disable-next-line react-refresh/only-export-components
export function safeNext(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/';
}

/** Where to go after signing in: ?next= (survives reloads) or the router state. */
// eslint-disable-next-line react-refresh/only-export-components
export function useReturnTo(): string {
  const location = useLocation();
  const next = new URLSearchParams(location.search).get('next');
  return safeNext(next ?? (location.state as { from?: string } | null)?.from);
}

/** Requires a signed-in admin; otherwise redirects to /login?next=… and remembers where they were going. */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingScreen fullPage />;
  if (!user) {
    const from = location.pathname + location.search;
    const search = from && from !== '/' ? `?next=${encodeURIComponent(from)}` : '';
    return <Navigate to={`/login${search}`} replace state={{ from }} />;
  }
  return <Outlet />;
}

/** Public-only pages (login etc.): bounce signed-in users to where they were going. */
export function GuestOnly() {
  const { user, loading } = useAuth();
  const returnTo = useReturnTo();
  if (loading) return <LoadingScreen fullPage />;
  if (user) return <Navigate to={returnTo} replace />;
  return <Outlet />;
}

export function NoAccess() {
  return (
    <Box sx={{ textAlign: 'center', py: 10, color: 'text.secondary' }}>
      <LockOutlinedIcon sx={{ fontSize: 48, mb: 1 }} />
      <Typography variant="h5" color="text.primary">
        No access
      </Typography>
      <Typography sx={{ mt: 1 }}>Your account does not have permission to open this page. Ask the owner to grant it.</Typography>
    </Box>
  );
}

/** Renders the nested routes only with the given permission (any of them). */
export function RequirePermission({ any }: { any: Permission[] }) {
  const { can } = useAuth();
  return any.some(can) ? <Outlet /> : <NoAccess />;
}
