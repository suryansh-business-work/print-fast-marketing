import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import type { Permission } from '../types';

export interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  /** Visible when the user has any of these; omitted = everyone. */
  any?: Permission[];
  end?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: <DashboardOutlinedIcon />, end: true },
  { label: 'Blog posts', to: '/posts', icon: <ArticleOutlinedIcon />, any: ['blogs'] },
  { label: 'Form submissions', to: '/submissions', icon: <InboxOutlinedIcon />, any: ['forms'] },
  { label: 'Media library', to: '/media', icon: <PhotoLibraryOutlinedIcon />, any: ['blogs', 'settings'] },
  { label: 'Settings', to: '/settings', icon: <SettingsOutlinedIcon />, any: ['settings', 'admins'] },
];
