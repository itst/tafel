# Releases

Every release needs proper release notes. `release.yml` publishes with `--generate-notes`, which without pull requests gives only a changelog link, so a release is not done until its notes are written:

- Push the release commit first and tag it once the Test workflow has passed: `release.yml` releases nothing before, so no release goes out with failing browser tests. If you tagged too early, wait until the tests have passed and re-run the failed job (`gh run rerun <run id> --failed`). If the tests never ran for the commit, start them with `gh workflow run test.yml --ref <tag>`.
- Write them from the commits and the diff since the previous tag. Once the workflow has published the release, set them with `gh release edit <tag> --notes-file <file>` and check the result on GitHub.
- Write for people who use Tafel or run a server, in plain words and with the app's own labels. Start with a sentence on what the release brings, then use the sections that apply: **Before you update a server** (new limits, changed settings, what pages still running an older version do), **New**, **Changed**, **Fixed**, **For people who run a server**. Leave out internal work.
- List under **Fixed** only what was broken in an earlier release, not bugs made and fixed since then.
- A release with little to say still says so, as v1.2.1 does. End with the **Full Changelog** link. v1.3.0 is a good example.
