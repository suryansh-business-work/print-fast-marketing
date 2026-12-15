import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlineOutlined';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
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
  { label: 'Categories & tags', to: '/taxonomies', icon: <LocalOfferOutlinedIcon />, any: ['blogs'] },
  { label: 'Authors', to: '/authors', icon: <PeopleOutlineIcon />, any: ['blogs'] },
  { label: 'Pages', to: '/pages', icon: <WebOutlinedIcon />, any: ['pages'] },
  { label: 'Form submissions', to: '/submissions', icon: <InboxOutlinedIcon />, any: ['forms'] },
  { label: 'Media library', to: '/media', icon: <PhotoLibraryOutlinedIcon />, any: ['blogs', 'pages', 'settings'] },
  { label: 'Settings', to: '/settings', icon: <SettingsOutlinedIcon />, any: ['settings', 'admins'] },
];
