# Releasing

`npm publish` runs all checks and the build first. A bundler is not necessary: `tsc` compiles `src` to `dist`, and npm installs the dependencies.

## First version, 0.1.0

GitHub Actions can publish only a package that is already on npm. So publish the first version from your computer:

```sh
git switch main && git pull
pnpm install --frozen-lockfile
npm login
npm publish
```

Then make the GitHub release `v0.1.0`. The workflow finds the version on npm and does not publish it again.

## Next versions

1. Change `version` in `package.json` in a pull request, and merge it.
2. For the first release from GitHub Actions only, permit the workflow to publish. This needs npm 11.15 or later:

   ```sh
   npm trust github oxlint-plugin-no-excuses \
     --repo mdjastrzebski/oxlint-plugin-no-excuses \
     --file release.yml \
     --allow-publish
   ```

   Do this just before the release: npm deletes the permission if no version is published with it in 48 hours. After the first successful release, it stays.

3. Make a GitHub release with the tag `v<version>`. The workflow `.github/workflows/release.yml` publishes the version to npm, with provenance and without a token.
