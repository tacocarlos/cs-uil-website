# LSP gateway with its language servers: jdtls (Java), pyright (Python),
# clangd (C/C++), typescript-language-server (JavaScript/TypeScript),
# rust-analyzer (Rust) and csharp-ls (C#). Build from this directory:
#   docker build -t lsp-gateway .
#
# Each tool is fetched in its own stage or layer, so bumping one version only
# redoes that piece (and the stages build in parallel). Keep each ARG next to
# the step that uses it: changing an ARG invalidates every later RUN.

# jdtls 1.64+ needs Java 25 to run (it can still target older Java).
FROM eclipse-temurin:25-jre AS jre

# The .NET SDK, for csharp-ls (a .NET tool, installed here). csharp-ls
# 0.30 targets .NET 11. Its tool is framework-dependent, so it runs on
# either architecture.
FROM mcr.microsoft.com/dotnet/sdk:11.0.101 AS dotnet
ARG CSHARP_LS_VERSION=0.30.0
RUN dotnet tool install --tool-path /opt/csharp-ls csharp-ls \
        --version "${CSHARP_LS_VERSION}"

# A Rust toolchain for rust-analyzer: rust-src lets it complete the
# standard library, rustfmt formats. Any recent toolchain works; the
# project pins the 2018 edition to match Judge0's Rust 1.40. Nothing is
# compiled (check-on-save is off), so drop the prebuilt standard library
# and rustdoc: rust-analyzer reads rust-src instead.
FROM rust:1.100.1-slim-trixie AS rust
# (Deleted directly: `rustup component remove` fails on overlayfs.)
RUN rustup component add rust-src rust-analyzer rustfmt \
    && SYSROOT="$(rustc --print sysroot)" \
    && rm -r "${SYSROOT}/lib/rustlib/$(rustc --print host-tuple)/lib" \
        "${SYSROOT}/bin/rustdoc" \
    # The base image leaves these writable by everyone.
    && chmod -R go-w /usr/local/rustup /usr/local/cargo

# Downloads, kept out of the final image's layers.
FROM debian:trixie-slim AS fetch
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl unzip \
    && rm -rf /var/lib/apt/lists/*

# jdtls milestone, pinned and checksum-verified. To upgrade, pick a version
# from https://download.eclipse.org/jdtls/milestones/, then take the tarball
# name from <version>/latest.txt and the hash from its .sha256 file.
FROM fetch AS jdtls
ARG JDTLS_VERSION=1.64.0
ARG JDTLS_BUILD=202612071418
ARG JDTLS_SHA256=3621cbc4649c676873676bfde8bcf07bf3ed08da19e04bd98ab8aff5debdf6fd
RUN JDTLS_TAR="jdt-language-server-${JDTLS_VERSION}-${JDTLS_BUILD}.tar.gz" \
    && curl -fsSL -o "/tmp/${JDTLS_TAR}" \
        "https://download.eclipse.org/jdtls/milestones/${JDTLS_VERSION}/${JDTLS_TAR}" \
    && echo "${JDTLS_SHA256}  /tmp/${JDTLS_TAR}" | sha256sum -c - \
    && mkdir -p /opt/jdtls \
    # The tarball's files belong to a very high UID that user-namespaced
    # Docker hosts can't map, so don't try to keep it; COPY sets the owner.
    && tar -xzf "/tmp/${JDTLS_TAR}" -C /opt/jdtls --no-same-owner \
    && rm "/tmp/${JDTLS_TAR}"

# The stock x64 Bun needs AVX2, which some servers (including the Judge0 host)
# lack; on x64 swap in Bun's "baseline" build, which runs on any x64 CPU.
# /out stays empty on other architectures, so the stock Bun is kept. Keep
# BUN_VERSION in step with the base image tag below. The hash comes from the
# release's SHASUMS256.txt.
FROM fetch AS bun-baseline
ARG TARGETARCH
ARG BUN_VERSION=1.5.0
ARG BUN_BASELINE_SHA256=95e57eecbe15d4570b0353bad0e9eee33656c8a4e533aee867781adbe2da701d
RUN mkdir /out \
    && if [ "${TARGETARCH:-$(dpkg --print-architecture)}" = "amd64" ]; then \
        curl -fsSL -o /tmp/bun.zip \
            "https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/bun-linux-x64-baseline.zip" \
        && echo "${BUN_BASELINE_SHA256}  /tmp/bun.zip" | sha256sum -c - \
        && unzip -q /tmp/bun.zip -d /tmp/bun \
        && install -m 755 /tmp/bun/bun-linux-x64-baseline/bun /out/bun; \
    fi

FROM oven/bun:1.5.0-debian
COPY --from=bun-baseline /out/ /usr/local/bin/

# clangd's LLVM major version, from Debian's versioned clangd-NN package
# (19 is Debian trixie's default, the base image's release). Debian keeps
# patch updates flowing; a newer major means picking another clangd-NN.
ARG CLANGD_MAJOR=19
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates python3 nodejs npm tini \
        # clangd needs the C and C++ standard library headers.
        "clangd-${CLANGD_MAJOR}" libc6-dev libstdc++-14-dev \
    # The gateway runs plain `clangd`.
    && ln -s "/usr/lib/llvm-${CLANGD_MAJOR}/bin/clangd" /usr/local/bin/clangd \
    && rm -rf /var/lib/apt/lists/*

# pyright, pinned (versions: `npm view pyright versions`).
ARG PYRIGHT_VERSION=1.1.414
# typescript-language-server drives the typescript package's tsserver.
# 5.x is the newest line that runs on Debian's Node.js 20 (6.x needs 22).
ARG TS_LS_VERSION=5.3.0
ARG TYPESCRIPT_VERSION=5.9.3
# Node.js 12's type definitions, for JavaScript (Judge0 runs Node 12).
ARG NODE_TYPES_VERSION=12.20.55
RUN npm install -g "pyright@${PYRIGHT_VERSION}" \
        "typescript-language-server@${TS_LS_VERSION}" \
        "typescript@${TYPESCRIPT_VERSION}" \
    && npm install --prefix /opt/lsp-types "@types/node@${NODE_TYPES_VERSION}" \
    && npm cache clean --force

COPY --from=jre /opt/java/openjdk /opt/java/openjdk
# Tools are root's and read-only: one session must not be able to change
# what the next one runs.
COPY --from=jdtls /opt/jdtls /opt/jdtls
COPY --from=dotnet /usr/share/dotnet /opt/dotnet
COPY --from=dotnet /opt/csharp-ls /opt/csharp-ls
COPY --from=rust /usr/local/rustup /opt/rustup
COPY --from=rust /usr/local/cargo /opt/cargo
ENV JAVA_HOME=/opt/java/openjdk \
    DOTNET_ROOT=/opt/dotnet \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    DOTNET_NOLOGO=1 \
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1 \
    # No ICU in the image; culture-specific behavior doesn't matter here.
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 \
    RUSTUP_HOME=/opt/rustup \
    CARGO_HOME=/opt/cargo \
    # Projects have no dependencies, so nothing should hit the network.
    CARGO_NET_OFFLINE=true \
    PATH="/opt/java/openjdk/bin:/opt/jdtls/bin:/opt/dotnet:/opt/csharp-ls:/opt/cargo/bin:${PATH}"

WORKDIR /app
# Dependencies before source, so code changes reuse this layer.
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src

# The gateway runs as root only to start each session's language server as an
# unprivileged user of its own (from this ID up; see src/isolation.ts).
ENV PORT=3100 \
    WORKSPACE_ROOT=/tmp/lsp-sessions \
    SESSION_UID_BASE=20000
EXPOSE 3100

# Check every 2s while starting, so a deploy goes live as soon as the
# gateway answers instead of after the first 30s interval.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
    CMD bun -e "fetch('http://localhost:3100/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# tini collects the helper processes that language servers leave behind.
ENTRYPOINT ["tini", "--"]
CMD ["bun", "src/index.ts"]
