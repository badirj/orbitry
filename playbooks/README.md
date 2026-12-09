# Agent playbooks

Ready-made workflows for agents that use Orbitry through MCP.

| Playbook | What it does | Writes |
| --- | --- | --- |
| `weekly-growth-report` | KPIs week over week, best and worst campaigns, countries, reviews, 3 next steps | none |
| `new-country-launch` | Market check, creative, paused test campaign, guardrail rule, scheduled post | requests only |
| `creative-fatigue` | Finds campaigns with falling CTR and rising CPI, proposes pauses or budget cuts, renders new variants | requests only |
| `review-triage` | Themes, replies in the reviewer's language within store limits | requests only |

All writes go through Orbitry's guardrails and approvals, so a playbook cannot spend more than the workspace allows.

## Use them

- **Any MCP client:** the Orbitry MCP server exposes each playbook as a prompt, for example `/weekly-growth-report` in Claude.
- **Claude skills:** copy a folder into `~/.claude/skills/` (Claude Code) or upload it as a skill (Claude apps). Each folder is a standard `SKILL.md` skill.

Add your own: a folder with a `SKILL.md` that has `name` and `description` frontmatter. The MCP server picks it up on restart.
