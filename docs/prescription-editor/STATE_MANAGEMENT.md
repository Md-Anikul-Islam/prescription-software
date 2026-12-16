# Prescription editor: state management

**Status:** accepted (2026-12-16)
**Decision:** use **MobX** (`mobx` + `mobx-react-lite`) with plain observable classes. Don't use mobx-state-tree. Keep the catalogue in Dexie as already planned.
**Related:** [`FEATURE_PLAN.md`](./FEATURE_PLAN.md) §3, §8, §11.2 · [`IMPLEMENTATION_PHASES.md`](./IMPLEMENTATION_PHASES.md) E-01, O-01, O-05

---

## 1. What the editor's state has to handle

| Need | Where it comes from |
|---|---|
| **One large nested document.** Nine sections; each has a list of items with their own fields. History has sub-types, and O/E has vitals plus findings. | §4, §5, `RxContentV2` (§11.2) |
| **Fast typing on a full pad.** Typing in one item must not re-render the other eight sections. The 1366 px check runs on mid-range clinic PCs. | §3.1, E-01 |
| **Derived values.** Item counts per section, BMI, H/L/N flags, allergy and same-generic alerts, "Check dose" markers, the follow-up date from day chips, `toLegacy()`. | §5.4, §5.6, §5.8, §5.9, F-02 |
| **Autosave and restore.** Debounced to 500 ms into IndexedDB, restored on reopen. | O-05, §8.2 `drafts` |
| **Editor UI state.** Open section, last tab per section, highlighted item and screen layout, saved per doctor. | §3.2, E-01, E-02 |
| **Applying groups and templates.** Many items change in one step, and the change must be easy to undo by hand ("Replace current list"). | §3.4, §3.5 |
| **Offline first.** The catalogue (about 50k medicines) lives in IndexedDB and is searched in a Web Worker, never in React state. | §8 |

The editor is a long-lived document that the doctor edits in place. It isn't mainly a cache of server data.

---

## 2. What we have today

### This repo (`apps/web-doctor`)

- No state library. Three React contexts (auth, i18n, toast), and everything else is `useState`.
- `WorkbenchPage.tsx` is 2,521 lines with 44 `useState` calls. The new editor must not add to it.
- Persistence goes straight to `localStorage` (prefs, pad layout, sync outbox).
- Redis is in `docker-compose.yml` and `.env`, but the API never connects to it. It doesn't matter for the editor: Redis is a server cache, not client state.

### Our other product: `smart_prescription/digitalrx_web`

The same domain, built by the same company, so it shows what the team already knows:

| | digitalrx_web |
|---|---|
| State | **MobX 6 + mobx-state-tree 5**: one root store and a model per section (`domain/documents/prescription/sections/*/model`) |
| Components | `observer(...)` in about 715 places |
| Server data | react-query (about 40 files) |
| Offline | Dexie, with tables per section (entries, meta, catalogue) |

The approach works in production, and the team knows MobX. These are the problems to avoid repeating:

| Seen in digitalrx_web | Cost |
|---|---|
| `prescription/model.ts` is 2,174 lines, including hand-written data migrations | Hard to review and change |
| `getSnapshot` 504×, `applySnapshot` 188×, `@ts-ignore` 60× | MST's runtime types run alongside TypeScript, and the two drift apart |
| Usage score bumped inside the document action (`addAdvice` does `score + 1`) | Usage is counted on every click instead of on save (our §7.1 says on save) |
| One global root store for everything | A prescription's state outlives the visit unless it's reset by hand |

---

## 3. Options compared

Scores: ✅ good fit · ➖ workable · ❌ poor fit.

| Criterion | **MobX (plain classes)** | MobX + MST | Zustand (+ Immer) | Redux Toolkit | Jotai | Context + useReducer |
|---|---|---|---|---|---|---|
| Editing a deep nested document | ✅ mutate in actions | ✅ | ➖ Immer for every nested update | ➖ slices + Immer, more code | ➖ an atom per item gets complicated | ❌ |
| Only the changed row re-renders | ✅ automatic, per observed field | ✅ | ➖ hand-written selectors everywhere | ➖ selectors + memo | ✅ | ❌ whole tree re-renders |
| Derived values (alerts, counts, BMI) | ✅ `computed`, cached | ✅ `views` | ➖ hand-written / memo | ➖ `createSelector` | ✅ derived atoms | ❌ |
| One set of types (`RxContentV2`) | ✅ class implements the TS type | ❌ separate runtime type model | ✅ | ✅ | ✅ | ✅ |
| Autosave snapshot | ✅ `reaction` + `toJS` | ✅ `onSnapshot` | ✅ `subscribe` | ✅ `subscribe` | ➖ | ➖ |
| Team already knows it | ✅ digitalrx_web | ✅ digitalrx_web | ➖ | ➖ | ❌ | ✅ |
| Bundle (min+gz, about) | ~17 KB + ~2 KB | ~17 + ~25 KB | ~1 KB (+ Immer ~5 KB) | ~13 KB | ~4 KB | 0 |
| Boilerplate for 9 sections | Low | High (model + snapshot types per section) | Low–medium | High | Medium | High |
| React 19 support | ✅ `mobx-react-lite` 5 (React 18/19) | ✅ | ✅ | ✅ | ✅ | ✅ |

Not listed: **Valtio** (similar to MobX, but the team doesn't know it), **XState** (good for the save-and-print flow, but too much for the whole editor) and **TanStack Query** (server cache; the editor's data is local-first through Dexie, so it isn't needed now).

### Why MobX and not Zustand

Zustand is the lighter library and would also work. MobX wins here for three reasons:

1. **Nested in-place edits.** Changing `hx[3].fields.since` is one line in a MobX action. In Zustand every nested change is a copy or an Immer draft, across nine sections.
2. **Automatic fine-grained re-renders.** An `observer` row re-renders only when the fields it reads change. With Zustand, every component needs a correct selector, or it re-renders on every keystroke.
3. **The team knows it.** We deliver Dec 31 with no buffer, and digitalrx_web shows the team can ship with MobX.

### Why not mobx-state-tree

MST's main extras are runtime types, snapshots and patches. Here they would cost more than they give:
- `RxContentV2` is already the shared type with the API (F-02), so MST would add a second schema to keep in step.
- `toJS()` with a `reaction` covers autosave.
- The worst parts of digitalrx_web (snapshot churn, `@ts-ignore`, a 2k-line model) come from MST.

---

## 4. How we'll use it

### Stores

One store tree is created **per open prescription** and dropped when the visit closes. It isn't a global singleton.

```
apps/web-doctor/src/editor/
  sections.ts            registry (F-01)
  store/
    RxDocument.ts        the prescription: section lists, item actions, computed counts/alerts, toContent(): RxContentV2
    sections/*.ts        one small class per section with special behaviour (oe vitals, inv modes, rx lines, fu dates)
    EditorUi.ts          open section, tab per section, highlighted item, layout (ScreenLayout from sections.ts)
    EditorRoot.ts        creates RxDocument + EditorUi; wires autosave; dispose()
    context.tsx          <EditorProvider>, useEditor()
```

- `RxDocument` **holds data in the `RxContentV2` shape**, so `toContent()` is `toJS(...)` and there's nothing to map. `toLegacy()` (F-02) runs on that output.
- **Catalogue and search stay out of MobX.** They live in Dexie and the search worker (O-02, O-03). MobX holds only small status values (pack ready, sync progress).
- **Usage is not part of the document.** Usage bumps are worked out from the saved document at save time (§7.1) and go to the outbox. That fixes the digitalrx_web on-click scoring.

### Rules

| Rule | Why |
|---|---|
| `configure({ enforceActions: "observed" })`; all changes go through actions | Changes stay traceable, and batching keeps re-renders down |
| `observer` on each section and each **item row**, not only the page | Typing re-renders one row |
| No business rules in components: alerts, defaults and validation are `computed` values or actions in the store | Unit-testable without React (H-01) |
| Autosave: `reaction(() => toJS(doc.content), save, { delay: 500 })`, disposed in `EditorRoot.dispose()` | O-05, no leaks between visits |
| Snapshots for persistence: call `toJS` **inside** the computed (`get prefs() { return { layout: toJS(this.layout) } }`), never `toJS(plainWrapper)` in the reaction. `toJS` doesn't look inside a plain object, so a reaction on one never fires (found in E-01) | Persistence keeps working |
| New nested objects: assign, then read back through `this` before mutating (`if (!c.custom) c.custom = {}; c.custom[id].push(x)`). MobX stores an observable copy of what you assign, so `(c.custom ??= {}).push(…)` changes the discarded original (found in E-02) | Edits to new keys aren't lost |
| Stores take plain data in and give plain data out; no Dexie or `fetch` calls inside `RxDocument` | Keeps the document pure; the sync and outbox layers do I/O |
| Leave the existing `WorkbenchPage` state as it is. The new editor reads patient, visit and chamber from it as props | No risky refactor before Dec 31 |

### Packages

```
npm i mobx mobx-react-lite      # in apps/web-doctor
```

Current versions are `mobx` 7 and `mobx-react-lite` 5 (React 18/19). digitalrx_web uses MobX 6, so check the MobX changelog for v6 → v7 differences before copying any of its code.

---

## 5. Risks

| Risk | Mitigation |
|---|---|
| A missing `observer` on a component means stale UI | Lint rule / PR checklist; wrap every component under `editor/` |
| Keeping both MobX and plain `useState` in one app | MobX only under `src/editor/`; the rest of the app is unchanged |
| Bundle +19 KB gz | Acceptable for a desktop/clinic app; the editor route can be lazy-loaded |
| MobX 7 vs the team's MobX 6 habits | Small API surface used (`makeAutoObservable`, `reaction`, `toJS`, `observer`) |

---

## 6. Decision

**MobX (plain classes, no MST)** for `apps/web-doctor/src/editor/`, accepted on 2026-12-16. E-01 adds the packages and the `store/` skeleton above.
