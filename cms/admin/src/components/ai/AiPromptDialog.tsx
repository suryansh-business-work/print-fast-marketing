import { useEffect, useId, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import CloseIcon from '@mui/icons-material/Close';
import { errorMessage } from '../../api/client';

// Two steps: write a prompt (plus any extra fields) → review the result → apply.
// Nothing is saved here: "Apply" fills the editor, the user saves as usual.

export interface AiPromptDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  intro?: React.ReactNode;
  promptLabel?: string;
  placeholder?: string;
  /** One-click starting points. */
  suggestions?: string[];
  /** Extra inputs shown under the prompt (tone, length…). */
  extraFields?: React.ReactNode;
  generateLabel?: string;
  /** Run the request. Throw to show an error. */
  onGenerate: (prompt: string) => Promise<void>;
  /** The result to review; when set the dialog shows the review step. */
  result?: React.ReactNode;
  /** Clear the result (back to the prompt). */
  onDiscard: () => void;
  onApply: () => void;
  applyLabel?: string;
}

const MAX_PROMPT = 4000;

export default function AiPromptDialog({
  open,
  onClose,
  title,
  intro,
  promptLabel = 'What should the AI do?',
  placeholder,
  suggestions,
  extraFields,
  generateLabel = 'Generate',
  onGenerate,
  result,
  onDiscard,
  onApply,
  applyLabel = 'Apply',
}: AiPromptDialogProps) {
  const titleId = useId();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ignore an answer that arrives after the dialog was closed.
  const run = useRef(0);

  useEffect(() => {
    if (!open) {
      run.current++;
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const tooShort = prompt.trim().length < 3;
  const generate = async () => {
    if (tooShort || busy) return;
    const mine = ++run.current;
    setBusy(true);
    setError(null);
    try {
      await onGenerate(prompt.trim());
    } catch (err) {
      if (mine === run.current) setError(errorMessage(err, 'The AI request failed.'));
    } finally {
      if (mine === run.current) setBusy(false);
    }
  };

  const reviewing = !!result && !busy;

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth aria-labelledby={titleId}>
      <DialogTitle id={titleId} sx={{ pr: 7, display: 'flex', alignItems: 'center', gap: 1 }}>
        <AutoAwesomeOutlinedIcon color="primary" aria-hidden />
        {title}
        <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {reviewing ? (
          <Box>{result}</Box>
        ) : (
          <Stack spacing={2.5}>
            {intro && (
              <Typography variant="body2" color="text.secondary">
                {intro}
              </Typography>
            )}
            <TextField
              label={promptLabel}
              placeholder={placeholder}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, MAX_PROMPT))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void generate();
                }
              }}
              multiline
              minRows={4}
              maxRows={12}
              fullWidth
              autoFocus
              disabled={busy}
              helperText={`${prompt.length}/${MAX_PROMPT} · Ctrl+Enter to generate`}
            />
            {suggestions && suggestions.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }} role="group" aria-label="Suggestions">
                {suggestions.map((s) => (
                  <Chip key={s} label={s} variant="outlined" onClick={() => setPrompt(s)} disabled={busy} />
                ))}
              </Box>
            )}
            {extraFields}
            {busy && (
              <Box role="status" aria-live="polite">
                <LinearProgress />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Working on it… this can take up to a minute.
                </Typography>
              </Box>
            )}
            {error && (
              <Alert severity="error" sx={{ wordBreak: 'break-word' }}>
                {error}
              </Alert>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        {reviewing ? (
          <>
            <Button color="secondary" onClick={onDiscard}>
              Back to prompt
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button color="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="contained" onClick={onApply}>
              {applyLabel}
            </Button>
          </>
        ) : (
          <>
            <Button color="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={() => void generate()}
              disabled={busy || tooShort}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeOutlinedIcon />}
            >
              {busy ? 'Generating…' : generateLabel}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
