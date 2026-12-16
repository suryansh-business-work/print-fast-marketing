import { useState } from 'react';
import { Autocomplete, Box, Chip, Divider, Grid, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import ConfirmDialog from '../ConfirmDialog';
import AiPromptDialog from './AiPromptDialog';
import { AiButton } from './AiButtons';

/** POST /ai/blog → draft. Matches cms/server/src/routes/ai.ts. */
export interface AiBlogDraft {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  tags: string[];
  categories: string[];
  seoTitle: string;
  seoDescription: string;
}

const TONES = ['Friendly and helpful', 'Professional', 'Expert and technical', 'Conversational', 'Persuasive'];
const LENGTHS = [
  { value: 'short', label: 'Short (400–600 words)' },
  { value: 'medium', label: 'Medium (800–1,200 words)' },
  { value: 'long', label: 'Long (1,500–2,200 words)' },
] as const;
type Length = (typeof LENGTHS)[number]['value'];

const words = (html: string) => html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;

interface Props {
  /** Current title and content, sent so the AI can improve an existing draft. */
  getExisting: () => { title: string; content: string };
  /** True when applying would overwrite something the user wrote. */
  hasContent: () => boolean;
  onApply: (draft: AiBlogDraft) => void;
}

/** "Write with AI" for the post editor (feature blog.ai). */
export default function AiBlogButton({ getExisting, hasContent, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [tone, setTone] = useState(TONES[0]);
  const [length, setLength] = useState<Length>('medium');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [useExisting, setUseExisting] = useState(false);
  const [draft, setDraft] = useState<AiBlogDraft | null>(null);
  const [confirm, setConfirm] = useState(false);

  const generate = async (prompt: string) => {
    const existing = useExisting ? getExisting() : null;
    const res = await api.post<{ draft: AiBlogDraft }>('/ai/blog', { prompt, tone, length, keywords, existing });
    setDraft(res.draft);
  };

  const apply = () => {
    if (!draft) return;
    onApply(draft);
    setConfirm(false);
    setOpen(false);
    setDraft(null);
  };

  const existingNow = open ? getExisting() : { title: '', content: '' };
  const canImprove = !!existingNow.content.replace(/<[^>]*>/g, '').trim();

  return (
    <>
      <AiButton feature="blog.ai" onClick={() => setOpen(true)} hint="Draft this post from a prompt">
        Write with AI
      </AiButton>
      <AiPromptDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Write a post with AI"
        intro="Describe the post. The AI writes a full draft (title, content, excerpt, tags and SEO) that you can review before it fills the form. Nothing is saved until you save the post."
        promptLabel="What is the post about?"
        placeholder="e.g. A guide to choosing the right yard sign material for real-estate agents, with tips on size, durability and cost."
        generateLabel="Write draft"
        onGenerate={generate}
        onDiscard={() => setDraft(null)}
        onApply={() => (hasContent() ? setConfirm(true) : apply())}
        applyLabel="Use this draft"
        extraFields={
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Autocomplete
                freeSolo
                options={TONES}
                value={tone}
                onInputChange={(_, v) => setTone(v.slice(0, 80))}
                renderInput={(params) => <TextField {...params} label="Tone" />}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField select fullWidth label="Length" value={length} onChange={(e) => setLength(e.target.value as Length)}>
                {LENGTHS.map((l) => (
                  <MenuItem key={l.value} value={l.value}>
                    {l.label}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid size={12}>
              <Autocomplete
                multiple
                freeSolo
                autoSelect
                options={[]}
                value={keywords}
                onChange={(_, v) => setKeywords(Array.from(new Set(v.map((k) => k.trim()).filter(Boolean))).slice(0, 20))}
                renderInput={(params) => <TextField {...params} label="Keywords (optional)" placeholder={keywords.length ? '' : 'Type and press Enter'} />}
              />
            </Grid>
            {canImprove && (
              <Grid size={12}>
                <TextField
                  select
                  fullWidth
                  label="Start from"
                  value={useExisting ? 'existing' : 'scratch'}
                  onChange={(e) => setUseExisting(e.target.value === 'existing')}
                  helperText="Improve the content already in the editor, or write a new draft."
                >
                  <MenuItem value="scratch">A new draft</MenuItem>
                  <MenuItem value="existing">The current content</MenuItem>
                </TextField>
              </Grid>
            )}
          </Grid>
        }
        result={
          draft && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="overline" color="text.secondary">
                  Title
                </Typography>
                <Typography variant="h5" component="p">
                  {draft.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  /blog/{draft.slug}/ · about {words(draft.content).toLocaleString()} words
                </Typography>
              </Box>
              {draft.excerpt && <Typography color="text.secondary">{draft.excerpt}</Typography>}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {draft.categories.map((c) => (
                  <Chip key={`c-${c}`} size="small" color="primary" variant="outlined" label={c} />
                ))}
                {draft.tags.map((t) => (
                  <Chip key={`t-${t}`} size="small" label={t} />
                ))}
              </Box>
              <Divider />
              <Box
                // Sanitised on the server (sanitizePostHtml) before it is sent here.
                dangerouslySetInnerHTML={{ __html: draft.content }}
                sx={{ maxHeight: 360, overflow: 'auto', pr: 1, '& h2': { fontSize: 20, mt: 2 }, '& h3': { fontSize: 17, mt: 1.5 }, '& p, & li': { lineHeight: 1.6 } }}
                tabIndex={0}
                aria-label="Draft preview"
              />
              <Divider />
              <Box>
                <Typography variant="overline" color="text.secondary">
                  SEO
                </Typography>
                <Typography sx={{ fontWeight: 600 }}>{draft.seoTitle || '—'}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {draft.seoDescription || '—'}
                </Typography>
              </Box>
            </Stack>
          )
        }
      />
      <ConfirmDialog
        open={confirm}
        title="Replace the current post?"
        message="The title, content, excerpt, tags, categories and SEO fields will be replaced with the AI draft. Nothing is saved until you save the post."
        confirmLabel="Replace"
        onClose={() => setConfirm(false)}
        onConfirm={apply}
      />
    </>
  );
}
