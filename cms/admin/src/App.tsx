import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { theme } from './theme';
import { AuthProvider } from './auth/AuthContext';
import { GuestOnly, RequireAuth, RequirePermission } from './auth/guards';
import { NotifyProvider } from './components/Notify';
import AdminLayout from './layout/AdminLayout';
import LoginPage from './pages/auth/LoginPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';
import AcceptInvitePage from './pages/auth/AcceptInvitePage';
import DashboardPage from './pages/DashboardPage';
import PostsListPage from './pages/posts/PostsListPage';
import SubmissionsPage from './pages/submissions/SubmissionsPage';
import MediaPage from './pages/media/MediaPage';
import SettingsPage from './pages/settings/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';
import LoadingScreen from './components/LoadingScreen';

// The editor pulls in Tiptap; load it on demand so sign-in stays light.
const PostEditorPage = lazy(() => import('./pages/posts/PostEditorPage'));

const router = createBrowserRouter(
  [
    {
      element: <GuestOnly />,
      children: [
        { path: 'login', element: <LoginPage /> },
        { path: 'forgot-password', element: <ForgotPasswordPage /> },
      ],
    },
    { path: 'reset-password', element: <ResetPasswordPage /> },
    { path: 'accept-invite', element: <AcceptInvitePage /> },
    {
      element: <RequireAuth />,
      children: [
        {
          element: <AdminLayout />,
          children: [
            { index: true, element: <DashboardPage /> },
            {
              element: <RequirePermission any={['blogs']} />,
              children: [
                { path: 'posts', element: <PostsListPage /> },
                // One route for new + edit so saving a new post keeps the editor mounted.
                {
                  path: 'posts/:id',
                  element: (
                    <Suspense fallback={<LoadingScreen />}>
                      <PostEditorPage />
                    </Suspense>
                  ),
                },
              ],
            },
            {
              element: <RequirePermission any={['forms']} />,
              children: [{ path: 'submissions', element: <SubmissionsPage /> }],
            },
            {
              element: <RequirePermission any={['blogs', 'settings']} />,
              children: [{ path: 'media', element: <MediaPage /> }],
            },
            { path: 'settings', element: <Navigate to="/settings/general" replace /> },
            { path: 'settings/:tab', element: <SettingsPage /> },
            { path: '*', element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ],
  { basename: '/admin' },
);

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <NotifyProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </NotifyProvider>
    </ThemeProvider>
  );
}
