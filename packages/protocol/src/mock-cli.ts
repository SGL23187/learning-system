import { createMockTransport } from './index.ts';
const host = createMockTransport();
console.log('Mock protocol host ready. Use createMockTransport() from @lms/protocol.');
void host;
