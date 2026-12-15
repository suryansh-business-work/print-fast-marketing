import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useAuth } from './AuthContext';
import LoadingScreen from '../components/LoadingScreen';
import type { Permission } from '../types';

/** Requires a signed-in admin; otherwise redirects to /login and remembers where they were going. */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingScreen fullPage />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Public-only pages (login etc.): bounce signed-in users to the dashboard. */
export function GuestOnly() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen fullPage />;
  if (user) return <Navigate to="/" replace />;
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
