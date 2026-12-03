# SDK distribution

**0.2.0 (GitHub PUBLISHED — 2026-12-03):** Six official SDKs (**Go, TypeScript, Rust, Python, Java, Zig**) aligned to the C2 checksum contract (`c2:` + 64 lowercase hex) and ADR-30 trusted federated login (`POST /api/v1/auth/federated/login`, 102 operations / 207 schemas / 1066 fields; OpenAPI SHA256 `069a98555159235009c2c99b864ad265522599df82296d7b07c656ca439a5b28`).

| Language | 0.2.0 package / directory | Runtime minimum | Status |
|---|---|---|---|
| Go | `github.com/iwen-conf/authgebra-sdks/sdks/go@v0.2.0` (`sdks/go/`) | Go 1.22+ | GitHub PUBLISHED (`sdks/go/v0.2.0`) |
| TypeScript | `@authgebra/sdk` `0.2.0` (`sdks/typescript/`, zero runtime deps, ESM + `.d.ts`) | Node.js 20+ | `CONTRACT_TESTED` (source in repo; npm not uploaded yet) |
| Rust | `authgebra-client` `0.2.0` (`sdks/rust/`) | Rust 1.85+ | GitHub tag `v0.2.0` (crates.io remains on `0.1.0`) |
| Python | `authgebra` `0.2.0` (`sdks/python/`) | Python 3.10+ | GitHub tag `v0.2.0` (PyPI remains on `0.1.0`) |
| Java | `authgebra-java` `0.2.0` (`sdks/java/`) | Java 17+ | GitHub tag `v0.2.0` (Maven Central CANCELLED) |
| Zig | `authgebra_zig` `0.2.0` (`sdks/zig/`) | Zig 0.17.0 | GitHub tag `v0.2.0` |

| Channel | 0.2.0 status |
|---|---|
| Private server repo `iwen-conf/authgebra` | source present; OpenAPI `info.version` 0.2.0 (6 languages: Go, TypeScript, Rust, Python, Java, Zig) |
| Public mirror `iwen-conf/authgebra-sdks` | **PUBLISHED** — tags `v0.2.0` & `sdks/go/v0.2.0` (`go get github.com/iwen-conf/authgebra-sdks/sdks/go@v0.2.0`); sync `sdks/typescript/` on next mirror push |
| GitHub Release | **PUBLISHED** — https://github.com/iwen-conf/authgebra-sdks/releases/tag/v0.2.0 |
| npm `@authgebra/sdk` | not uploaded yet (per owner decision); consume from `sdks/typescript/` source or GitHub archive |
| PyPI `authgebra` | not uploaded yet (per owner decision); keep installing `authgebra==0.1.0` or GitHub source archive |
| crates.io `authgebra-client` | not uploaded yet (per owner decision); keep `authgebra-client@=0.1.0` or git tag `v0.2.0` |
| Maven Central | still CANCELLED |

Published 0.1.0 artifacts and tags remain untouched. Server evaluation binaries & Lazycat LPK are distributed separately at https://releases.iluwen.cn/.

# SDK 0.1.0 distribution

The public SDK repository is https://github.com/iwen-conf/authgebra-sdks.
The Authgebra server repository remains private. The SDK remains proprietary commercial
software: public download does not grant an open-source license. See each package's LICENSE.

The five SDKs use version **0.1.0** and the same reviewed OpenAPI contract
`907bd9616dba9993c479cf551bc1e69ac046776b72dd58f5af1138be10c34c25`.
Native and real-service tests cover request/response models, PATCH, tracing, retries,
idempotency and TLS. Supported versions: Go 1.22+, Python 3.10+, Java 17+, Rust 1.85+,
and Zig 0.17.0.

C# support and its GitHub binary distribution were withdrawn at the maintainer’s request on 2026-11-06.

## GitHub distribution

Download packages and `SHA256SUMS` from
https://github.com/iwen-conf/authgebra-sdks/releases/tag/v0.1.0.

| Language | Package / installation |
|---|---|
| Go | `go get github.com/iwen-conf/authgebra-sdks/sdks/go@v0.1.0` |
| Python | `authgebra-0.1.0-py3-none-any.whl` and `authgebra-0.1.0.tar.gz` |
| Java | `authgebra-java-0.1.0.jar`, POM, sources and Javadoc |
| Rust | `authgebra-client-0.1.0.crate`, or git dependency on tag `v0.1.0` |
| Zig | `authgebra-zig-0.1.0.tar.gz` (`zig fetch --save=authgebra_zig <URL>`) |

## Registry status

- PyPI: **PUBLISHED** — https://pypi.org/project/authgebra/0.1.0/; `python -m pip install authgebra==0.1.0`. Official downloads match the signed packages; fresh installation passed.
- crates.io: **PUBLISHED** — https://crates.io/crates/authgebra-client/0.1.0; `cargo add authgebra-client@=0.1.0`. Official metadata and anonymous package download match the signed crate.
- Maven Central: **CANCELLED** at the maintainer’s request on 2026-11-06. Java source and GitHub packages remain available; no Central package was uploaded.
- NuGet: **CANCELLED**; C# source and the GitHub package were withdrawn. Historical Git tags remain unchanged.

Registry publication is separate from GitHub distribution. Independent registry consumer
checks are recorded separately from package download verification.

No server deployment or server production-readiness claim is part of this SDK release.
