import { lazyModule } from '../utils/lazyModule.js';

// The compositor and viewport cloning code is not needed to render the
// initial screen. Warm it after real Home rows, or at the first interaction.
export const loadHomeTabMotion = lazyModule(() => import('./homeTabMotion.js'));
