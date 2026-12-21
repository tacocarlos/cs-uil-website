/**
 * Language servers this gateway can start, by the ID in the URL
 * (`/lsp/<id>`). Must match LSP_SERVER_IDS in the website's
 * `src/lib/lsp/servers.ts`.
 *
 * Each session gets a directory with a `project/` folder (the workspace the
 * editor's files live in) and a `state/` folder for server state. In
 * commands, `{project}` and `{session}` are replaced with those folders. Override any command with `LSP_COMMAND_<ID>`
 * (space-separated), e.g. `LSP_COMMAND_JAVA="jdtls -data {session}/jdtls"`.
 *
 * Language levels are pinned to what Judge0 compiles with, so students
 * aren't offered features Judge0 would reject: Java 13, Python 3.8, GCC
 * 9.2's default C/C++ standards, ES2019 (Node.js 12), C# 8 (Mono 6.6) and
 * the 2018 edition (Rust 1.40). Newer library functions can still slip
 * through for JavaScript/TypeScript, C# and Rust, whose servers only know
 * current libraries.
 */
const DEFAULT_COMMANDS: Record<string, string[]> = {
    // jdtls keeps its index in -data: one per session so sessions don't
    // collide, and outside the project so it isn't scanned as source.
    // Cap the heap so one session can't grow to a quarter of the
    // container's memory (the JVM default); one file never needs more. The
    // launcher passes -Xms1G, so lower that too or the JVM won't start.
    java: [
        "jdtls",
        "--jvm-arg=-Xms128m",
        "--jvm-arg=-Xmx512m",
        "-data",
        "{session}/jdtls-data",
        // Its install directory is read-only.
        "-configuration",
        "{session}/jdtls-config",
    ],
    python: ["pyright-langserver", "--stdio"],
    // Serves both C and C++; the document's languageId tells them apart.
    clangd: ["clangd", "--log=error"],
    // One server for both, with a separate id each so their projects (and
    // type definitions) differ.
    javascript: ["typescript-language-server", "--stdio"],
    typescript: ["typescript-language-server", "--stdio"],
    rust: ["rust-analyzer"],
    // csharp-ls needs a restored project (obj/project.assets.json) to load
    // it. Restoring is offline here (no package references); its output
    // goes to stderr, which the gateway logs, so it can't corrupt the LSP
    // stream on stdout.
    csharp: [
        "sh",
        "-c",
        "dotnet restore --nologo --verbosity quiet 1>&2; exec csharp-ls server --stdio --loglevel warning",
    ],
};

/**
 * `initializationOptions` added to the editor's `initialize` request, for
 * servers configured that way rather than by files.
 */
const INITIALIZATION_OPTIONS: Record<string, Record<string, unknown>> = {
    // rust-analyzer would otherwise run `cargo check` and build scripts,
    // compiling the student's code; its own diagnostics are enough here.
    rust: {
        checkOnSave: false,
        cargo: { buildScripts: { enable: false } },
        procMacro: { enable: false },
        cachePriming: { enable: false },
    },
};

/**
 * Files written into `project/` before the server starts, so it treats the
 * folder as a project from the beginning.
 */
const PROJECT_FILES: Record<string, Record<string, string>> = {
    // Without an Eclipse project, jdtls treats Main.java as a loose file and
    // reports only syntax errors. The project root is the source folder.
    java: {
        ".project": `<?xml version="1.0" encoding="UTF-8"?>
<projectDescription>
    <name>workspace</name>
    <buildSpec>
        <buildCommand><name>org.eclipse.jdt.core.javabuilder</name></buildCommand>
    </buildSpec>
    <natures><nature>org.eclipse.jdt.core.javanature</nature></natures>
</projectDescription>
`,
        ".classpath": `<?xml version="1.0" encoding="UTF-8"?>
<classpath>
    <classpathentry kind="src" path="" excluding="bin/"/>
    <classpathentry kind="con" path="org.eclipse.jdt.launching.JRE_CONTAINER"/>
    <classpathentry kind="output" path="bin"/>
</classpath>
`,
        ".settings/org.eclipse.jdt.core.prefs": `eclipse.preferences.version=1
org.eclipse.jdt.core.compiler.codegen.targetPlatform=13
org.eclipse.jdt.core.compiler.compliance=13
org.eclipse.jdt.core.compiler.source=13
`,
    },
    python: {
        "pyrightconfig.json": `${JSON.stringify({ pythonVersion: "3.8" })}\n`,
    },
    // Node.js 12 supports ES2019. JavaScript gets Node 12's type definitions
    // (installed in the image) so `require`, `process` and `fs` complete;
    // type errors stay off, as they don't stop JavaScript from running.
    javascript: {
        "jsconfig.json": `${JSON.stringify(
            {
                compilerOptions: {
                    target: "es2019",
                    lib: ["es2019"],
                    module: "commonjs",
                    checkJs: false,
                    types: ["node"],
                    typeRoots: ["/opt/lsp-types/node_modules/@types"],
                },
                include: ["main.js"],
            },
            null,
            4,
        )}\n`,
    },
    // Judge0 compiles TypeScript 3.7 without Node's type definitions (the
    // starter code declares `require`), and non-strict, so the same here.
    typescript: {
        "tsconfig.json": `${JSON.stringify(
            {
                compilerOptions: {
                    target: "es2019",
                    lib: ["es2019"],
                    module: "commonjs",
                    strict: false,
                    types: [],
                    noEmit: true,
                },
                include: ["main.ts"],
            },
            null,
            4,
        )}\n`,
    },
    // A flat main.rs (the only file the editor writes) as the binary. Rust
    // 1.40 only knows the 2015 and 2018 editions.
    rust: {
        "Cargo.toml": `[package]
name = "main"
version = "0.1.0"
edition = "2018"

[[bin]]
name = "main"
path = "main.rs"
`,
    },
    // Mono 6.6 compiles C# 8. The library underneath is modern .NET's, so
    // a few newer APIs autocomplete that Mono lacks.
    csharp: {
        "main.csproj": `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net11.0</TargetFramework>
    <LangVersion>8.0</LangVersion>
    <Nullable>disable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
  </PropertyGroup>
</Project>
`,
    },
    // GCC's defaults: gnu11 for C, gnu++14 for C++.
    clangd: {
        ".clangd": `If:
  PathMatch: .*\\.c
CompileFlags:
  Add: [-std=gnu11]
---
If:
  PathMatch: .*\\.cpp
CompileFlags:
  Add: [-std=gnu++14]
`,
    },
};

/**
 * The only files the editor opens, per server: the `fileName`s in the
 * website's `src/lib/lsp/servers.ts`. Only these are mirrored to disk, so a
 * client can't write build files (build.gradle, pom.xml,
 * compile_commands.json…) that a language server would act on.
 */
const MIRRORED_FILES: Record<string, readonly string[]> = {
    java: ["Main.java"],
    python: ["main.py"],
    clangd: ["main.c", "main.cpp"],
    javascript: ["main.js"],
    typescript: ["main.ts"],
    rust: ["main.rs"],
    csharp: ["Main.cs"],
};

/** LSP FormattingOptions, validated (see `formattingOptions`). */
export type FormattingOptions = { tabSize: number; insertSpaces: boolean };

/**
 * clang-format style for the editor's indentation settings. clangd ignores
 * the indentation in formatting requests and reads `.clang-format` instead
 * (on every request), so this is how the editor's settings reach it.
 * Otherwise this is clangd's default style, LLVM.
 */
export function clangFormatStyle({
    tabSize,
    insertSpaces,
}: FormattingOptions): string {
    return `BasedOnStyle: LLVM
IndentWidth: ${tabSize}
TabWidth: ${tabSize}
UseTab: ${insertSpaces ? "Never" : "ForIndentation"}
# Keeps public:/private: flush with the class, as in LLVM's 2-space style.
AccessModifierOffset: -${tabSize}
`;
}

/**
 * Files to write into `project/` before forwarding a formatting request, for
 * servers that take indentation from a config file rather than the request.
 */
export function formattingFiles(
    id: string,
    options: FormattingOptions,
): Record<string, string> {
    if (id === "clangd") return { ".clang-format": clangFormatStyle(options) };
    if (id === "rust") return { "rustfmt.toml": rustfmtConfig(options) };
    return {};
}

/** rustfmt settings for the editor's indentation (rust-analyzer formats with rustfmt). */
export function rustfmtConfig({
    tabSize,
    insertSpaces,
}: FormattingOptions): string {
    return `edition = "2018"
tab_spaces = ${tabSize}
hard_tabs = ${!insertSpaces}
`;
}

/**
 * `message` with the server's `initializationOptions`, if it's the
 * `initialize` request and the server has any. Otherwise `message` as is.
 * Replaces any the message has: some options name programs to run.
 */
export function withInitializationOptions<T extends { method?: string }>(
    id: string,
    message: T,
): T {
    const options = INITIALIZATION_OPTIONS[id];
    if (!options || message.method !== "initialize") return message;
    const params = (message as { params?: Record<string, unknown> }).params;
    return {
        ...message,
        params: { ...params, initializationOptions: options },
    };
}

// Settings the gateway returns for a server's workspace/configuration
// requests; anything else is null ("use your default").
// csharp-ls fails on a null section and then ignores the editor's
// formatting options, always indenting with 4 spaces.
const WORKSPACE_SETTINGS: Record<string, Record<string, unknown>> = {
    csharp: { csharp: { applyFormattingOptions: true } },
};

function settingAt(settings: Record<string, unknown>, section?: string) {
    if (!section) return settings;
    let value: unknown = settings;
    for (const key of section.split(".")) {
        if (typeof value !== "object" || value === null) return null;
        value = (value as Record<string, unknown>)[key];
    }
    return value ?? null;
}

/**
 * If `message` is a request from the server, returns the gateway's answer.
 * The browser never answers: settings can name programs to run. Requests
 * other than workspace/configuration (registerCapability, progress…) only
 * need an acknowledgement.
 */
export function answerServerRequest(
    id: string,
    message: unknown,
): { jsonrpc: "2.0"; id: number | string; result: unknown } | undefined {
    const request = message as {
        id?: number | string | null;
        method?: string;
        params?: { items?: { section?: string }[] };
    };
    if (
        request.method === undefined ||
        request.id === undefined ||
        request.id === null
    )
        return undefined;
    const settings = WORKSPACE_SETTINGS[id];
    return {
        jsonrpc: "2.0",
        id: request.id,
        result:
            request.method === "workspace/configuration"
                ? (request.params?.items ?? []).map((item) =>
                      settings ? settingAt(settings, item.section) : null,
                  )
                : null,
    };
}

export const SERVER_IDS = Object.keys(DEFAULT_COMMANDS);

export function mirroredFiles(id: string): readonly string[] {
    return MIRRORED_FILES[id] ?? [];
}

export function serverCommand(
    id: string,
    dirs: { state: string; project: string },
): string[] | undefined {
    const override = process.env[`LSP_COMMAND_${id.toUpperCase()}`];
    const command = override
        ? override.split(" ").filter(Boolean)
        : DEFAULT_COMMANDS[id];
    return command?.map((part) =>
        part
            .replaceAll("{session}", dirs.state)
            .replaceAll("{project}", dirs.project),
    );
}

export function projectFiles(id: string): Record<string, string> {
    return PROJECT_FILES[id] ?? {};
}
