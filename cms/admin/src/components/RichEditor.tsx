import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorOptions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extension-placeholder';
import Youtube from '@tiptap/extension-youtube';
import {
  LinkBubbleMenu,
  LinkBubbleMenuHandler,
  MenuButton,
  MenuButtonAddTable,
  MenuButtonAlignCenter,
  MenuButtonAlignJustify,
  MenuButtonAlignLeft,
  MenuButtonAlignRight,
  MenuButtonBlockquote,
  MenuButtonBold,
  MenuButtonBulletedList,
  MenuButtonCode,
  MenuButtonCodeBlock,
  MenuButtonEditLink,
  MenuButtonHighlightColor,
  MenuButtonHorizontalRule,
  MenuButtonImageUpload,
  MenuButtonItalic,
  MenuButtonOrderedList,
  MenuButtonRedo,
  MenuButtonRemoveFormatting,
  MenuButtonStrikethrough,
  MenuButtonTextColor,
  MenuButtonUnderline,
  MenuButtonUndo,
  MenuControlsContainer,
  MenuDivider,
  MenuSelectHeading,
  RichTextEditor,
  TableBubbleMenu,
  insertImages,
  type ImageNodeAttributes,
  type RichTextEditorRef,
  useRichTextEditorContext,
} from 'mui-tiptap';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, TextField } from '@mui/material';
import YouTubeIcon from '@mui/icons-material/YouTube';
import { uploadMedia } from '../api/media';
import { errorMessage } from '../api/client';
import { useNotify } from './Notify';
import { brand } from '../theme';

const SWATCHES = [
  { value: brand.red, label: 'PrintFast red' },
  { value: brand.redDark, label: 'Dark red' },
  { value: brand.navy, label: 'Navy' },
  { value: brand.ink500, label: 'Grey' },
  { value: '#000000', label: 'Black' },
  { value: '#1f9d55', label: 'Green' },
  { value: '#1e88e5', label: 'Blue' },
  { value: '#d97706', label: 'Amber' },
];

const HIGHLIGHTS = [
  { value: '#fde8e9', label: 'Red tint' },
  { value: '#fef3c7', label: 'Yellow' },
  { value: '#dcfce7', label: 'Green' },
  { value: '#dbeafe', label: 'Blue' },
  { value: '#eceef2', label: 'Grey' },
];

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
}

function altFromName(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
}

/**
 * Bubble menus read the editor from context. Under React StrictMode the context can briefly hold an
 * editor instance Tiptap has already destroyed (empty storage), which makes LinkBubbleMenu throw.
 */
function BubbleMenus() {
  const editor = useRichTextEditorContext();
  if (!editor || editor.isDestroyed || !('linkBubbleMenuHandler' in editor.storage)) return null;
  return (
    <>
      <LinkBubbleMenu />
      <TableBubbleMenu />
    </>
  );
}

export interface RichEditorProps {
  initialContent: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  error?: boolean;
  helperText?: React.ReactNode;
  /** Minimum height of the writing area in px (default 420). */
  minHeight?: number;
  /** Accessible name of the editable area (default "Post content"). */
  ariaLabel?: string;
}

export default function RichEditor({ initialContent, onChange, onBlur, error, helperText, minHeight = 420, ariaLabel = 'Post content' }: RichEditorProps) {
  const rteRef = useRef<RichTextEditorRef>(null);
  const notify = useNotify();
  const [uploading, setUploading] = useState(0);
  const [ytOpen, setYtOpen] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  // Mount the editor after the first commit so StrictMode's double render does not hand controls a torn-down instance.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const extensions = useMemo(
    () => [
      TableKit.configure({ table: { resizable: true } }),
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      LinkBubbleMenuHandler,
      Image.configure({ allowBase64: false }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      Youtube.configure({ nocookie: true, controls: true }),
      Placeholder.configure({ placeholder: 'Start writing your post… paste or drop images straight in.' }),
    ],
    [],
  );

  const uploadFiles = useCallback(
    async (files: File[]): Promise<ImageNodeAttributes[]> => {
      setUploading((n) => n + 1);
      try {
        const results: ImageNodeAttributes[] = [];
        for (const file of files) {
          try {
            const uploaded = await uploadMedia(file);
            results.push({ src: uploaded.url, alt: altFromName(uploaded.originalName || file.name) });
          } catch (err) {
            notify(`${file.name}: ${errorMessage(err, 'upload failed')}`, 'error');
          }
        }
        return results;
      } finally {
        setUploading((n) => n - 1);
      }
    },
    [notify],
  );

  const insertFiles = useCallback(
    async (files: File[], position?: number) => {
      const editor = rteRef.current?.editor ?? null;
      if (!editor || files.length === 0) return;
      const images = await uploadFiles(files);
      if (images.length) insertImages({ images, editor, position });
    },
    [uploadFiles],
  );

  const handleDrop = useCallback<NonNullable<EditorOptions['editorProps']['handleDrop']>>(
    (view, event) => {
      const files = imageFiles(event.dataTransfer?.files);
      if (files.length === 0) return false;
      const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
      void insertFiles(files, pos);
      event.preventDefault();
      return true;
    },
    [insertFiles],
  );

  const handlePaste = useCallback<NonNullable<EditorOptions['editorProps']['handlePaste']>>(
    (_view, event) => {
      const files = imageFiles(event.clipboardData?.files);
      if (files.length === 0) return false;
      void insertFiles(files);
      return true;
    },
    [insertFiles],
  );

  const insertYoutube = () => {
    const src = ytUrl.trim();
    const editor = rteRef.current?.editor;
    if (src && editor) {
      const ok = editor.chain().focus().setYoutubeVideo({ src }).run();
      if (!ok) notify('That does not look like a YouTube link', 'error');
    }
    setYtOpen(false);
    setYtUrl('');
  };

  return (
    <Box
      sx={{
        '& .MuiTiptap-FieldContainer-root': { borderRadius: '12px', bgcolor: '#fff' },
        '& .MuiTiptap-FieldContainer-notchedOutline': { borderColor: error ? 'error.main' : brand.ink200 },
        '& .MuiTiptap-RichTextContent-root': { minHeight, px: 2.5, py: 2, fontSize: 16, lineHeight: 1.7 },
        '& .MuiTiptap-RichTextContent-root h1, & .MuiTiptap-RichTextContent-root h2, & .MuiTiptap-RichTextContent-root h3, & .MuiTiptap-RichTextContent-root h4':
          { fontFamily: '"Plus Jakarta Sans", Inter, sans-serif', fontWeight: 800, color: brand.navy },
        '& .MuiTiptap-MenuBar-root': { borderTopLeftRadius: '12px', borderTopRightRadius: '12px' },
        '& .tiptap p.is-editor-empty:first-of-type::before': {
          content: 'attr(data-placeholder)',
          color: brand.ink500,
          float: 'left',
          height: 0,
          pointerEvents: 'none',
        },
        '& .tiptap div[data-youtube-video] iframe': { maxWidth: '100%', aspectRatio: '16 / 9', height: 'auto' },
      }}
    >
      {uploading > 0 && <LinearProgress sx={{ mb: 1 }} />}
      {ready && (
        <RichTextEditor
          ref={rteRef}
          extensions={extensions}
          content={initialContent}
          immediatelyRender
          onUpdate={({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML())}
          onBlur={() => onBlur?.()}
          editorProps={{
            handleDrop,
            handlePaste,
            attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': ariaLabel },
          }}
          RichTextFieldProps={{ variant: 'outlined', MenuBarProps: { stickyOffset: 64 } }}
          // mui-tiptap controls read editor internals; skip them while React StrictMode has the editor torn down.
          renderControls={(editor) =>
            !editor || editor.isDestroyed ? null : (
              <MenuControlsContainer>
                <MenuSelectHeading />
                <MenuDivider />
                <MenuButtonBold />
                <MenuButtonItalic />
                <MenuButtonUnderline />
                <MenuButtonStrikethrough />
                <MenuButtonCode />
                <MenuDivider />
                <MenuButtonTextColor defaultTextColor={brand.navy} swatchColors={SWATCHES} />
                <MenuButtonHighlightColor swatchColors={HIGHLIGHTS} />
                <MenuDivider />
                <MenuButtonEditLink />
                <MenuDivider />
                {/* Buttons rather than MenuSelectTextAlign: that select reads editor.extensionManager during StrictMode remounts and crashes. */}
                <MenuButtonAlignLeft />
                <MenuButtonAlignCenter />
                <MenuButtonAlignRight />
                <MenuButtonAlignJustify />
                <MenuDivider />
                <MenuButtonOrderedList />
                <MenuButtonBulletedList />
                <MenuDivider />
                <MenuButtonBlockquote />
                <MenuButtonCodeBlock />
                <MenuButtonHorizontalRule />
                <MenuDivider />
                <MenuButtonImageUpload onUploadFiles={uploadFiles} inputProps={{ accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif', multiple: true }} />
                <MenuButton tooltipLabel="Embed YouTube video" IconComponent={YouTubeIcon} onClick={() => setYtOpen(true)} />
                <MenuButtonAddTable />
                <MenuDivider />
                <MenuButtonRemoveFormatting />
                <MenuDivider />
                <MenuButtonUndo />
                <MenuButtonRedo />
              </MenuControlsContainer>
            )
          }
        >
          {() => <BubbleMenus />}
        </RichTextEditor>
      )}
      {helperText && (
        <Box sx={{ mt: 0.75, mx: 1.75, fontSize: 12, color: error ? 'error.main' : 'text.secondary' }}>{helperText}</Box>
      )}

      <Dialog open={ytOpen} onClose={() => setYtOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Embed a YouTube video</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="YouTube URL"
            placeholder="https://www.youtube.com/watch?v=…"
            value={ytUrl}
            onChange={(e) => setYtUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && insertYoutube()}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={() => setYtOpen(false)}>
            Cancel
          </Button>
          <Button variant="contained" onClick={insertYoutube} disabled={!ytUrl.trim()}>
            Embed
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
