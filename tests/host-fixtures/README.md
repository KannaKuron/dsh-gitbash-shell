# Pinned DSH host preview fixtures

These isolated npm trees supply the real DSH runtime modules used by
`npm run test:preview`. They are headless host dependency fixtures. They do not
install, patch, or start the DSH Desktop application, and the preview tests use
temporary directories with no production profile or model requests.

| Fixture | Host generation | Purpose |
| --- | --- | --- |
| `rc1` | DSH 0.2.2-rc.1 | Exact minimum declared by `engines.dsh` |
| `rc5` | DSH 0.2.2-rc.5 | Later 0.2 host generation |
| `rc2` | DSH 0.3.0-rc.2 | Current locally verified host generation |

Direct host packages are pinned to the exact versions in each lockfile. CI runs
`npm ci --ignore-scripts` in the fixture so optional Windows process bindings
remain installed. CI verifies that the native Koffi binding loads before it
points `DSH_PREVIEW_HOST_DIR` at the fixture. Update the fixtures deliberately
when the supported host floor or current host generation changes, and retain a
preview job for both generations.
