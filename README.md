# @jararaca/core

React hooks and utilities for consuming typed HTTP services and WebSocket events, built on top of [TanStack Query](https://tanstack.com/query) and [Axios](https://axios-http.com/).

You describe your backend as plain TypeScript classes; Jararaca turns their methods into fully typed `useQuery`, `useMutation` and `useInfiniteQuery` hooks, with automatic query keys, snake_case ⇄ camelCase conversion, token refresh and a reconnecting WebSocket provider.

## Features

- **Class-to-hooks generation** — `createClassQueryHooks`, `createClassMutationHooks` and `createClassInfiniteQueryHooks` derive typed hooks from service class methods.
- **Deterministic query keys** — helpers to build the same keys the hooks use, for invalidation and prefetching.
- **Axios integration** — an `HttpBackend` adapter with path params, multipart uploads and case-conversion interceptors.
- **Authentication** — a context provider that injects the bearer token and transparently refreshes it on expired-token responses.
- **WebSocket** — a typed, auto-reconnecting provider with per-event handlers and connect/disconnect lifecycle hooks.
- **Utilities** — `useLocalStorage`, `useOptimistic`, `useTabFocus` and small helpers.

## Installation

```bash
npm install @jararaca/core
```

Peer dependencies (install the ones your app does not already have):

```bash
npm install react react-dom @tanstack/react-query axios immutable notistack usehooks-ts
```

| Peer                    | Version     |
| ----------------------- | ----------- |
| `react` / `react-dom`   | `>=18.3.1`  |
| `@tanstack/react-query` | `>=5.0.0`   |
| `axios`                 | `>=1.7.7`   |
| `immutable`             | `>=5.0.0`   |
| `notistack`             | `>=3.0.0`   |
| `usehooks-ts`           | `>=3.0.0`   |

## Quick start

### 1. Describe a service

A service is a class extending `HttpService`. Each method calls `this.httpBackend.request` and returns a promise.

```ts
import { HttpService, type Paginated } from "@jararaca/core";

export interface User {
  id: string;
  name: string;
}

export interface UserFilter {
  page?: number;
  pageSize?: number;
  search?: string;
}

export class UsersService extends HttpService {
  getUser(id: string) {
    return this.httpBackend.request<User>({
      method: "GET",
      path: "/users/:id",
      pathParams: { id },
      headers: {},
      query: {},
      body: undefined,
    });
  }

  listUsers(filter: UserFilter) {
    return this.httpBackend.request<Paginated<User>>({
      method: "GET",
      path: "/users",
      pathParams: {},
      headers: {},
      query: filter,
      body: undefined,
    });
  }

  createUser(data: Omit<User, "id">) {
    return this.httpBackend.request<User>({
      method: "POST",
      path: "/users",
      pathParams: {},
      headers: {},
      query: {},
      body: data,
    });
  }
}
```

`:name` segments in `path` are replaced with the URL-encoded values from `pathParams`. Passing a `File` or `FormData` as `body` sends the request as `multipart/form-data`.

### 2. Provide Axios and TanStack Query

```tsx
import axios from "axios";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  AxiosProvider,
  setupAxiosCasesTransformerInterceptors,
} from "@jararaca/core";

const api = axios.create({ baseURL: "https://api.example.com" });

// Optional: send snake_case to the server and receive camelCase in the app.
setupAxiosCasesTransformerInterceptors(api);

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AxiosProvider value={api}>
        <Users />
      </AxiosProvider>
    </QueryClientProvider>
  );
}
```

Use `AxiosConfigProvider` to apply default `AxiosRequestConfig` options to every request made through the generated hooks.

### 3. Generate and use hooks

```tsx
import {
  createClassQueryHooks,
  createClassMutationHooks,
} from "@jararaca/core";

const { useGetUser, useListUsers } = createClassQueryHooks(
  UsersService,
  "getUser",
  "listUsers",
);
const { useCreateUser } = createClassMutationHooks(UsersService, "createUser");

function Users() {
  const { data: user } = useGetUser("42", { staleTime: 60_000 });
  const { data: users } = useListUsers({ page: 0, pageSize: 20 });
  const createUser = useCreateUser({ onSuccess: () => console.log("created") });

  return (
    <button onClick={() => createUser.mutate({ name: "Ada" })}>
      Add user
    </button>
  );
}
```

Hook names are the method names prefixed with `use` and capitalized. Arguments follow the method's arity:

| Method parameters | Query hook call                | Mutation `mutate` call |
| ----------------- | ------------------------------ | ---------------------- |
| none              | `useX(options?)`               | `mutate()`             |
| one               | `useX(arg, options?)`          | `mutate(arg)`          |
| two or more       | `useX([arg1, arg2], options?)` | `mutate([arg1, arg2])` |

`options` accepts every TanStack Query option except the ones Jararaca manages (`queryKey`, `queryFn`, `mutationFn`).

## Infinite queries

`createClassInfiniteQueryHooks` takes a map of method names to a `Manipulator`, which tells it how to inject the page parameter into the arguments and how to compute the next page.

```tsx
import {
  createClassInfiniteQueryHooks,
  paginationModelByFirstArgPaginationFilter,
} from "@jararaca/core";

const { useListUsersInfinite } = createClassInfiniteQueryHooks(UsersService, {
  listUsers: paginationModelByFirstArgPaginationFilter(),
});

function UserList() {
  const { data, fetchNextPage, hasNextPage } = useListUsersInfinite({
    pageSize: 20,
  });
  // data.pages: Paginated<User>[]
}
```

Built-in manipulators:

- `paginationModelByFirstArgPaginationFilter()` — the first argument is a `PaginatedFilter` (`{ page, pageSize }`) and the result is a `Paginated<T>`.
- `paginationModelManipulator(getFilter, manipulateArgs)` — same, for filters located elsewhere in the arguments.
- `pageNumberManipulator(getPageSize, getTotal, manipulateArgs)` — generic page-number pagination.

## Query keys and invalidation

Keys have the shape `[ClassName, methodName, ...scopeKeys, ...args]` (infinite queries add `"infinite"` after the method name). Use the helpers to target them:

```tsx
import { useQueryClient } from "@tanstack/react-query";
import { useClassBaseQueryKey, useClassQueryKey } from "@jararaca/core";

function useRefreshUsers() {
  const queryClient = useQueryClient();
  const allUsersKey = useClassBaseQueryKey(UsersService, "listUsers");
  const userKey = useClassQueryKey(UsersService, "getUser", "42");

  return () => {
    queryClient.invalidateQueries({ queryKey: allUsersKey });
    queryClient.invalidateQueries({ queryKey: userKey });
  };
}
```

Non-hook versions (`getClassQueryKey`, `getClassBaseQueryKey`, `getClassInfiniteQueryKey`, `getClassBaseInfiniteQueryKey`) are available for use outside components.

The first segment of every key is the class's own static `queryKeyName` (a field or a getter), falling back to `Class.name`. Minifiers rename classes or inline them as anonymous ones, so declare `queryKeyName` on every service used in production builds. A `queryKeyName` inherited from a parent class is ignored. An empty name throws when the hooks are created, and two different classes that resolve to the same name are reported with `console.error`.

```ts
class UsersService extends HttpService {
  static get queryKeyName() {
    return "UsersService";
  }
  // ...
}
```

`QueryKeysProvider` adds scope keys to every query below it — useful to isolate caches per tenant or workspace:

```tsx
<QueryKeysProvider value={[tenantId]}>
  <TenantArea />
</QueryKeysProvider>
```

## Authentication

```tsx
import {
  AuthContextProvider,
  authContextFactory,
  useLocalStorage,
  type Credentials,
} from "@jararaca/core";
import { SnackbarProvider } from "notistack";

export const auth = authContextFactory();

const authBackend = {
  refreshCredentials: async (refreshToken: string): Promise<Credentials> => {
    const { data } = await api.post("/auth/refresh", { refreshToken });
    return data;
  },
};

function AuthRoot({ children }: { children: React.ReactNode }) {
  const credentialsState = useLocalStorage<Credentials | null>(
    "credentials",
    null,
  );

  return (
    <SnackbarProvider>
      <AuthContextProvider
        Provider={auth.Provider}
        backend={authBackend}
        credentialsState={credentialsState}
        LoadingComponent={<p>Loading…</p>}
      >
        {children}
      </AuthContextProvider>
    </SnackbarProvider>
  );
}

function Profile() {
  const { loginState, setCredentials } = auth.useAuthContext();
  if (loginState.type !== "logged") return <Login onLogin={setCredentials} />;
  // ...
}
```

`AuthContextProvider` must be rendered inside `AxiosProvider`. While credentials are present it:

- sets `Authorization: Bearer <accessToken>` on the Axios instance;
- on a `401` response carrying the headers `scope: auth` and `error: invalid_token`, calls `backend.refreshCredentials`, stores the new credentials and retries the original request;
- clears the credentials when the refresh itself is rejected with `401`.

Status messages are shown with `notistack`, so a `SnackbarProvider` is required.

## WebSocket

```tsx
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createWebSocketContext, WebSocketProvider } from "@jararaca/core";

type Events = {
  USER_CREATED: { userId: string };
  NOTIFICATION: { title: string; body: string };
};

export const ws = createWebSocketContext<Events>();

function RealtimeRoot({ token, children }: { token: string; children: React.ReactNode }) {
  // Memoize: a new URLSearchParams instance reopens the connection.
  const params = useMemo(() => new URLSearchParams({ token }), [token]);

  return (
    <WebSocketProvider
      Provider={ws.WebSocketProvider}
      url="wss://api.example.com/ws"
      connectionQueryParams={params}
    >
      {children}
    </WebSocketProvider>
  );
}

function Notifications() {
  const queryClient = useQueryClient();
  const { connectionStatus } = ws.useWebSocket();

  ws.useWebSocketEvent(
    "NOTIFICATION",
    useCallback((data) => console.log(data.title), []),
  );

  ws.useOnWebSocketConnect(({ isReconnect }) => {
    if (isReconnect) queryClient.invalidateQueries();
  });

  ws.useOnWebSocketDisconnect(({ code, reason }) => {
    console.warn("socket closed", code, reason);
  });

  return <span>{connectionStatus}</span>;
}
```

Protocol and behavior:

- Messages are UTF-8 JSON frames shaped as `{ "MESSAGE_ID": "<event name>", "message": { ... } }`; keys of `message` are converted to camelCase.
- The connection is retried every 2 seconds after it closes.
- `connectionStatus` is one of `"idle" | "connecting" | "connected" | "closed" | "closed_error"`.
- `useOnWebSocketConnect` receives `{ isReconnect, attempt }`; `useOnWebSocketDisconnect` fires only when an open connection drops.
- Pass stable handlers (e.g. `useCallback`) to `useWebSocketEvent` to avoid re-registering on every render.

## Utilities

| Export | Description |
| ------ | ----------- |
| `useLocalStorage(key, initialValue, options?)` | `useState`-like hook persisted in `localStorage`, synced across hooks and tabs. Returns `[value, setValue, removeValue]`. |
| `useOptimistic(state)` | Local copy of `state` that can be updated optimistically and resyncs when `state` changes. |
| `useTabFocus()` | `true` while the page is visible and focused. |
| `recursiveCamelToSnakeCase(obj)` / `recursiveSnakeToCamelCase(obj)` | Deep key case conversion for plain objects and arrays. |
| `createAxiosHttpBackend(axios, config?)` | Builds an `HttpBackend` from an Axios instance, for using services outside React. |
| `useControllerFactory(ServiceClass)` | Returns `{ create(config?) }` to instantiate a service with the context's Axios instance. |
| `unifyIdentifiable({ id, data })` | Flattens `{ id, data }` into `{ id, ...data }`. |
| `deepFreeze(value)` | Recursively `Object.freeze`s a value. |

## Development

```bash
pnpm install
pnpm test     # Vitest
pnpm lint     # ESLint
pnpm build    # type declarations + library bundle in dist/
```

## License

[MIT](./LICENSE) © 2025-2026 Lucas Silva

`useLocalStorage` is adapted from [usehooks-ts](https://github.com/juliencrn/usehooks-ts) (MIT © 2020 Julien CARON); see [LICENSE](./LICENSE) for the full notice.
