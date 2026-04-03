# UML — component (bigdata-server)

```mermaid
flowchart LR
  subgraph Server["Node server"]
    HTTP[Express HTTP]
    REG[Registry]
    FS[Project FS]
    UP[Upload handler]
    ST[Static mount]
  end
  Disk[(data/projects.json + dirs)]
  HTTP --> REG
  HTTP --> FS
  HTTP --> UP
  HTTP --> ST
  REG --> Disk
  FS --> Disk
  UP --> Disk
```
