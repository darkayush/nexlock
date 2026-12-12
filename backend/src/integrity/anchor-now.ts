// Build and anchor one epoch immediately: npm run anchor:now
import '../config.js';
import prisma from '../prisma.js';
import { runEpoch } from './anchor.service.js';

runEpoch()
  .then(result => console.log(JSON.stringify(result, null, 2)))
  .catch(err => {
    console.error('Anchoring failed:', err?.shortMessage || err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
