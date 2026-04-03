# Third-party licenses (runtime)

This file tracks **production** (`dependencies`) npm packages used by the **Node server** (`server/package.json`). Update when adding or replacing runtime dependencies.

| Package   | License | Usage                          |
| --------- | ------- | ------------------------------ |
| **pngjs** | MIT     | Encode GIS TMS composite tiles |

Other server runtime packages (e.g. express, geotiff, multer) retain their respective licenses as shipped in `node_modules`; run `npm ls --prod` in `server/` for the current tree.
