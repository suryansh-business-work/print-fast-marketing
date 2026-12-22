import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlineOutlined';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import MenuOpenOutlinedIcon from '@mui/icons-material/MenuOpenOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import type { Permission } from '../types';

export interface NavLinkItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  /** Visible when the user has any of these; omitted = everyone. */
  any?: Permission[];
  /** Hidden when this feature switch (Settings → Advanced) is off. */
  feature?: string;
  /** A small tag next to the label, e.g. "Soon". */
  badge?: string;
  end?: boolean;
}

/** A collapsible group. Shown when at least one child is visible; permissions are per child. */
export interface NavGroupItem {
  /** Stable key: remembered open/closed state and element ids. */
  id: string;
  label: string;
  icon: React.ReactNode;
  children: NavLinkItem[];
}

export type NavItem = NavLinkItem | NavGroupItem;

export const isGroup = (item: NavItem): item is NavGroupItem => 'children' in item;

export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: <DashboardOutlinedIcon />, end: true },
  {
    id: 'blog',
    label: 'Blog',
    icon: <ArticleOutlinedIcon />,
    children: [
      { label: 'Posts', to: '/posts', icon: <DescriptionOutlinedIcon />, any: ['blogs'], feature: 'blog.posts' },
      { label: 'Categories & tags', to: '/taxonomies', icon: <LocalOfferOutlinedIcon />, any: ['blogs'], feature: 'blog.taxonomies' },
      { label: 'Authors', to: '/authors', icon: <PeopleOutlineIcon />, any: ['blogs'], feature: 'blog.authors' },
    ],
  },
  { label: 'Pages', to: '/pages', icon: <WebOutlinedIcon />, any: ['pages'], feature: 'pages' },
  { label: 'Navigation', to: '/navigation', icon: <MenuOpenOutlinedIcon />, any: ['pages', 'settings'], feature: 'navigation' },
  { label: 'Form submissions', to: '/submissions', icon: <InboxOutlinedIcon />, any: ['forms'], feature: 'forms' },
  { label: 'Media library', to: '/media', icon: <PhotoLibraryOutlinedIcon />, any: ['blogs', 'pages', 'settings'], feature: 'media' },
  { label: 'Activity calendar', to: '/calendar', icon: <CalendarMonthOutlinedIcon />, feature: 'dashboard.calendar' },
  { label: 'Social', to: '/social', icon: <ShareOutlinedIcon />, feature: 'social', badge: 'Soon' },
  { label: 'Settings', to: '/settings', icon: <SettingsOutlinedIcon />, any: ['settings', 'admins'] },
];
