import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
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
import PagesListPage from './pages/pages/PagesListPage';
import TaxonomiesPage from './pages/taxonomies/TaxonomiesPage';
import SubmissionsPage from './pages/submissions/SubmissionsPage';
import MediaPage from './pages/media/MediaPage';
import SettingsPage, { SettingsIndex } from './pages/settings/SettingsPage';
import AuthorsPage from './pages/authors/AuthorsPage';
import ConnectPage from './pages/connect/ConnectPage';
import NotFoundPage from './pages/NotFoundPage';
import LoadingScreen from './components/LoadingScreen';

// The editor pulls in Tiptap; load it on demand so sign-in stays light.
const PostEditorPage = lazy(() => import('./pages/posts/PostEditorPage'));
const PageEditorPage = lazy(() => import('./pages/pages/PageEditorPage'));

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
        // AI app consent screen: signed in, but without the admin chrome.
        { path: 'connect/:id', element: <ConnectPage /> },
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
                { path: 'taxonomies', element: <TaxonomiesPage /> },
                { path: 'authors', element: <AuthorsPage /> },
              ],
            },
            {
              element: <RequirePermission any={['pages']} />,
              children: [
                { path: 'pages', element: <PagesListPage /> },
                // Same pattern as posts: one route for new + edit.
                {
                  path: 'pages/:id',
                  element: (
                    <Suspense fallback={<LoadingScreen />}>
                      <PageEditorPage />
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
              element: <RequirePermission any={['blogs', 'pages', 'settings']} />,
              children: [{ path: 'media', element: <MediaPage /> }],
            },
            { path: 'settings', element: <SettingsIndex /> },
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
