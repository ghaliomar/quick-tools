import { applyStaging, clearStaging } from './files.ts';

// Used by `npm run golden`: `clear` before the Playwright run, `apply` after it. The npm script
// runs `apply` only when Playwright exits without a failure, so a run with any failing golden
// test changes nothing in tests/golden/.

const command = process.argv[2];
if (command === 'clear') clearStaging();
else if (command === 'apply') console.log(`Golden files written: ${applyStaging()}`);
else throw new Error('usage: node tests/golden/staging.ts clear|apply');
