import { Box, CircularProgress } from '@mui/material';

export default function LoadingScreen({ fullPage = false }: { fullPage?: boolean }) {
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', minHeight: fullPage ? '100vh' : 240 }}>
      <CircularProgress />
    </Box>
  );
}
