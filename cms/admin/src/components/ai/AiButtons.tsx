import { Button, IconButton, Tooltip, type ButtonProps } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { useFeature } from '../../features/FeaturesContext';
import { AI_NOT_READY_HINT, useAiReady } from './useAiReady';

// AI buttons are hidden when the feature is switched off (Settings → Advanced),
// and visible-but-disabled, with a hint, until an OpenAI key is saved and tested.

/** True when the button should be shown at all: `openai` and the given sub-feature are on. */
export function useAiVisible(feature: string) {
  const openai = useFeature('openai');
  const sub = useFeature(feature);
  return openai && sub;
}

interface AiButtonProps extends Omit<ButtonProps, 'onClick'> {
  /** Feature key, e.g. 'blog.ai' or 'pages.ai'. */
  feature: string;
  onClick: () => void;
  /** Tooltip when enabled. */
  hint?: string;
}

export function AiButton({ feature, onClick, hint, children, disabled, ...rest }: AiButtonProps) {
  const visible = useAiVisible(feature);
  const ready = useAiReady();
  if (!visible) return null;
  const off = !ready || disabled;
  return (
    <Tooltip title={!ready ? AI_NOT_READY_HINT : (hint ?? '')}>
      {/* span: a disabled button does not fire the events a tooltip needs */}
      <span style={{ display: 'inline-flex' }}>
        <Button
          color="secondary"
          variant="outlined"
          startIcon={<AutoAwesomeOutlinedIcon />}
          {...rest}
          disabled={off}
          aria-disabled={off}
          onClick={onClick}
        >
          {children}
        </Button>
      </span>
    </Tooltip>
  );
}

export function AiIconButton({ feature, onClick, label }: { feature: string; onClick: () => void; label: string }) {
  const visible = useAiVisible(feature);
  const ready = useAiReady();
  if (!visible) return null;
  return (
    <Tooltip title={ready ? label : AI_NOT_READY_HINT}>
      <span>
        <IconButton aria-label={label} disabled={!ready} onClick={onClick} sx={{ '&:hover': { color: 'primary.main' } }}>
          <AutoAwesomeOutlinedIcon fontSize="small" />
        </IconButton>
      </span>
    </Tooltip>
  );
}
