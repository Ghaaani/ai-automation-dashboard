# Decisions

Short notes on choices that are not obvious from the code.

**1. Every step is its own queue job.** One long job per run would be simpler, but a stopped worker would lose the whole run, branches could not run side by side, and a waiting step would keep a worker busy. The price is more care with locks: the run row is locked while the next steps are chosen, and a step is claimed with one atomic update.

**2. A run keeps its own copy of the workflow.** Changing a workflow never changes a run that is going or an old record. "Go on from here" uses the old copy. "Run again" uses the new one.

**3. No loops.** The checker refuses a line that leads back. A run can therefore never go on forever, and the time limit is only a second net.

**4. The rules live in PHP and in TypeScript, with one set of cases.** The screens need instant answers and the server must not trust them. `contract/` holds 50 cases that both test suites read, so the two cannot drift apart unnoticed.

**5. The demo answers go through the same door as OpenAI.** `AiProvider` has two versions. The app is complete without a key, and nothing in the engine knows which one answers. Every demo answer says that it is one.

**6. Tokens in a header, not cookies.** The screens and the API may live on different sites, where browsers restrict cookies. The cost: a script injected into the page could read the token. So the site allows no foreign scripts, shows all outside text as plain text, and tokens expire.

**7. Prompt versions never change.** Going back publishes a new version with the old text, so a run from last week can still be explained.

**8. SQLite takes the write lock at the start of a transaction.** Laravel does this only on PHP 8.4. On 8.3, parallel requests failed with "database is locked". The whole-system test found it.

**9. Prices are a dated list in the code.** They were copied from OpenAI's public price page on 28 December 2026. The usage page says so and calls the cost an estimate.

**10. No Docker.** Two commands start everything on a normal computer, and there was no way to test an image here.
