import { Box, Card, CardContent, Chip, Typography } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import PageHeader from '../../components/PageHeader';
import { brand } from '../../theme';
import { SOCIAL_LOGOS } from './socialLogos';

const spin = keyframes`from { transform: rotate(0deg); } to { transform: rotate(360deg); }`;
const counterSpin = keyframes`from { transform: rotate(0deg); } to { transform: rotate(-360deg); }`;
const pulse = keyframes`0% { transform: scale(0.9); opacity: 0.55; } 70% { transform: scale(1.5); opacity: 0; } 100% { transform: scale(1.5); opacity: 0; }`;
const shimmer = keyframes`from { background-position: 200% 0; } to { background-position: -200% 0; }`;

const SIZE = 360;
const RADIUS = 140;
const LOGO = 56;
const PERIOD = '32s';

const PLANNED = [
  { icon: <AutoAwesomeOutlinedIcon />, title: 'Share new posts automatically', text: 'Publish a blog post and have it announced on every connected account.' },
  { icon: <EventAvailableOutlinedIcon />, title: 'Plan a month in one place', text: 'Write once, pick the networks and the day, and let it post itself.' },
  { icon: <ForumOutlinedIcon />, title: 'One inbox for replies', text: 'Comments and messages from every network, next to your form submissions.' },
];

function Orbit() {
  return (
    <Box
      aria-hidden
      sx={{
        position: 'relative',
        width: `min(${SIZE}px, 84vw)`,
        aspectRatio: '1',
        mx: 'auto',
        // Scale the whole scene down on narrow screens instead of re-laying it out.
        '--k': `calc(min(${SIZE}px, 84vw) / ${SIZE})`,
      }}
    >
      <Box sx={{ position: 'absolute', inset: 0, transform: 'scale(var(--k))', transformOrigin: 'top left', width: SIZE, height: SIZE }}>
        {/* The orbit path */}
        <Box sx={{ position: 'absolute', left: SIZE / 2 - RADIUS, top: SIZE / 2 - RADIUS, width: RADIUS * 2, height: RADIUS * 2, borderRadius: '50%', border: '1.5px dashed', borderColor: 'grey.300' }} />
        <Box sx={{ position: 'absolute', left: SIZE / 2 - RADIUS * 0.62, top: SIZE / 2 - RADIUS * 0.62, width: RADIUS * 1.24, height: RADIUS * 1.24, borderRadius: '50%', border: '1px solid', borderColor: 'grey.200' }} />

        {/* Hub */}
        <Box sx={{ position: 'absolute', left: SIZE / 2 - 40, top: SIZE / 2 - 40, width: 80, height: 80, display: 'grid', placeItems: 'center' }}>
          <Box sx={{ position: 'absolute', inset: 0, borderRadius: '50%', bgcolor: 'grey.400', animation: `${pulse} 2.8s ease-out infinite`, '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0 } }} />
          <Box sx={{ position: 'relative', width: 64, height: 64, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: brand.ink100, color: 'grey.600', border: '1px solid', borderColor: 'grey.300' }}>
            <ShareOutlinedIcon sx={{ fontSize: 28 }} />
          </Box>
        </Box>

        {/* The logos ride the ring; each counter-spins so it stays upright. */}
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            animation: `${spin} ${PERIOD} linear infinite`,
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        >
          {SOCIAL_LOGOS.map((logo, i) => {
            const angle = (360 / SOCIAL_LOGOS.length) * i - 90;
            return (
              <Box
                key={logo.key}
                sx={{
                  position: 'absolute',
                  left: SIZE / 2 - LOGO / 2,
                  top: SIZE / 2 - LOGO / 2,
                  width: LOGO,
                  height: LOGO,
                  transform: `rotate(${angle}deg) translateX(${RADIUS}px) rotate(${-angle}deg)`,
                }}
              >
                <Box
                  sx={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '50%',
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: '#fff',
                    border: '1px solid',
                    borderColor: 'grey.300',
                    boxShadow: '0 4px 14px rgba(15, 39, 71, 0.10)',
                    filter: 'grayscale(1)',
                    animation: `${counterSpin} ${PERIOD} linear infinite`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                  }}
                >
                  <svg viewBox={logo.viewBox} width={26} height={26} fill="#6b7280" focusable="false">
                    <path d={logo.path} />
                  </svg>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}

export default function SocialPage() {
  return (
    <>
      <PageHeader title="Social" subtitle="Manage your social media automatically." />
      <Card sx={{ overflow: 'hidden' }}>
        <CardContent sx={{ p: { xs: 3, md: 5 }, display: 'grid', gap: { xs: 3, md: 5 }, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'center' }}>
          <Orbit />
          <Box>
            <Chip label="In development" size="small" variant="outlined" sx={{ mb: 2, fontWeight: 600 }} />
            <Typography
              variant="h3"
              component="p"
              sx={{
                fontWeight: 800,
                lineHeight: 1.1,
                mb: 1.5,
                background: 'linear-gradient(100deg, #4b5563 20%, #cbd2dc 45%, #4b5563 70%)',
                backgroundSize: '200% 100%',
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
                animation: `${shimmer} 3.5s linear infinite`,
                '@media (prefers-reduced-motion: reduce)': { animation: 'none', background: 'none', color: 'text.secondary' },
              }}
            >
              Coming soon
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3, maxWidth: 460 }}>
              Soon you will be able to run PrintFast’s social media from here: Facebook, Instagram, LinkedIn, Threads and YouTube, without opening each app.
            </Typography>
            <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 2 }}>
              {PLANNED.map((p) => (
                <Box component="li" key={p.title} sx={{ display: 'flex', gap: 1.5 }}>
                  <Box sx={{ color: 'grey.600', display: 'flex', mt: 0.25 }}>{p.icon}</Box>
                  <Box>
                    <Typography sx={{ fontWeight: 600 }}>{p.title}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {p.text}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Box>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 3 }}>
              Planned for: {SOCIAL_LOGOS.map((l) => l.name).join(', ')}. Nothing is connected yet.
            </Typography>
          </Box>
        </CardContent>
      </Card>
    </>
  );
}
