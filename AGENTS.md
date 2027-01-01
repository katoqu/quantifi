# Agent instructions

## Testing

- Run focused tests while iterating; rerun the full suite only after the implementation is stable.
- Use `node --test pwa/<focused-files>.test.js` for the smallest relevant test set.
- Use `npm test` once at the end for a complete verification pass.
- Do not rerun tests after a no-code change or repeat the same passing suite during one turn.
- For small, isolated changes, stop after focused tests unless repository-wide imports or shared UI/DOM behavior changed.
- Run `npm run test:mutation` only for behaviorally important pure logic or when explicitly requested.
- Treat the mutation pilot's 67.6% score as a baseline, not a CI threshold. Review meaningful surviving mutants; do not chase equivalent mutants or scores above 70–80%.
