# v2.18.0 validation
- npm run check: passed (global TypeScript linked temporarily).
- npm test: 147 passed, 3 test files could not start due to missing diff/chokidar. New graph projection tests: 3/3 passed.
- Vite production build, browser interactions, load tests and real filesystem watcher: not verified. No production readiness certification.
- No dependency stubs or node_modules in archive. Existing parser coverage unchanged; Tree-sitter/SCIP not integrated.
