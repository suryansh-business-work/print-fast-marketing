import { Box, Paper, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import Logo from '../components/Logo';
import { brand } from '../theme';

/** Branded split layout for the public auth pages. */
export default function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.05fr 1fr' }, bgcolor: brand.ink50 }}>
      <Box
        sx={{
          position: 'relative',
          overflow: 'hidden',
          display: { xs: 'none', md: 'flex' },
          flexDirection: 'column',
          justifyContent: 'space-between',
          p: 6,
          color: '#fff',
          background: `radial-gradient(900px 500px at 85% -10%, ${alpha(brand.red, 0.35)}, transparent 60%), radial-gradient(700px 500px at -10% 110%, ${alpha(brand.red, 0.18)}, transparent 60%), linear-gradient(160deg, ${brand.navy} 0%, ${brand.navyDeep} 100%)`,
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            backgroundImage: `linear-gradient(${alpha('#fff', 0.04)} 1px, transparent 1px), linear-gradient(90deg, ${alpha('#fff', 0.04)} 1px, transparent 1px)`,
            backgroundSize: '32px 32px',
            pointerEvents: 'none',
          }}
        />
        <Box sx={{ position: 'relative' }}>
          <Logo variant="onDark" height={64} />
        </Box>
        <Box sx={{ position: 'relative', maxWidth: 460 }}>
          <Box sx={{ width: 56, height: 4, bgcolor: brand.red, borderRadius: 2, mb: 3 }} />
          <Typography variant="h3" sx={{ fontSize: { md: '2.4rem', lg: '2.8rem' }, lineHeight: 1.15 }}>
            Content that keeps <Box component="span" sx={{ color: brand.red }}>PrintFast</Box> moving.
          </Typography>
          <Typography sx={{ mt: 2, color: alpha('#fff', 0.72), fontSize: 17 }}>
            Publish blog posts, follow up on every enquiry and keep the site settings in one place.
          </Typography>
        </Box>
        <Box sx={{ position: 'relative', height: 4, borderRadius: 2, background: 'linear-gradient(90deg,#fcd116 0%,#6FD12E 35%,#1e88e5 70%,#7e57c2 100%)' }} />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: { xs: 2, sm: 4 } }}>
        <Box sx={{ width: '100%', maxWidth: 440 }}>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, justifyContent: 'center', mb: 3, p: 2, borderRadius: 3, bgcolor: brand.navy }}>
            <Logo variant="onDark" height={48} />
          </Box>
          <Paper elevation={1} sx={{ p: { xs: 3, sm: 4 }, border: `1px solid ${brand.ink100}` }}>
            <Typography variant="h5" component="h1">
              {title}
            </Typography>
            {subtitle && (
              <Typography color="text.secondary" sx={{ mt: 0.75, mb: 1 }}>
                {subtitle}
              </Typography>
            )}
            <Box sx={{ mt: 3 }}>{children}</Box>
          </Paper>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mt: 3 }}>
            © {new Date().getFullYear()} PrintFast Marketing Solutions
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
