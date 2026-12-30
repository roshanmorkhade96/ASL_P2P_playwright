# 06 — Playwright + TypeScript framework deep dive

> Read from the repository on 2026-12-30. Each section marks what is **Implemented**, **Partially implemented**,
> **Not implemented** or **Cannot be verified**. Code excerpts are copied from the files linked above them.

## A. Configuration

### A.1 `playwright.config.ts` — [file](../../playwright.config.ts)

| Setting | Value | Why (from the file's comments and code) |
|---|---|---|
| `import './src/config/env'` | Loads `.env.<TEST_ENV>` then `.env` | Settings available before the config reads `process.env` |
| `testDir` | `./tests` | All specs live under `tests/` |
| `globalSetup` | `./src/config/global-setup.ts` | Clears `allure-results/` once per run |
| `fullyParallel` | `true` | Tests in a file run in parallel by default |
| `forbidOnly` | `true` on CI | A forgotten `test.only` fails CI |
| `retries` | CI 2, local 0 | Retries absorb transient failures on CI; locally you see the real failure |
| `workers` | CI 2, local default (CPU-based) | Limits load on the shared demo app in CI |
| `timeout` / `expect.timeout` | 30 s per test / 5 s per assertion | Long flows call `test.slow()` (triples the timeout) |
| `use.actionTimeout` / `navigationTimeout` | 10 s / 15 s | Fail fast on a stuck click or page load |
| `use.baseURL` | `BASE_URL` or `https://p2p.dnt.publicvm.com` | Page objects use relative paths |
| `use.testIdAttribute` | `data-testid` | Ready for test ids; the app has none yet |
| `use.trace` / `video` | CI `on-first-retry`, local `retain-on-failure` | Evidence for every failure without slowing passing runs |
| `use.screenshot` | `only-on-failure` | Same |
| Reporters | `github` (CI) or `list`; `html`; `junit` → `reports/junit.xml`; custom traceability → `reports/traceability.md`; `allure-playwright` with environment info and 3 failure categories | People, CI annotations, Jira sync, Allure, dashboard |

#### Projects

```ts
const ISOLATED = /@isolated/;
const DATA_TESTS = /@creates-data|@isolated/;
...
projects: [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: ISOLATED, teardown: 'chromium-isolated' },
  { name: 'chromium-isolated', use: { ...devices['Desktop Chrome'] }, grep: ISOLATED, fullyParallel: false },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grepInvert: DATA_TESTS },
  { name: 'webkit', use: { ...devices['Desktop Safari'] }, grepInvert: DATA_TESTS },
  { name: 'mobile-chrome', use: { ...devices['Pixel 7'] }, grepInvert: DATA_TESTS },
],
```

- `chromium` runs everything except `@isolated`, and declares `chromium-isolated` as its **teardown project**:
  Playwright starts it after every Chromium test has finished (also when some failed).
- `chromium-isolated` runs only `@isolated` tests, one at a time: they change figures everyone sees (budget panel,
  out-of-office).
- `firefox`, `webkit`, `mobile-chrome` skip tests that create data, so the shared demo data is only changed once per run.
- Result (listing on 2026-12-30): chromium 34, chromium-isolated 2, firefox 15, webkit 15, mobile-chrome 15.

**No `setup` project / `storageState`: Not implemented, by design.** The comment in the config explains that the
role is kept in `sessionStorage`, which Playwright's storage state does not save, so each test signs in through
the form.

### A.2 `tsconfig.json` — [file](../../tsconfig.json)

`target ES2022`, `module preserve`, `moduleResolution bundler`, `strict: true`, `noEmit: true`, `types: ["node"]`,
and aliases `@pages/*`, `@fixtures`, `@flows/*`, `@data/*`, `@utils/*`. TypeScript is used for type checking only
(`npm run typecheck` = `tsc --noEmit`); Playwright transpiles the tests itself.

### A.3 Environment configuration — [src/config/env.ts](../../src/config/env.ts)

```ts
export const testEnv = process.env.TEST_ENV;
dotenv.config({ path: [testEnv && `.env.${testEnv}`, '.env'].filter((p): p is string => !!p), quiet: true });
```

1. Read `TEST_ENV` (e.g. `qa`).
2. Build the list `['.env.qa', '.env']`, or just `['.env']` when `TEST_ENV` is unset. The `filter` with a **type
   predicate** `(p): p is string` removes the `undefined` and tells TypeScript the result is `string[]`.
3. dotenv loads the files in order; values already in the shell/CI environment are not overwritten.

**Implemented:** per-environment files. **Not implemented:** a typed config object or validation of required
variables (missing values fall back to defaults or make an integration skip).

### A.4 Global setup — [src/config/global-setup.ts](../../src/config/global-setup.ts)

Deletes `allure-results/` before workers start, because allure-playwright only appends; trend history is carried
separately by `scripts/allure-enrich.mjs`.

## B. Page Object Model

```mermaid
classDiagram
  class BasePage {
    <<abstract>>
    #path: string*
    +heading: Locator
    #page: Page
    +goto()
    +navigateTo(path)
    +reload()
    +goBack()
    +toast(text) Locator
    +expectLoaded()
  }
  BasePage <|-- LoginPage
  BasePage <|-- WorkspacePage
  BasePage <|-- RequisitionPage
  BasePage <|-- RegisterPage
  BasePage <|-- SupplierPortalPage
  WorkspacePage *-- AppShellComponent : shell
  WorkspacePage *-- RequisitionFormComponent : requisitionForm
  WorkspacePage *-- OutOfOfficeDialog
  RequisitionPage *-- RequisitionFormComponent : editForm
  class P2PFlows {
    +leftWaiting: string[]
    +signInAs(user)
    +raiseRequisition(recipe)
    +raiseAndSwitch(recipe, next)
    +approveAsBudgetHolder(id)
    +trackForCleanup(id)
    +declineLeftWaiting()
  }
  P2PFlows --> LoginPage
  P2PFlows --> WorkspacePage
  P2PFlows --> SupplierPortalPage
  P2PFlows --> RequisitionPage
```

### B.1 The base class — [src/pages/BasePage.ts](../../src/pages/BasePage.ts)

```ts
export abstract class BasePage {
  protected abstract readonly path: string;
  readonly heading: Locator;

  constructor(protected readonly page: Page) {
    this.heading = page.getByRole('heading', { level: 1 });
  }

  async goto(): Promise<void> {
    await this.page.goto(this.path);
  }
  ...
  toast(text: string | RegExp): Locator {
    return this.page.getByRole('status').filter({ hasText: text });
  }

  async expectLoaded(): Promise<void> {
    await expect(this.page).toHaveURL(new RegExp(`${this.escape(this.path)}(\\?.*)?$`));
  }

  private escape(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
```

| Line(s) | Meaning |
|---|---|
| `abstract class` | Cannot be instantiated; every screen class must extend it |
| `protected abstract readonly path` | Each subclass **must** declare its address (e.g. `'/login'`); hidden from specs |
| `readonly heading: Locator` | Every page has an H1; locators are properties, built once in the constructor |
| `constructor(protected readonly page: Page)` | **Parameter property**: declares and assigns `this.page`; `protected` = available to subclasses, not to specs |
| `goto()` | Relative path + `baseURL` from the config |
| `toast(text)` | A locator **factory**: builds a locator from an argument (toasts are `role="status"`) |
| `expectLoaded()` | The only built-in assertion (project rule): URL ends with the page path, optional query string |
| `private escape` | Encapsulated helper so a path with `.` or `?` is matched literally |

### B.2 A screen class — [src/pages/LoginPage.ts](../../src/pages/LoginPage.ts)

```ts
export class LoginPage extends BasePage {
  protected readonly path = '/login';

  readonly roleSelect: Locator;
  readonly supplierOrganisationSelect: Locator;
  readonly continueButton: Locator;
  ...
  constructor(page: Page) {
    super(page);
    this.roleSelect = page.getByRole('combobox', { name: 'Sign in as' });
    this.supplierOrganisationSelect = page.getByRole('combobox', { name: 'Supplier organisation' });
    this.continueButton = page.getByRole('button', { name: 'Continue' });
    ...
  }

  async loginAs(user: User): Promise<void> {
    await this.roleSelect.selectOption(user.role);
    if (user.supplierOrganisation) {
      await this.supplierOrganisationSelect.selectOption(user.supplierOrganisation);
    }
    await this.continueButton.click();
  }
}
```

- `path = '/login'` fulfils the abstract property.
- Locators use **`getByRole` with the accessible name**, the top of the project's locator priority
  (role > label > test id > text). No XPath/CSS: the lint rule `pom/no-css-or-xpath-locator` rejects `.locator()`
  in `src/pages/**`.
- `loginAs(user)` is an **intent** method: one call per business action; it does not assert.

### B.3 Composition and scoping — [WorkspacePage.ts](../../src/pages/WorkspacePage.ts), [AppShellComponent.ts](../../src/pages/components/AppShellComponent.ts)

```ts
this.shell = new AppShellComponent(page);
this.tabs = page.getByRole('main').getByRole('tab');
this.worklist = page.getByRole('main').getByRole('table');
...
// The left sidebar is also a complementary, so scope to main.
this.budgetPanel = page.getByRole('main').getByRole('complementary');

tab(name: string): Locator {
  return this.page.getByRole('main').getByRole('tab', { name: new RegExp(`^${name}\\b`) });
}
row(title: string): Locator {
  return this.worklist.getByRole('row').filter({ hasText: title });
}
```

- Shared widgets are **components** held as properties (`shell`, `requisitionForm`, `outOfOfficeDialog`), not
  inherited.
- Names that repeat on the page are **scoped inside a region** (`main`, `navigation`, `banner`).
- `tab('All')` matches the label and ignores the count after it (`^All\b`).
- Data-reading helpers return typed values: `readBudget(): Promise<BudgetFigures>` parses the panel text with
  `parseThousands` from `@utils/money`.

### B.4 Assertions vs actions

Rule (CLAUDE.md, BasePage comment): page objects expose actions; specs own assertions. Checked in code:

| Where `expect(` appears in `src/` | Purpose | Status |
|---|---|---|
| `BasePage.expectLoaded()` | URL check | Allowed by the rule |
| `RequisitionPage.expectLoaded()` (`override`) | URL check for a record page `/app/pr/REQ-…` | Allowed by the rule |
| `src/flows/p2pFlows.ts` | none (uses `waitFor`, not `expect`) | Follows the rule |

**Implemented** by convention and review; **not lint-enforced** (no rule forbids `expect` in page objects).

### B.5 Multi-role flows — [src/flows/p2pFlows.ts](../../src/flows/p2pFlows.ts)

`P2PFlows` receives page objects in its constructor (injected by the `flows` fixture) and performs cross-role
sequences: `signInAs` signs out if needed and signs in as another role; `raiseRequisition` fills the form from a
recipe with a unique title and returns `{ title, recordId, poNumber?, toastText }`; `trackForCleanup` records ids
that `declineLeftWaiting` declines after the test. Flows **do not assert**.

## C. Fixtures — [src/fixtures/index.ts](../../src/fixtures/index.ts)

```mermaid
flowchart LR
  PW[@playwright/test base] --> RT[runtime-info.ts<br/>runtimeInfo: worker, auto]
  RT --> IDX[fixtures/index.ts]
  subgraph test-scoped
    page --> loginPage & workspacePage & supplierPortalPage & requisitionPage & registerPage
    context --> secondTabLoginPage
    loginPage & workspacePage & supplierPortalPage & requisitionPage --> flows
    flows --> cleanup[cleanup: auto]
    user[(option user)] --> loggedIn
    loginPage --> loggedIn
    workspacePage --> loggedIn
    supplier[(option supplier)] --> supplierLoggedIn
    loginPage --> supplierLoggedIn
    supplierPortalPage --> supplierLoggedIn
  end
```

```ts
export const test = base.extend<Options & Pages>({
  user: [users.requester, { option: true }],
  supplier: [users.supplier, { option: true }],

  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  secondTabLoginPage: async ({ context }, use) => use(new LoginPage(await context.newPage())),
  ...
  cleanup: [
    async ({ flows }, use) => {
      await use();
      await flows.declineLeftWaiting();
    },
    { auto: true, timeout: 60_000 },
  ],

  loggedIn: async ({ user, loginPage, workspacePage }, use) => {
    if (user.role === 'Supplier') {
      throw new Error('Suppliers land on the supplier portal: use the `supplierLoggedIn` fixture instead of `loggedIn`.');
    }
    await loginPage.goto();
    await loginPage.loginAs(user);
    await workspacePage.expectLoaded();
    await use(workspacePage);
  },
  ...
});
export { expect };
```

| Part | Explanation |
|---|---|
| `base` | Imported from `./runtime-info`, which itself extends Playwright's `test`; fixtures stack |
| `extend<Options & Pages>` | Playwright's generic: the type argument lists every fixture name and type, so specs get autocompletion and type errors |
| `user: [users.requester, { option: true }]` | An **option fixture** with a default; a file or `describe` overrides it with `test.use({ user: users.budgetHolder })` |
| `loginPage: async ({ page }, use) => use(new LoginPage(page))` | **Dependency injection**: the fixture depends on Playwright's `page`; specs never call `new` (lint rule `pom/no-raw-page-in-spec`) |
| `secondTabLoginPage` | A second tab in the same context (sessionStorage is per tab) for multi-user scenarios |
| `cleanup` (`auto: true`) | Runs for every test; code **after** `await use()` is teardown; it does nothing unless the test tracked records |
| `loggedIn` | Setup = goto + loginAs + URL check; a wrong role throws an explicit error; the test receives the `WorkspacePage` |
| `export { expect }` | Specs import both `test` and `expect` from `@fixtures` (lint blocks importing `@playwright/test` in `tests/**`) |

**Scopes:** all of these are test-scoped (new page per test). `runtimeInfo` is **worker-scoped** and automatic.

**Browser/context/page creation:** Playwright's built-in `browser`, `context`, `page` fixtures; the framework does
not create browsers itself. **Authentication:** form sign-in per test; **storageState: Not implemented (by design).**

### runtime-info fixture — [src/fixtures/runtime-info.ts](../../src/fixtures/runtime-info.ts)

```ts
export const test = base.extend<object, { runtimeInfo: void }>({
  runtimeInfo: [
    async ({ browser }, use, workerInfo) => {
      try {
        const u = workerInfo.project.use;
        const info = { kind: 'qa-runtime', v: 1, project: workerInfo.project.name,
          browserName: browser.browserType().name(), browserVersion: browser.version(), ...
          appVersion: await appRelease(u.baseURL), capturedAt: new Date().toISOString() };
        fs.mkdirSync(RESULTS_DIR, { recursive: true });
        fs.writeFileSync(path.join(RESULTS_DIR, `qa-runtime.${...}.${workerInfo.workerIndex}.json`), JSON.stringify(info, null, 2));
      } catch {
        // Metadata only: never fail or slow a run because of it.
      }
      await use();
    },
    { scope: 'worker', auto: true },
  ],
});
```

- `extend<object, { runtimeInfo: void }>`: first type argument = test fixtures (none), second = **worker fixtures**.
- Runs once per worker, writes the actual browser name/version, Playwright/Node/OS versions, viewport, environment
  and the app's release label (one GET to `/login`, 10 s timeout) to `allure-results/qa-runtime.*.json`.
- `try { } catch { }` around everything: metadata can never fail a test. The dashboard shows "Unknown" for fields
  it could not read.

## D. Test implementation

### D.1 Structure and naming — [tests/auth/sign-in.spec.ts](../../tests/auth/sign-in.spec.ts)

```ts
// spec: test-cases/auth/sign-in.md
// seed: tests/seed.spec.ts

import { test, expect } from '@fixtures';
import { users } from '@data/users';
import { routes } from '@data/routes';

test.describe('Sign-in, roles and navigation', () => {
  test('SGN-01 Requester lands on My requests with a minimal sidebar', async ({ loginPage, workspacePage }) => {
    // 1. Choose "Requester" in "Sign in as". 2. Click "Continue".
    await loginPage.goto();
    await loginPage.loginAs(users.requester);

    await expect(workspacePage.heading).toHaveText('My requests');
    await expect(workspacePage.shell.navLinks).toHaveText([/^My requests/]);
    await expect(workspacePage.shell.navButtons).toHaveText(['New purchase requisition']);
  });
  ...
  test.describe('as Budget Holder', () => {
    test.use({ user: users.budgetHolder });
    test('SGN-08 Budget Holder can open /app/pr', async ({ loggedIn, page }) => { ... });
  });
});
```

- Header comments link the spec to its case file and the seed.
- **Title = case ID + case title.** `check-cases.mjs` and the traceability reporter read the ID from the title.
- Step comments mirror the numbered steps of the plain-English case.
- Assertions are **web-first** (`await expect(locator).toHaveText(...)`), which retry until the timeout; lint
  enforces `prefer-web-first-assertions`, `no-wait-for-timeout`, `no-networkidle`, `missing-playwright-await`.
- `test.use({ user })` inside a `describe` switches the role of `loggedIn` for that block.

### D.2 A data-creating test — [tests/requisitions/raise-totals.spec.ts](../../tests/requisitions/raise-totals.spec.ts)

```ts
test(
  'RQN-13 quantity sets the line and requisition totals',
  { tag: '@creates-data' },
  async ({ loggedIn, requisitionPage }) => {
    const title = uniqueTitle('quantity');
    await loggedIn.shell.newRequisitionButton.click();
    await loggedIn.requisitionForm.fill(recipes.ukDesk, title, ddmmyyyy(45));
    await loggedIn.requisitionForm.setQty(0, 3);
    await loggedIn.requisitionForm.saveDraft();
    await expect(loggedIn.toast('Requisition saved as draft')).toContainText('The draft is saved in your tasks.');
    ...
    await expect(requisitionPage.headerTotal).toHaveText('£1,743.60');
  },
);
```

- `{ tag: '@creates-data' }` keeps it in Chromium only (see projects).
- `uniqueTitle('quantity')` → `"QA auto HH:MM quantity xxxx"`: the test finds **its own** row on shared data.
- `recipes.ukDesk` is typed test data (`RequisitionRecipe`) from [src/data/requisitions.ts](../../src/data/requisitions.ts).
- `ddmmyyyy(45)` types a date 45 days ahead in the app's format.

### D.3 Tags and other annotations

| Mechanism | Used for | Status |
|---|---|---|
| `@creates-data` (22 uses) | Chromium-only tests that change shared data | Implemented |
| `@isolated` (2 tests) | Run alone in `chromium-isolated`, `describe.configure({ mode: 'serial' })` | Implemented |
| `test.slow()` | Multi-role approval flows | Implemented |
| Priority-based selection | `scripts/run-by-priority.mjs` reads Priority from case files (no tags) | Implemented |
| `test.step` | — | Not used |
| `test.skip` / `fixme` | — | Not used in specs |

### D.4 Test data

`src/data/` holds typed constants: roles (`users`), requisition recipes and entities, suppliers, invoices, routes.
`SUPPLIER_ORG` from the environment overrides the default supplier organisation. Records are created through the UI
with unique titles; the auto `cleanup` fixture declines records left waiting. **Not implemented:** data factories via
API, database seeding, data files per environment.

### D.5 API testing

**Not implemented.** No spec uses Playwright's `request` fixture or `APIRequestContext`. All tests drive the UI.

### D.6 Reusable workflows

`P2PFlows` (fixture `flows`) covers sign-in switching, raising, approving and cleanup; page components cover repeated
widgets. Specs combine fixtures + flows + page locators.

## E. TypeScript design

| Concept | Where | Example | Status |
|---|---|---|---|
| Interfaces | Data shapes | `User`, `RequisitionRecipe`, `RequisitionLine` ([src/data](../../src/data/)), `BudgetFigures` (WorkspacePage), `RaisedRequisition`, `RaiseOptions` (flows) | Implemented |
| Type aliases / unions | Closed value sets | `type Role = 'Requester' \| 'Budget Holder' \| 'Procurement' \| 'Supplier'`; `type Classification = 'Budgeted' \| 'Not budgeted'`; fixture maps `Options`, `Pages` | Implemented |
| `as const` / `satisfies` | Literal data with checking | `routes = {...} as const`; `users = {...} satisfies Record<string, User>` | Implemented |
| Classes | Page objects, components, flows | `LoginPage`, `AppShellComponent`, `P2PFlows` | Implemented |
| Inheritance | Pages share behaviour | `abstract class BasePage` → 5 subclasses; `override async expectLoaded()` in `RequisitionPage` | Implemented |
| Composition | Shared widgets | `WorkspacePage.shell`, `.requisitionForm` | Implemented |
| Encapsulation | Hidden internals | `protected readonly page`, `protected abstract readonly path`, `private escape`, `private readonly main` | Implemented |
| `readonly` | Immutable locators | Every `Locator` property | Implemented |
| async/await, Promises | Every action | `async loginAs(user: User): Promise<void>` | Implemented; lint enforces `no-floating-promises`, `await-thenable` |
| Error handling | Explicit errors and safe teardown | `loggedIn` throws for Supplier; `recordId()` throws when no link; `requireMoney` throws; `declineLeftWaiting` and runtime-info catch and log/ignore | Implemented |
| Type predicates | Narrowing | `(p): p is string => !!p` in `env.ts` | Implemented |
| Generics | — | Only Playwright's (`base.extend<Options & Pages>`, `Record<string, number>`); no generic types of our own | Partially (library use only) |
| Enums | — | Not used; string-literal unions instead | Not implemented |

### Example: typed data with `satisfies` — [src/data/users.ts](../../src/data/users.ts)

```ts
export type Role = 'Requester' | 'Budget Holder' | 'Procurement' | 'Supplier';

export interface User {
  role: Role;
  supplierOrganisation?: string;
}

export const users = {
  requester: { role: 'Requester' },
  ...
  supplier: { role: 'Supplier', supplierOrganisation: process.env.SUPPLIER_ORG || 'AerLynx Cargo Systems' },
} satisfies Record<string, User>;
```

- `Role` is a union: a typo such as `'Budget holder'` is a compile error.
- `supplierOrganisation?` is optional; `LoginPage.loginAs` only picks the organisation when present.
- `satisfies Record<string, User>` checks every entry against `User` **without widening** the object's type, so
  `users.requester` keeps its exact keys for autocompletion.

### Example: defensive parsing — [src/utils/money.ts](../../src/utils/money.ts)

`parseMoney("€29,700.00")` → `29700` (returns `NaN` when no amount); `parseThousands("€974.3k")` → `974300` and
handles negative budgets (`-€364.6k`, `€-254.3k`); `requireMoney` throws when a label must contain an amount.

## Summary of status

| Area | Status |
|---|---|
| Config, projects, reporters, retries, traces | Implemented |
| POM with base class, components, flows | Implemented |
| Fixtures with DI, options, auto teardown, worker metadata | Implemented |
| Lint-enforced POM rules (no raw selectors / no `new Page` in specs / no CSS-XPath in pages) | Implemented |
| Assertions kept out of page objects | Implemented by convention (not lint-enforced) |
| storageState / auth setup project | Not implemented (deliberate, sessionStorage) |
| API tests | Not implemented |
| Custom generics, enums | Not implemented |
| Typed validation of required environment variables | Not implemented |
