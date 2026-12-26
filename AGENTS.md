# Handeck — Agent Guidelines

## What is this project?

**Handeck** is a Chinese language learning app built as a Bun monorepo (Turborepo). It helps users look up words in a CC-CEDICT dictionary, build study templates, and generate flashcard decks from vocabulary and example sentences.

| Area            | Location                   | Stack                                                |
| --------------- | -------------------------- | ---------------------------------------------------- |
| Web app         | `apps/web`                 | React, TanStack Start, TanStack Router, Tailwind CSS |
| Shared UI       | `packages/ui`              | shadcn/ui components and design tokens               |
| API             | `packages/api`             | oRPC procedures for app and external integrations    |
| Database        | `packages/db`              | Drizzle ORM + PostgreSQL schema/client               |
| Data backoffice | `apps/data-backoffice-cli` | CC-CEDICT seeding and parsing                        |
| Auth            | `packages/auth`            | Better Auth with Drizzle adapter                     |

## Package manager: Bun, not npm

This repo uses **Bun**. Always prefer Bun commands:

- Install dependencies: `bun install`
- Run scripts: `bun run <script>` (e.g. `bun run dev`, `bun run check`)
- Run a package binary: `bunx <command>` instead of `npx`

The deployed server also runs on Bun. Vercel supports up to Bun 1.4, so do not use APIs that are new in 1.5 in server code. `bunVersion` in `apps/web/vercel.json` and `runtime` in `apps/web/vite.config.ts` must name the same version. Bun 1.3 cannot build decks, because it has no `node:sqlite`.

Do **not** use `npm install`, `npm run`, or `npx` unless a third-party tool explicitly requires it and there is no Bun equivalent.

## TypeScript: avoid explicit return types

Prefer **type inference**. Do not add explicit function return types unless they are truly needed, for example:

- A public API boundary where the exported signature must stay stable
- Inference is wrong or too wide and cannot be fixed another way
- A recursive or otherwise complex type that inference cannot resolve

Let TypeScript infer return types for components, helpers, oRPC handlers, and internal functions.

## React: Actions, Suspense and React Compiler

The web app uses React 19.2.

- Read data with `useSuspenseQuery`. Load what the page needs in the route `loader`. Wrap anything that loads later, such as a dialog's list, in `QueryBoundary`.
- Change data in an Action: `useTransition`, or `<form action>` with `useFormStatus`. Call `client.*` inside it and catch the error to show a toast. Do not keep your own `pending` state.
- Use `useOptimistic` when the result is predictable. Await `invalidateQueries` before the Action ends, or the old value flashes. The update must carry the new value, never "flip the current one", because React applies it again to the refetched data.
- React Compiler memoizes components, so do not add `useMemo`, `useCallback` or `memo`. It skips a component that has a conditional or a `throw` inside `try`. Move that code to a function outside the component.
- Use `useEffect` only to synchronize with something outside React. Reset dialog state in `onOpenChangeComplete`, and read browser-only values with `useHydrated`.
- Pass `ref` as a prop. Do not use `forwardRef`.

## Server code: Effect

Domain logic in `packages/api` uses [Effect](https://effect.website) 4.

```
packages/api/src/
  modules/{module}/{module}-router.ts      oRPC procedures: Zod input, then runApi(useCase)
  modules/{module}/{module}-use-cases.ts   domain logic, one Effect.fn per use case
  modules/{module}/{module}-repo.ts        Drizzle queries
  services/                                database, providers, errors and the runtime
```

- Fail with the tagged errors in `services/errors.ts`. `services/runtime.ts` maps them to `ORPCError`s. Use `Effect.die(new InvariantViolation(...))` for states the code should never produce.
- Query through the `Database` service, never through `db`. Name each query `Repo.method`. Group writes with `withTransaction`: every query inside it joins the transaction.
- Wrap each external SDK in a service that fails with `ProviderError`, and add its layer to `services/runtime.ts`.
- Run use cases with `runApi` in oRPC handlers and `runStep` inside Inngest's `step.run`. Do not rename existing step ids without a reason, because a run in progress loses the results saved under the old id.

Better Auth keeps the Promise `db`, because its Drizzle adapter needs it.

## Format code after every change

After editing files, **always format and lint** before finishing. `lint` also fixes what it can:

```bash
bun run fmt && bun run lint
```

To verify formatting, lint, types, and tests together:

```bash
bun run check
```

`bun fmt` formats and `bun lint` lints, both built into Bun. They read `.oxfmtrc.json` and `.oxlintrc.json`. `effect-tsgo tsrs` checks types and reports Effect mistakes, such as an Effect that nothing runs. Run format on every change set you touch, not only at the end of a large task.
