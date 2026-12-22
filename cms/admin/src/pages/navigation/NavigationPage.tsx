import { Link as RouterLink } from 'react-router-dom';
import { useSite } from '../../features/SiteContext';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import PageHeader from '../../components/PageHeader';
import FormTextField from '../../components/FormTextField';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { FORM_MODES } from '../../utils/forms';
import { formatDateTime } from '../../utils/format';

// Server: cms/server/src/lib/navigation.ts, routes/navigation.ts.
type Site = 'main' | 'shop';

interface NavItem {
  id: string;
  label: string;
  href: string;
  newTab: boolean;
  description: string;
  icon: string;
  children: NavItem[];
}

interface NavMenu {
  key: string;
  label: string;
  ariaLabels: string[];
  enabled: boolean;
  heading: string;
  supportsChildren: boolean;
  items: NavItem[];
  importedAt: string | null;
}

interface SiteResponse {
  site: Site;
  menus: NavMenu[];
  seoEnabled: boolean;
  /** false = Settings → Blog is off, so links to /blog are hidden on the websites. */
  blogEnabled: boolean;
}

/** A link to the blog: /blog/…, or print-fast.com/blog/…. */
const isBlogLink = (href: string) => /^(https?:\/\/(www\.)?(shop\.)?print-fast\.com)?\/blog(\/|$|[?#])/i.test(href.trim());

/** Red note under a blog link while the blog is switched off. */
function BlogOffNote() {
  return (
    <Typography variant="caption" component="div" sx={{ color: 'error.main', fontWeight: 600, mt: 0.25 }}>
      Hidden on the website: you have switched the blog off. To change this, go to{' '}
      <Link component={RouterLink} to="/settings/blog" color="inherit" underline="always">
        Blog settings
      </Link>
      .
    </Typography>
  );
}

interface LinkOption {
  href: string;
  label: string;
  group: string;
}

const SITE_LABEL: Record<Site, string> = { main: 'print-fast.com', shop: 'shop.print-fast.com' };
const newId = () => Math.random().toString(16).slice(2, 14);
const HREF = /^(\/(?!\/)|https?:\/\/|mailto:|tel:|#)/i;

const itemSchema = yup.object({
  label: yup.string().trim().required('Enter the link text').max(80, 'Keep it under 80 characters'),
  href: yup
    .string()
    .trim()
    .max(1000)
    .defined()
    .test('href', 'Use a path like /about-us/, a full https:// link, mailto: or tel:', (v) => !v || HREF.test(v))
    .when('$isParent', { is: true, then: (s) => s, otherwise: (s) => s.required('Enter where the link goes') }),
  newTab: yup.boolean().defined(),
  description: yup.string().trim().max(200, 'Keep it under 200 characters').defined(),
  icon: yup
    .string()
    .trim()
    .max(80)
    .defined()
    .test('icon', 'Use Font Awesome classes like "fa-solid fa-globe"', (v) => !v || /^[a-z0-9 -]+$/i.test(v)),
});
type ItemValues = yup.InferType<typeof itemSchema>;

// ---------------------------------------------------------------------------
// Item dialog
// ---------------------------------------------------------------------------
function ItemDialog({
  open,
  initial,
  isChild,
  hasChildren,
  menu,
  options,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: NavItem | null;
  isChild: boolean;
  hasChildren: boolean;
  menu: NavMenu;
  options: LinkOption[];
  onClose: () => void;
  onSave: (v: ItemValues) => void;
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const { control, handleSubmit, reset } = useForm<ItemValues>({
    ...FORM_MODES,
    resolver: yupResolver(itemSchema) as unknown as Resolver<ItemValues>,
    context: { isParent: hasChildren },
    defaultValues: { label: '', href: '', newTab: false, description: '', icon: '' },
  });

  useEffect(() => {
    if (open) reset({ label: initial?.label ?? '', href: initial?.href ?? '', newTab: initial?.newTab ?? false, description: initial?.description ?? '', icon: initial?.icon ?? '' });
  }, [open, initial, reset]);

  const showExtras = menu.supportsChildren && isChild;

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="sm" fullWidth aria-labelledby="nav-item-title">
      <Box
        component="form"
        noValidate
        onSubmit={(e) => {
          e.stopPropagation();
          void handleSubmit(onSave)(e);
        }}
      >
        <DialogTitle id="nav-item-title">{initial ? 'Edit link' : isChild ? 'Add a sub-item' : 'Add a link'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <FormTextField control={control} name="label" label="Link text" required counter={80} autoFocus />
            <Controller
              control={control}
              name="href"
              render={({ field, fieldState }) => (
                <Autocomplete
                  freeSolo
                  options={options}
                  groupBy={(o) => (typeof o === 'string' ? '' : o.group)}
                  getOptionLabel={(o) => (typeof o === 'string' ? o : o.href)}
                  renderOption={(props, o) => (
                    <li {...props} key={`${o.group}:${o.href}`}>
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {o.label}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {o.href}
                        </Typography>
                      </Box>
                    </li>
                  )}
                  inputValue={field.value ?? ''}
                  onInputChange={(_, v) => field.onChange(v)}
                  onChange={(_, v) => field.onChange(typeof v === 'string' ? v : v?.href ?? '')}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Link to"
                      required={!hasChildren}
                      placeholder="/about-us/ or https://…"
                      onBlur={field.onBlur}
                      error={!!fieldState.error}
                      helperText={
                        fieldState.error?.message ??
                        (hasChildren ? 'This item opens a dropdown, so its own link is not used on the site.' : 'Pick a page or type any path or full link.')
                      }
                    />
                  )}
                />
              )}
            />
            <Controller
              control={control}
              name="newTab"
              render={({ field }) => (
                <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Open in a new tab" />
              )}
            />
            {showExtras && (
              <>
                <FormTextField control={control} name="description" label="Description" counter={200} multiline minRows={2} helperText="The small second line under the link in the dropdown. Optional." />
                <FormTextField control={control} name="icon" label="Icon (Font Awesome)" placeholder="fa-solid fa-globe" helperText="Shown in the dropdown's icon tile. Leave empty for no icon." />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained">
            {initial ? 'Update' : 'Add'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
function RowActions({
  label,
  first,
  last,
  onUp,
  onDown,
  onEdit,
  onDelete,
  onAddChild,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddChild?: () => void;
}) {
  return (
    <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }}>
      {onAddChild && (
        <Tooltip title="Add a sub-item">
          <IconButton size="small" onClick={onAddChild} aria-label={`Add a sub-item under ${label}`}>
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip title="Move up">
        <span>
          <IconButton size="small" onClick={onUp} disabled={first} aria-label={`Move ${label} up`}>
            <ArrowUpwardIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Move down">
        <span>
          <IconButton size="small" onClick={onDown} disabled={last} aria-label={`Move ${label} down`}>
            <ArrowDownwardIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Edit">
        <IconButton size="small" onClick={onEdit} aria-label={`Edit ${label}`}>
          <EditOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Delete">
        <IconButton size="small" onClick={onDelete} aria-label={`Delete ${label}`}>
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

const move = <T,>(list: T[], i: number, d: -1 | 1) => {
  const next = [...list];
  const j = i + d;
  if (j < 0 || j >= next.length) return list;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

type EditTarget = { parent: number | null; index: number | null } | null;

export default function NavigationPage() {
  const notify = useNotify();
  // The website comes from the top-bar switcher; the toggle below changes it too.
  const { site, setSite } = useSite();
  const [menus, setMenus] = useState<NavMenu[] | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [seoEnabled, setSeoEnabled] = useState(true);
  const [blogEnabled, setBlogEnabled] = useState(true);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'import' | 'check' | null>(null);
  const [edit, setEdit] = useState<EditTarget>(null);
  const [remove, setRemove] = useState<{ parent: number | null; index: number } | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const [options, setOptions] = useState<LinkOption[]>([]);
  const [check, setCheck] = useState<Record<string, boolean> | null>(null);

  const dirty = menus !== null && JSON.stringify(menus) !== saved;

  const load = useCallback(async (s: Site) => {
    setMenus(null);
    setError(null);
    setCheck(null);
    try {
      const r = await api.get<SiteResponse>(`/navigation/${s}`);
      setMenus(r.menus);
      setSaved(JSON.stringify(r.menus));
      setSeoEnabled(r.seoEnabled);
      setBlogEnabled(r.blogEnabled !== false);
      setSelected(0);
    } catch (err) {
      setError(errorMessage(err));
      setMenus([]);
    }
  }, []);

  useEffect(() => {
    void load(site);
  }, [site, load]);

  // Link suggestions: the site's built-in pages and its CMS pages (best effort).
  useEffect(() => {
    Promise.allSettled([
      api.get<{ items: Array<{ site: string; path: string; title: string }> }>('/pages/site-pages'),
      api.get<{ items: Array<{ site: string; path: string; title: string; status: string }> }>('/pages', { site, limit: 100, status: 'published' }),
    ]).then(([builtIn, cms]) => {
      const out: LinkOption[] = [];
      if (builtIn.status === 'fulfilled') {
        for (const p of builtIn.value.items) {
          if (p.site === site) out.push({ href: p.path, label: p.title, group: 'Website pages' });
          else out.push({ href: `${p.site === 'main' ? 'https://print-fast.com' : 'https://shop.print-fast.com'}${p.path}`, label: p.title, group: 'Other site' });
        }
      }
      if (cms.status === 'fulfilled') for (const p of cms.value.items) out.push({ href: p.path, label: p.title, group: 'CMS pages' });
      if (site === 'main') out.push({ href: '/blog/', label: 'Blog', group: 'Blog' });
      else out.push({ href: 'https://print-fast.com/blog/', label: 'Blog', group: 'Blog' });
      const seen = new Set<string>();
      setOptions(out.filter((o) => (seen.has(o.group + o.href) ? false : (seen.add(o.group + o.href), true))));
    });
  }, [site]);

  const menu = menus?.[selected] ?? null;

  const updateMenu = (fn: (m: NavMenu) => NavMenu) => setMenus((all) => (all ? all.map((m, i) => (i === selected ? fn(m) : m)) : all));
  /** Changing a menu's links means it should show on the site: a menu that is Off is switched on. */
  const changeLinks = (fn: (m: NavMenu) => NavMenu) => {
    if (menu && !menu.enabled) notify(`"${menu.label}" is now switched on, so these links show on the website once you save.`, 'info');
    updateMenu((m) => ({ ...fn(m), enabled: true }));
  };

  const save = async () => {
    if (!menus) return;
    setBusy('save');
    setError(null);
    try {
      const r = await api.put<SiteResponse>(`/navigation/${site}`, { menus });
      setMenus(r.menus);
      setSaved(JSON.stringify(r.menus));
      const on = r.menus.filter((m) => m.enabled && m.items.length).length;
      notify(on ? 'Menus saved and live on the website now.' : 'Menus saved. All menus are Off, so the website keeps its built-in menus.', on ? 'success' : 'warning');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const runImport = async () => {
    setBusy('import');
    setError(null);
    try {
      const r = await api.post<{ menus: NavMenu[]; found: string[] }>(`/navigation/${site}/import`);
      // Keep switches of menus that already existed.
      const prev = new Map((menus ?? []).map((m) => [m.key, m]));
      setMenus(r.menus.map((m) => ({ ...m, enabled: prev.get(m.key)?.enabled ?? false })));
      setSelected(0);
      notify(`Read ${r.menus.length} menus from ${SITE_LABEL[site]}. Review them, then save.`, 'info');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      setConfirmImport(false);
    }
  };

  const runCheck = async () => {
    if (!menus) return;
    setBusy('check');
    try {
      const r = await api.post<{ previews: Array<{ ariaLabel: string; html: string | null }> }>(`/navigation/${site}/preview`, { menus });
      setCheck(Object.fromEntries(r.previews.map((p) => [p.ariaLabel, !!p.html])));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const editing = useMemo(() => {
    if (!edit || !menu) return null;
    if (edit.index === null) return null;
    return edit.parent === null ? menu.items[edit.index] : menu.items[edit.parent]?.children[edit.index] ?? null;
  }, [edit, menu]);

  const onSaveItem = (v: ItemValues) => {
    if (!edit) return;
    const clean = { label: v.label.trim(), href: v.href.trim(), newTab: v.newTab, description: v.description.trim(), icon: v.icon.trim() };
    changeLinks((m) => {
      const items = m.items.map((i) => ({ ...i, children: [...i.children] }));
      if (edit.parent === null) {
        if (edit.index === null) items.push({ id: newId(), children: [], ...clean });
        else items[edit.index] = { ...items[edit.index], ...clean };
      } else {
        const parent = items[edit.parent];
        if (edit.index === null) parent.children.push({ id: newId(), children: [], ...clean });
        else parent.children[edit.index] = { ...parent.children[edit.index], ...clean };
      }
      return { ...m, items };
    });
    setEdit(null);
  };

  const onDelete = () => {
    if (!remove) return;
    changeLinks((m) => {
      if (remove.parent === null) return { ...m, items: m.items.filter((_, i) => i !== remove.index) };
      return { ...m, items: m.items.map((it, i) => (i === remove.parent ? { ...it, children: it.children.filter((_, j) => j !== remove.index) } : it)) };
    });
    setRemove(null);
  };

  const origin = site === 'main' ? 'https://print-fast.com' : 'https://shop.print-fast.com';

  return (
    <>
      <PageHeader
        title="Navigation"
        subtitle="The header and footer menus of the websites."
        actions={
          <>
            <Button variant="outlined" color="secondary" startIcon={busy === 'import' ? <CircularProgress size={16} color="inherit" /> : <CloudDownloadOutlinedIcon />} onClick={() => setConfirmImport(true)} disabled={!!busy || !menus}>
              Import from live site
            </Button>
            <Button variant="contained" startIcon={busy === 'save' ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />} onClick={save} disabled={!!busy || !dirty}>
              Save menus
            </Button>
          </>
        }
      />

      <Stack spacing={2} sx={{ mb: 3 }}>
        <ToggleButtonGroup exclusive size="small" color="primary" value={site} onChange={(_, v) => v && (!dirty || window.confirm('Discard unsaved menu changes?')) && setSite(v)} aria-label="Website">
          <ToggleButton value="main">Main site · print-fast.com</ToggleButton>
          <ToggleButton value="shop">Shop · shop.print-fast.com</ToggleButton>
        </ToggleButtonGroup>
        <Alert severity="info">
          A menu switched on here replaces the site&apos;s built-in menu on every page the CMS serves: built-in pages, pages built in the CMS and the blog. The new links copy the site&apos;s own link styles.
          Pages the CMS does not serve keep the built-in menu: when the CMS is unavailable, or for addresses not listed in the site&apos;s sitemap (such as the 404 page).
          {!seoEnabled && ' SEO & GEO is off, so built-in pages are passed through the CMS only while a menu of that site is switched on.'} Saved changes are live at once.
        </Alert>
        {!blogEnabled && menus?.some((m) => m.items.some((i) => isBlogLink(i.href) || i.children.some((c) => isBlogLink(c.href)))) && (
          <Alert severity="error">
            You have switched the blog off, so the Blog link in these menus is hidden on the website (shown in red below). To change this option, go to{' '}
            <Link component={RouterLink} to="/settings/blog" color="inherit" underline="always" sx={{ fontWeight: 700 }}>
              Settings → Blog
            </Link>
            .
          </Alert>
        )}
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      </Stack>

      {!menus ? (
        <LoadingScreen />
      ) : (
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 4, lg: 3 }}>
            <Card>
              <List component="nav" aria-label="Menus" dense disablePadding>
                {menus.map((m, i) => (
                  <ListItemButton key={m.key} selected={i === selected} onClick={() => setSelected(i)} sx={{ py: 1.25 }}>
                    <ListItemText
                      primary={m.label}
                      secondary={`${m.items.length} link${m.items.length === 1 ? '' : 's'}`}
                      slotProps={{ primary: { sx: { fontWeight: 600 } } }}
                    />
                    <Chip size="small" label={m.enabled ? 'On' : 'Off'} color={m.enabled ? 'success' : 'default'} variant={m.enabled ? 'filled' : 'outlined'} />
                  </ListItemButton>
                ))}
                {!menus.length && (
                  <Box sx={{ p: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      No menus yet. Use “Import from live site”.
                    </Typography>
                  </Box>
                )}
              </List>
            </Card>
            <Button sx={{ mt: 2 }} fullWidth size="small" startIcon={busy === 'check' ? <CircularProgress size={14} /> : <FactCheckOutlinedIcon />} onClick={runCheck} disabled={!!busy}>
              Check against the live site
            </Button>
            {check && (
              <Stack spacing={0.5} sx={{ mt: 1 }}>
                {Object.entries(check).map(([aria, ok]) => (
                  <Typography key={aria} variant="caption" color={ok ? 'success.main' : 'error.main'}>
                    {ok ? '✓' : '✗'} &lt;nav aria-label=&quot;{aria}&quot;&gt; {ok ? 'found and rewritten' : 'not found on the home page'}
                  </Typography>
                ))}
              </Stack>
            )}
          </Grid>

          {menu && (
            <Grid size={{ xs: 12, md: 8, lg: 9 }}>
              <Grid container spacing={3}>
                <Grid size={{ xs: 12, lg: 7 }}>
                  <Card>
                    <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                      <Stack spacing={2.5}>
                        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
                          <Box>
                            <Typography variant="h6" component="h2">
                              {menu.label}
                            </Typography>
                            <Typography variant="body2" color="text.secondary">
                              Replaces {menu.ariaLabels.map((a) => `<nav aria-label="${a}">`).join(' and ')}
                              {menu.importedAt ? ` · read from the live site ${formatDateTime(menu.importedAt)}` : ''}
                            </Typography>
                          </Box>
                          <FormControlLabel
                            control={<Switch checked={menu.enabled} onChange={(e) => updateMenu((m) => ({ ...m, enabled: e.target.checked }))} />}
                            label={menu.enabled ? 'Managed by the CMS' : 'Site’s built-in menu'}
                          />
                        </Box>
                        {menu.enabled && !menu.items.length && <Alert severity="warning">This menu has no links, so the site keeps its built-in menu.</Alert>}
                        {!menu.supportsChildren && (
                          <TextField
                            label="Column heading"
                            value={menu.heading}
                            onChange={(e) => updateMenu((m) => ({ ...m, heading: e.target.value.slice(0, 80) }))}
                            helperText="Shown above the links in the footer. Leave empty to keep the site's heading."
                            size="small"
                          />
                        )}
                        <Divider />
                        <Stack spacing={1} component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label={`Links of ${menu.label}`}>
                          {menu.items.map((item, i) => (
                            <Box component="li" key={item.id}>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1.25, borderRadius: 1.5, border: 1, borderColor: !blogEnabled && isBlogLink(item.href) ? 'error.main' : 'divider', bgcolor: !blogEnabled && isBlogLink(item.href) ? '#fdecec' : 'background.paper' }}>
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                  <Typography sx={{ fontWeight: 600, color: !blogEnabled && isBlogLink(item.href) ? 'error.dark' : undefined }} noWrap>
                                    {item.label}
                                    {item.newTab && <OpenInNewIcon sx={{ fontSize: 14, ml: 0.75, verticalAlign: 'middle', color: 'text.secondary' }} aria-label="opens in a new tab" />}
                                  </Typography>
                                  <Typography variant="caption" color="text.secondary" noWrap component="div">
                                    {item.children.length ? `Dropdown · ${item.children.length} sub-item${item.children.length === 1 ? '' : 's'}` : item.href}
                                  </Typography>
                                  {!blogEnabled && isBlogLink(item.href) && <BlogOffNote />}
                                </Box>
                                <RowActions
                                  label={item.label}
                                  first={i === 0}
                                  last={i === menu.items.length - 1}
                                  onUp={() => changeLinks((m) => ({ ...m, items: move(m.items, i, -1) }))}
                                  onDown={() => changeLinks((m) => ({ ...m, items: move(m.items, i, 1) }))}
                                  onEdit={() => setEdit({ parent: null, index: i })}
                                  onDelete={() => setRemove({ parent: null, index: i })}
                                  onAddChild={menu.supportsChildren ? () => setEdit({ parent: i, index: null }) : undefined}
                                />
                              </Box>
                              {item.children.length > 0 && (
                                <Stack spacing={0.75} component="ol" sx={{ listStyle: 'none', p: 0, m: 0, mt: 0.75, pl: { xs: 2, sm: 4 } }} aria-label={`Sub-items of ${item.label}`}>
                                  {item.children.map((c, j) => (
                                    <Box component="li" key={c.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, borderRadius: 1.5, bgcolor: !blogEnabled && isBlogLink(c.href) ? '#fdecec' : 'action.hover', border: !blogEnabled && isBlogLink(c.href) ? 1 : 0, borderColor: 'error.main' }}>
                                      <SubdirectoryArrowRightIcon fontSize="small" sx={{ color: 'text.disabled' }} aria-hidden />
                                      <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600, color: !blogEnabled && isBlogLink(c.href) ? 'error.dark' : undefined }} noWrap>
                                          {c.label}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary" noWrap component="div">
                                          {c.href}
                                        </Typography>
                                        {!blogEnabled && isBlogLink(c.href) && <BlogOffNote />}
                                      </Box>
                                      <RowActions
                                        label={c.label}
                                        first={j === 0}
                                        last={j === item.children.length - 1}
                                        onUp={() => changeLinks((m) => ({ ...m, items: m.items.map((it, k) => (k === i ? { ...it, children: move(it.children, j, -1) } : it)) }))}
                                        onDown={() => changeLinks((m) => ({ ...m, items: m.items.map((it, k) => (k === i ? { ...it, children: move(it.children, j, 1) } : it)) }))}
                                        onEdit={() => setEdit({ parent: i, index: j })}
                                        onDelete={() => setRemove({ parent: i, index: j })}
                                      />
                                    </Box>
                                  ))}
                                </Stack>
                              )}
                            </Box>
                          ))}
                        </Stack>
                        <Box>
                          <Button startIcon={<AddIcon />} onClick={() => setEdit({ parent: null, index: null })} disabled={menu.items.length >= 40}>
                            Add link
                          </Button>
                        </Box>
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>

                <Grid size={{ xs: 12, lg: 5 }}>
                  <Card sx={{ position: { lg: 'sticky' }, top: { lg: 88 } }}>
                    <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                      <Typography variant="overline" color="text.secondary">
                        Preview
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        How the menu reads on {SITE_LABEL[site]}{dirty ? ' (unsaved)' : ''}.
                      </Typography>
                      <Box sx={{ borderRadius: 2, bgcolor: menu.supportsChildren ? 'grey.50' : 'grey.900', color: menu.supportsChildren ? 'text.primary' : 'grey.100', p: 2 }}>
                        {menu.heading && !menu.supportsChildren && (
                          <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, letterSpacing: '.16em', textTransform: 'uppercase', mb: 1 }}>
                            {menu.heading}
                          </Typography>
                        )}
                        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexDirection: menu.supportsChildren ? 'row' : 'column', flexWrap: 'wrap', gap: menu.supportsChildren ? 2 : 0.75 }}>
                          {menu.items.filter((item) => blogEnabled || !isBlogLink(item.href)).map((item) => (
                            <Box component="li" key={item.id} sx={{ fontSize: 14 }}>
                              <Box
                                component="a"
                                href={item.href ? new URL(item.href, `${origin}/`).toString() : undefined}
                                target="_blank"
                                rel="noreferrer"
                                sx={{ color: 'inherit', fontWeight: 600, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                              >
                                {item.label}
                                {item.children.length > 0 && ' ▾'}
                              </Box>
                              {item.children.length > 0 && (
                                <Box component="ul" sx={{ listStyle: 'none', pl: 1.5, m: 0, mt: 0.5, borderLeft: 2, borderColor: 'divider' }}>
                                  {item.children.filter((c) => blogEnabled || !isBlogLink(c.href)).map((c) => (
                                    <Box component="li" key={c.id} sx={{ fontSize: 13, py: 0.25 }}>
                                      {c.label}
                                    </Box>
                                  ))}
                                </Box>
                              )}
                            </Box>
                          ))}
                          {!menu.items.length && (
                            <Typography variant="body2" sx={{ opacity: 0.7 }}>
                              No links yet.
                            </Typography>
                          )}
                        </Box>
                      </Box>
                      <Button size="small" sx={{ mt: 2 }} href={`${origin}/`} target="_blank" rel="noreferrer" endIcon={<OpenInNewIcon fontSize="small" />}>
                        Open {SITE_LABEL[site]}
                      </Button>
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>
            </Grid>
          )}
        </Grid>
      )}

      {menu && (
        <ItemDialog
          open={!!edit}
          initial={editing}
          isChild={edit?.parent !== null && edit?.parent !== undefined}
          hasChildren={edit?.parent === null && !!editing?.children.length}
          menu={menu}
          options={options}
          onClose={() => setEdit(null)}
          onSave={onSaveItem}
        />
      )}
      <ConfirmDialog
        open={!!remove}
        title="Delete this link?"
        message={remove?.parent === null && menu?.items[remove.index]?.children.length ? 'Its sub-items are deleted too. Nothing changes on the site until you save.' : 'Nothing changes on the site until you save.'}
        confirmLabel="Delete"
        onClose={() => setRemove(null)}
        onConfirm={onDelete}
      />
      <ConfirmDialog
        open={confirmImport}
        title={`Import menus from ${SITE_LABEL[site]}?`}
        message="The menus of the live home page replace what is in this editor (unsaved). Switches you already set are kept. Review the result, then save."
        confirmLabel="Import"
        danger={false}
        onClose={() => setConfirmImport(false)}
        onConfirm={runImport}
      />
    </>
  );
}
