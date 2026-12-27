import notoSans from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url';
import { offscreenTextImage } from './form/textImage';
import { FormLibWriter } from './forms';
import { serve } from './serve';

// The PDF writer's worker for Fill & sign. Noto Sans is fetched from this site the first time
// a field or placed text needs it.

serve(
  new FormLibWriter({
    unicodeFont: async () => {
      const response = await fetch(notoSans);
      if (!response.ok) throw new Error(`Noto Sans: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    textImage: offscreenTextImage,
  }),
);
