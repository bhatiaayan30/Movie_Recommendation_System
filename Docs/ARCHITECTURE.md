# System architecture

[Source map](../Movzen_structure.md) · [API](API.md) · [Model](ML_MODEL.md) · [Release guide](RELEASE.md)

## Request boundaries

```mermaid
flowchart TD
  Browser["React SPA"] -->|Guest data, preferences and photos| Local["Browser storage"]
  Browser -->|Google popup| Google["Google Identity Services"]
  Browser -->|JSON, cookies and CSRF header| API["Django"]
  API -->|Verify identity| Google
  API -->|Sessions, permissions and library| Mongo[("MongoDB")]
  API -->|Read and write cache| Cache["Redis or local memory"]
  API -->|Catalog and artwork metadata| TMDB["TMDB API"]
  Browser -->|Poster and backdrop images| Images["TMDB image CDN"]
  API -->|Mapped movie history| Scorer["Python scorer"]
  Data["MovieLens CSV files"] --> Fit["Offline training"]
  Fit --> Artifact["Trusted v3 model"]
  Artifact --> Scorer
```

The browser calls the Django API for catalog JSON. It downloads images from the CDN using paths in those responses. Django keeps the provider token and database connection private. Only public build settings belong in Vite.

## A save from two tabs

Suppose two tabs open the same movie. Tab A rates it 8.5. Tab B marks it watched using the earlier snapshot. A full snapshot from B would erase the rating. The current client sends only the watched fields and their previous values. Django reads the relevant documents and uses conditional writes. A concurrent change to another field is retained when possible. An incompatible change returns HTTP 409.

```mermaid
sequenceDiagram
    participant A as Tab A
    participant B as Tab B
    participant D as Django
    participant M as MongoDB
    A->>D: Change rating from null to 8.5
    D->>M: Insert or match original activity
    D-->>A: Changed IDs
    B->>D: Set watched and watchedAt only
    D->>M: Preserve rating and update watched fields
    D-->>B: Changed IDs
    B->>D: Change rating from null to 6
    D-->>B: 409, read current state
```

- **Activity** uses per-document checks. A large batch can partially apply if another writer wins a race. Reconcile with a fresh read before retrying.
- **Watchlists** use one revisioned document per account. On conflict the client reloads, reapplies local membership edits and retries. One shared catalog avoids repeated movie metadata.
- **Recovery** keeps activity and list save status separate. Sign-out waits for writes or offers explicit discard. The in-memory queue cannot recover from a browser crash.
- **Guest import** preserves oversized lists locally so the account stays usable. The user can combine films into the default list. Photos and appearance remain device-specific.

## Stored data

| Collection | Purpose and invariant |
|---|---|
| `auth_user` | Django identity and password hash. Username is unique. |
| `django_session` | Server-side session state with unique session key. |
| `movies_accountprofile` | One profile per user with phone, tier and identity verification fields. |
| `admins` | Active scoped grants. Email and linked user have unique indexes. Pre-authorizations may await a verified identity. |
| `movies_movieactivity` | One document per user and TMDB movie ID. Stores decimal rating, watch state and time, and display fields. Legacy membership flags apply only without a collection. |
| `movies_watchlistcollection` | One document per user. Lists hold TMDB IDs. The catalog maps IDs to cards. The revision guards writes and the default list is retained. |
| `django_migrations` | Applied schema history. The [MongoDB migrations](../Backend/mongo_migrations/) are selected by Django settings. |

Profile updates span identity, profile and possibly admin documents. A replica set enables transactions. On a standalone development instance the application attempts compensating writes after an error. Process failure during compensation can leave inconsistent state.

## Access controls

The browser requests a session before mutation. Django checks the session, CSRF token, account scope and permission for each protected operation. Google sign-in uses a web OAuth client. The API supports access-token verification and an ID-token path. An email change clears its verification and Google association. Email signup cannot claim an admin grant.

The [permission resolver](../Backend/movies/authorization.py) allows only `admin.users.read` and `admin.users.manage_tier` from an active admin record. Roles and tiers are separate. The plan preview collects no payment. Admin provisioning uses the [management command](../Backend/movies/management/commands/create_owner.py), including `--preauthorize`, `--promote` and `--demote`. Public requests cannot promote their sender.

## Availability and limits

- Composite catalog pages use cursor state, consumed IDs and spillover. A direct jump without a cursor uses bounded lookback. Provider catalog changes can affect continuity. Use shared Redis across workers.
- The browser offers a labeled sample catalog when the service is unreachable or TMDB is unconfigured. Other provider failures remain visible. Sample data cannot establish current streaming availability.
- Recommendations use mapped MovieLens titles. Optional metadata lookups have a 350 ms wait budget and may leave poster placeholders. Ranking does not require artwork.
- `GET /` reports liveness. `GET /ready/` checks enabled dependencies with a one-second response budget and cached probes. A cold model can initially time out. See [testing](TESTING.md) for observed behavior.
