import { alpha, createTheme } from '@mui/material/styles';

export const brand = {
  red: '#ED1C24',
  redDark: '#c8161d',
  redTint: '#fde8e9',
  navy: '#0f2747',
  navyDeep: '#0a1c34',
  ink50: '#f6f7f9',
  ink100: '#eceef2',
  ink200: '#d5d9e1',
  ink500: '#677188',
} as const;

const headingFont = '"Plus Jakarta Sans", Inter, system-ui, sans-serif';
const bodyFont = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const SIDEBAR_WIDTH = 260;

const softShadow = '0 1px 2px rgba(15,39,71,0.06), 0 8px 24px -12px rgba(15,39,71,0.18)';

export const theme = createTheme({
  palette: {
    primary: { main: brand.red, dark: brand.redDark, light: brand.redTint, contrastText: '#fff' },
    secondary: { main: brand.navy, dark: brand.navyDeep, light: '#1b3354', contrastText: '#fff' },
    background: { default: brand.ink50, paper: '#ffffff' },
    text: { primary: brand.navy, secondary: brand.ink500 },
    divider: brand.ink100,
    grey: { 50: brand.ink50, 100: brand.ink100, 200: brand.ink200, 500: brand.ink500 },
    success: { main: '#1f9d55' },
    warning: { main: '#d97706' },
    info: { main: '#1e88e5' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: bodyFont,
    h1: { fontFamily: headingFont, fontWeight: 800 },
    h2: { fontFamily: headingFont, fontWeight: 800 },
    h3: { fontFamily: headingFont, fontWeight: 800 },
    h4: { fontFamily: headingFont, fontWeight: 800, fontSize: '1.75rem' },
    h5: { fontFamily: headingFont, fontWeight: 700, fontSize: '1.35rem' },
    h6: { fontFamily: headingFont, fontWeight: 700, fontSize: '1.05rem' },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: brand.ink50 },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 10, paddingInline: 16 },
      },
    },
    MuiPaper: {
      styleOverrides: {
        rounded: { borderRadius: 14 },
        elevation1: { boxShadow: softShadow },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { borderRadius: 14, border: `1px solid ${brand.ink100}`, boxShadow: softShadow },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#fff',
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: brand.ink500 },
        },
        notchedOutline: { borderColor: brand.ink200 },
      },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 8, fontWeight: 600 } },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 700,
          color: brand.ink500,
          fontSize: '0.75rem',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          backgroundColor: brand.ink50,
        },
        root: { borderColor: brand.ink100 },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: { '&.MuiTableRow-hover:hover': { backgroundColor: alpha(brand.navy, 0.03) } },
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 14 } },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontFamily: headingFont, fontWeight: 700 } },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 48 } },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 10 } },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { borderRadius: 6, height: 8, backgroundColor: brand.ink100 },
        bar: { borderRadius: 6 },
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { backgroundColor: brand.navy, fontSize: '0.75rem' } },
    },
  },
});
