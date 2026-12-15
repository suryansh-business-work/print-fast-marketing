import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { brand } from '../theme';

/**
 * PrintFast logo. `/logo/...` is served by the main site on the same origin in
 * production; in dev it may 404, so fall back to a text wordmark.
 */
export default function Logo({ variant = 'onDark', height = 40 }: { variant?: 'onDark' | 'onLight'; height?: number }) {
  const [failed, setFailed] = useState(false);
  const src = variant === 'onDark' ? '/logo/pf-bp-logo-dark.png' : '/logo/pf-bp-logo-light.png';

  if (failed) {
    return (
      <Typography
        component="span"
        sx={{
          fontFamily: '"Plus Jakarta Sans", Inter, sans-serif',
          fontWeight: 800,
          fontStyle: 'italic',
          fontSize: height * 0.6,
          lineHeight: 1,
          letterSpacing: '-0.02em',
          color: variant === 'onDark' ? '#fff' : brand.navy,
          whiteSpace: 'nowrap',
        }}
      >
        Print<Box component="span" sx={{ color: brand.red }}>Fast</Box>
      </Typography>
    );
  }

  return <Box component="img" src={src} alt="PrintFast" onError={() => setFailed(true)} sx={{ height, width: 'auto', display: 'block' }} />;
}
