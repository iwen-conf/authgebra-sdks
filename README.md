# Authgebra SDKs

Official Go, TypeScript, Python, Java, Rust and Zig clients for the Authgebra `/api/v1` API.
The SDKs call the server; they do not implement authorization evaluation.

Version **0.2.0**. [Downloads](https://github.com/iwen-conf/authgebra-sdks/releases/tag/v0.2.0)
include wheel/sdist, JAR/POM/sources/Javadoc, `.crate`, Go and Zig source archives,
and SHA-256 checksums. [Installation and distribution status](sdks/DISTRIBUTION.md).

The SDKs are **proprietary commercial software**, publicly downloadable, not open source.
No license to use or redistribute is implied by public access; see [LICENSE](LICENSE).
The Authgebra server and internal Git history are not included in this repository.

| Language | Source and examples | Minimum |
|---|---|---|
| Go | [sdks/go](sdks/go) | Go 1.22 |
| TypeScript | [sdks/typescript](sdks/typescript) | Node.js 20+ |
| Python | [sdks/python](sdks/python) | Python 3.10 |
| Java | [sdks/java](sdks/java) | Java 17 |
| Rust | [sdks/rust](sdks/rust) | Rust 1.85 |
| Zig | [sdks/zig](sdks/zig) | Zig 0.17.0 |

[Shared protocol](sdks/README.md), [reviewed OpenAPI](sdks/contracts/openapi.json),
[field provenance](sdks/contracts/type-coverage.json), and [fixtures](sdks/fixtures).
PyPI, crates.io and Maven Central publication is separate from GitHub distribution;
see the release notes for the actual registry status.

Release checksums are signed by GPG fingerprint `8AD333B2299768BD48C59B3826FB55A540AA6F51`.
The [public key](SDK-SIGNING-KEY.asc) is also a release asset.

> Note: GitHub Release `v0.2.0` (and Go module tag `sdks/go/v0.2.0`) covers all 102 OpenAPI operations and C2 commitment validation. Historical `v0.1.0` tags and PyPI/crates.io `0.1.0` packages remain untouched.
