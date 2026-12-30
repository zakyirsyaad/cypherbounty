# CipherBounty security

This app is a simulation on BSC Testnet (chain 97) with synthetic data and cUSDCMock. The contracts have not had an independent audit. Don't use valuable assets, a main wallet key or unpublished security findings.

## Report a problem

Don't put sensitive details in a public issue, a pull request, the blockchain or the demo forms. If GitHub private reporting is available for this repository, use it. If it isn't, ask a maintainer for a private channel and mention only the component and version. Use a synthetic case to explain what you expected and what you saw. Don't send a seed phrase, private key, sign-in signature, backup, cookie or anyone else's data.

## Limits

Report encryption, wallet authorization and reward computation each have their own access limits. The server or the chain can see interaction metadata. The app can't take back a copy that someone already decrypted. [Architecture](backend/docs/architecture.md) explains who can read each artifact. The [operations guide](backend/docs/operations.md) covers recovery, retention, disputes and incident response.
