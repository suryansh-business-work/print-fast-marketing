import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditNoteIcon from '@mui/icons-material/EditNote';
import { brand } from '../../../theme';
import { BACKGROUNDS, ITEM_LIMITS, LIMITS, type SectionForm } from '../sections';
import { SECTION_META } from '../sectionMeta';
import { videoEmbedUrl } from '../pageForm';
import { sectionLabel } from './syncSections';

/** typed = builder section, fields map back; custom = restyled/restructured, saves as custom HTML. */
export type SectionState = 'typed' | 'custom' | 'html' | 'locked';

interface Props {
  section: SectionForm;
  state: SectionState;
  busy: boolean;
  index: number;
  total: number;
  legacyAvailable: boolean;
  /** rerender: the change affects the layout, so the section is drawn again. */
  onChange: (patch: Partial<SectionForm>, rerender: boolean) => void;
  onItems: (delta: 1 | -1) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onLegacy: () => void;
}

const ANCHOR = /^[a-z][a-z0-9-]*$/;

function Option<T extends string | number>({ label, value, options, disabled, onChange }: { label: string; value: T; options: Array<{ value: T; label: string }>; disabled: boolean; onChange: (v: T) => void }) {
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }} id={`opt-${label}`}>
        {label}
      </Typography>
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        value={value}
        disabled={disabled}
        aria-labelledby={`opt-${label}`}
        onChange={(_, v: T | null) => v !== null && v !== value && onChange(v)}
      >
        {options.map((o) => (
          <ToggleButton key={String(o.value)} value={o.value} sx={{ textTransform: 'none' }}>
            {o.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </Box>
  );
}

export default function SectionPanel({ section, state, busy, index, total, legacyAvailable, onChange, onItems, onMove, onDuplicate, onDelete, onLegacy }: Props) {
  const meta = SECTION_META[section.type];
  const [anchor, setAnchor] = useState(section.anchor ?? '');
  const [videoUrl, setVideoUrl] = useState(section.url ?? '');
  useEffect(() => setAnchor(section.anchor ?? ''), [section.id, section.anchor]);
  useEffect(() => setVideoUrl(section.url ?? ''), [section.id, section.url]);

  const typed = state === 'typed';
  const locked = state === 'locked';
  const anchorError = anchor && !ANCHOR.test(anchor) ? 'Start with a letter; use lowercase letters, numbers and hyphens' : anchor.length > LIMITS.anchor ? `Keep this under ${LIMITS.anchor} characters` : '';
  const videoError = videoUrl && !videoEmbedUrl(videoUrl) ? 'Use a YouTube or Vimeo link' : '';
  const limits = ITEM_LIMITS[section.type];
  const itemCount = section.items?.length ?? 0;

  const commitAnchor = () => {
    const v = anchor.trim().toLowerCase();
    if (anchorError || v === (section.anchor ?? '')) return;
    onChange({ anchor: v }, false);
  };

  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
        <Box sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: brand.redTint, color: 'primary.main' }}>
          <meta.Icon />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" color="text.secondary">
            {state === 'html' || state === 'locked' ? (locked ? 'Interactive section' : 'Custom HTML section') : `${meta.label} section`} · {index + 1} of {total}
          </Typography>
          <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{sectionLabel(section)}</Typography>
          <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
            {section.hidden && <Chip size="small" label="Hidden" />}
            {state === 'custom' && <Chip size="small" color="warning" variant="outlined" label="Saves as custom HTML" />}
          </Stack>
        </Box>
      </Box>

      {locked && (
        <Alert severity="info">
          A form, widget or other interactive block from the original page. It always shows exactly as on the live site and cannot be edited here. You can still
          move, hide or remove it.
        </Alert>
      )}
      {state === 'custom' && (
        <Alert severity="warning">
          The layout or styling of this section was changed, so it will be saved as a custom HTML section. Undo those changes to keep it a {meta.label} section with
          its layout options.
        </Alert>
      )}
      {state === 'html' && <Alert severity="info">Custom HTML: edit the text, images and styles right on the canvas.</Alert>}
      {typed && (
        <Typography variant="body2" color="text.secondary">
          Click any text on the canvas to edit it. Double-click an image to pick another one from the media library.
        </Typography>
      )}

      <FormControlLabel
        control={<Switch checked={!!section.hidden} onChange={(e) => onChange({ hidden: e.target.checked }, false)} disabled={busy} />}
        label={
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              Hide on the website
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Kept in the page, not shown to visitors.
            </Typography>
          </Box>
        }
        sx={{ alignItems: 'flex-start', ml: 0, '& .MuiSwitch-root': { mt: -0.5 } }}
      />

      {!locked && (
        <TextField
          size="small"
          label="Anchor (optional)"
          value={anchor}
          onChange={(e) => setAnchor(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
          onBlur={commitAnchor}
          onKeyDown={(e) => e.key === 'Enter' && commitAnchor()}
          error={!!anchorError}
          helperText={anchorError || (anchor ? `Link to it with #${anchor}` : 'Lets links jump to this section, e.g. #pricing')}
          disabled={busy}
        />
      )}

      {typed && (
        <>
          <Divider />
          <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1 }}>
            Layout
          </Typography>
          {section.type !== 'hero' || index > 0 ? (
            <TextField select size="small" label="Background" value={section.background} disabled={busy} onChange={(e) => onChange({ background: e.target.value as SectionForm['background'] }, true)}>
              {BACKGROUNDS.map((b) => (
                <MenuItem key={b.value} value={b.value}>
                  {b.label}
                </MenuItem>
              ))}
            </TextField>
          ) : null}
          {section.type === 'hero' && (
            <Option
              label="Text alignment"
              value={section.align ?? 'left'}
              disabled={busy}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Centre' },
              ]}
              onChange={(v) => onChange({ align: v }, true)}
            />
          )}
          {section.type === 'richText' && (
            <Option
              label="Width"
              value={section.width ?? 'narrow'}
              disabled={busy}
              options={[
                { value: 'narrow', label: 'Narrow' },
                { value: 'wide', label: 'Wide' },
              ]}
              onChange={(v) => onChange({ width: v }, true)}
            />
          )}
          {section.type === 'imageText' && (
            <Option
              label="Image position"
              value={section.imagePosition ?? 'right'}
              disabled={busy}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
              ]}
              onChange={(v) => onChange({ imagePosition: v }, true)}
            />
          )}
          {(section.type === 'cards' || section.type === 'gallery') && (
            <Option
              label="Columns"
              value={section.columns ?? 3}
              disabled={busy}
              options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
              onChange={(v) => onChange({ columns: v }, true)}
            />
          )}
          {section.type === 'video' && (
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
              <TextField
                size="small"
                fullWidth
                label="YouTube or Vimeo link"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                error={!!videoError}
                helperText={videoError || ' '}
                disabled={busy}
              />
              <Button variant="outlined" color="secondary" disabled={busy || !!videoError || !videoUrl.trim() || videoUrl.trim() === section.url} onClick={() => onChange({ url: videoUrl.trim() }, true)} sx={{ mt: 0.25 }}>
                Apply
              </Button>
            </Box>
          )}
          {limits && (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {itemCount} {itemCount === 1 ? limits.noun : limits.plural}
              </Typography>
              <Box>
                <Tooltip title={`Remove the last ${limits.noun}`}>
                  <span>
                    <IconButton size="small" aria-label={`Remove the last ${limits.noun}`} disabled={busy || itemCount <= limits.min} onClick={() => onItems(-1)}>
                      <RemoveIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={`Add a ${limits.noun}`}>
                  <span>
                    <IconButton size="small" aria-label={`Add a ${limits.noun}`} disabled={busy || itemCount >= limits.max} onClick={() => onItems(1)}>
                      <AddIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            </Box>
          )}
        </>
      )}

      <Divider />
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        <Button size="small" color="secondary" variant="outlined" startIcon={<ArrowUpwardIcon />} disabled={busy || index === 0} onClick={() => onMove(-1)}>
          Move up
        </Button>
        <Button size="small" color="secondary" variant="outlined" startIcon={<ArrowDownwardIcon />} disabled={busy || index >= total - 1} onClick={() => onMove(1)}>
          Move down
        </Button>
        <Button size="small" color="secondary" variant="outlined" startIcon={<ContentCopyIcon />} disabled={busy || locked} onClick={onDuplicate}>
          Duplicate
        </Button>
        <Button size="small" color="error" variant="outlined" startIcon={<DeleteOutlineIcon />} disabled={busy} onClick={onDelete}>
          Delete
        </Button>
      </Box>
      {legacyAvailable && (
        <Button size="small" color="secondary" startIcon={<EditNoteIcon />} onClick={onLegacy} sx={{ alignSelf: 'flex-start' }}>
          Edit in the legacy editor
        </Button>
      )}
    </Stack>
  );
}
