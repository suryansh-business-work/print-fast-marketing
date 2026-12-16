import { useEffect, useState } from 'react';
import { Alert, Box, Chip, List, ListItem, ListItemText, Stack, Typography } from '@mui/material';
import { api } from '../../api/client';
import AiPromptDialog from './AiPromptDialog';
import { AiButton } from './AiButtons';

// Edit a whole page, or one section, from a prompt (feature pages.ai). Used by
// the legacy page editor and reusable by the live editor: give it the page in
// the API shape (sections as the server stores them) and apply the result.

type Section = Record<string, unknown> & { id?: string; type?: string };

/** The page as sent to POST /ai/page. */
export interface AiPageInput {
  title: string;
  site?: 'main' | 'shop';
  slug?: string;
  seoTitle?: string;
  seoDescription?: string;
  sections: Section[];
}

/** POST /ai/page response. */
export interface AiPageResult {
  page: { title: string; sections: Section[]; seoTitle: string; seoDescription: string };
  summary: string;
  changedSectionIds: string[];
  model?: string;
}

const PAGE_SUGGESTIONS = [
  'Tighten all the copy and make it more persuasive',
  'Add an FAQ section with 5 common questions before the last section',
  'Rewrite the SEO title and description for this page',
  'Add a call-to-action section at the end linking to /contact-us/',
];
const SECTION_SUGGESTIONS = ['Make this shorter and clearer', 'Make the heading more compelling', 'Rewrite in a friendlier tone', 'Fix grammar and spelling'];

const label = (s: Section | undefined) => {
  if (!s) return '';
  const heading = typeof s.heading === 'string' && s.heading.trim() ? s.heading.trim() : typeof s.label === 'string' ? s.label : '';
  return heading ? `${s.type} · ${heading}` : String(s.type ?? 'section');
};

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Read the current page when a request starts (so it is never stale). */
  getPage: () => AiPageInput;
  /** Edit just this section. */
  sectionId?: string | null;
  onApply: (result: AiPageResult) => void;
}

/** Controlled dialog: open it from any button (e.g. a per-section action). */
export function AiPageEditDialog({ open, onClose, getPage, sectionId, onApply }: DialogProps) {
  const [result, setResult] = useState<AiPageResult | null>(null);
  const [before, setBefore] = useState<AiPageInput | null>(null);

  useEffect(() => {
    if (!open) setResult(null);
  }, [open, sectionId]);

  const generate = async (prompt: string) => {
    const page = getPage();
    setBefore(page);
    const res = await api.post<AiPageResult>('/ai/page', { prompt, page, sectionId: sectionId || undefined });
    setResult(res);
  };

  const beforeIds = new Set((before?.sections ?? []).map((s) => String(s.id)));
  const afterIds = new Set((result?.page.sections ?? []).map((s) => String(s.id)));
  const removed = (before?.sections ?? []).filter((s) => !afterIds.has(String(s.id)));
  const changed = (result?.page.sections ?? []).filter((s) => result?.changedSectionIds.includes(String(s.id)));
  const titleChanged = !!result && !!before && result.page.title !== before.title;
  const seoChanged = !!result && !!before && (result.page.seoTitle !== (before.seoTitle ?? '') || result.page.seoDescription !== (before.seoDescription ?? ''));
  const target = open && sectionId ? before?.sections.find((s) => String(s.id) === sectionId) ?? getPageSafe(getPage, sectionId) : null;

  return (
    <AiPromptDialog
      open={open}
      onClose={onClose}
      title={sectionId ? 'Edit section with AI' : 'Edit page with AI'}
      intro={
        sectionId
          ? `Describe how to change this section${target ? ` (${label(target)})` : ''}. You can review the result before it is applied; nothing is saved until you save the page.`
          : 'Describe what to change: copy, structure, new sections, SEO. You can review the result before it is applied; nothing is saved until you save the page.'
      }
      promptLabel="What should change?"
      placeholder={sectionId ? 'e.g. Rewrite this for small business owners and add a second button to /pricing/' : 'e.g. Rewrite the hero for local businesses and add three cards about our turnaround times'}
      suggestions={sectionId ? SECTION_SUGGESTIONS : PAGE_SUGGESTIONS}
      generateLabel={sectionId ? 'Edit section' : 'Edit page'}
      onGenerate={generate}
      onDiscard={() => setResult(null)}
      onApply={() => {
        if (result) onApply(result);
        onClose();
      }}
      applyLabel="Apply changes"
      result={
        result && (
          <Stack spacing={2}>
            <Alert severity="info" icon={false}>
              <Typography sx={{ fontWeight: 600, mb: 0.5 }}>What the AI changed</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                {result.summary}
              </Typography>
            </Alert>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Chip size="small" label={`${changed.filter((s) => beforeIds.has(String(s.id))).length} changed`} />
              <Chip size="small" color="success" variant="outlined" label={`${changed.filter((s) => !beforeIds.has(String(s.id))).length} added`} />
              {!sectionId && <Chip size="small" color="error" variant="outlined" label={`${removed.length} removed`} />}
              {titleChanged && <Chip size="small" color="info" variant="outlined" label="Title changed" />}
              {seoChanged && <Chip size="small" color="info" variant="outlined" label="SEO changed" />}
            </Box>
            {titleChanged && (
              <Typography variant="body2">
                <Box component="span" sx={{ color: 'text.secondary' }}>New title: </Box>
                {result.page.title}
              </Typography>
            )}
            {seoChanged && (
              <Box>
                <Typography variant="body2">
                  <Box component="span" sx={{ color: 'text.secondary' }}>SEO title: </Box>
                  {result.page.seoTitle || '—'}
                </Typography>
                <Typography variant="body2">
                  <Box component="span" sx={{ color: 'text.secondary' }}>SEO description: </Box>
                  {result.page.seoDescription || '—'}
                </Typography>
              </Box>
            )}
            {(changed.length > 0 || removed.length > 0) && (
              <List dense disablePadding aria-label="Sections affected">
                {changed.map((s) => (
                  <ListItem key={`c-${s.id}`} disableGutters>
                    <ListItemText primary={label(s)} secondary={beforeIds.has(String(s.id)) ? 'Changed' : 'New section'} />
                  </ListItem>
                ))}
                {!sectionId &&
                  removed.map((s) => (
                    <ListItem key={`r-${s.id}`} disableGutters>
                      <ListItemText primary={label(s)} secondary="Removed" slotProps={{ primary: { sx: { textDecoration: 'line-through' } } }} />
                    </ListItem>
                  ))}
              </List>
            )}
            {changed.length === 0 && removed.length === 0 && !titleChanged && !seoChanged && (
              <Typography color="text.secondary">The AI did not change anything. Go back and try a more specific request.</Typography>
            )}
          </Stack>
        )
      }
    />
  );
}

function getPageSafe(getPage: () => AiPageInput, id: string) {
  try {
    return getPage().sections.find((s) => String(s.id) === id);
  } catch {
    return undefined;
  }
}

interface ButtonProps {
  getPage: () => AiPageInput;
  onApply: (result: AiPageResult) => void;
  sectionId?: string;
  children?: React.ReactNode;
}

/** "Edit with AI" button + dialog. Reusable by the live editor: `<AiPageEditButton getPage={…} onApply={…} />`. */
export default function AiPageEditButton({ getPage, onApply, sectionId, children }: ButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AiButton feature="pages.ai" onClick={() => setOpen(true)} hint="Change this page from a prompt">
        {children ?? 'Edit with AI'}
      </AiButton>
      <AiPageEditDialog open={open} onClose={() => setOpen(false)} getPage={getPage} sectionId={sectionId} onApply={onApply} />
    </>
  );
}
