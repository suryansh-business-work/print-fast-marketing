import ViewQuiltOutlinedIcon from '@mui/icons-material/ViewQuiltOutlined';
import NotesOutlinedIcon from '@mui/icons-material/NotesOutlined';
import VerticalSplitOutlinedIcon from '@mui/icons-material/VerticalSplitOutlined';
import ViewModuleOutlinedIcon from '@mui/icons-material/ViewModuleOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import QuizOutlinedIcon from '@mui/icons-material/QuizOutlined';
import CollectionsOutlinedIcon from '@mui/icons-material/CollectionsOutlined';
import SmartDisplayOutlinedIcon from '@mui/icons-material/SmartDisplayOutlined';
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined';
import type { SvgIconComponent } from '@mui/icons-material';
import type { SectionType } from './sections';

export const SECTION_META: Record<SectionType, { label: string; description: string; Icon: SvgIconComponent }> = {
  hero: { label: 'Hero', description: 'Big heading at the top of the page, with an optional image and buttons', Icon: ViewQuiltOutlinedIcon },
  richText: { label: 'Text', description: 'Formatted text: paragraphs, headings, lists, links and images', Icon: NotesOutlinedIcon },
  imageText: { label: 'Image and text', description: 'An image beside a heading, text and an optional button', Icon: VerticalSplitOutlinedIcon },
  cards: { label: 'Cards', description: 'A grid of cards, e.g. services or products, each with an optional link', Icon: ViewModuleOutlinedIcon },
  stats: { label: 'Figures', description: 'Up to six key numbers with short labels', Icon: InsightsOutlinedIcon },
  cta: { label: 'Call to action', description: 'A banner that asks visitors to act, with one or two buttons', Icon: CampaignOutlinedIcon },
  faq: { label: 'FAQ', description: 'Questions and answers that open and close', Icon: QuizOutlinedIcon },
  gallery: { label: 'Gallery', description: 'A grid of images with optional captions', Icon: CollectionsOutlinedIcon },
  video: { label: 'Video', description: 'An embedded YouTube or Vimeo video', Icon: SmartDisplayOutlinedIcon },
  html: { label: 'Imported section', description: 'Content imported from the original built-in page', Icon: CodeOutlinedIcon },
};
