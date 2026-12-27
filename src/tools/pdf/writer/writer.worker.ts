import { LibWriter } from './build';
import { serve } from './serve';

// The PDF writer's worker for Arrange pages: it keeps the open files and builds new ones, so
// large files do not hold up the page.

serve(new LibWriter());
