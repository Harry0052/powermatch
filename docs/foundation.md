# Foundation decisions

- **Node.js 24**: native executable TypeScript and the Node test runner keep the
  build dependency-free. Type erasure at build time is not a type-checker.
- **SQLite** via `node:sqlite`: local storage and serializable writers without a
  daemon. [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) (MIT)
  is a mature alternative; avoided the duplicated native binding.
- **Schema checks**: this fixed two-region replay accepts a small, typed message
  contract. Checks are fail-closed. [Zod](https://github.com/colinhacks/zod) (MIT)
  remains a well-known alternative if network-facing schemas expand.
- **Node tests and coverage**: [Vitest](https://github.com/vitest-dev/vitest)
  and [fast-check](https://github.com/dubzzz/fast-check) (MIT) are suitable
  future alternatives for browser and generated cases, but not needed for the
  current built-in worker and arithmetic tests.
- **No web service**: [Fastify](https://github.com/fastify/fastify) (MIT) and
  [OpenTelemetry JS](https://github.com/open-telemetry/opentelemetry-js)
  (Apache-2.0) would add a server/telemetry surface to a deliberately local
  project. The exported JSON audit carries provenance.
- **No dispatch modeling**: [SimPy](https://gitlab.com/team-simpy/simpy)
  (MIT) and [PyPSA](https://github.com/PyPSA/PyPSA) (MIT) solve different problems.
  PowerMatch neither simulates a power system nor promises deliverability.
