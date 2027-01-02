export const CLI_VERSION = '0.1.0';

export const USAGE = `probewright — drive .qa.md tests through a model, against a scope-guarded host allowlist.

Usage:
  probewright init <dir> [--force]
  probewright run <dir> [--model <provider/model>] [--out <dir>] [--live]
  probewright --help
  probewright --version

Commands:
  init <dir>  Scaffolds <dir> with a commented probewright.config and two
              starter *.qa.md files (home.qa.md, login.qa.md), ready to
              edit. Refuses if <dir> already exists and is not empty,
              unless --force is given.
  run <dir>   Reads <dir>/probewright.config and every <dir>/*.qa.md file,
              drives each test through the model, and prints a
              PASS/FAIL/UNVERIFIED line with cost and scope warnings per
              test. Exits non-zero if any test FAILs or hits a scope
              violation.

Options:
  --force                      With "init": scaffold into <dir> even if it
                              already exists and has files in it.
  --model <provider/model>   Override the config file's planner/writer/judge
                              model (e.g. --model gemini/gemini-3.5-flash-lite).
  --out <dir>                 Write a results.json summary to this directory.
  --live                       Required to run against a non-localhost target
                              with a real (non-"fake") model. A present
                              .env.local does not by itself authorize this —
                              only --live does.
  --help, -h                  Show this help and exit.
  --version, -v                Print the CLI version and exit.

A provider's API key is read from its own environment variable (see
packages/runner/src/model/*Adapter.ts) or from a .env.local file in the
current directory, if present. Never printed, never written to disk.
`;
