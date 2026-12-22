import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  IconButton,
  InputBase,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import WebOutlinedIcon from '@mui/icons-material/WebOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import PhotoOutlinedIcon from '@mui/icons-material/PhotoOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import SubdirectoryArrowLeftIcon from '@mui/icons-material/SubdirectoryArrowLeft';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeatures } from '../features/FeaturesContext';
import Highlight from '../components/Highlight';
import { brand } from '../theme';
import { isGroup, NAV_ITEMS, type NavLinkItem } from './navItems';
import { searchSettings, settingsPath } from '../utils/settingsSearch';

interface ServerResults {
  q: string;
  posts: { id: string; title: string; slug: string; status: string; snippet: string }[];
  pages: { id: string; title: string; path: string; site: string; status: string }[];
  submissions: { id: string; form: string; who: string; status: string; createdAt: string; snippet: string }[];
  media: { id: string; name: string; url: string; kind: string }[];
}

interface Row {
  key: string;
  group: string;
  icon: React.ReactNode;
  title: string;
  hint?: string;
  chip?: string;
  to: string;
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;
const DEBOUNCE_MS = 250;
const MIN_CHARS = 2;
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Header search / command palette. Ctrl+K (⌘K) or "/" opens it. Menu items and settings are matched
 * in the browser at once; posts, pages, submissions and media come from GET /search after a short pause.
 */
export default function GlobalSearch() {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const navigate = useNavigate();
  const { can } = useAuth();
  const { on } = useFeatures();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [remote, setRemote] = useState<ServerResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const requestId = useRef(0);
  const enabled = on('search');

  // Shortcut.
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);

  // Debounce what is typed before asking the server.
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const my = ++requestId.current;
    if (debounced.length < MIN_CHARS) {
      setRemote(null);
      setLoading(false);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    api
      .get<ServerResults>('/search', { q: debounced })
      .then((r) => {
        if (my === requestId.current) setRemote(r);
      })
      .catch((e: Error) => {
        if (my === requestId.current) {
          setRemote(null);
          setError(e.message || 'Search failed');
        }
      })
      .finally(() => {
        if (my === requestId.current) setLoading(false);
      });
  }, [debounced, open]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setDebounced('');
    setRemote(null);
    setActive(0);
  }, []);

  // Menu items the admin may open.
  const navLinks = useMemo(() => {
    const flat: (NavLinkItem & { parent?: string })[] = NAV_ITEMS.flatMap((i) => (isGroup(i) ? i.children.map((c) => ({ ...c, parent: i.label })) : [i]));
    return flat.filter((i) => (!i.any || i.any.some((p) => can(p))) && (!i.feature || on(i.feature)));
  }, [can, on]);

  const rows = useMemo<Row[]>(() => {
    const q = query.trim();
    const lower = q.toLowerCase();
    const out: Row[] = [];
    const goTo = navLinks
      .filter((n) => !lower || `${n.parent ?? ''} ${n.label}`.toLowerCase().includes(lower))
      .map((n): Row => ({ key: `nav:${n.to}`, group: 'Go to', icon: n.icon, title: n.label, hint: n.parent, to: n.to }));
    out.push(...(lower ? goTo.slice(0, 6) : goTo.slice(0, 8)));
    if (on('search.settings')) {
      const hits = lower ? searchSettings(q, { can, on }, 6) : [];
      out.push(...hits.map((h): Row => ({ key: `set:${h.key}`, group: 'Settings', icon: <SettingsOutlinedIcon />, title: h.title, hint: h.trail, to: settingsPath(h) })));
    }
    if (remote && remote.q === debounced && q.length >= MIN_CHARS) {
      out.push(...remote.posts.map((p): Row => ({ key: `post:${p.id}`, group: 'Blog posts', icon: <ArticleOutlinedIcon />, title: p.title, hint: p.snippet || `/blog/${p.slug}`, chip: p.status, to: `/posts/${p.id}` })));
      out.push(...remote.pages.map((p): Row => ({ key: `page:${p.id}`, group: 'Pages', icon: <WebOutlinedIcon />, title: p.title, hint: `${p.site === 'shop' ? 'shop' : 'main'} · ${p.path}`, chip: p.status, to: `/pages/${p.id}` })));
      out.push(...remote.submissions.map((s): Row => ({ key: `sub:${s.id}`, group: 'Form submissions', icon: <InboxOutlinedIcon />, title: s.who, hint: s.snippet || s.form, chip: s.status, to: `/submissions?open=${s.id}` })));
      out.push(...remote.media.map((m): Row => ({ key: `media:${m.id}`, group: 'Media', icon: <PhotoOutlinedIcon />, title: m.name, hint: m.url, to: '/media' })));
    }
    return out;
  }, [query, navLinks, can, on, remote, debounced]);

  useEffect(() => setActive(0), [rows.length, debounced]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (r: Row) => {
    close();
    navigate(r.to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && rows[active]) {
      e.preventDefault();
      choose(rows[active]);
    }
  };

  if (!enabled) return null;

  const searching = query.trim().length >= MIN_CHARS;
  const waiting = searching && (query.trim() !== debounced || loading);
  const noMatches = searching && !waiting && !error && rows.length === 0;
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        aria-label="Search (Ctrl+K)"
        color="inherit"
        sx={{
          display: { xs: 'none', md: 'flex' },
          gap: 1,
          px: 1.5,
          minWidth: 220,
          justifyContent: 'flex-start',
          color: 'text.secondary',
          border: `1px solid ${brand.ink100}`,
          borderRadius: 2,
          fontWeight: 400,
          '&:hover': { borderColor: brand.ink200, bgcolor: 'action.hover' },
        }}
      >
        <SearchIcon fontSize="small" />
        <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>Search…</Box>
        <Box component="kbd" sx={{ fontSize: 11, px: 0.75, py: 0.1, border: `1px solid ${brand.ink100}`, borderRadius: 1, color: 'text.secondary', fontFamily: 'inherit' }}>
          {isMac ? '⌘K' : 'Ctrl K'}
        </Box>
      </Button>
      <IconButton onClick={() => setOpen(true)} aria-label="Search" sx={{ display: { md: 'none' } }}>
        <SearchIcon />
      </IconButton>

      <Dialog
        open={open}
        onClose={close}
        fullScreen={fullScreen}
        fullWidth
        maxWidth="sm"
        aria-label="Search"
        slotProps={{ paper: { sx: { alignSelf: { sm: 'flex-start' }, mt: { sm: '10vh' }, borderRadius: { sm: 3 } } } }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderBottom: `1px solid ${brand.ink100}` }}>
          {waiting ? <CircularProgress size={20} /> : <SearchIcon color="action" />}
          <InputBase
            autoFocus
            fullWidth
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search posts, pages, submissions, media, settings…"
            inputProps={{ 'aria-label': 'Search', role: 'combobox', 'aria-expanded': true, 'aria-controls': 'global-search-list', 'aria-activedescendant': rows[active] ? `gs-row-${active}` : undefined, autoComplete: 'off', spellCheck: false }}
            sx={{ fontSize: 17 }}
          />
          {fullScreen && (
            <IconButton onClick={close} aria-label="Close search" edge="end">
              <CloseIcon />
            </IconButton>
          )}
        </Box>

        <Box role="status" aria-live="polite" sx={visuallyHidden}>
          {waiting ? 'Searching' : error ? error : searching ? (rows.length ? `${rows.length} results` : 'No results') : ''}
        </Box>
        <List ref={listRef} id="global-search-list" role="listbox" aria-label="Search results" dense disablePadding sx={{ maxHeight: fullScreen ? 'none' : '60vh', overflowY: 'auto', flex: 1, py: 0.5 }}>
          {rows.map((r, i) => (
            <Box key={r.key} component="li" role="presentation" sx={{ listStyle: 'none' }}>
              {(i === 0 || rows[i - 1].group !== r.group) && (
                <ListSubheader disableSticky component="div" role="presentation" aria-hidden sx={{ lineHeight: '30px', fontSize: 12, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', bgcolor: 'transparent', color: 'text.secondary' }}>
                  {r.group}
                </ListSubheader>
              )}
              <ListItemButton
                id={`gs-row-${i}`}
                data-row={i}
                role="option"
                aria-selected={i === active}
                aria-label={`${r.group}: ${r.title}${r.hint ? `, ${r.hint}` : ''}${r.chip ? `, ${r.chip}` : ''}`}
                selected={i === active}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => choose(r)}
                sx={{ px: 2, borderRadius: 1, mx: 0.5, minHeight: 44 }}
              >
                <ListItemIcon sx={{ minWidth: 36, '& svg': { fontSize: 20 } }}>{r.icon}</ListItemIcon>
                <ListItemText
                  primary={<Highlight text={r.title} query={query} />}
                  secondary={r.hint ? <Highlight text={r.hint} query={query} /> : undefined}
                  slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
                />
                {r.chip && (
                  <Typography variant="caption" sx={{ ml: 1, px: 0.75, py: 0.1, borderRadius: 1, bgcolor: 'action.hover', textTransform: 'capitalize' }}>
                    {r.chip}
                  </Typography>
                )}
                {i === active && <SubdirectoryArrowLeftIcon fontSize="small" sx={{ ml: 1, color: 'text.secondary' }} />}
              </ListItemButton>
            </Box>
          ))}
          {noMatches && (
            <Box sx={{ px: 3, py: 4, textAlign: 'center' }}>
              <Typography sx={{ fontWeight: 600 }}>Nothing found for “{query.trim()}”</Typography>
              <Typography variant="body2" color="text.secondary">Try a shorter word, or part of a title, slug, email or file name.</Typography>
            </Box>
          )}
          {error && (
            <Typography color="error" variant="body2" sx={{ px: 3, py: 2 }}>
              {error}
            </Typography>
          )}
        </List>

        <Box sx={{ display: { xs: 'none', sm: 'flex' }, gap: 2, px: 2, py: 1, borderTop: `1px solid ${brand.ink100}`, color: 'text.secondary', fontSize: 12 }}>
          <span>↑↓ to move</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
          <Box sx={{ flex: 1 }} />
          <span>Type at least {MIN_CHARS} letters to search content</span>
        </Box>
      </Dialog>
    </>
  );
}
