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
import SocialPage from './pages/social/SocialPage';
import ActivityCalendarPage from './pages/calendar/ActivityCalendarPage';
import LoadingScreen from './components/LoadingScreen';
import { FeaturesProvider, RequireFeature } from './features/FeaturesContext';
import { SiteProvider } from './features/SiteContext';

// The editor pulls in Tiptap; load it on demand so sign-in stays light.
const PostEditorPage = lazy(() => import('./pages/posts/PostEditorPage'));
const PageEditorPage = lazy(() => import('./pages/pages/PageEditorPage'));
// GrapesJS is large: only loaded when the live editor opens.
const LiveEditorPage = lazy(() => import('./pages/pages/live/LiveEditorPage'));
const NavigationPage = lazy(() => import('./pages/navigation/NavigationPage'));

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
                {
                  element: <RequireFeature feature="blog.posts" name="Blog posts" />,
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
                { element: <RequireFeature feature="blog.taxonomies" name="Categories & tags" />, children: [{ path: 'taxonomies', element: <TaxonomiesPage /> }] },
                { element: <RequireFeature feature="blog.authors" name="Authors" />, children: [{ path: 'authors', element: <AuthorsPage /> }] },
              ],
            },
            {
              element: <RequirePermission any={['pages']} />,
              children: [
                {
                  element: <RequireFeature feature="pages" name="Pages" />,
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
                {
                  element: <RequireFeature feature="pages.liveEditor" name="The live editor" />,
                  children: [
                    {
                      path: 'pages/:id/live',
                      element: (
                        <Suspense fallback={<LoadingScreen />}>
                          <LiveEditorPage />
                        </Suspense>
                      ),
                    },
                  ],
                },
                  ],
                },
              ],
            },
            {
              element: <RequirePermission any={['pages', 'settings']} />,
              children: [
                {
                  element: <RequireFeature feature="navigation" name="Navigation menus" />,
                  children: [
                    {
                      path: 'navigation',
                      element: (
                        <Suspense fallback={<LoadingScreen />}>
                          <NavigationPage />
                        </Suspense>
                      ),
                    },
                  ],
                },
              ],
            },
            {
              element: <RequirePermission any={['forms']} />,
              children: [{ element: <RequireFeature feature="forms" name="Form submissions" />, children: [{ path: 'submissions', element: <SubmissionsPage /> }] }],
            },
            {
              element: <RequirePermission any={['blogs', 'pages', 'settings']} />,
              children: [{ element: <RequireFeature feature="media" name="Media library" />, children: [{ path: 'media', element: <MediaPage /> }] }],
            },
            { element: <RequireFeature feature="dashboard.calendar" name="Activity calendar" />, children: [{ path: 'calendar', element: <ActivityCalendarPage /> }] },
            { element: <RequireFeature feature="social" name="Social" />, children: [{ path: 'social', element: <SocialPage /> }] },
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
          <FeaturesProvider>
            <SiteProvider>
              <RouterProvider router={router} />
            </SiteProvider>
          </FeaturesProvider>
        </AuthProvider>
      </NotifyProvider>
    </ThemeProvider>
  );
}
