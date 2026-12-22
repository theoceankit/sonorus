# Security Policy

Sonorus keeps recordings, transcripts and voice profiles on your computer, so a hole in it can expose
private conversations. Thank you for taking the time to report one.

## Reporting a vulnerability

Please don't open a public issue, a pull request or a discussion about a vulnerability. Report it
privately instead:

**[Report a vulnerability](https://github.com/theoceankit/sonorus/security/advisories/new)**

The same form is on the repository's **Security** tab. You need a GitHub account, and only you and the
maintainers see the report.

Please say:

- which version of Sonorus and which system you use (the version is in Settings)
- what an attacker can do, and what they need for it
- the steps to reproduce it, or a proof of concept

Don't attach real recordings, transcripts or calendar addresses. A short synthetic example works better.

## What happens next

We aim to answer within a week. If the report is confirmed, we fix it in a new release, publish an
advisory and credit you in it, unless you would rather not be named. Please keep the details private
until that release is out.

## Supported versions

Only the [latest release](https://github.com/theoceankit/sonorus/releases/latest) gets security fixes.
Sonorus does not update itself, so please check that the problem is still there in the latest release.

## What counts

Examples of what we want to hear about:

- a website, or another computer on the network, that can reach the local backend or the MCP server
- a file, calendar, note or link that makes Sonorus run code or read files it should not
- recordings, transcripts or calendar addresses that leave the computer or end up in the log
- a network request that is not listed in [Privacy](docs/privacy.md)
- a problem in the installers or in how releases are built

For a vulnerability in a library Sonorus uses, report it to the library's authors. If it can be
exploited through Sonorus, tell us too.

These are not vulnerabilities:

- anything that needs control of your user account or administrator rights to begin with
- what an AI agent you connected over MCP does with the data it reads, see
  [Privacy](docs/privacy.md#agents-connected-over-mcp)
- the warning macOS or Windows shows about the installer, see [Known issues](docs/known-issues.md)
