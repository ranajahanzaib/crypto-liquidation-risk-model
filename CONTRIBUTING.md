# Contributing

Contributions are welcome. Open an issue to discuss larger changes, then submit a pull request against `main`.

## Development workflow

1. Fork and clone the repository:

   ```bash
   git clone https://github.com/ranajahanzaib/crypto-liquidation-risk-model.git
   cd crypto-liquidation-risk-model
   ```

2. Create a descriptive branch, for example `feat/short-description` or `fix/short-description`.
3. Make the change and update relevant documentation.
4. Run the checks listed in the README. For UI changes, run the Playwright suite.
5. Commit with a concise [Conventional Commit](https://www.conventionalcommits.org/) message.
6. Push the branch and open a pull request against `main`. Describe the motivation, behavior, verification, and known limitations.

Include focused tests for behavior changes. Do not commit downloaded datasets, model artifacts, credentials, or generated caches.
