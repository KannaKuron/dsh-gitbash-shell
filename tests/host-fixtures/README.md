# Pinned DSH host preview fixtures

Isolated npm trees supplying the real DSH runtime modules for `npm run test:preview`.
They are headless host dependency fixtures and never touch a production profile
or start Desktop.

| Fixture | Host generation | Purpose |
| --- | --- | --- |
| `040rc2` | DSH 0.4.0-rc.2 | Exact declared minimum (`engines.dsh >=0.4.0-rc.2`); 0.4.0 preset layout |
| `041a2` | DSH 0.4.1-alpha.2 | 0.4.1 layout (`tool-cua` package probe) and thenable `Fiber` contracts |

CI runs `npm ci --ignore-scripts` in each fixture and executes `npm run test:preview`
on `windows-latest` with `DSH_PREVIEW_HOST_DIR` pointing at the fixture root.
Both supported generations run the full preview suite (including the PTC pinned-
definition regression) without host-generation skips.
