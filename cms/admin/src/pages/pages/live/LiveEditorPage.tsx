import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link as RouterLink, useBlocker, useNavigate, useParams, type BlockerFunction } from 'react-router-dom';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import 'grapesjs/dist/css/grapes.min.css';
import { ValidationError } from 'yup';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  GlobalStyles,
  IconButton,
  Stack,
  Tab,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import DesktopWindowsOutlinedIcon from '@mui/icons-material/DesktopWindowsOutlined';
import TabletMacOutlinedIcon from '@mui/icons-material/TabletMacOutlined';
import PhoneIphoneOutlinedIcon from '@mui/icons-material/PhoneIphoneOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import EditNoteIcon from '@mui/icons-material/EditNote';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import TitleIcon from '@mui/icons-material/Title';
import SubjectIcon from '@mui/icons-material/Subject';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import SmartButtonOutlinedIcon from '@mui/icons-material/SmartButtonOutlined';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import CropFreeIcon from '@mui/icons-material/CropFree';
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule';
import TouchAppOutlinedIcon from '@mui/icons-material/TouchAppOutlined';
import LoadingScreen from '../../../components/LoadingScreen';
import StatusChip from '../../../components/StatusChip';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { useNotify } from '../../../components/Notify';
import { useFeature } from '../../../features/FeaturesContext';
import { api, ApiError, errorMessage } from '../../../api/client';
import { uploadMedia } from '../../../api/media';
import type { CmsPage, MediaFile, PageStatus } from '../../../types';
import { brand } from '../../../theme';
import { timeAgo } from '../../../utils/format';
import { formToInput, pageSchema, pageToForm, previewUrl, toFieldPath, type PageForm } from '../pageForm';
import { ADDABLE_TYPES, newSectionId, type SectionForm, type SectionType } from '../sections';
import { SECTION_META } from '../sectionMeta';
import { BASIC_BLOCKS, SAMPLE_PREFIX, sampleItem, sampleSection } from './blocks';
import {
  applySectionFlags,
  CANVAS_CSS,
  collectEntries,
  findSection,
  HIDE_HIDDEN_CSS,
  innerHtml,
  PF_SECTION,
  SECTION_ATTR,
  sectionIdOf,
  sectionTypePlugin,
  topLevelOf,
  wrapperHtml,
} from './canvas';
import { fetchCanvas, renderSections, splitHead, type CanvasPayload } from './liveApi';
import { browserParse, markFields } from './markers';
import { htmlSection, resolveSection, sectionLabel, syncSections } from './syncSections';
import SectionPanel, { type SectionState } from './SectionPanel';
import HistoryTools from '../../../components/history/HistoryTools';

// ---------------------------------------------------------------------------
// Live editor: the page drawn with the site's own styles in GrapesJS. Every
// change is written back into the typed sections the legacy editor edits
// (see syncSections.ts), and saved through the same page API.
// ---------------------------------------------------------------------------

type PanelTab = 'blocks' | 'layers' | 'style' | 'settings';
type DeviceId = 'desktop' | 'tablet' | 'mobile';

const DEVICES: Array<{ id: DeviceId; name: string; width: string; widthMedia: string; label: string; Icon: typeof DesktopWindowsOutlinedIcon }> = [
  { id: 'desktop', name: 'Desktop', width: '', widthMedia: '', label: 'Desktop', Icon: DesktopWindowsOutlinedIcon },
  { id: 'tablet', name: 'Tablet', width: '820px', widthMedia: '992px', label: 'Tablet', Icon: TabletMacOutlinedIcon },
  { id: 'mobile', name: 'Mobile', width: '390px', widthMedia: '480px', label: 'Mobile', Icon: PhoneIphoneOutlinedIcon },
];

const BASIC_ICONS: Record<string, typeof TitleIcon> = {
  'basic-heading-text': TitleIcon,
  'basic-text': SubjectIcon,
  'basic-image': ImageOutlinedIcon,
  'basic-button': SmartButtonOutlinedIcon,
  'basic-columns': ViewColumnOutlinedIcon,
  'basic-section': CropFreeIcon,
  'basic-divider': HorizontalRuleIcon,
};

interface Problem {
  sectionId: string | null;
  label: string;
  message: string;
}

interface Selection {
  sectionId: string | null;
  /** Top-level content outside any section (new custom HTML). */
  stray: boolean;
  element: string | null;
}

const PANEL_WIDTH = 340;

export default function LiveEditorPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const legacyOn = useFeature('pages.legacyEditor');

  const [page, setPage] = useState<CmsPage | null>(null);
  const [initial, setInitial] = useState<{ canvas: CanvasPayload; samples: CanvasPayload | null } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<PageStatus | null>(null);
  const [busySection, setBusySection] = useState(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>('blocks');
  const [device, setDevice] = useState<DeviceId>('desktop');
  const [showHidden, setShowHidden] = useState(true);
  const [selection, setSelection] = useState<Selection>({ sectionId: null, stray: false, element: null });
  const [undoState, setUndoState] = useState({ undo: false, redo: false });
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [tick, bump] = useReducer((x: number) => x + 1, 0);

  const editorRef = useRef<Editor | null>(null);
  const formRef = useRef<PageForm | null>(null);
  /** Typed sections by id as last drawn, with the latest hidden/anchor/background. */
  const originals = useRef<Record<string, SectionForm>>({});
  /** Each wrapper's markup right after it was drawn (rule a/b reference). */
  const baselines = useRef<Record<string, string>>({});
  const samples = useRef<Partial<Record<SectionType, { section: SectionForm; html: string; label: string }>>>({});
  const loading = useRef(false);
  const bypassBlock = useRef(false);

  const canvasEl = useRef<HTMLDivElement>(null);
  const layersEl = useRef<HTMLDivElement>(null);
  const stylesEl = useRef<HTMLDivElement>(null);
  const selectorsEl = useRef<HTMLDivElement>(null);
  const traitsEl = useRef<HTMLDivElement>(null);

  // ---- Load the page, its canvas and the section block samples ----------------
  useEffect(() => {
    let active = true;
    setLoadError(null);
    setInitial(null);
    setReady(false);
    Promise.all([
      api.get<{ page: CmsPage }>(`/pages/${encodeURIComponent(id)}`),
      fetchCanvas(id),
      renderSections(id, ADDABLE_TYPES.map(sampleSection), null).catch(() => null),
    ])
      .then(([{ page: p }, canvas, sampleCanvas]) => {
        if (!active) return;
        setPage(p);
        formRef.current = pageToForm(p);
        setInitial({ canvas, samples: sampleCanvas });
      })
      .catch((err) => active && setLoadError(errorMessage(err, 'Could not load this page.')));
    return () => {
      active = false;
    };
  }, [id]);

  const refreshUndo = useCallback(() => {
    const um = editorRef.current?.UndoManager;
    if (um) setUndoState({ undo: um.hasUndo(), redo: um.hasRedo() });
  }, []);

  /** Put the saved sections on the canvas (first load and after every save). */
  const drawSections = useCallback(
    (editor: Editor, canvas: CanvasPayload, sections: SectionForm[]) => {
      const byId = new Map(sections.map((s) => [s.id, s]));
      originals.current = {};
      baselines.current = {};
      const html = canvas.sections
        .map((dto) => {
          const s = byId.get(dto.id);
          if (!s) return '';
          originals.current[s.id] = s;
          const inner = s.type === 'html' ? dto.html : markFields(dto.html, s, browserParse);
          return wrapperHtml(s.id, s, dto.label, inner);
        })
        .join('');
      loading.current = true;
      try {
        editor.select();
        editor.Css.clear();
        editor.setComponents(html);
        for (const c of editor.getWrapper()?.components().models ?? []) {
          const sid = sectionIdOf(c);
          if (!sid) continue;
          applySectionFlags(c);
          baselines.current[sid] = innerHtml(c, true);
        }
      } catch (err) {
        loading.current = false;
        throw err;
      }
      // GrapesJS reports the redraw a moment later: only then is the canvas clean.
      window.setTimeout(() => {
        if (editorRef.current !== editor) return;
        editor.UndoManager.clear();
        editor.clearDirtyCount();
        loading.current = false;
        setDirty(false);
        refreshUndo();
        bump();
      }, 120);
    },
    [refreshUndo],
  );

  // ---- Create the editor ------------------------------------------------------
  useEffect(() => {
    if (!initial || !canvasEl.current) return;
    const { hrefs, css } = splitHead(initial.canvas.head);

    const frameStyles = (doc: Document) => {
      // The site's own <html>/<body> classes (fonts, colours, background) so sections look as they do live.
      for (const c of (initial.canvas.htmlClass ?? '').split(/\s+/).filter(Boolean)) doc.documentElement.classList.add(c);
      for (const c of (initial.canvas.bodyClass ?? '').split(/\s+/).filter(Boolean)) doc.body?.classList.add(c);
      if (doc.getElementById('pf-site-css')) return;
      doc.head.insertAdjacentHTML('beforeend', `<style id="pf-site-css">${css}</style><style id="pf-editor-css">${CANVAS_CSS}</style>`);
    };

    const editor = grapesjs.init({
      container: canvasEl.current,
      height: '100%',
      width: 'auto',
      storageManager: false,
      // Selecting is not an edit: keep it out of undo and the unsaved-changes count.
      undoManager: { trackSelection: false },
      noticeOnUnload: false,
      telemetry: false,
      showOffsets: true,
      panels: { defaults: [] },
      blockManager: { custom: true },
      layerManager: { appendTo: layersEl.current ?? undefined },
      styleManager: { appendTo: stylesEl.current ?? undefined },
      selectorManager: { appendTo: selectorsEl.current ?? undefined, componentFirst: true, states: [] },
      traitManager: { appendTo: traitsEl.current ?? undefined },
      deviceManager: { devices: DEVICES.map(({ id: did, name, width, widthMedia }) => ({ id: did, name, width, widthMedia })) },
      canvas: { styles: hrefs },
      parser: { optionsHtml: { allowScripts: false } },
      assetManager: {
        upload: '/api/cms/media?accept=image',
        uploadName: 'file',
        multiUpload: true,
        autoAdd: true,
        uploadFile: (ev: DragEvent) => {
          const target = ev.target as HTMLInputElement | null;
          const files = Array.from((ev.dataTransfer?.files ?? target?.files ?? []) as ArrayLike<File>);
          return Promise.all(
            files.map((f) =>
              uploadMedia(f)
                .then((m) => editorRef.current?.AssetManager.add({ type: 'image', src: m.url, name: m.originalName }))
                .catch((err) => notify(errorMessage(err, `Could not upload ${f.name}`), 'error')),
            ),
          ).then(() => undefined);
        },
      },
      plugins: [
        sectionTypePlugin,
        (ed: Editor) => ed.on('canvas:frame:load', ({ window }: { window: Window }) => frameStyles(window.document)),
      ],
    });
    editorRef.current = editor;

    // Section blocks: the sample sections, rendered by the site.
    samples.current = {};
    for (const dto of initial.samples?.sections ?? []) {
      const type = dto.type as SectionType;
      const section = sampleSection(type);
      const html = markFields(dto.html, section, browserParse);
      samples.current[type] = { section, html, label: SECTION_META[type].label };
      editor.Blocks.add(`section-${type}`, {
        label: SECTION_META[type].label,
        category: 'Sections',
        content: wrapperHtml(section.id, section, SECTION_META[type].label, html),
      });
    }
    for (const b of BASIC_BLOCKS) editor.Blocks.add(b.id, { label: b.label, category: 'Basic', content: b.content });

    // A section block dropped: give it its own id and remember its typed data.
    editor.on('component:add', (cmp: Component) => {
      if (loading.current || !cmp.is?.(PF_SECTION)) return;
      const sid = String(cmp.getAttributes()[SECTION_ATTR] ?? '');
      if (!sid.startsWith(SAMPLE_PREFIX)) return;
      const type = cmp.getAttributes()['data-pf-type'] as SectionType;
      const sample = samples.current[type];
      if (!sample) return;
      const nid = newSectionId();
      originals.current[nid] = { ...structuredClone(sample.section), id: nid };
      cmp.addAttributes({ [SECTION_ATTR]: nid });
      baselines.current[nid] = innerHtml(cmp, true);
      window.setTimeout(() => {
        editor.select(cmp);
        setTab('settings');
      }, 0);
    });

    const syncSelection = () => {
      const sel = editor.getSelected();
      const top = topLevelOf(sel, editor);
      const sid = sectionIdOf(top);
      setSelection({ sectionId: sid, stray: !!top && !sid, element: sel && !sel.is(PF_SECTION) ? sel.getName() : null });
    };
    editor.on('component:toggled', syncSelection);
    editor.on('component:remove', () => window.setTimeout(syncSelection, 0));

    let timer = 0;
    editor.on('update', () => {
      if (loading.current) return;
      setDirty(true);
      refreshUndo();
      window.clearTimeout(timer);
      timer = window.setTimeout(bump, 250);
    });

    editor.on('load', () => {
      const doc = editor.Canvas.getDocument();
      if (doc) frameStyles(doc);
      drawSections(editor, initial.canvas, formRef.current?.sections ?? []);
      setReady(true);
      api
        .get<{ items: MediaFile[] }>('/media', { kind: 'image', all: '1', limit: 200, sort: 'newest' })
        .then((r) => editor.AssetManager.add(r.items.map((m) => ({ type: 'image', src: m.url, name: m.originalName }))))
        .catch(() => undefined);
    });

    return () => {
      window.clearTimeout(timer);
      editor.destroy();
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  // ---- Canvas switches --------------------------------------------------------
  useEffect(() => {
    const ed = editorRef.current;
    if (!ready || !ed) return;
    ed.setDevice(device);
  }, [device, ready]);

  useEffect(() => {
    const doc = ready ? editorRef.current?.Canvas.getDocument() : null;
    if (!doc) return;
    doc.getElementById('pf-hide-hidden')?.remove();
    if (!showHidden) doc.head.insertAdjacentHTML('beforeend', `<style id="pf-hide-hidden">${HIDE_HIDDEN_CSS}</style>`);
  }, [showHidden, ready]);

  // ---- Unsaved changes --------------------------------------------------------
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) => dirty && !bypassBlock.current && currentLocation.pathname !== nextLocation.pathname,
      [dirty],
    ),
  );
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // ---- Helpers ----------------------------------------------------------------
  /** Id of the section drawn as the page's big top hero, from the current order. */
  const firstHeroId = (editor: Editor): string | null => {
    for (const c of editor.getWrapper()?.components().models ?? []) {
      const sid = sectionIdOf(c);
      const s = sid ? originals.current[sid] : undefined;
      if (!s) return null;
      if (s.hidden) continue;
      return s.type === 'hero' ? sid : null;
    }
    return null;
  };

  const reveal = (cmp: Component | undefined) => {
    const ed = editorRef.current;
    if (!ed || !cmp) return;
    ed.select(cmp);
    const el = cmp.getEl();
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** Draw one section again from typed data (after a layout option changed). */
  const redraw = async (sid: string, mutate: (s: SectionForm) => SectionForm) => {
    const ed = editorRef.current;
    const cmp = ed ? findSection(ed, sid) : undefined;
    const original = originals.current[sid];
    if (!ed || !cmp || !original) return;
    const res = resolveSection({ id: sid, html: innerHtml(cmp, true), cleanHtml: '' }, original, baselines.current[sid]);
    if (res.kind === 'converted') {
      notify('This section’s layout was changed on the canvas, so its options are no longer available.', 'warning');
      return;
    }
    const next = mutate(res.section);
    setBusySection(true);
    try {
      const out = await renderSections(id, [next], firstHeroId(ed) === sid ? sid : null);
      const dto = out.sections[0];
      cmp.components(markFields(dto?.html ?? '', next, browserParse));
      cmp.addAttributes({ 'data-pf-label': dto?.label ?? sectionLabel(next) });
      applySectionFlags(cmp);
      originals.current[sid] = next;
      baselines.current[sid] = innerHtml(cmp, true);
      // The canvas now matches the new typed data; older steps would undo into a stale state.
      ed.UndoManager.clear();
      setDirty(true);
      refreshUndo();
      bump();
    } catch (err) {
      notify(errorMessage(err, 'Could not update the section.'), 'error');
    } finally {
      setBusySection(false);
    }
  };

  const changeSection = (sid: string, patch: Partial<SectionForm>, rerender: boolean) => {
    if (rerender) return void redraw(sid, (s) => ({ ...s, ...patch }));
    const ed = editorRef.current;
    const cmp = ed ? findSection(ed, sid) : undefined;
    originals.current[sid] = { ...originals.current[sid], ...patch };
    if ('hidden' in patch && cmp) {
      if (patch.hidden) cmp.addAttributes({ 'data-pf-hidden': 'true' });
      else cmp.removeAttributes('data-pf-hidden');
    }
    setDirty(true);
    bump();
  };

  const changeItems = (sid: string, delta: 1 | -1) =>
    redraw(sid, (s) => {
      const items = [...(s.items ?? [])];
      if (delta > 0) items.push(sampleItem(s.type, items.length + 1));
      else items.pop();
      return { ...s, items };
    });

  const moveSection = (sid: string, dir: -1 | 1) => {
    const ed = editorRef.current;
    const cmp = ed ? findSection(ed, sid) : undefined;
    const root = ed?.getWrapper();
    if (!cmp || !root) return;
    const at = cmp.index();
    cmp.move(root, { at: dir < 0 ? Math.max(0, at - 1) : at + 2 });
    reveal(cmp);
    bump();
  };

  const duplicateSection = async (sid: string) => {
    const ed = editorRef.current;
    const cmp = ed ? findSection(ed, sid) : undefined;
    const original = originals.current[sid];
    const root = ed?.getWrapper();
    if (!ed || !cmp || !original || !root) return;
    const entry = { id: sid, html: innerHtml(cmp, true), cleanHtml: innerHtml(cmp, false) };
    const res = resolveSection(entry, original, baselines.current[sid]);
    const nid = newSectionId();
    let next: SectionForm;
    let inner: string;
    let label: string;
    if (res.section.type === 'html') {
      next = htmlSection({ ...res.section, id: nid }, entry.cleanHtml, `${sectionLabel(res.section)} (copy)`);
      inner = entry.cleanHtml;
      label = sectionLabel(next);
    } else {
      next = { ...structuredClone(res.section), id: nid };
      setBusySection(true);
      try {
        const out = await renderSections(id, [next], null);
        inner = markFields(out.sections[0]?.html ?? '', next, browserParse);
        label = out.sections[0]?.label ?? sectionLabel(next);
      } catch (err) {
        notify(errorMessage(err, 'Could not duplicate the section.'), 'error');
        return;
      } finally {
        setBusySection(false);
      }
    }
    originals.current[nid] = next;
    const [added] = root.append(wrapperHtml(nid, next, label, inner), { at: cmp.index() + 1 });
    if (added) {
      baselines.current[nid] = innerHtml(added, true);
      reveal(added);
    }
    notify('Section duplicated');
  };

  const deleteSection = (sid: string) => {
    const ed = editorRef.current;
    const cmp = ed ? findSection(ed, sid) : undefined;
    if (!ed || !cmp) return;
    ed.select();
    cmp.remove();
    notify('Section removed. Press Undo to bring it back.');
  };

  /** Click (or Enter) on a block: add it after the selected section, or at the end. */
  const appendBlock = (blockId: string) => {
    const ed = editorRef.current;
    const block = ed?.Blocks.get(blockId);
    const root = ed?.getWrapper();
    if (!ed || !block || !root) return;
    const top = topLevelOf(ed.getSelected(), ed);
    const at = top ? top.index() + 1 : root.components().length;
    const added = root.append(block.get('content') as string, { at });
    if (added[0]) reveal(added[0]);
  };

  // ---- Save -------------------------------------------------------------------
  const save = async (target: PageStatus) => {
    const ed = editorRef.current;
    const form = formRef.current;
    if (!ed || !form || !page) return;
    setProblems([]);
    setFormError(null);
    const result = syncSections({ entries: collectEntries(ed), originals: originals.current, baselines: baselines.current, newId: newSectionId });
    const values: PageForm = { ...form, status: target, sections: result.sections };
    const labelAt = (path: string) => {
      const m = /^sections\.(\d+)/.exec(toFieldPath(path));
      const s = m ? result.sections[Number(m[1])] : undefined;
      return { sectionId: s?.id ?? null, label: s ? sectionLabel(s) : 'Page' };
    };
    try {
      await pageSchema.validate(values, { abortEarly: false });
    } catch (err) {
      if (err instanceof ValidationError) {
        const list = (err.inner.length ? err.inner : [err]).map((e) => ({ ...labelAt(e.path ?? ''), message: e.message }));
        setProblems(list);
        notify('Some sections need attention before saving', 'error');
        return;
      }
      throw err;
    }
    setSaving(target);
    try {
      const res = await api.put<{ page: CmsPage }>(`/pages/${encodeURIComponent(id)}`, formToInput(values), { 'X-PF-Editor': 'live' });
      const saved = res.page;
      setPage(saved);
      formRef.current = pageToForm(saved);
      const updated = result.changes.filter((c) => c.kind === 'updated').length;
      const converted = result.changes.filter((c) => c.kind === 'converted').length;
      const added = result.changes.filter((c) => c.kind === 'added').length;
      const bits = [
        updated && `${updated} section${updated === 1 ? '' : 's'} updated`,
        converted && `${converted} saved as custom HTML`,
        added && `${added} added`,
        result.removed.length && `${result.removed.length} removed`,
      ].filter(Boolean);
      notify(`${target === 'published' ? (page.status === 'published' ? 'Page updated' : 'Page published') : 'Draft saved'}${bits.length ? ` · ${bits.join(', ')}` : ''}`);
      // Draw the saved version, so the canvas, the typed data and the legacy editor agree.
      try {
        drawSections(ed, await fetchCanvas(id), formRef.current.sections);
      } catch {
        setDirty(false);
        notify('Saved. The canvas could not be refreshed: reload the page to see the saved version.', 'warning');
      }
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setProblems(Object.entries(err.details).map(([path, message]) => ({ ...labelAt(path), message })));
        notify('Some sections need attention before saving', 'error');
      } else {
        setFormError(errorMessage(err, 'Could not save the page.'));
      }
    } finally {
      setSaving(null);
    }
  };

  // ---- Render -----------------------------------------------------------------
  if (loadError)
    return (
      <Stack spacing={2} sx={{ maxWidth: 560 }}>
        <Alert severity="error">{loadError}</Alert>
        <Button component={RouterLink} to="/pages" startIcon={<ArrowBackIcon />} sx={{ alignSelf: 'flex-start' }}>
          Back to pages
        </Button>
      </Stack>
    );
  if (!initial || !page) return <LoadingScreen />;

  const ed = editorRef.current;
  const busy = saving !== null || busySection;
  const isPublished = page.status === 'published';
  const topLevel = ready && ed ? (ed.getWrapper()?.components().models ?? []) : [];
  const selectedCmp = selection.sectionId && ed ? findSection(ed, selection.sectionId) : undefined;
  const selectedSection = selection.sectionId ? originals.current[selection.sectionId] : undefined;
  let selectedState: SectionState = 'typed';
  if (selectedSection && selectedCmp) {
    if (selectedSection.type === 'html') selectedState = selectedSection.locked ? 'locked' : 'html';
    else {
      const res = resolveSection({ id: selectedSection.id, html: innerHtml(selectedCmp, true), cleanHtml: '' }, selectedSection, baselines.current[selectedSection.id]);
      selectedState = res.kind === 'converted' ? 'custom' : 'typed';
    }
  }
  void tick; // re-render trigger for canvas-derived values above

  const sampleTypes = ADDABLE_TYPES.filter((t) => samples.current[t]);
  const dragProps = (blockId: string, label: string) => ({
    draggable: true,
    role: 'button',
    tabIndex: 0,
    'aria-label': `${label}: drag onto the page, or press Enter to add it after the selected section`,
    onDragStart: (e: React.DragEvent) => {
      const block = editorRef.current?.Blocks.get(blockId);
      if (block) editorRef.current?.Blocks.startDrag(block, e.nativeEvent);
    },
    onDragEnd: () => editorRef.current?.Blocks.endDrag(),
    onClick: () => appendBlock(blockId),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        appendBlock(blockId);
      }
    },
  });

  const blockTile = (blockId: string, label: string, description: string, Icon: typeof TitleIcon) => (
    <Box
      key={blockId}
      {...dragProps(blockId, label)}
      sx={{
        display: 'flex',
        gap: 1.25,
        alignItems: 'center',
        p: 1.25,
        borderRadius: 2,
        border: `1px solid ${brand.ink100}`,
        bgcolor: 'background.paper',
        cursor: 'grab',
        userSelect: 'none',
        transition: 'border-color .15s, box-shadow .15s',
        '&:hover, &:focus-visible': { borderColor: 'primary.main', boxShadow: '0 4px 14px -8px rgba(200,22,29,.5)', outline: 'none' },
        '&:active': { cursor: 'grabbing' },
      }}
    >
      <Box sx={{ width: 34, height: 34, flexShrink: 0, borderRadius: 1.5, display: 'grid', placeItems: 'center', bgcolor: brand.redTint, color: 'primary.main' }}>
        <Icon fontSize="small" />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
          {label}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
          {description}
        </Typography>
      </Box>
      <DragIndicatorIcon fontSize="small" sx={{ color: brand.ink200 }} />
    </Box>
  );

  const panelBox = (name: PanelTab) => ({ display: tab === name ? 'block' : 'none', p: 2, overflowY: 'auto', flex: 1, minHeight: 0 }) as const;

  return (
    <Box
      className="pf-live"
      sx={{
        m: { xs: -2, sm: -3, lg: -4 },
        height: { xs: 'calc(100dvh - 60px)', sm: 'calc(100dvh - 64px)' },
        display: 'flex',
        flexDirection: 'column',
        bgcolor: brand.ink50,
        minWidth: 0,
      }}
    >
      <GlobalStyles styles={GJS_THEME} />

      {/* Top bar */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1, sm: 2 }, py: 1, bgcolor: 'background.paper', borderBottom: `1px solid ${brand.ink100}`, flexWrap: 'wrap' }}>
        <Tooltip title="Back to pages">
          <IconButton component={RouterLink} to="/pages" aria-label="Back to pages">
            <ArrowBackIcon />
          </IconButton>
        </Tooltip>
        <Box sx={{ minWidth: 0, flex: '1 1 220px' }}>
          <Typography variant="h6" component="h1" noWrap title={page.title} sx={{ lineHeight: 1.3 }}>
            {page.title}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, mt: 0.25 }}>
            <StatusChip status={page.status} />
            <Chip size="small" label="Live editor" color="secondary" variant="outlined" />
            {dirty && <Chip size="small" label="Unsaved changes" color="warning" variant="outlined" />}
            <Typography variant="caption" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
              Saved {timeAgo(page.updatedAt)} · {page.path}
            </Typography>
          </Box>
        </Box>

        <ToggleButtonGroup size="small" exclusive value={device} onChange={(_, v: DeviceId | null) => v && setDevice(v)} aria-label="Screen size">
          {DEVICES.map(({ id: did, label, Icon }) => (
            <ToggleButton key={did} value={did} aria-label={label}>
              <Tooltip title={label}>
                <Icon fontSize="small" />
              </Tooltip>
            </ToggleButton>
          ))}
        </ToggleButtonGroup>

        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <Tooltip title="Undo (Ctrl+Z)">
          <span>
            <IconButton aria-label="Undo" disabled={!undoState.undo || busy} onClick={() => (editorRef.current?.UndoManager.undo(), refreshUndo())}>
              <UndoIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Redo (Ctrl+Shift+Z)">
          <span>
            <IconButton aria-label="Redo" disabled={!undoState.redo || busy} onClick={() => (editorRef.current?.UndoManager.redo(), refreshUndo())}>
              <RedoIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={showHidden ? 'Hide the hidden sections' : 'Show the hidden sections (dimmed)'}>
          <IconButton aria-label={showHidden ? 'Hide the hidden sections' : 'Show the hidden sections'} aria-pressed={showHidden} onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? <VisibilityOutlinedIcon /> : <VisibilityOffOutlinedIcon />}
          </IconButton>
        </Tooltip>
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

        {legacyOn && (
          <Button color="secondary" startIcon={<EditNoteIcon />} onClick={() => navigate(`/pages/${id}`)}>
            Switch to legacy editor
          </Button>
        )}
        <HistoryTools
          entity="page"
          id={page.id}
          dirty={dirty}
          refreshKey={page.updatedAt}
          onReplaced={(doc) => {
            // A restore or JSON import changed the saved page: redraw the canvas from it.
            const next = doc as CmsPage;
            setPage(next);
            formRef.current = pageToForm(next);
            const ed = editorRef.current;
            if (ed) {
              fetchCanvas(id)
                .then((canvas) => drawSections(ed, canvas, formRef.current!.sections))
                .catch(() => notify('Restored. Reload the page to see it in the canvas.', 'warning'));
            }
          }}
        />
        <Button color="secondary" href={previewUrl(page.id)} target="_blank" rel="noopener" endIcon={<OpenInNewIcon />}>
          Preview
          <Box component="span" sx={visuallyHidden}>
            (saved version, opens in a new tab)
          </Box>
        </Button>
        <Button variant="outlined" color="secondary" disabled={busy || !ready} onClick={() => void save('draft')} startIcon={saving === 'draft' ? <CircularProgress size={16} color="inherit" /> : undefined}>
          {isPublished ? 'Unpublish' : 'Save draft'}
        </Button>
        <Button variant="contained" disabled={busy || !ready} onClick={() => void save('published')} startIcon={saving === 'published' ? <CircularProgress size={16} color="inherit" /> : undefined}>
          {isPublished ? 'Update' : 'Publish'}
        </Button>
      </Box>

      {(formError || problems.length > 0) && (
        <Box sx={{ px: 2, pt: 1.5, bgcolor: 'background.paper' }}>
          {formError && (
            <Alert severity="error" onClose={() => setFormError(null)} sx={{ mb: 1.5 }}>
              {formError}
            </Alert>
          )}
          {problems.length > 0 && (
            <Alert severity="error" onClose={() => setProblems([])} sx={{ mb: 1.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                Fix these before saving:
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {problems.slice(0, 6).map((p, i) => (
                  <li key={i}>
                    <strong>{p.label}</strong>: {p.message}
                    {p.sectionId && editorRef.current && findSection(editorRef.current, p.sectionId) && (
                      <Button
                        size="small"
                        sx={{ ml: 1, py: 0, minWidth: 0 }}
                        onClick={() => {
                          reveal(findSection(editorRef.current!, p.sectionId!));
                          setTab('settings');
                        }}
                      >
                        Show
                      </Button>
                    )}
                  </li>
                ))}
              </Box>
              {problems.length > 6 && <Typography variant="body2">…and {problems.length - 6} more.</Typography>}
            </Alert>
          )}
        </Box>
      )}

      <Alert severity="info" sx={{ display: { xs: 'flex', md: 'none' }, borderRadius: 0 }}>
        The live editor works best on a larger screen.{legacyOn ? ' On a phone, use the legacy editor.' : ''}
      </Alert>

      {/* Canvas + panels */}
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Box sx={{ flex: 1, minWidth: 0, position: 'relative' }}>
          <Box ref={canvasEl} sx={{ position: 'absolute', inset: 0 }} />
          {!ready && (
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: brand.ink50, zIndex: 5 }}>
              <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
                <CircularProgress />
                <Typography color="text.secondary">Loading the page…</Typography>
              </Stack>
            </Box>
          )}
        </Box>

        <Box
          component="aside"
          aria-label="Editor panels"
          sx={{ width: PANEL_WIDTH, flexShrink: 0, display: { xs: 'none', md: 'flex' }, flexDirection: 'column', bgcolor: 'background.paper', borderLeft: `1px solid ${brand.ink100}`, minHeight: 0 }}
        >
          <Tabs value={tab} onChange={(_, v: PanelTab) => setTab(v)} variant="fullWidth" sx={{ borderBottom: `1px solid ${brand.ink100}`, minHeight: 44, '& .MuiTab-root': { minHeight: 44, minWidth: 0, px: 1 } }}>
            <Tab value="blocks" label="Add" />
            <Tab value="layers" label="Layers" />
            <Tab value="style" label="Style" />
            <Tab value="settings" label="Settings" />
          </Tabs>

          <Box sx={panelBox('blocks')}>
            <Typography variant="overline" color="text.secondary">
              Sections
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
              Kept as real sections: you can edit them in both editors.
            </Typography>
            {initial.samples ? (
              <Stack spacing={1} sx={{ mb: 2.5 }}>
                {sampleTypes.map((t) => blockTile(`section-${t}`, SECTION_META[t].label, SECTION_META[t].description, SECTION_META[t].Icon))}
              </Stack>
            ) : (
              <Alert severity="warning" sx={{ mb: 2 }}>
                Section blocks could not be loaded. Reload the page to try again.
              </Alert>
            )}
            <Typography variant="overline" color="text.secondary">
              Basic
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
              Free-form content, saved as custom HTML.
            </Typography>
            <Stack spacing={1}>{BASIC_BLOCKS.map((b) => blockTile(b.id, b.label, b.description, BASIC_ICONS[b.id] ?? CropFreeIcon))}</Stack>
          </Box>

          <Box sx={panelBox('layers')}>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
              Every section and element on the page. Drag to reorder, click to select.
            </Typography>
            <div ref={layersEl} className="pf-gjs-panel" />
          </Box>

          <Box sx={panelBox('style')}>
            {device !== 'desktop' && (
              <Alert severity="info" sx={{ mb: 1.5 }}>
                Styles are set for all screen sizes. Switch to Desktop to change them; the tablet and mobile views are for checking the result.
              </Alert>
            )}
            <Box sx={{ display: device === 'desktop' ? 'block' : 'none' }}>
              {!ed?.getSelected() && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Select an element on the canvas to style it.
                </Typography>
              )}
              <Alert severity="warning" icon={false} sx={{ mb: 1.5, py: 0.25 }}>
                <Typography variant="caption">Restyling an element saves its section as custom HTML.</Typography>
              </Alert>
              <div ref={selectorsEl} className="pf-gjs-panel" />
              <div ref={stylesEl} className="pf-gjs-panel" />
            </Box>
          </Box>

          <Box sx={panelBox('settings')}>
            {selectedSection && selection.sectionId ? (
              <SectionPanel
                key={selection.sectionId}
                section={selectedSection}
                state={selectedState}
                busy={busy}
                index={selectedCmp?.index() ?? 0}
                total={topLevel.length}
                legacyAvailable={legacyOn}
                onChange={(patch, rerender) => changeSection(selection.sectionId!, patch, rerender)}
                onItems={(d) => void changeItems(selection.sectionId!, d)}
                onMove={(d) => moveSection(selection.sectionId!, d)}
                onDuplicate={() => void duplicateSection(selection.sectionId!)}
                onDelete={() => setToDelete(selection.sectionId)}
                onLegacy={() => navigate(`/pages/${id}`)}
              />
            ) : selection.stray ? (
              <Alert severity="info">New content outside a section. It will be saved as a custom HTML section at this position.</Alert>
            ) : (
              <Box sx={{ textAlign: 'center', color: 'text.secondary', py: 4 }}>
                <TouchAppOutlinedIcon sx={{ fontSize: 40, mb: 1 }} />
                <Typography variant="body2">Select a section on the canvas to see its settings.</Typography>
              </Box>
            )}
            <Box sx={{ display: selection.element ? 'block' : 'none', mt: 3 }}>
              <Divider sx={{ mb: 2 }} />
              <Typography variant="overline" color="text.secondary">
                Selected element{selection.element ? ` · ${selection.element}` : ''}
              </Typography>
              <div ref={traitsEl} className="pf-gjs-panel" />
            </Box>
          </Box>
        </Box>
      </Box>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete section?"
        message={
          <>
            The <strong>{toDelete && originals.current[toDelete] ? sectionLabel(originals.current[toDelete]) : ''}</strong> section will be removed from this page
            when you save. You can undo this.
          </>
        }
        confirmLabel="Delete section"
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) deleteSection(toDelete);
          setToDelete(null);
        }}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard unsaved changes?"
        message="You have changes in the live editor that have not been saved. Leave anyway?"
        confirmLabel="Leave without saving"
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </Box>
  );
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

/** GrapesJS UI in the admin's light theme. */
const GJS_THEME = {
  '.pf-live': {
    '--gjs-main-color': '#ffffff',
    '--gjs-primary-color': '#ffffff',
    '--gjs-secondary-color': brand.navy,
    '--gjs-tertiary-color': brand.redDark,
    '--gjs-quaternary-color': brand.redDark,
    '--gjs-font-color': brand.navy,
    '--gjs-font-color-active': brand.navy,
    '--gjs-main-dark-color': 'rgba(15,39,71,0.05)',
    '--gjs-secondary-dark-color': 'rgba(15,39,71,0.06)',
    '--gjs-main-light-color': 'rgba(15,39,71,0.04)',
    '--gjs-secondary-light-color': brand.ink500,
    '--gjs-soft-light-color': 'rgba(15,39,71,0.02)',
    '--gjs-light-border': brand.ink100,
    '--gjs-arrow-color': brand.ink500,
    '--gjs-dark-text-shadow': 'transparent',
    '--gjs-main-font': 'Inter, system-ui, sans-serif',
    '--gjs-font-size': '0.8rem',
    '--gjs-canvas-top': '0px',
    '--gjs-color-blue': brand.redDark,
    '--gjs-color-highlight': brand.red,
  },
  '.pf-live .gjs-editor': { background: brand.ink50 },
  '.pf-live .gjs-cv-canvas': { width: '100%', height: '100%', top: 0, background: brand.ink50 },
  '.pf-live .gjs-frame-wrapper': { boxShadow: '0 1px 2px rgba(15,39,71,0.06), 0 8px 24px -12px rgba(15,39,71,0.18)' },
  '.pf-live .pf-gjs-panel': { fontFamily: 'Inter, system-ui, sans-serif' },
  '.pf-live .pf-gjs-panel .gjs-field, .pf-live .gjs-mdl-dialog .gjs-field': { background: brand.ink50, border: `1px solid ${brand.ink100}`, borderRadius: 8 },
  '.pf-live .gjs-sm-sector-title, .pf-live .gjs-trt-header, .pf-live .gjs-layer-title': { background: 'transparent', borderColor: brand.ink100 },
  '.pf-live .gjs-sm-sector': { borderBottom: `1px solid ${brand.ink100}` },
  '.pf-live .gjs-layer.gjs-selected .gjs-layer-item': { background: brand.redTint },
  '.pf-live .gjs-clm-tags': { padding: '6px 0' },
  '.pf-live .gjs-clm-tag': { background: brand.ink100, color: brand.navy, borderRadius: 6 },
  '.pf-live .gjs-mdl-dialog': { background: '#fff', color: brand.navy, borderRadius: 12, boxShadow: '0 24px 64px -24px rgba(15,39,71,.45)' },
  '.pf-live .gjs-mdl-header': { borderBottom: `1px solid ${brand.ink100}` },
  '.pf-live .gjs-am-file-uploader > form': { background: brand.ink50, border: `2px dashed ${brand.ink200}`, borderRadius: 12 },
  '.pf-live .gjs-am-assets-cont': { background: brand.ink50, borderRadius: 12 },
  '.pf-live .gjs-am-asset': { borderBottom: `1px solid ${brand.ink100}` },
  '.pf-live .gjs-rte-toolbar': { background: brand.navy, borderRadius: 8, border: 'none' },
  '.pf-live .gjs-rte-toolbar .gjs-rte-action': { color: '#fff', borderRightColor: 'rgba(255,255,255,.12)' },
  '.pf-live .gjs-toolbar': { background: brand.redDark, borderRadius: 6 },
  '.pf-live .gjs-badge': { background: brand.navy, borderRadius: 4 },
} as const;
