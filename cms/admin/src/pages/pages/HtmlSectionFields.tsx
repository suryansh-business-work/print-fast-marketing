import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Controller, type Control, type UseFormGetValues, type UseFormSetValue } from 'react-hook-form';
import { Alert, Box, Button, CircularProgress, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { uploadMedia } from '../../api/media';
import { errorMessage } from '../../api/client';
import { useNotify } from '../../components/Notify';
import { brand } from '../../theme';
import type { PageForm } from './pageForm';

// Editor for sections imported from a built-in page. The stored value is HTML;
// the Content tab lists its texts, links and images as plain fields and writes
// each change back into a parsed copy of the HTML.

const TEXT_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'A', 'BUTTON', 'SPAN', 'STRONG', 'EM', 'SMALL', 'DT', 'DD', 'TH', 'TD', 'FIGCAPTION', 'BLOCKQUOTE', 'LABEL']);
const INLINE_TAGS = new Set(['B', 'I', 'STRONG', 'EM', 'BR', 'SPAN', 'SMALL', 'U', 'SUP', 'SUB', 'MARK']);
const MULTILINE = new Set(['P', 'LI', 'BLOCKQUOTE', 'DD', 'TD', 'FIGCAPTION']);

const TAG_LABEL: Record<string, string> = {
  P: 'Paragraph',
  LI: 'List item',
  A: 'Link text',
  BUTTON: 'Button',
  SPAN: 'Text',
  STRONG: 'Bold text',
  EM: 'Italic text',
  SMALL: 'Small text',
  DT: 'Term',
  DD: 'Definition',
  TH: 'Table heading',
  TD: 'Table cell',
  FIGCAPTION: 'Caption',
  BLOCKQUOTE: 'Quote',
  LABEL: 'Form label',
};
const tagLabel = (tag: string) => (/^H[1-6]$/.test(tag) ? `Heading ${tag[1]}` : (TAG_LABEL[tag] ?? 'Text'));

type Entry =
  | { kind: 'text'; el: Element; label: string; multiline: boolean; formatted: boolean }
  | { kind: 'href'; el: Element; label: string }
  | { kind: 'src'; el: Element; label: string }
  | { kind: 'alt'; el: Element; label: string };

/** Only text and inline elements (with no block children) inside. */
function isTextOnly(el: Element): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const child = node as Element;
    if (!INLINE_TAGS.has(child.tagName) || !isTextOnly(child)) return false;
  }
  return true;
}

/** Text of a block with <br> as a line break. */
function readText(el: Element): string {
  let out = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) out += node.textContent ?? '';
    else if (node.nodeType === Node.ELEMENT_NODE) out += (node as Element).tagName === 'BR' ? '\n' : readText(node as Element);
  }
  return out.replace(/[ \t\r\f]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

function writeText(el: Element, value: string) {
  const doc = el.ownerDocument;
  el.replaceChildren();
  value.split('\n').forEach((line, i) => {
    if (i > 0) el.appendChild(doc.createElement('br'));
    el.appendChild(doc.createTextNode(line));
  });
}

function collect(doc: Document): Entry[] {
  const entries: Entry[] = [];
  const taken = new Set<Element>();
  const insideTaken = (el: Element) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (taken.has(p)) return true;
    return false;
  };
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    if (el.closest('script, style, noscript, template, svg')) continue;
    if (el.tagName === 'IMG') {
      entries.push({ kind: 'src', el, label: 'Image' });
      entries.push({ kind: 'alt', el, label: 'Image alt text' });
      continue;
    }
    if (TEXT_TAGS.has(el.tagName) && !insideTaken(el) && isTextOnly(el) && readText(el)) {
      taken.add(el);
      entries.push({
        kind: 'text',
        el,
        label: tagLabel(el.tagName),
        multiline: MULTILINE.has(el.tagName),
        formatted: Array.from(el.children).some((c) => c.tagName !== 'BR'),
      });
    }
    if (el.tagName === 'A' && el.hasAttribute('href')) entries.push({ kind: 'href', el, label: 'Link goes to' });
  }
  return entries;
}

function readEntry(e: Entry): string {
  if (e.kind === 'text') return readText(e.el);
  if (e.kind === 'href') return e.el.getAttribute('href') ?? '';
  if (e.kind === 'src') return e.el.getAttribute('src') ?? '';
  return e.el.getAttribute('alt') ?? '';
}

function writeEntry(e: Entry, value: string) {
  if (e.kind === 'text') writeText(e.el, value);
  else if (e.kind === 'href') e.el.setAttribute('href', value);
  else if (e.kind === 'alt') e.el.setAttribute('alt', value);
  else {
    e.el.setAttribute('src', value);
    // A new image must win over the responsive copies of the old one.
    e.el.removeAttribute('srcset');
    e.el.removeAttribute('sizes');
    const picture = e.el.parentElement?.tagName === 'PICTURE' ? e.el.parentElement : null;
    picture?.querySelectorAll('source').forEach((s) => s.remove());
  }
}

function ContentFields({ html, onHtml, sectionLabel }: { html: string; onHtml: (html: string) => void; sectionLabel: string }) {
  const notify = useNotify();
  // Parse once per mount; the parent remounts this when the raw HTML changes elsewhere.
  const parsed = useMemo(() => {
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
    const entries = collect(doc);
    return { doc, entries };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [values, setValues] = useState(() => parsed.entries.map(readEntry));
  const [uploading, setUploading] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(false);
  const onHtmlRef = useRef(onHtml);
  onHtmlRef.current = onHtml;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!pending.current) return;
    pending.current = false;
    onHtmlRef.current(parsed.doc.body.innerHTML);
  }, [parsed]);

  // Save whatever is pending when the section collapses or the tab switches.
  useEffect(() => flush, [flush]);

  const change = (i: number, value: string) => {
    setValues((prev) => prev.map((v, j) => (j === i ? value : v)));
    writeEntry(parsed.entries[i], value);
    pending.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 300);
  };

  const upload = async (i: number, file: File | undefined) => {
    if (!file) return;
    setUploading(i);
    try {
      const media = await uploadMedia(file);
      change(i, media.url);
      flush();
    } catch (err) {
      notify(errorMessage(err, 'Image upload failed'), 'error');
    } finally {
      setUploading(null);
    }
  };

  if (!parsed.entries.length) {
    return <Alert severity="info">This section has no text, links or images to edit here. Use the HTML tab to change it.</Alert>;
  }

  return (
    <Stack spacing={2} role="group" aria-label={`${sectionLabel} content`}>
      {parsed.entries.map((e, i) => {
        const value = values[i] ?? '';
        if (e.kind === 'src') {
          return (
            <Box key={i} sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap', pt: 1, borderTop: `1px solid ${brand.ink100}` }}>
              <Box
                component="img"
                src={value}
                alt=""
                sx={{ width: 120, height: 80, objectFit: 'cover', borderRadius: 2, bgcolor: brand.ink50, border: `1px solid ${brand.ink100}`, flexShrink: 0 }}
              />
              <Stack spacing={1} sx={{ flex: '1 1 220px', minWidth: 0 }}>
                <TextField size="small" label="Image address" value={value} onChange={(ev) => change(i, ev.target.value)} fullWidth />
                <Button
                  component="label"
                  tabIndex={-1}
                  size="small"
                  startIcon={uploading === i ? <CircularProgress size={16} color="inherit" /> : <FileUploadOutlinedIcon />}
                  disabled={uploading !== null}
                  sx={{ alignSelf: 'flex-start', '&:focus-within': { outline: '2px solid', outlineColor: 'primary.main' } }}
                >
                  Upload new image
                  <Box
                    component="input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    onChange={(ev: React.ChangeEvent<HTMLInputElement>) => {
                      void upload(i, ev.target.files?.[0]);
                      ev.target.value = '';
                    }}
                    sx={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                  />
                </Button>
              </Stack>
            </Box>
          );
        }
        if (e.kind === 'alt' || e.kind === 'href') {
          return (
            <TextField
              key={i}
              size="small"
              label={e.label}
              value={value}
              onChange={(ev) => change(i, ev.target.value)}
              helperText={e.kind === 'alt' ? 'Describes the image for screen readers' : 'A path like /contact-us/ or a full https:// link'}
              sx={{ ml: e.kind === 'href' ? { sm: 3 } : 0 }}
              fullWidth
            />
          );
        }
        return (
          <TextField
            key={i}
            label={e.label}
            value={value}
            onChange={(ev) => change(i, ev.target.value)}
            multiline={e.multiline}
            minRows={e.multiline ? 2 : undefined}
            helperText={e.formatted ? 'Bold or italic styling inside this text is removed if you change it' : undefined}
            fullWidth
          />
        );
      })}
    </Stack>
  );
}

export default function HtmlSectionFields({
  index,
  control,
  getValues,
  setValue,
  locked,
  editorKey,
}: {
  index: number;
  control: Control<PageForm>;
  getValues: UseFormGetValues<PageForm>;
  setValue: UseFormSetValue<PageForm>;
  locked: boolean;
  editorKey: string;
}) {
  const [tab, setTab] = useState<'content' | 'html'>('content');
  // Bumped after raw HTML edits so the Content tab re-parses.
  const [parseKey, setParseKey] = useState(0);
  const name = `sections.${index}.html` as const;
  const label = (getValues(`sections.${index}.label`) as string) || 'Imported section';

  if (locked) {
    return (
      <Alert severity="info" icon={<LockOutlinedIcon />}>
        Interactive section (form or widget) from the original page. It is always shown exactly as on the live site and cannot be edited here. You can
        still move, hide or remove it.
      </Alert>
    );
  }

  return (
    <Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} aria-label={`${label} editing mode`} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="content" label="Content" id={`html-${index}-tab-content`} aria-controls={`html-${index}-panel`} />
        <Tab value="html" label="HTML" id={`html-${index}-tab-html`} aria-controls={`html-${index}-panel`} />
      </Tabs>
      <Box id={`html-${index}-panel`} role="tabpanel" aria-labelledby={`html-${index}-tab-${tab}`}>
        {tab === 'content' ? (
          <ContentFields
            key={`${editorKey}:${parseKey}`}
            html={(getValues(name) as string) ?? ''}
            sectionLabel={label}
            onHtml={(html) => setValue(name, html, { shouldDirty: true })}
          />
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              For advanced changes. Scripts and unsafe code are removed when the page is saved.
            </Typography>
            <Controller
              control={control}
              name={name}
              render={({ field, fieldState }) => (
                <TextField
                  label="HTML"
                  multiline
                  minRows={10}
                  maxRows={30}
                  fullWidth
                  name={field.name}
                  inputRef={field.ref}
                  value={field.value ?? ''}
                  onChange={(e) => {
                    field.onChange(e.target.value);
                    setParseKey((k) => k + 1);
                  }}
                  onBlur={field.onBlur}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message}
                  slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 13 } } }}
                />
              )}
            />
          </Stack>
        )}
      </Box>
    </Box>
  );
}
