# Compliance checklist issues

A GitHub Action that turns the compliance checklists of [comply.wiki](https://comply.wiki) into issues in your repository, and keeps them current: SOC 2, ISO 27001, ISO 27701, HITRUST, FedRAMP, GDPR, CCPA, HIPAA, PCI DSS, the EU AI Act, DORA and NIST CSF 2.0.

![A SOC 2 issue with a task list: each item has its required state, its clause and a short explanation.](store/issue.png)

[An example repository](https://github.com/loruorg/comply-wiki-action-example/issues)

## Use

```yaml
name: Compliance
on:
  workflow_dispatch:
  schedule:
    - cron: "0 7 * * 1"
permissions:
  issues: write
concurrency: compliance
jobs:
  checklists:
    runs-on: ubuntu-latest
    steps:
      - uses: loruorg/comply-wiki-action@v1
        with:
          frameworks: soc-2, gdpr
```

Start it once under Actions > Compliance > Run workflow. The schedule then adds what changes on comply.wiki each Monday.

Each framework gets one issue with its cost and time, and one sub-issue for each section of its checklist. SOC 2 gives 7 issues, with 30 items in their task lists.

## Inputs

| Input | Default | |
| --- | --- | --- |
| `frameworks` | | `soc-2`, `iso-27001`, `iso-27701`, `hitrust`, `fedramp`, `gdpr`, `ccpa`, `hipaa`, `pci-dss`, `eu-ai-act`, `dora`, `nist-csf`, separated by commas |
| `issue-per` | `section` | `item` makes one issue for each checklist item, so each can have its own assignee |
| `incidents` | `false` | `true` adds the steps for when something goes wrong, such as a breach |
| `remind-days` | `60` | Opens an issue this many days before a compliance date of the frameworks. `0` opens none |
| `labels` | `compliance` | Labels for each issue. The action finds its issues by the first one, so leave it on them |
| `dry-run` | `false` | `true` writes what would change to the job summary and changes nothing |
| `token` | the token of the job | Reads and writes the issues |

The outputs `created` and `updated` count the issues.

## What a later run changes

- It adds new items to the task list, with a comment that names them. A closed issue opens again, unless you closed it as "not planned".
- It changes the text of an item only when nobody edited that line. Your ticks, edits and notes stay.
- It deletes nothing and closes nothing.

The action reads the checklists from comply.wiki and sends it nothing about your repository. comply.wiki is a reference, not legal advice, and a finished checklist does not make a company compliant or certified.

## Star History

<a href="https://gitdebt.com/loruorg/comply-wiki-action?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/loruorg/comply-wiki-action/chart.svg?theme=dark&animate=1" />
    <img alt="Cumulative GitHub stars for loruorg/comply-wiki-action over time" src="https://api.gitdebt.com/api/repos/loruorg/comply-wiki-action/chart.svg?theme=light&animate=1" />
  </picture>
</a>

## Contributors

<a href="https://gitdebt.com/loruorg/comply-wiki-action?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/loruorg/comply-wiki-action/stats/contributors.svg?theme=dark&animate=1" />
    <img alt="Everyone who has landed commits in loruorg/comply-wiki-action, ranked by commit count" src="https://api.gitdebt.com/api/repos/loruorg/comply-wiki-action/stats/contributors.svg?theme=light&animate=1" />
  </picture>
</a>

## License

The code is under the [MIT license](LICENSE). The checklist text is under the [comply.wiki terms](https://comply.wiki/terms): free to use and adapt in your own work, client work included.
