export {};

const effectTsgoPackage = await Bun.file("node_modules/@effect/tsgo/package.json").json();
const typescriptPackage = await Bun.file("node_modules/typescript/package.json").json();

if (
  typeof effectTsgoPackage.version !== "string" ||
  typeof typescriptPackage.version !== "string"
) {
  console.error("Unable to determine the installed TypeScript tooling versions.");
  process.exit(1);
}

const versionResult = Bun.spawnSync(["tsc", "--version"], {
  stdout: "pipe",
  stderr: "inherit",
});

if (!versionResult.success) {
  process.exit(versionResult.exitCode ?? 1);
}

const currentVersion = new TextDecoder().decode(versionResult.stdout).trim();
const expectedVersion = `Version ${typescriptPackage.version}+effect-tsgo.${effectTsgoPackage.version}`;

if (currentVersion === expectedVersion) {
  console.log(`Effect TypeScript compiler is already prepared: ${currentVersion}`);
  process.exit(0);
}

if (currentVersion.includes("+effect-tsgo.")) {
  const unpatchResult = Bun.spawnSync(["effect-tsgo", "unpatch"], {
    stdout: "inherit",
    stderr: "inherit",
    stdin: "inherit",
  });

  if (!unpatchResult.success) {
    process.exit(unpatchResult.exitCode ?? 1);
  }
}

const patchResult = Bun.spawnSync(["effect-tsgo", "patch"], {
  stdout: "inherit",
  stderr: "inherit",
  stdin: "inherit",
});

process.exit(patchResult.exitCode ?? 1);
