# UML — component (admin-web-spa)

```mermaid
flowchart TB
  subgraph SPA["Vue SPA"]
    R[Vue Router]
    D[DashboardView]
    A[AdminView]
  end
  API["/api on server"]
  R --> D
  R --> A
  D --> API
  A --> API
```
