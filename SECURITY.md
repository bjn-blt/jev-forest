# Security

Jev Forest is designed for one user on a trusted computer. The local API has no user authentication. Keep it bound to loopback and do not expose it through a public server, tunnel or shared network.

## Reporting a vulnerability

If the repository's **Security** tab offers **Report a vulnerability**, use that private form. Otherwise, open an issue requesting a private reporting channel without disclosing the vulnerability. Include reproduction steps and affected versions only in a private report.

Keep API keys, private inputs, local data folders, draft configurations and unsanitized logs out of issues and attachments. Use a synthetic forest with the Mock provider when reproducing a problem.

## Protecting local data

- Mock runs locally. Selecting Jev sends input and decision context to TypeSafe.
- Store provider keys in the local `.env` file. Desktop and source installations have separate settings.
- Saved definitions can contain sample inputs. Decisions and outputs can also reveal sensitive data, even when raw execution inputs are redacted. Review exported JSON and screenshots before sharing.
- For the Windows package, compare its SHA-256 digest with the one provided alongside the release. See the [desktop guide](docs/desktop.md).
